/**
 * 协议 v3 客户端运行时（M4）：连接权威服务端，发输入、收快照、投影到本地世界用于渲染。
 *
 * - 不运行本地模拟（tickWorld），所有玩法状态来自服务端快照；
 * - 快照实体按 netId 映射到本地 ECS/对象池，复用现有渲染器（敌人/投射物/区域/光球/机关/远程玩家）；
 * - 玩法操作（购买/升级/传送/装配/交互/聊天）以 command 帧发出，由服务端裁决；
 * - 断线后 60s 内自动 resume，重连成功服务端补发全量快照。
 */
import type { RenderLayers } from '../render/layers';
import type { GameWorld } from '../shared/sim/world';
import type { EntityId } from '../shared/types';
import type { EnemyState } from '../shared/sim/components';
import { NetClientV3 } from '../net/v3/client';
import { WebSocketTransport } from '../net/v3/transport';
import type { EventMessage, WorldSnapshot } from '../net/v3';
import { spawnEnemy, spawnRemotePlayer } from '../shared/sim/spawn';
import { createGround } from '../render/ground';
import { createRng } from '../shared/core/rng';
import { config } from '../shared/data/config';
import type { UpgradeKind } from '../shared/sim/upgrades';
import type { NetRuntime } from './net-setup';

/** 把服务端快照投影到本地世界：渲染器只读世界，不反向写。 */
class SnapshotProjector {
  private myNetId = 0;
  private readonly remote = new Map<number, EntityId>();
  private readonly enemies = new Map<number, EntityId>();
  private readonly projectiles = new Map<number, ReturnType<GameWorld['pools']['projectile']['acquire']>>();
  private readonly areas = new Map<number, ReturnType<GameWorld['pools']['area']['acquire']>>();
  private readonly orbs = new Map<number, ReturnType<GameWorld['pools']['orb']['acquire']>>();

  constructor(
    private readonly world: GameWorld,
    private readonly localId: EntityId,
  ) {}

  setMyNetId(id: number): void {
    this.myNetId = id;
    // 本地玩家已存在，不需要 remote 映射
    for (const netId of [...this.remote.keys()]) {
      if (netId === id) this.removeRemote(netId);
    }
  }

  private removeRemote(netId: number): void {
    const eid = this.remote.get(netId);
    if (eid === undefined) return;
    this.remote.delete(netId);
    this.world.ecs.destroy(eid);
    this.world.remoteInputs.delete(eid);
    const index = this.world.playerIds.indexOf(eid);
    if (index >= 0) this.world.playerIds.splice(index, 1);
  }

  project(snap: WorldSnapshot): void {
    const world = this.world;

    // 1) 本地玩家
    const me = snap.players.get(this.myNetId);
    if (me) {
      const t = world.transforms.get(this.localId);
      if (t) {
        t.prevX = me.x;
        t.prevY = me.y;
        t.x = me.x;
        t.y = me.y;
        t.prevAngle = me.angle;
        t.angle = me.angle;
      }
      const p = world.players.get(this.localId);
      if (p) {
        p.hp = me.hp;
        p.maxHp = me.maxHp;
        p.level = me.level;
        p.stamina = me.stamina;
        p.staminaMax = Math.max(p.staminaMax, Math.ceil(me.stamina));
        const slot = Math.max(0, Math.min(2, me.slot)) as 0 | 1 | 2;
        p.activeSlot = slot;
      }
      const aim = world.aims.get(this.localId);
      if (aim) {
        aim.x = world.input.aimWorld.x;
        aim.y = world.input.aimWorld.y;
      }
    }

    // 2) 远程玩家
    const seenRemote = new Set<number>();
    for (const [netId, rp] of snap.players) {
      if (netId === this.myNetId) continue;
      seenRemote.add(netId);
      let eid = this.remote.get(netId);
      if (eid === undefined) {
        eid = spawnRemotePlayer(world, { x: rp.x, y: rp.y });
        this.remote.set(netId, eid);
      }
      const t = world.transforms.get(eid);
      if (t) {
        t.prevX = rp.x;
        t.prevY = rp.y;
        t.x = rp.x;
        t.y = rp.y;
        t.prevAngle = rp.angle;
        t.angle = rp.angle;
      }
      const p = world.players.get(eid);
      if (p) {
        p.hp = rp.hp;
        p.maxHp = rp.maxHp;
        p.level = rp.level;
        p.stamina = rp.stamina;
        p.activeSlot = Math.max(0, Math.min(2, rp.slot)) as 0 | 1 | 2;
      }
    }
    for (const netId of [...this.remote.keys()]) if (!seenRemote.has(netId)) this.removeRemote(netId);

    // 3) 敌人
    const seenEnemy = new Set<number>();
    for (const [netId, en] of snap.enemies) {
      seenEnemy.add(netId);
      let eid = this.enemies.get(netId);
      if (eid === undefined) {
        try {
          eid = spawnEnemy(world, en.type, en.x, en.y);
        } catch {
          continue;
        }
        this.enemies.set(netId, eid);
      }
      const t = world.transforms.get(eid);
      if (t) {
        t.prevX = en.x;
        t.prevY = en.y;
        t.x = en.x;
        t.y = en.y;
        t.prevAngle = en.angle;
        t.angle = en.angle;
      }
      const health = world.healths.get(eid);
      if (health) {
        health.hp = en.hp;
        health.maxHp = en.maxHp;
      }
      const enemy = world.enemies.get(eid);
      if (enemy) enemy.state = (en.state || 'idle') as EnemyState;
    }
    for (const [netId, eid] of [...this.enemies]) {
      if (seenEnemy.has(netId)) continue;
      this.enemies.delete(netId);
      world.ecs.destroy(eid);
    }

    // 4) 投射物 / 区域 / 光球：对象池逐帧对齐
    const seenProjectile = new Set<number>();
    for (const [netId, p] of snap.projectiles) {
      seenProjectile.add(netId);
      let item = this.projectiles.get(netId);
      if (item === undefined || item === null) {
        item = world.pools.projectile.acquire();
        if (!item) continue;
        this.projectiles.set(netId, item);
      }
      item.kind = p.kind as typeof item.kind;
      item.x = p.x;
      item.y = p.y;
      item.prevX = p.x;
      item.prevY = p.y;
      item.angle = p.angle;
    }
    for (const [netId, item] of [...this.projectiles]) {
      if (seenProjectile.has(netId)) continue;
      this.projectiles.delete(netId);
      if (item) world.pools.projectile.release(item);
    }

    const seenArea = new Set<number>();
    for (const [netId, a] of snap.areas) {
      seenArea.add(netId);
      let item = this.areas.get(netId);
      if (item === undefined || item === null) {
        item = world.pools.area.acquire();
        if (!item) continue;
        this.areas.set(netId, item);
      }
      item.kind = a.kind as typeof item.kind;
      item.x = a.x;
      item.y = a.y;
      item.angle = a.angle;
      item.radius = a.radius;
      item.length = a.length;
      item.width = a.width;
      item.life = a.life;
      item.maxLife = Math.max(0.001, a.maxLife);
    }
    for (const [netId, item] of [...this.areas]) {
      if (seenArea.has(netId)) continue;
      this.areas.delete(netId);
      if (item) world.pools.area.release(item);
    }

    const seenOrb = new Set<number>();
    for (const [netId, o] of snap.pickups) {
      seenOrb.add(netId);
      let item = this.orbs.get(netId);
      if (item === undefined || item === null) {
        item = world.pools.orb.acquire();
        if (!item) continue;
        this.orbs.set(netId, item);
      }
      item.x = o.x;
      item.y = o.y;
      item.prevX = o.x;
      item.prevY = o.y;
      item.value = o.value;
      item.life = 10;
    }
    for (const [netId, item] of [...this.orbs]) {
      if (seenOrb.has(netId)) continue;
      this.orbs.delete(netId);
      if (item) world.pools.orb.release(item);
    }

    // 5) 机关：两端由同一份 createProps() 确定性生成，按顺序对齐
    const serverProps = [...snap.props.values()].sort((a, b) => a.id - b.id);
    const localProps = world.props;
    const count = Math.min(serverProps.length, localProps.length);
    for (let i = 0; i < count; i += 1) {
      const sp = serverProps[i];
      const lp = localProps[i];
      if (!sp || !lp) continue;
      // 形状不一致（理论上不会发生）时按 kind 寻找匹配项，避免把闸刀状态写到铁箱上
      const target = lp.kind === sp.kind ? lp : localProps.find((item) => item.kind === sp.kind) ?? lp;
      target.x = sp.x;
      target.y = sp.y;
      target.on = Boolean(sp.on);
      if (target.kind === 'electrode' || target.kind === 'magnet') target.powered = Boolean(sp.on);
    }

    // 6) 世界状态
    if (snap.world) {
      world.wave = snap.world.wave;
      world.biomeId = snap.world.biome as GameWorld['biomeId'];
      world.biomeName = snap.world.biome;
    }
  }

  /** 关卡切换/销毁时清空投影实体。 */
  reset(): void {
    for (const netId of [...this.remote.keys()]) this.removeRemote(netId);
    for (const eid of this.enemies.values()) this.world.ecs.destroy(eid);
    this.enemies.clear();
    for (const item of this.projectiles.values()) if (item) this.world.pools.projectile.release(item);
    this.projectiles.clear();
    for (const item of this.areas.values()) if (item) this.world.pools.area.release(item);
    this.areas.clear();
    for (const item of this.orbs.values()) if (item) this.world.pools.orb.release(item);
    this.orbs.clear();
  }
}

/** 轻量聊天栏：Enter 聚焦输入，再按 Enter 发送，Esc 取消。 */
function createChat(hudRoot: HTMLElement): {
  append: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  input: HTMLInputElement;
} {
  const root = document.createElement('div');
  root.className = 'hud-chat';
  Object.assign(root.style, {
    position: 'absolute',
    left: '12px',
    bottom: '104px',
    width: 'min(380px, 62vw)',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    pointerEvents: 'none',
    zIndex: '30',
  });
  const log = document.createElement('div');
  Object.assign(log.style, {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    maxHeight: '112px',
    overflow: 'hidden',
    fontSize: '12px',
    lineHeight: '1.5',
    color: '#d7f6ff',
    textShadow: '0 1px 2px rgba(0,0,0,0.85)',
    pointerEvents: 'none',
  });
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 200;
  input.placeholder = 'Enter 聊天 · /seed /pause /kick /tp（房主）';
  Object.assign(input.style, {
    display: 'none',
    pointerEvents: 'auto',
    padding: '6px 10px',
    borderRadius: '8px',
    border: '1px solid rgba(94, 242, 255, 0.5)',
    background: 'rgba(8, 14, 24, 0.86)',
    color: '#f2f9ff',
    fontSize: '13px',
    outline: 'none',
  });
  root.append(log, input);
  hudRoot.appendChild(root);
  const lines: Array<{ text: string; tone: 'info' | 'warn' | 'error' }> = [];
  const render = (): void => {
    log.textContent = '';
    for (const line of lines) {
      const div = document.createElement('div');
      div.textContent = line.text;
      div.style.color = line.tone === 'error' ? '#ff8b9a' : line.tone === 'warn' ? '#ffd28a' : '#d7f6ff';
      log.appendChild(div);
    }
  };
  return {
    input,
    append(text, tone = 'info') {
      lines.push({ text, tone });
      while (lines.length > 6) lines.shift();
      render();
    },
  };
}

/** 协议 v3 的客户端入口（URL 带 `proto=3` 时由 setupNet 分派过来）。 */
export async function setupNetV3(world: GameWorld, layers: RenderLayers, hudRoot: HTMLElement): Promise<NetRuntime | null> {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('net') ?? '';
  if (mode !== 'join' && mode !== 'client' && mode !== 'server' && mode !== 'host') return null;
  const isHosting = mode === 'host' || mode === 'server';
  const room = (params.get('room') ?? 'PF').toUpperCase().slice(0, 8);
  const name = (params.get('name') ?? 'Player').slice(0, 16);
  const password = params.get('password') ?? '';
  const rawAddr = (params.get('addr') ?? '').trim();
  if (!rawAddr) {
    window.alert('请先填写服务器地址（如 http://127.0.0.1:8787 或 https://fire.example.com）。');
    return null;
  }
  let httpBase = rawAddr;
  if (!/^https?:\/\//i.test(httpBase)) httpBase = `http://${httpBase}`;
  httpBase = httpBase.replace(/\/$/, '');
  const wsBase = httpBase.replace(/^http/i, 'ws');

  // 房间码可以省略：自动在服务器上建一个公开房再进（方便快速开黑）
  let roomCode = room;
  if (isHosting) {
    // 开服模式：在外部服务器上新建同名世界；若已存在则直接加入
    try {
      const response = await fetch(`${httpBase}/api/v3/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: roomCode,
          seed: Number(params.get('seed')) || undefined,
          maxPlayers: Number(params.get('max')) || undefined,
          password: password || undefined,
        }),
      });
      const info = (await response.json()) as { code?: string; error?: string };
      if (response.ok && info.code) roomCode = info.code;
      else if (info.error !== 'room_exists') throw new Error(info.error ?? '建房失败');
    } catch (error) {
      window.alert(`建房失败：${(error as Error).message}`);
      return null;
    }
  } else if (params.get('create') === '1' || !params.get('room')) {
    try {
      const response = await fetch(`${httpBase}/api/v3/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          maxPlayers: Number(params.get('max')) || undefined,
          password: password || undefined,
        }),
      });
      const info = (await response.json()) as { code?: string; error?: string };
      if (!response.ok || !info.code) throw new Error(info.error ?? '建房失败');
      roomCode = info.code;
    } catch (error) {
      window.alert(`建房失败：${(error as Error).message}`);
      return null;
    }
  }
  // 如果带了房间码但房间不存在，且明确要建房：尝试创建同名房
  if (params.get('create') === '1' && params.get('room')) {
    try {
      await fetch(`${httpBase}/api/v3/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: roomCode,
          maxPlayers: Number(params.get('max')) || undefined,
          password: password || undefined,
        }),
      });
    } catch { /* 房间可能已存在，hello 会给出明确拒绝原因 */ }
  }

  const chip = document.createElement('div');
  chip.id = 'hud-net';
  chip.className = 'hud-net';
  hudRoot.appendChild(chip);
  const chat = createChat(hudRoot);
  let status = '连接中…';
  let latency: number | null = null;
  const paintChip = (): void => {
    chip.textContent = `服务器 v3 · ${roomCode} · ${status}${latency !== null ? ` · ${latency}ms` : ''}`;
  };
  paintChip();

  const localId = world.playerId;
  if (localId === null) return null;
  const projector = new SnapshotProjector(world, localId);

  const rebuildGround = (seed: number): void => {
    if (!Number.isFinite(seed) || seed <= 0) return;
    for (const child of layers.ground.removeChildren()) child.destroy({ children: true });
    layers.ground.addChild(createGround({ config, rng: createRng(seed), spawn: { x: config.spawn.x, y: config.spawn.y } }));
  };

  let disposed = false;
  let client: NetClientV3 | null = null;
  let reconnectAttempt = 0;
  let reconnectTimer = 0;
  let cmdSeq = 0;

  const connectFresh = (): void => {
    const transport = new WebSocketTransport(`${wsBase}/ws/v3`);
    const c = new NetClientV3(transport, 'v3');
    client = c;
    c.on('state', (state) => {
      if (state === 'playing') { status = '已连接'; reconnectAttempt = 0; }
      else if (state === 'connecting' || state === 'auth') status = '连接中…';
      else if (state === 'reconnecting') status = '重连中…';
      else if (state === 'closed') status = '已断开';
      paintChip();
    });
    c.on('welcome', (welcome) => {
      projector.setMyNetId(welcome.playerId);
      rebuildGround(welcome.seed);
      chat.append(`已进入房间 ${welcome.roomCode}${welcome.room.host ? '（你是房主）' : ''}`);
    });
    c.on('rtt', (ms) => { latency = Math.round(ms); paintChip(); });
    c.on('reject', (reject) => {
      const text = `连接被拒绝：${reject.reason}${reject.message ? `（${reject.message}）` : ''}`;
      status = '被拒绝';
      paintChip();
      chat.append(text, 'error');
      world.bus.emit('ui:notice', { text, kind: 'warn' });
      if (reject.reason === 'resume-expired' || reject.reason === 'room-not-found' || reject.reason === 'bad-password') {
        disposed = true;
      }
    });
    c.on('event', (event: EventMessage) => handleEvent(event, c));
    c.on('close', () => {
      if (disposed) return;
      if (!c.welcome) {
        // 首次握手都没成功：短重试几次
        reconnectAttempt += 1;
        if (reconnectAttempt > 4) { status = '连接失败'; paintChip(); chat.append('无法连接服务器', 'error'); return; }
        status = `重连 ${reconnectAttempt}/4`;
        paintChip();
        window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(() => { if (!disposed) connectFresh(); }, 800 * reconnectAttempt);
        return;
      }
      // 曾在游戏内：用 resume 令牌重连
      window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => void tryResume(c), 600);
    });
    void c.connect({ clientVersion: '3', roomCode, nickname: name, password: password || undefined }).catch(() => {
      if (disposed) return;
      reconnectAttempt += 1;
      if (reconnectAttempt > 4) { status = '连接失败'; paintChip(); chat.append('无法连接服务器', 'error'); return; }
      status = `重连 ${reconnectAttempt}/4`;
      paintChip();
      reconnectTimer = window.setTimeout(() => { if (!disposed) connectFresh(); }, 800 * reconnectAttempt);
    });
  };

  const tryResume = async (c: NetClientV3): Promise<void> => {
    if (disposed || client !== c) return;
    const ok = await c.resume();
    if (!ok) {
      status = '重连失败';
      paintChip();
      chat.append('重连失败，请返回大厅重新进入', 'error');
    }
  };

  const handleEvent = (event: EventMessage, c: NetClientV3): void => {
    switch (event.kind) {
      case 'chat':
        chat.append(`${event.from}：${event.text}`);
        break;
      case 'notice':
        chat.append(event.text, event.tone === 'error' ? 'error' : event.tone);
        world.bus.emit('ui:notice', { text: event.text, kind: event.tone === 'info' ? 'info' : 'warn' });
        break;
      case 'system':
        chat.append(event.text);
        break;
      case 'levelup':
        if (c.welcome && event.playerId === c.welcome.playerId) world.bus.emit('player:levelup', { level: event.level });
        break;
      case 'purchase':
        if (event.ok) {
          world.progress.unlocked.add(event.skillId);
          world.bus.emit('shop:purchase', { skillId: event.skillId, price: 0 });
        }
        break;
      case 'prop':
        break;
      case 'kill':
        break;
    }
  };

  // Enter 打开聊天输入框
  window.addEventListener('keydown', (event) => {
    if (disposed) return;
    const target = event.target as HTMLElement | null;
    const typing = target === chat.input;
    if (event.key === 'Enter' && !typing) {
      event.preventDefault();
      chat.input.style.display = 'block';
      chat.input.value = '';
      chat.input.focus();
      return;
    }
    if (!typing) return;
    if (event.key === 'Escape') {
      chat.input.blur();
      chat.input.style.display = 'none';
      event.stopPropagation();
      return;
    }
    if (event.key === 'Enter') {
      const text = chat.input.value.trim();
      chat.input.value = '';
      chat.input.blur();
      chat.input.style.display = 'none';
      if (text) client?.command({ kind: 'chat', text });
      event.stopPropagation();
    }
  });

  window.addEventListener('beforeunload', () => {
    disposed = true;
    window.clearTimeout(reconnectTimer);
    client?.close();
  });

  connectFresh();

  const nextSeq = (): number => (cmdSeq += 1);

  return {
    active: true,
    isClient: true,
    room: roomCode,
    serverUrl: httpBase,
    get status() { return status; },
    get latency() { return latency; },
    requestBuy(skillId: string) {
      client?.command({ kind: 'buy', seq: nextSeq(), skillId });
      return true;
    },
    requestUpgrade(kind: UpgradeKind) {
      client?.command({ kind: 'upgrade', seq: nextSeq(), upgrade: kind });
      return true;
    },
    requestTeleport(target, base) {
      client?.command({ kind: 'teleport', seq: nextSeq(), x: target.x, y: target.y, toBase: base });
      return true;
    },
    requestLoadout(slots: Array<string | null>, _ultimate: string | null) {
      slots.forEach((skillId, slot) => client?.command({ kind: 'equip', seq: nextSeq(), slot, skillId }));
      return true;
    },
    hudState() {
      const snap = client?.latest;
      if (!snap?.world) return null;
      const boss = snap.world.boss;
      return {
        wave: snap.world.wave,
        biomeName: snap.world.biome,
        boss: boss ? { name: boss.name, ratio: boss.maxHp > 0 ? boss.hp / boss.maxHp : 0 } : null,
      };
    },
    update(dt: number) {
      world.elapsed += dt;
      const c = client;
      if (!c) return;
      const now = performance.now();
      const player = world.players.get(localId);
      if (player) {
        if (world.input.wheel !== 0) {
          const direction = world.input.wheel > 0 ? 1 : -1;
          player.activeSlot = ((player.activeSlot + direction + 3) % 3) as 0 | 1 | 2;
          world.input.wheel = 0;
        }
        if (world.input.slotRequest !== null) {
          const request = world.input.slotRequest;
          world.input.slotRequest = null;
          if (request >= 0 && request <= 2) player.activeSlot = request as 0 | 1 | 2;
        }
      }
      c.setInput({
        moveX: world.input.move.x,
        moveY: world.input.move.y,
        aimX: world.input.aimWorld.x,
        aimY: world.input.aimWorld.y,
        fire: world.input.fireHeld,
        dodge: world.input.dodgePressed,
        ult: world.input.ultPressed,
        sprint: world.input.sprint,
        slot: player?.activeSlot ?? 0,
      });
      world.input.dodgePressed = false;
      world.input.ultPressed = false;
      c.update(now);
      const snap = c.sample(now);
      if (snap) projector.project(snap);
    },
    sync() {
      /* 渲染器直接读取投影后的世界，无需额外同步 */
    },
  };
}