/**
 * 权威服务端（协议 v3）：房间管理 + 30Hz 模拟 + 15Hz 增量快照 + 存档落盘。
 *
 * 所有玩法判定（移动/技能/购买/升级/传送/机关）都在这里用共享模拟层重算，
 * 客户端只发送输入帧与指令请求，服务端回发权威快照与事件。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sim = await import('../dist/shared/pf-sim.mjs').catch((error) => {
  throw new Error(`缺少 dist/shared/pf-sim.mjs，请先运行 npm run build:shared（${error.message}）`);
});
const net = await import('../dist/netv3/pf-net.mjs').catch((error) => {
  throw new Error(`缺少 dist/netv3/pf-net.mjs，请先运行 npm run build:shared（${error.message}）`);
});

export const TICK_HZ = 30;
export const SNAPSHOT_HZ = 15;
export const RESUME_WINDOW_MS = 60_000;
export const EMPTY_ROOM_TTL_MS = 30 * 60_000;
export const SAVE_INTERVAL_MS = 60_000;
export const ROOM_CAP = 8;
const TICK_MS = 1000 / TICK_HZ;
const SNAPSHOT_EVERY = TICK_HZ / SNAPSHOT_HZ;
const SAVE_VERSION = 4;

const SPAWN_OFFSETS = [
  [0, 0], [-44, 0], [44, 0], [0, 44], [-44, 44], [44, 44], [0, -44], [-44, -44],
];

/** 实体 id → u16 快照 id，可回收复用。 */
class NetIds {
  constructor() {
    this.map = new Map();
    this.free = [];
    this.next = 1;
  }

  id(entityId) {
    let value = this.map.get(entityId);
    if (value === undefined) {
      if (this.next > 0xffff && this.free.length === 0) {
        // 极端长局：回收全部映射，避免 u16 溢出
        this.map.clear();
        this.next = 1;
      }
      value = this.free.pop() ?? this.next++;
      this.map.set(entityId, value);
    }
    return value;
  }

  sweep(alive) {
    for (const [entityId, netId] of this.map) {
      if (!alive.has(entityId)) {
        this.free.push(netId);
        this.map.delete(entityId);
      }
    }
  }

  clear() {
    this.map.clear();
    this.free = [];
    this.next = 1;
  }
}

function quant(field, value) {
  if (typeof value !== 'number') return value;
  if (field === 'angle') return Math.round(value * 256) % 256;
  if (
    field === 'x' || field === 'y' || field === 'radius' || field === 'length' || field === 'width' ||
    field === 'life' || field === 'maxLife' || field === 'hp' || field === 'maxHp' || field === 'value'
  ) return Math.round(value * 10);
  if (field === 'stamina') return Math.round(value);
  return value;
}

function diffPatches(kind, prev, current, full) {
  const fields = net.FIELD[kind];
  const patches = [];
  const removed = [];
  for (const [id, value] of current) {
    const before = full ? null : prev.get(id);
    let mask = 0;
    const out = {};
    for (const field of Object.keys(fields)) {
      const v = value[field];
      if (v === undefined) continue;
      if (!before || quant(field, before[field]) !== quant(field, v)) {
        mask |= fields[field];
        out[field] = v;
      }
    }
    if (kind === 'player') {
      // flags（remote/dead）不占字段位，随每个玩家补丁一起下发
      out.remote = Boolean(value.remote);
      out.dead = Boolean(value.dead);
    } else if (before && mask === 0) {
      continue;
    }
    patches.push({ id, mask, value: out });
  }
  if (prev) {
    for (const id of prev.keys()) if (!current.has(id)) removed.push(id);
  }
  return { patches, removed };
}

/** decodeClient 不返回 op 字段，按形状判别消息类型。 */
function clientOp(msg) {
  if ('protocol' in msg) return 'hello';
  if ('seq' in msg && 'moveX' in msg) return 'input';
  if ('kind' in msg) return 'command';
  if ('token' in msg) return 'resume';
  return 'ping';
}

function clamp(value, min, max) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : 0;
}

function logEvent(level, room, event, extra = {}) {
  if (process.env.PF_LOG === 'silent' || process.env.PF_LOG === '0') return;
  if (level === 'debug' && process.env.PF_LOG !== 'debug') return;
  try {
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level, room, event, ...extra }) + '\n');
  } catch { /* ignore */ }
}

function percentile(samples, p) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

let roomSeq = 0;
function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  return code;
}

/** 单个权威房间。 */
export class AuthoritativeRoom {
  constructor(options = {}) {
    this.code = options.code ?? makeRoomCode();
    this.roomId = `room-${++roomSeq}`;
    this.seed = options.seed ?? Math.floor(Math.random() * 1_000_000_000);
    this.maxPlayers = clamp(options.maxPlayers ?? 4, 2, ROOM_CAP);
    this.password = options.password ?? '';
    this.saveDir = options.saveDir ?? null;
    this.resumeWindowMs = options.resumeWindowMs ?? RESUME_WINDOW_MS;
    this.emptyTtlMs = options.emptyTtlMs ?? EMPTY_ROOM_TTL_MS;
    this.registry = sim.buildRegistry();
    this.world = sim.createGameWorld({ registry: this.registry, seed: this.seed });
    this.players = new Map(); // netPlayerId -> record
    this.tokens = new Map(); // resumeToken -> netPlayerId
    this.nextPlayerId = 1;
    this.tick = 0;
    this.snapshotTick = 0;
    this.paused = false;
    this.lastActiveAt = Date.now();
    this.saveTimer = 0;
    this.prevSnapshots = new Map(); // playerNetId -> per-kind Map of prev states
    this.idMaps = {
      enemy: new NetIds(),
      projectile: new NetIds(),
      area: new NetIds(),
      pickup: new NetIds(),
      prop: new NetIds(),
    };
    this.closed = false;
    this.bindEvents();
    this.load();
    this.propSnapshot = new Map();
  }

  // ---------- 事件转发 ----------
  bindEvents() {
    const bus = this.world.bus;
    bus.on('ui:notice', (payload) => {
      this.broadcastEvent({ kind: 'notice', text: String(payload.text ?? ''), tone: payload.kind === 'warn' ? 'warn' : 'info' });
    });
    bus.on('enemy:kill', (payload) => {
      this.broadcastEvent({ kind: 'kill', playerId: 0, enemyType: String(payload.type ?? '') });
    });
    bus.on('boss:defeated', (payload) => {
      this.broadcastEvent({ kind: 'system', text: `Boss ${String(payload.name ?? '')} 已被击败` });
    });
    bus.on('base:upgrade', (payload) => {
      this.broadcastEvent({ kind: 'system', text: `基地升级：${String(payload.kind ?? '')} Lv.${payload.level ?? 0}` });
    });
  }

  // ---------- 玩家生命周期 ----------
  findPlayerByName(name) {
    for (const record of this.players.values()) if (record.name === name) return record;
    return null;
  }

  hostRecord() {
    for (const record of this.players.values()) if (record.host && record.connected) return record;
    for (const record of this.players.values()) if (record.host) return record;
    return null;
  }

  addPlayer({ name, password = '', socket = null, ip = '' }) {
    const nickname = (String(name ?? '').trim() || '火种').slice(0, 16);
    if (this.players.size >= this.maxPlayers) return { ok: false, reason: 'room-full', message: '房间已满' };
    if (this.password && password !== this.password) return { ok: false, reason: 'bad-password', message: '房间密码错误' };
    const id = this.nextPlayerId++;
    const offset = SPAWN_OFFSETS[(id - 1) % SPAWN_OFFSETS.length];
    const entityId = sim.spawnRemotePlayer(this.world, {
      x: sim.config.base.spawn.x + offset[0],
      y: sim.config.base.spawn.y + offset[1],
    });
    const token = crypto.randomBytes(18).toString('base64url');
    const record = {
      id,
      name: nickname,
      entityId,
      host: this.players.size === 0,
      connected: Boolean(socket),
      socket,
      token,
      ip,
      lastSeq: 0,
      lastInputAt: Date.now(),
      disconnectedAt: 0,
      joinedAt: Date.now(),
      lastLevel: this.world.players.get(entityId)?.level ?? 1,
    };
    this.players.set(id, record);
    this.tokens.set(token, id);
    this.lastActiveAt = Date.now();
    // 加入者自己先收 welcome，再收到一条欢迎 notice；其他在线玩家收到 system 广播
    this.broadcastEvent({ kind: 'system', text: `${nickname} 加入了房间` }, record.id);
    return { ok: true, record };
  }

  /** 断线保留实体与令牌，等待窗口期内 resume。 */
  detachPlayer(record, reason = 'disconnect') {
    if (!record) return;
    record.connected = false;
    record.socket = null;
    record.disconnectedAt = Date.now();
    const input = this.world.remoteInputs.get(record.entityId);
    if (input) {
      input.move.x = 0;
      input.move.y = 0;
      input.fireHeld = false;
      input.dodgePressed = false;
      input.ultPressed = false;
      input.sprint = false;
    }
    if (record.host) {
      const next = [...this.players.values()].find((item) => item !== record && item.connected);
      if (next) {
        record.host = false;
        next.host = true;
        this.broadcastEvent({ kind: 'system', text: `房主已转移给 ${next.name}` });
        // 游戏内没有房主概念，通知一条 notice 以免玩家没看到 system 事件
        this.sendEvent(next, { kind: 'notice', text: '你已成为房主', tone: 'info' });
      }
    }
    this.lastActiveAt = Date.now();
  }

  resumePlayer({ token, socket = null }) {
    const id = this.tokens.get(token);
    if (id === undefined) return { ok: false, reason: 'resume-expired', message: '重连令牌无效' };
    const record = this.players.get(id);
    if (!record) return { ok: false, reason: 'resume-expired', message: '玩家已离开房间' };
    if (record.connected) return { ok: false, reason: 'room-full', message: '该角色已在别处在线' };
    record.connected = true;
    record.socket = socket;
    record.disconnectedAt = 0;
    // 强制下一次快照全量
    this.prevSnapshots.delete(record.id);
    return { ok: true, record };
  }

  removePlayer(record) {
    if (!record) return;
    this.tokens.delete(record.token);
    this.prevSnapshots.delete(record.id);
    this.players.delete(record.id);
    const eid = record.entityId;
    this.world.ecs.destroy(eid);
    this.world.remoteInputs.delete(eid);
    const index = this.world.playerIds.indexOf(eid);
    if (index >= 0) this.world.playerIds.splice(index, 1);
    this.lastActiveAt = Date.now();
  }

  // ---------- 输入 ----------
  handleInput(record, msg) {
    if (!record || !record.connected) return;
    const entityId = record.entityId;
    const input = this.world.remoteInputs.get(entityId);
    const transform = this.world.transforms.get(entityId);
    const player = this.world.players.get(entityId);
    if (!input || !transform || !player) return;
    const seq = Number(msg.seq) | 0;
    if (seq <= record.lastSeq) return; // 乱序/重放丢弃
    record.lastSeq = seq;
    record.lastInputAt = Date.now();
    const mx = clamp(msg.moveX, -1, 1);
    const my = clamp(msg.moveY, -1, 1);
    const len = Math.hypot(mx, my);
    input.move.x = len > 1 ? mx / len : mx;
    input.move.y = len > 1 ? my / len : my;
    input.aimWorld.x = clamp(msg.aimX, 0, sim.config.world.width);
    input.aimWorld.y = clamp(msg.aimY, 0, sim.config.world.height);
    input.fireHeld = Boolean(msg.fire);
    input.sprint = Boolean(msg.sprint);
    if (msg.dodge) input.dodgePressed = true;
    if (msg.ult) input.ultPressed = true;
    const slot = clamp(Number(msg.slot) | 0, 0, 2);
    if (player.activeSlot !== slot) player.activeSlot = slot;
  }

  // ---------- 指令 ----------
  handleCommand(record, msg) {
    if (!record) return;
    const entityId = record.entityId;
    switch (msg.kind) {
      case 'buy': {
        const result = sim.buySkill(this.world, entityId, String(msg.skillId ?? ''));
        this.broadcastEvent({ kind: 'purchase', playerId: record.id, skillId: String(msg.skillId ?? ''), ok: result.ok });
        if (!result.ok) this.sendEvent(record, { kind: 'notice', text: result.message, tone: 'warn' });
        break;
      }
      case 'upgrade': {
        const kind = String(msg.upgrade ?? '');
        if (!sim.upgradeKinds.includes(kind)) {
          this.sendEvent(record, { kind: 'notice', text: '未知的升级项', tone: 'warn' });
          break;
        }
        const result = sim.applyUpgrade(this.world, kind, entityId);
        if (!result.ok) this.sendEvent(record, { kind: 'notice', text: result.message ?? '升级失败', tone: 'warn' });
        else this.sendEvent(record, { kind: 'notice', text: result.message ?? `升级 ${sim.upgradeLabel[kind]} → Lv.${result.level}`, tone: 'info' });
        break;
      }
      case 'teleport': {
        const base = Boolean(msg.toBase);
        const target = { x: Number(msg.x) || 0, y: Number(msg.y) || 0 };
        if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) {
          this.sendEvent(record, { kind: 'notice', text: '传送坐标非法', tone: 'error' });
          break;
        }
        const check = sim.checkTeleport(this.world, entityId, target, base);
        if (!check.ok) {
          this.sendEvent(record, { kind: 'notice', text: check.message, tone: 'warn' });
          break;
        }
        const delay = check.delay > 0 ? Math.round(check.delay * 1000) : 0;
        if (delay > 0) {
          record.pendingTeleport = { at: Date.now() + delay, target: check.target, cost: check.cost };
          this.sendEvent(record, { kind: 'notice', text: `正在返回基地，${check.delay}s 后传送`, tone: 'info' });
        } else {
          sim.commitTeleport(this.world, entityId, check.target, check.cost);
        }
        break;
      }
      case 'equip': {
        const player = this.world.players.get(entityId);
        const slot = clamp(Number(msg.slot) | 0, 0, 2);
        const skillId = msg.skillId === null || msg.skillId === undefined ? null : String(msg.skillId);
        if (!player) break;
        if (skillId !== null && !this.world.progress.unlocked.has(skillId)) {
          this.sendEvent(record, { kind: 'notice', text: '尚未解锁该技能', tone: 'warn' });
          break;
        }
        player.slots[slot] = skillId;
        if (player.activeSlot === slot) player.castTimer = 0;
        break;
      }
      case 'interact': {
        const ok = sim.toggleLever(this.world, entityId);
        if (ok) {
          const prop = this.world.props.find((item) => item.kind === 'lever');
          this.broadcastEvent({ kind: 'prop', propId: Number(prop?.id ?? msg.propId ?? 0), on: Boolean(prop?.on) });
        }
        break;
      }
      case 'chat': {
        this.handleChat(record, String(msg.text ?? ''));
        break;
      }
      default:
        this.sendEvent(record, { kind: 'notice', text: '未知指令', tone: 'warn' });
    }
  }

  handleChat(record, raw) {
    const text = raw.trim().slice(0, 200);
    if (!text) return;
    if (text.startsWith('/')) {
      this.handleSlashCommand(record, text);
      return;
    }
    this.broadcastEvent({ kind: 'chat', from: record.name, text });
  }

  handleSlashCommand(record, text) {
    const [cmd, ...args] = text.slice(1).split(/\s+/);
    if (!record.host) {
      this.sendEvent(record, { kind: 'notice', text: '只有房主可以使用指令', tone: 'warn' });
      return;
    }
    switch (cmd) {
      case 'seed':
        this.sendEvent(record, { kind: 'notice', text: `当前种子：${this.seed}`, tone: 'info' });
        break;
      case 'pause':
        this.paused = !this.paused;
        this.broadcastEvent({ kind: 'system', text: this.paused ? '房间已暂停' : '房间已继续' });
        break;
      case 'kick': {
        const name = args.join(' ').trim();
        const target = this.findPlayerByName(name);
        if (!target || target === record) {
          this.sendEvent(record, { kind: 'notice', text: '未找到该玩家', tone: 'warn' });
          break;
        }
        if (target.socket) {
          try { target.socket.close(4001, 'kicked'); } catch { /* ignore */ }
        }
        this.broadcastEvent({ kind: 'system', text: `${target.name} 被房主移出房间` });
        this.removePlayer(target);
        this.sendEvent(record, { kind: 'notice', text: `已移出 ${name}`, tone: 'info' });
        break;
      }
      case 'tp': {
        const numbers = args.filter((item) => Number.isFinite(Number(item)));
        let targetName = '';
        let coords = [];
        if (args.length >= 3) {
          targetName = args[0];
          coords = args.slice(1, 3).map(Number);
        } else if (args.length === 2) {
          coords = args.map(Number);
        }
        if (coords.length !== 2 || !coords.every((v) => Number.isFinite(v))) {
          this.sendEvent(record, { kind: 'notice', text: '用法：/tp [玩家名] <x> <y>', tone: 'warn' });
          break;
        }
        const target = targetName ? this.findPlayerByName(targetName) : record;
        if (!target) {
          this.sendEvent(record, { kind: 'notice', text: '未找到该玩家', tone: 'warn' });
          break;
        }
        const transform = this.world.transforms.get(target.entityId);
        if (!transform) break;
        transform.x = clamp(coords[0], 0, sim.config.world.width);
        transform.y = clamp(coords[1], 0, sim.config.world.height);
        transform.prevX = transform.x;
        transform.prevY = transform.y;
        const velocity = this.world.velocities.get(target.entityId);
        if (velocity) { velocity.x = 0; velocity.y = 0; }
        this.broadcastEvent({ kind: 'system', text: `房主将 ${target.name} 传送到 (${Math.round(transform.x)}, ${Math.round(transform.y)})` });
        break;
      }
      default:
        this.sendEvent(record, { kind: 'notice', text: '可用指令：/seed /pause /kick <玩家> /tp [玩家] <x> <y>', tone: 'info' });
    }
  }

  // ---------- 时间推进 ----------
  /** 推进一次 30Hz 逻辑帧，并按 15Hz 广播快照。 */
  step(dt = 1 / TICK_HZ, now = Date.now()) {
    if (this.closed) return;
    if (!this.paused) {
      this.tick += 1;
      try {
        sim.tickWorld(this.world, dt);
      } catch (error) {
        console.error(`[room ${this.code}] tick failed:`, error);
      }
      this.processPendingTeleports(now);
      this.checkLevelUps();
    }
    // 断线宽限清理
    for (const record of [...this.players.values()]) {
      if (!record.connected && record.disconnectedAt && now - record.disconnectedAt > this.resumeWindowMs) {
        this.removePlayer(record);
      }
    }
    if (!this.paused && this.tick % SNAPSHOT_EVERY === 0) this.broadcastSnapshot();
    this.saveTimer += dt;
    if (this.saveTimer >= 60) {
      this.saveTimer = 0;
      this.save();
    }
    if (this.players.size === 0 && now - this.lastActiveAt > this.emptyTtlMs) this.close();
  }

  processPendingTeleports(now) {
    for (const record of this.players.values()) {
      if (!record.pendingTeleport) continue;
      if (now < record.pendingTeleport.at) continue;
      const pending = record.pendingTeleport;
      record.pendingTeleport = null;
      if (!record.connected) continue;
      const player = this.world.players.get(record.entityId);
      // 3s 引导期间若死亡/进入冷却，则取消
      if (!player || player.hp <= 0 || player.teleportCooldown > 0) {
        this.sendEvent(record, { kind: 'notice', text: '传送取消：引导期间状态被打断', tone: 'warn' });
        continue;
      }
      sim.commitTeleport(this.world, record.entityId, pending.target, pending.cost);
    }
  }

  checkLevelUps() {
    for (const record of this.players.values()) {
      const player = this.world.players.get(record.entityId);
      if (!player) continue;
      if (player.level > record.lastLevel) {
        record.lastLevel = player.level;
        this.broadcastEvent({ kind: 'levelup', playerId: record.id, level: player.level });
      }
    }
  }

  // ---------- 快照 ----------
  buildSnapshot(record, full) {
    const world = this.world;
    const maps = {
      player: new Map(), enemy: new Map(), projectile: new Map(),
      area: new Map(), pickup: new Map(), prop: new Map(),
    };

    for (const rec of this.players.values()) {
      const player = world.players.get(rec.entityId);
      const transform = world.transforms.get(rec.entityId);
      if (!player || !transform) continue;
      const id = rec.id;
      maps.player.set(id, {
        id, x: transform.x, y: transform.y, angle: transform.angle, hp: player.hp, maxHp: player.maxHp,
        level: player.level, stamina: player.stamina, slot: player.activeSlot,
        remote: rec.id !== record.id, dead: player.hp <= 0,
      });
    }
    for (const [eid, enemy] of world.enemies.entries()) {
      const transform = world.transforms.get(eid);
      const health = world.healths.get(eid);
      if (!transform || !health) continue;
      const id = this.idMaps.enemy.id(eid);
      maps.enemy.set(id, {
        id, type: enemy.type, x: transform.x, y: transform.y, angle: transform.angle,
        hp: health.hp, maxHp: health.maxHp, state: enemy.state,
      });
    }
    for (const item of world.projectiles) {
      if (!item.active) continue;
      const id = this.idMaps.projectile.id(item.serial);
      maps.projectile.set(id, { id, kind: item.kind, x: item.x, y: item.y, angle: item.angle });
    }
    for (const item of world.areas) {
      if (!item.active) continue;
      const id = this.idMaps.area.id(item.serial);
      maps.area.set(id, {
        id, kind: item.kind, x: item.x, y: item.y, angle: item.angle, radius: item.radius,
        length: item.length, width: item.width, life: item.life, maxLife: item.maxLife,
      });
    }
    for (const item of world.orbs) {
      if (!item.active) continue;
      const id = this.idMaps.pickup.id(item.serial);
      maps.pickup.set(id, { id, x: item.x, y: item.y, value: item.value });
    }
    for (const prop of world.props) {
      if (prop.x === undefined || prop.y === undefined) continue;
      const id = this.idMaps.prop.id(prop.id);
      const on = Boolean(prop.on || prop.powered);
      this.propSnapshot.set(prop.id, on);
      maps.prop.set(id, { id, x: prop.x, y: prop.y, angle: prop.angle ?? 0, kind: prop.kind, on });
    }

    // 存活实体集合 → 回收映射
    this.idMaps.enemy.sweep(new Set(world.enemies.keys()));
    const liveSerials = (list) => new Set(list.filter((item) => item.active).map((item) => item.serial));
    this.idMaps.projectile.sweep(liveSerials(world.projectiles));
    this.idMaps.area.sweep(liveSerials(world.areas));
    this.idMaps.pickup.sweep(liveSerials(world.orbs));
    this.idMaps.prop.sweep(new Set(world.props.map((prop) => prop.id)));

    const prev = full ? null : this.prevSnapshots.get(record.id);
    const kinds = ['player', 'enemy', 'projectile', 'area', 'pickup', 'prop'];
    const out = {
      tick: this.tick,
      ackSeq: record.lastSeq,
      full: Boolean(full || !prev),
      players: [], enemies: [], projectiles: [], areas: [], pickups: [], props: [],
      world: this.worldState(),
      removed: { players: [], enemies: [], projectiles: [], areas: [], pickups: [], props: [] },
    };
    const plural = { player: 'players', enemy: 'enemies', projectile: 'projectiles', area: 'areas', pickup: 'pickups', prop: 'props' };
    for (const kind of kinds) {
      const before = prev ? prev[kind] : null;
      const diff = diffPatches(kind, before ?? new Map(), maps[kind], out.full);
      out[plural[kind]] = diff.patches;
      out.removed[plural[kind]] = diff.removed;
    }
    // 存储本帧完整状态供下一帧差分
    const nextPrev = {};
    for (const kind of kinds) nextPrev[kind] = maps[kind];
    this.prevSnapshots.set(record.id, nextPrev);
    return out;
  }

  worldState() {
    const world = this.world;
    let boss = null;
    for (const [eid, enemy] of world.enemies.entries()) {
      let data;
      try { data = sim.enemyData(enemy.type); } catch { data = null; }
      if (!data?.boss) continue;
      const health = world.healths.get(eid);
      if (!health) continue;
      boss = { name: data.name ?? enemy.type, hp: health.hp, maxHp: health.maxHp, phase: enemy.phase ?? 0 };
      break;
    }
    return { wave: world.wave, biome: String(world.biomeId ?? 'ember'), paused: this.paused, boss };
  }

  broadcastSnapshot() {
    this.snapshotTick += 1;
    for (const record of this.players.values()) {
      if (!record.connected || !record.socket) continue;
      const full = !this.prevSnapshots.has(record.id);
      const snapshot = this.buildSnapshot(record, full);
      const bytes = net.encodeSnapshot(snapshot);
      this.manager?.noteSnapshotBytes?.(bytes.length);
      this.sendRaw(record, bytes);
    }
  }

  // ---------- 发送 ----------
  sendRaw(record, bytes) {
    try {
      if (record.socket && record.socket.readyState === 1) record.socket.send(bytes, { binary: true });
    } catch { /* ignore */ }
  }

  sendEvent(record, event) {
    this.sendRaw(record, net.encodeEvent(event));
  }

  broadcastEvent(event, exceptPlayerId = 0) {
    const bytes = net.encodeEvent(event);
    for (const record of this.players.values()) {
      if (record.id === exceptPlayerId || !record.connected) continue;
      this.sendRaw(record, bytes);
    }
  }

  // ---------- 存档 ----------
  savePath() {
    return this.saveDir ? path.join(this.saveDir, `${this.code}.json`) : null;
  }

  save() {
    if (!this.saveDir) return;
    const world = this.world;
    const data = {
      version: SAVE_VERSION,
      code: this.code,
      seed: this.seed,
      savedAt: Date.now(),
      tick: this.tick,
      elapsed: world.elapsed,
      wave: world.wave,
      paused: this.paused,
      progress: {
        unlocked: [...world.progress.unlocked],
        kills: world.progress.kills,
        spent: world.progress.spent,
        upgrades: { ...world.progress.upgrades },
        exploredChunks: [...world.progress.exploredChunks],
        bonfires: [...world.progress.bonfires],
        defeatedBosses: [...world.progress.defeatedBosses],
      },
      props: world.props.map((prop) => ({ id: prop.id, x: prop.x, y: prop.y, on: Boolean(prop.on) })),
    };
    try {
      fs.mkdirSync(this.saveDir, { recursive: true });
      const file = this.savePath();
      const temp = `${file}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(data));
      fs.renameSync(temp, file);
    } catch (error) {
      console.error(`[room ${this.code}] save failed:`, error);
    }
  }

  load() {
    if (!this.saveDir) return;
    const file = this.savePath();
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return; }
    try {
      const data = JSON.parse(raw);
      if (!data || data.version !== SAVE_VERSION || data.seed !== this.seed) return;
      const progress = this.world.progress;
      if (Array.isArray(data.progress?.unlocked)) for (const id of data.progress.unlocked) progress.unlocked.add(id);
      if (Array.isArray(data.progress?.exploredChunks)) for (const id of data.progress.exploredChunks) progress.exploredChunks.add(id);
      if (Array.isArray(data.progress?.bonfires)) for (const id of data.progress.bonfires) progress.bonfires.add(id);
      if (Array.isArray(data.progress?.defeatedBosses)) for (const id of data.progress.defeatedBosses) progress.defeatedBosses.add(id);
      progress.kills = Number(data.progress?.kills) || progress.kills;
      progress.spent = Number(data.progress?.spent) || progress.spent;
      if (data.progress?.upgrades) Object.assign(progress.upgrades, data.progress.upgrades);
      this.world.elapsed = Number(data.elapsed) || 0;
      this.world.wave = Number(data.wave) || this.world.wave;
      if (Array.isArray(data.props)) {
        for (const saved of data.props) {
          const prop = this.world.props.find((item) => item.id === saved.id);
          if (!prop) continue;
          if (Number.isFinite(saved.x)) prop.x = saved.x;
          if (Number.isFinite(saved.y)) prop.y = saved.y;
          if (typeof saved.on === 'boolean') prop.on = saved.on;
        }
      }
    } catch (error) {
      console.error(`[room ${this.code}] load failed:`, error);
    }
  }

  close() {
    if (this.closed) return;
    this.save();
    this.closed = true;
    logEvent('info', this.code, 'room_close', { tick: this.tick, players: this.players.size });
    for (const record of this.players.values()) {
      if (record.socket) { try { record.socket.close(1001, 'room-closed'); } catch { /* ignore */ } }
    }
  }
}

/** 房间管理器：注册表 + 定时步进 + 控制台统计接口。 */
export class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.saveDir = options.saveDir ?? null;
    this.maxRooms = options.maxRooms ?? 500;
    this.defaultMaxPlayers = clamp(options.defaultMaxPlayers ?? 4, 2, ROOM_CAP);
    this.timer = null;
    this.startedAt = Date.now();
    this.metrics = {
      tickSamples: [],
      lastTickAt: 0,
      snapshotBytes: 0,
      connects: 0,
      disconnects: 0,
      rejects: 0,
      roomsClosed: 0,
      kicked: 0,
    };
  }

  noteSnapshotBytes(bytes) {
    this.metrics.snapshotBytes += bytes;
  }

  metricsSnapshot() {
    const m = this.metrics;
    const elapsedSec = Math.max(1, (Date.now() - this.startedAt) / 1000);
    return {
      uptimeSec: elapsedSec,
      rooms: this.rooms.size,
      ...this.stats(),
      tickP50Ms: Number(percentile(m.tickSamples, 50).toFixed(3)),
      tickP95Ms: Number(percentile(m.tickSamples, 95).toFixed(3)),
      tickAgeMs: m.lastTickAt ? Date.now() - m.lastTickAt : 0,
      snapshotBytesPerSec: Math.round(m.snapshotBytes / elapsedSec),
      connects: m.connects,
      disconnects: m.disconnects,
      rejects: m.rejects,
      roomsClosed: m.roomsClosed,
      kicked: m.kicked,
    };
  }

  metricsText() {
    const m = this.metricsSnapshot();
    const lines = [
      ['pf_uptime_seconds', m.uptimeSec, '服务运行时长'],
      ['pf_rooms', m.rooms, '当前 v3 房间数'],
      ['pf_players_online', m.players, '当前在线玩家数'],
      ['pf_tick_ms_p50', m.tickP50Ms, '全部房间一次步进耗时 P50'],
      ['pf_tick_ms_p95', m.tickP95Ms, '全部房间一次步进耗时 P95'],
      ['pf_snapshot_bytes_per_sec', m.snapshotBytesPerSec, '快照编码字节/秒（全员合计）'],
      ['pf_connections_total', m.connects, 'v3 成功握手连接数'],
      ['pf_disconnects_total', m.disconnects, 'v3 断线次数'],
      ['pf_rejects_total', m.rejects, 'v3 拒绝次数'],
      ['pf_rooms_closed_total', m.roomsClosed, 'v3 房间关闭数'],
      ['pf_memory_rss_bytes', process.memoryUsage().rss, '进程常驻内存'],
    ];
    let out = '';
    for (const [name, value, help] of lines) {
      out += `# HELP ${name} ${help}\n# TYPE ${name} ${name === 'pf_connections_total' || name === 'pf_disconnects_total' || name === 'pf_rejects_total' || name === 'pf_rooms_closed_total' ? 'counter' : 'gauge'}\n${name} ${value}\n`;
    }
    return out;
  }

  kick(code, name) {
    const room = this.get(code);
    if (!room) return { ok: false, error: 'room_not_found' };
    const key = String(name ?? '').trim();
    const target = key ? room.findPlayerByName(key) : null;
    if (!target) return { ok: false, error: 'player_not_found' };
    if (target.socket) { try { target.socket.close(4001, 'kicked'); } catch { /* ignore */ } }
    room.removePlayer(target);
    room.broadcastEvent({ kind: 'system', text: `${target.name} 被管理员移出房间` });
    this.metrics.kicked += 1;
    logEvent('info', room.code, 'room_kick', { name: target.name });
    return { ok: true, room: room.code, name: target.name };
  }

  broadcast(text) {
    const message = String(text ?? '').trim().slice(0, 200);
    if (!message) return 0;
    let count = 0;
    for (const room of this.rooms.values()) {
      room.broadcastEvent({ kind: 'system', text: `[管理员] ${message}` });
      count += 1;
    }
    return count;
  }

  create(options = {}) {
    if (this.rooms.size >= this.maxRooms) return { ok: false, error: 'too_many_rooms' };
    let code = String(options.code ?? '').trim().toUpperCase();
    if (code) {
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return { ok: false, error: 'invalid_code' };
      if (this.rooms.has(code)) return { ok: false, error: 'room_exists' };
    } else {
      do { code = makeRoomCode(); } while (this.rooms.has(code));
    }
    const room = new AuthoritativeRoom({
      code,
      seed: options.seed,
      maxPlayers: options.maxPlayers ?? this.defaultMaxPlayers,
      password: options.password ?? '',
      saveDir: this.saveDir,
      resumeWindowMs: options.resumeWindowMs,
      emptyTtlMs: options.emptyTtlMs,
    });
    room.manager = this;
    this.rooms.set(code, room);
    logEvent('info', code, 'room_create', { seed: room.seed, maxPlayers: room.maxPlayers });
    return { ok: true, room };
  }

  get(code) {
    return this.rooms.get(String(code ?? '').trim().toUpperCase()) ?? null;
  }

  destroy(code) {
    const room = this.get(code);
    if (!room) return false;
    room.close();
    this.rooms.delete(room.code);
    this.metrics.roomsClosed += 1;
    return true;
  }

  list() {
    return [...this.rooms.values()].map((room) => ({
      code: room.code,
      roomId: room.roomId,
      seed: room.seed,
      players: room.players.size,
      online: [...room.players.values()].filter((rec) => rec.connected).length,
      maxPlayers: room.maxPlayers,
      host: room.hostRecord()?.name ?? null,
      names: [...room.players.values()].map((rec) => rec.name),
      hasPassword: Boolean(room.password),
      paused: room.paused,
      wave: room.world.wave,
      tick: room.tick,
    }));
  }

  stats() {
    let online = 0;
    for (const room of this.rooms.values()) for (const rec of room.players.values()) if (rec.connected) online += 1;
    return { rooms: this.rooms.size, players: online };
  }

  start() {
    if (this.timer) return;
    let last = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      let delta = (now - last) / 1000;
      last = now;
      if (delta <= 0) delta = 1 / TICK_HZ;
      if (delta > 0.25) delta = 0.25;
      const steps = Math.max(1, Math.round(delta * TICK_HZ));
      const dt = delta / steps;
      const t0 = performance.now();
      for (const room of [...this.rooms.values()]) {
        for (let i = 0; i < steps; i += 1) room.step(dt, now);
        if (room.closed) {
          this.rooms.delete(room.code);
          this.metrics.roomsClosed += 1;
        }
      }
      const cost = performance.now() - t0;
      this.metrics.tickSamples.push(cost);
      if (this.metrics.tickSamples.length > 600) this.metrics.tickSamples.shift();
      this.metrics.lastTickAt = now;
    }, TICK_MS);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const room of this.rooms.values()) room.close();
    this.rooms.clear();
  }
}

/**
 * 把协议 v3 接到一个独立的 WebSocketServer 上（升级路径 /ws/v3）。
 * 每连接状态机：await-hello → playing → closed。
 */
export function attachV3(wss, manager) {
  wss.on('connection', (ws, req) => {
    ws.binaryType = 'nodebuffer';
    let room = null;
    let record = null;
    let closed = false;
    // 简单令牌桶：120 msg/s，突发 240
    let tokens = 240;
    let lastRefill = Date.now();

    const reject = (reason, message = '') => {
      manager.metrics.rejects += 1;
      logEvent('warn', room?.code ?? '-', 'v3_reject', { reason, message });
      try { ws.send(net.encodeReject(reason, message), { binary: true }); } catch { /* ignore */ }
      try { ws.close(4000, reason); } catch { /* ignore */ }
    };

    const onMessage = (raw) => {
      if (closed) return;
      const now = Date.now();
      tokens = Math.min(240, tokens + ((now - lastRefill) / 1000) * 120);
      lastRefill = now;
      tokens -= 1;
      if (tokens < 0) { reject('rate-limit', '发送过快'); closed = true; return; }
      let msg;
      try {
        const bytes = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        msg = net.decodeClient(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      } catch (error) {
        const reason = /payload too large/i.test(String(error?.message)) ? 'payload-too-large' : 'invalid-message';
        reject(reason, String(error?.message ?? error));
        closed = true;
        return;
      }
      const op = clientOp(msg);
      if (!record) {
        // 握手阶段
        if (op === 'hello') {
          if (!net.isSupportedProtocol(msg.protocol)) { reject('unsupported-protocol', `仅支持协议 v${net.PROTOCOL_VERSION}`); closed = true; return; }
          const code = String(msg.roomCode ?? '').trim().toUpperCase();
          room = manager.get(code);
          if (!room) { reject('room-not-found', '房间不存在'); closed = true; return; }
          const joined = room.addPlayer({ name: msg.nickname, password: msg.password ?? '', socket: ws, ip: req?.socket?.remoteAddress ?? '' });
          if (!joined.ok) { reject(joined.reason, joined.message); closed = true; return; }
          record = joined.record;
          manager.metrics.connects += 1;
          logEvent('info', room.code, 'v3_join', { id: record.id, name: record.name, host: record.host });
          sendWelcome();
          room.sendEvent(record, { kind: 'notice', text: `欢迎来到房间 ${room.code}`, tone: 'info' });
          return;
        }
        if (op === 'resume') {
          // resume 令牌全局唯一：在全部房间中查找
          let found = null;
          for (const candidate of manager.rooms.values()) {
            if (candidate.tokens.has(msg.token)) { found = candidate; break; }
          }
          if (!found) { reject('resume-expired', '重连令牌无效或已过期'); closed = true; return; }
          const resumed = found.resumePlayer({ token: msg.token, socket: ws });
          if (!resumed.ok) { reject(resumed.reason, resumed.message); closed = true; return; }
          room = found;
          record = resumed.record;
          manager.metrics.connects += 1;
          logEvent('info', room.code, 'v3_resume', { id: record.id, name: record.name });
          record.lastSeq = Math.max(record.lastSeq, Number(msg.ackSeq) | 0);
          sendWelcome();
          // 补发全量快照
          const full = room.buildSnapshot(record, true);
          room.sendRaw(record, net.encodeSnapshot(full));
          return;
        }
        reject('invalid-message', '首帧必须是 hello 或 resume');
        closed = true;
        return;
      }
      // 游戏中
      switch (op) {
        case 'input':
          room.handleInput(record, msg);
          break;
        case 'command':
          room.handleCommand(record, msg);
          break;
        case 'ping':
          try { ws.send(net.encodePong(msg.nonce, msg.clientTime, Date.now()), { binary: true }); } catch { /* ignore */ }
          break;
        case 'hello':
        case 'resume':
          reject('invalid-message', '重复握手');
          closed = true;
          break;
        default:
          reject('invalid-message', '非法消息');
          closed = true;
      }
    };

    const sendWelcome = () => {
      if (!room || !record) return;
      const welcome = {
        playerId: record.id,
        roomId: room.roomId,
        roomCode: room.code,
        tick: room.tick,
        tickHz: TICK_HZ,
        snapshotHz: SNAPSHOT_HZ,
        seed: room.seed,
        world: { width: sim.config.world.width, height: sim.config.world.height },
        room: { maxPlayers: room.maxPlayers, players: room.players.size, host: Boolean(record.host) },
        resumeToken: record.token,
      };
      room.sendRaw(record, net.encodeWelcome(welcome));
    };

    ws.on('message', onMessage);
    ws.on('close', () => {
      closed = true;
      if (room && record) {
        manager.metrics.disconnects += 1;
        logEvent('info', room.code, 'v3_leave', { id: record.id, name: record.name });
        room.detachPlayer(record, 'close');
      }
    });
    ws.on('error', () => {
      closed = true;
      if (room && record) room.detachPlayer(record, 'error');
    });
  });
}

function roomManagerCodeFromResume() {
  return null;
}