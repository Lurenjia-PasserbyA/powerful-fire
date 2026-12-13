/**
 * 协议 v3 二进制编解码。
 *
 * 设计取舍：
 * - 快照用实体级字段掩码做差分，未变化字段不占字节；客户端按 id 合并上一帧。
 * - 坐标 0.1px、角度 1/256 圈、生命/体力 0.1 量化，误差在可接受范围内且明显省带宽。
 * - 所有长度都做上界校验，畸形包直接抛错，由连接层断开并记日志。
 */
import {
  BUTTON,
  FIELD,
  FULL_MASK,
  MAX_PAYLOAD_BYTES,
  OPCODE,
  PROTOCOL_VERSION,
  QUANT,
  type ClientMessage,
  type CommandMessage,
  type EntityPatch,
  type EventMessage,
  type HelloMessage,
  type InputMessage,
  type PickupState,
  type PlayerState,
  type PropState,
  type RejectReason,
  type ServerMessage,
  type SnapshotMessage,
  type WelcomeMessage,
  type WorldState,
  type AreaState,
  type EnemyState,
  type ProjectileState,
} from './protocol';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class Writer {
  private buf = new Uint8Array(512);
  private view = new DataView(this.buf.buffer);
  private pos = 0;

  private ensure(extra: number): void {
    if (this.pos + extra <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + extra) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(value: number): void {
    this.ensure(1);
    this.view.setUint8(this.pos, value & 0xff);
    this.pos += 1;
  }

  u16(value: number): void {
    this.ensure(2);
    this.view.setUint16(this.pos, Math.max(0, Math.min(0xffff, Math.round(value))));
    this.pos += 2;
  }

  u32(value: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, Math.max(0, Math.min(0xffffffff, Math.round(value))));
    this.pos += 4;
  }

  i16(value: number): void {
    this.ensure(2);
    this.view.setInt16(this.pos, Math.max(-0x8000, Math.min(0x7fff, Math.round(value))));
    this.pos += 2;
  }

  i32(value: number): void {
    this.ensure(4);
    this.view.setInt32(this.pos, Math.max(-0x80000000, Math.min(0x7fffffff, Math.round(value))));
    this.pos += 4;
  }

  str(value: string): void {
    const bytes = encoder.encode(value);
    this.u8(Math.min(255, bytes.length));
    this.bytes(bytes.subarray(0, 255));
  }

  bytes(value: Uint8Array): void {
    this.ensure(value.length);
    this.buf.set(value, this.pos);
    this.pos += value.length;
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

class Reader {
  private view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private need(n: number): void {
    if (this.pos + n > this.buf.length) throw new Error('truncated packet');
  }

  u8(): number {
    this.need(1);
    const v = this.view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos);
    this.pos += 2;
    return v;
  }

  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos);
    this.pos += 4;
    return v;
  }

  i16(): number {
    this.need(2);
    const v = this.view.getInt16(this.pos);
    this.pos += 2;
    return v;
  }

  i32(): number {
    this.need(4);
    const v = this.view.getInt32(this.pos);
    this.pos += 4;
    return v;
  }

  str(): string {
    const len = this.u8();
    this.need(len);
    const v = decoder.decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return v;
  }

  get remaining(): number {
    return this.buf.length - this.pos;
  }
}

const qPos = (v: number): number => Math.round(v * QUANT.pos);
const dPos = (v: number): number => v / QUANT.pos;
const qAngle = (v: number): number => {
  const turns = v / (Math.PI * 2);
  return Math.round(((turns % 1) + 1) % 1 * QUANT.angle) & (QUANT.angle - 1);
};
const dAngle = (v: number): number => (v / QUANT.angle) * Math.PI * 2;

function writePlayer(w: Writer, p: EntityPatch<PlayerState>): void {
  const v = p.value;
  w.u16(p.id);
  w.u8(p.mask);
  const f = FIELD.player;
  if (p.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (p.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (p.mask & f.angle) w.u8(qAngle(v.angle ?? 0));
  if (p.mask & f.hp) w.u16((v.hp ?? 0) * QUANT.hp);
  if (p.mask & f.maxHp) w.u16((v.maxHp ?? 0) * QUANT.hp);
  if (p.mask & f.level) w.u8(v.level ?? 1);
  if (p.mask & f.stamina) w.u8(v.stamina ?? 0);
  if (p.mask & f.slot) w.u8(v.slot ?? 0);
  w.u8((v.remote ? 1 : 0) | (v.dead ? 2 : 0));
}

function readPlayer(r: Reader): EntityPatch<PlayerState> {
  const id = r.u16();
  const mask = r.u8();
  const value: Partial<PlayerState> = {};
  const f = FIELD.player;
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.angle) value.angle = dAngle(r.u8());
  if (mask & f.hp) value.hp = r.u16() / QUANT.hp;
  if (mask & f.maxHp) value.maxHp = r.u16() / QUANT.hp;
  if (mask & f.level) value.level = r.u8();
  if (mask & f.stamina) value.stamina = r.u8();
  if (mask & f.slot) value.slot = r.u8();
  const flags = r.u8();
  value.remote = (flags & 1) !== 0;
  value.dead = (flags & 2) !== 0;
  return { id, mask, value };
}

function writeEnemy(w: Writer, e: EntityPatch<EnemyState>): void {
  const v = e.value;
  w.u16(e.id);
  w.u8(e.mask);
  const f = FIELD.enemy;
  if (e.mask & f.type) w.str(v.type ?? '');
  if (e.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (e.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (e.mask & f.angle) w.u8(qAngle(v.angle ?? 0));
  if (e.mask & f.hp) w.u16((v.hp ?? 0) * QUANT.hp);
  if (e.mask & f.maxHp) w.u16((v.maxHp ?? 0) * QUANT.hp);
  if (e.mask & f.state) w.u8(Number(v.state ?? 0) === 0 ? 0 : 1);
}

function readEnemy(r: Reader): EntityPatch<EnemyState> {
  const id = r.u16();
  const mask = r.u8();
  const value: Partial<EnemyState> = {};
  const f = FIELD.enemy;
  if (mask & f.type) value.type = r.str();
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.angle) value.angle = dAngle(r.u8());
  if (mask & f.hp) value.hp = r.u16() / QUANT.hp;
  if (mask & f.maxHp) value.maxHp = r.u16() / QUANT.hp;
  if (mask & f.state) value.state = r.u8() ? 'active' : 'idle';
  return { id, mask, value };
}

function writeProjectile(w: Writer, p: EntityPatch<ProjectileState>): void {
  const v = p.value;
  w.u16(p.id);
  w.u8(p.mask);
  const f = FIELD.projectile;
  if (p.mask & f.kind) w.str(v.kind ?? '');
  if (p.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (p.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (p.mask & f.angle) w.u8(qAngle(v.angle ?? 0));
}

function readProjectile(r: Reader): EntityPatch<ProjectileState> {
  const id = r.u16();
  const mask = r.u8();
  const value: Partial<ProjectileState> = {};
  const f = FIELD.projectile;
  if (mask & f.kind) value.kind = r.str();
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.angle) value.angle = dAngle(r.u8());
  return { id, mask, value };
}

function writeArea(w: Writer, a: EntityPatch<AreaState>): void {
  const v = a.value;
  w.u16(a.id);
  w.u16(a.mask);
  const f = FIELD.area;
  if (a.mask & f.kind) w.str(v.kind ?? '');
  if (a.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (a.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (a.mask & f.angle) w.u8(qAngle(v.angle ?? 0));
  if (a.mask & f.radius) w.u16((v.radius ?? 0) * QUANT.pos);
  if (a.mask & f.length) w.u16((v.length ?? 0) * QUANT.pos);
  if (a.mask & f.width) w.u16((v.width ?? 0) * QUANT.pos);
  if (a.mask & f.life) w.u16((v.life ?? 0) * QUANT.hp);
  if (a.mask & f.maxLife) w.u16((v.maxLife ?? 0) * QUANT.hp);
}

function readArea(r: Reader): EntityPatch<AreaState> {
  const id = r.u16();
  const mask = r.u16();
  const value: Partial<AreaState> = {};
  const f = FIELD.area;
  if (mask & f.kind) value.kind = r.str();
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.angle) value.angle = dAngle(r.u8());
  if (mask & f.radius) value.radius = r.u16() / QUANT.pos;
  if (mask & f.length) value.length = r.u16() / QUANT.pos;
  if (mask & f.width) value.width = r.u16() / QUANT.pos;
  if (mask & f.life) value.life = r.u16() / QUANT.hp;
  if (mask & f.maxLife) value.maxLife = r.u16() / QUANT.hp;
  return { id, mask, value };
}

function writePickup(w: Writer, p: EntityPatch<PickupState>): void {
  const v = p.value;
  w.u16(p.id);
  w.u8(p.mask);
  const f = FIELD.pickup;
  if (p.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (p.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (p.mask & f.value) w.u16((v.value ?? 0) * QUANT.hp);
}

function readPickup(r: Reader): EntityPatch<PickupState> {
  const id = r.u16();
  const mask = r.u8();
  const value: Partial<PickupState> = {};
  const f = FIELD.pickup;
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.value) value.value = r.u16() / QUANT.hp;
  return { id, mask, value };
}

function writeProp(w: Writer, p: EntityPatch<PropState>): void {
  const v = p.value;
  w.u16(p.id);
  w.u8(p.mask);
  const f = FIELD.prop;
  if (p.mask & f.x) w.i32(qPos(v.x ?? 0));
  if (p.mask & f.y) w.i32(qPos(v.y ?? 0));
  if (p.mask & f.angle) w.u8(qAngle(v.angle ?? 0));
  if (p.mask & f.kind) w.str(v.kind ?? '');
  if (p.mask & f.on) w.u8(v.on ? 1 : 0);
}

function readProp(r: Reader): EntityPatch<PropState> {
  const id = r.u16();
  const mask = r.u8();
  const value: Partial<PropState> = {};
  const f = FIELD.prop;
  if (mask & f.x) value.x = dPos(r.i32());
  if (mask & f.y) value.y = dPos(r.i32());
  if (mask & f.angle) value.angle = dAngle(r.u8());
  if (mask & f.kind) value.kind = r.str();
  if (mask & f.on) value.on = r.u8() !== 0;
  return { id, mask, value };
}

function writeWorld(w: Writer, world: WorldState | null): void {
  const flags = world ? 1 : 0;
  const boss = world?.boss ?? null;
  w.u8(flags | (boss ? 2 : 0) | (world?.paused ? 4 : 0));
  if (!world) return;
  w.u16(world.wave);
  w.str(world.biome);
  if (boss) {
    w.str(boss.name);
    w.u16(boss.hp * QUANT.hp);
    w.u16(boss.maxHp * QUANT.hp);
    w.u8(boss.phase);
  }
}

function readWorld(r: Reader): WorldState | null {
  const flags = r.u8();
  if (!(flags & 1)) return null;
  const wave = r.u16();
  const biome = r.str();
  const boss = flags & 2
    ? { name: r.str(), hp: r.u16() / QUANT.hp, maxHp: r.u16() / QUANT.hp, phase: r.u8() }
    : null;
  return { wave, biome, paused: (flags & 4) !== 0, boss };
}

function writeRemoved(w: Writer, list: number[]): void {
  w.u8(Math.min(255, list.length));
  for (const id of list.slice(0, 255)) w.u16(id);
}

function readRemoved(r: Reader): number[] {
  const count = r.u8();
  const ids: number[] = [];
  for (let i = 0; i < count; i += 1) ids.push(r.u16());
  return ids;
}

function encodeHello(msg: HelloMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.hello);
  w.u16(msg.protocol);
  w.str(msg.clientVersion);
  w.str(msg.roomCode);
  w.str(msg.password ?? '');
  w.str(msg.nickname ?? '');
  w.str(msg.resumeToken ?? '');
  return w.finish();
}

function encodeInput(msg: InputMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.input);
  w.u32(msg.seq);
  w.u32(msg.tick);
  w.i16(msg.moveX * 1000);
  w.i16(msg.moveY * 1000);
  w.i32(qPos(msg.aimX));
  w.i32(qPos(msg.aimY));
  let buttons = 0;
  if (msg.fire) buttons |= BUTTON.fire;
  if (msg.dodge) buttons |= BUTTON.dodge;
  if (msg.ult) buttons |= BUTTON.ult;
  if (msg.sprint) buttons |= BUTTON.sprint;
  w.u8(buttons);
  w.u8(msg.slot);
  return w.finish();
}

function encodeCommand(msg: CommandMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.command);
  switch (msg.kind) {
    case 'buy':
      w.u8(1); w.u32(msg.seq); w.str(msg.skillId);
      break;
    case 'upgrade':
      w.u8(2); w.u32(msg.seq); w.str(msg.upgrade);
      break;
    case 'teleport':
      w.u8(3); w.u32(msg.seq); w.i32(qPos(msg.x)); w.i32(qPos(msg.y)); w.u8(msg.toBase ? 1 : 0);
      break;
    case 'equip':
      w.u8(4); w.u32(msg.seq); w.u8(msg.slot); w.str(msg.skillId ?? '');
      break;
    case 'interact':
      w.u8(5); w.u32(msg.seq); w.u16(msg.propId);
      break;
    case 'chat':
      w.u8(6); w.str(msg.text);
      break;
  }
  return w.finish();
}

export function encodeReady(): Uint8Array {
  return new Uint8Array([OPCODE.ready]);
}

function encodePing(nonce: number, clientTime: number): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.ping);
  w.u32(nonce);
  w.u32(clientTime);
  return w.finish();
}

function encodeResume(msg: { token: string; ackSeq: number }): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.resume);
  w.str(msg.token);
  w.u32(msg.ackSeq);
  return w.finish();
}

export function encodeClient(msg: ClientMessage): Uint8Array {
  switch (true) {
    case 'protocol' in msg:
      return encodeHello(msg as HelloMessage);
    case 'seq' in msg && 'moveX' in msg:
      return encodeInput(msg as InputMessage);
    case 'kind' in msg && !('nonce' in msg):
      return encodeCommand(msg as CommandMessage);
    case 'token' in msg:
      return encodeResume(msg as { token: string; ackSeq: number });
    default:
      break;
  }
  const ping = msg as { nonce?: number; clientTime?: number };
  return encodePing(ping.nonce ?? 0, ping.clientTime ?? 0);
}

export function encodeWelcome(msg: WelcomeMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.welcome);
  w.u16(msg.playerId);
  w.str(msg.roomId);
  w.str(msg.roomCode);
  w.u32(msg.tick);
  w.u8(msg.tickHz);
  w.u8(msg.snapshotHz);
  w.u32(msg.seed);
  w.u32(msg.world.width);
  w.u32(msg.world.height);
  w.u8(msg.room.maxPlayers);
  w.u8(msg.room.players);
  w.u8(msg.room.host ? 1 : 0);
  w.str(msg.resumeToken);
  return w.finish();
}

export function encodeSnapshot(msg: SnapshotMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.snapshot);
  w.u32(msg.tick);
  w.u32(msg.ackSeq);
  w.u8(msg.full ? 1 : 0);
  for (const list of [msg.players, msg.enemies, msg.projectiles, msg.areas, msg.pickups, msg.props]) {
    w.u16(list.length);
  }
  for (const p of msg.players) writePlayer(w, p);
  for (const e of msg.enemies) writeEnemy(w, e);
  for (const p of msg.projectiles) writeProjectile(w, p);
  for (const a of msg.areas) writeArea(w, a);
  for (const p of msg.pickups) writePickup(w, p);
  for (const p of msg.props) writeProp(w, p);
  writeWorld(w, msg.world);
  writeRemoved(w, msg.removed.players);
  writeRemoved(w, msg.removed.enemies);
  writeRemoved(w, msg.removed.projectiles);
  writeRemoved(w, msg.removed.areas);
  writeRemoved(w, msg.removed.pickups);
  writeRemoved(w, msg.removed.props);
  return w.finish();
}

export function encodeEvent(msg: EventMessage): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.event);
  w.str(msg.kind);
  w.str(JSON.stringify(msg));
  return w.finish();
}

export function encodePong(nonce: number, clientTime: number, serverTime: number): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.pong);
  w.u32(nonce);
  w.u32(clientTime);
  w.u32(serverTime);
  return w.finish();
}

export function encodeReject(reason: RejectReason, message = ''): Uint8Array {
  const w = new Writer();
  w.u8(OPCODE.reject);
  w.str(reason);
  w.str(message);
  return w.finish();
}

export function encodeServer(msg: ServerMessage): Uint8Array {
  if ('playerId' in msg) return encodeWelcome(msg as WelcomeMessage);
  if ('tick' in msg && 'players' in msg) return encodeSnapshot(msg as SnapshotMessage);
  if ('kind' in msg) return encodeEvent(msg as EventMessage);
  if ('reason' in msg) return encodeReject(msg.reason, msg.message);
  const pong = msg as { nonce: number; clientTime: number; serverTime: number };
  return encodePong(pong.nonce, pong.clientTime, pong.serverTime);
}

export function decodeClient(buf: Uint8Array): ClientMessage {
  if (buf.length > MAX_PAYLOAD_BYTES) throw new Error('payload too large');
  const r = new Reader(buf);
  const op = r.u8();
  switch (op) {
    case OPCODE.hello: {
      const protocol = r.u16();
      const clientVersion = r.str();
      const roomCode = r.str();
      const password = r.str();
      const nickname = r.str();
      const resumeToken = r.str();
      return {
        protocol,
        clientVersion,
        roomCode,
        ...(password ? { password } : {}),
        ...(nickname ? { nickname } : {}),
        ...(resumeToken ? { resumeToken } : {}),
      };
    }
    case OPCODE.input: {
      const seq = r.u32();
      const tick = r.u32();
      const moveX = r.i16() / 1000;
      const moveY = r.i16() / 1000;
      const aimX = dPos(r.i32());
      const aimY = dPos(r.i32());
      const buttons = r.u8();
      const slot = r.u8();
      return {
        seq, tick, moveX, moveY, aimX, aimY,
        fire: (buttons & BUTTON.fire) !== 0,
        dodge: (buttons & BUTTON.dodge) !== 0,
        ult: (buttons & BUTTON.ult) !== 0,
        sprint: (buttons & BUTTON.sprint) !== 0,
        slot,
      };
    }
    case OPCODE.command: {
      const kind = r.u8();
      switch (kind) {
        case 1: return { kind: 'buy', seq: r.u32(), skillId: r.str() };
        case 2: return { kind: 'upgrade', seq: r.u32(), upgrade: r.str() };
        case 3: return { kind: 'teleport', seq: r.u32(), x: dPos(r.i32()), y: dPos(r.i32()), toBase: r.u8() !== 0 };
        case 4: {
          const seq = r.u32();
          const slot = r.u8();
          const skillId = r.str();
          return { kind: 'equip', seq, slot, skillId: skillId || null };
        }
        case 5: return { kind: 'interact', seq: r.u32(), propId: r.u16() };
        case 6: return { kind: 'chat', text: r.str() };
        default: throw new Error('unknown command kind');
      }
    }
    case OPCODE.ping:
      return { nonce: r.u32(), clientTime: r.u32() };
    case OPCODE.resume:
      return { token: r.str(), ackSeq: r.u32() };
    default:
      throw new Error(`unknown client opcode ${op}`);
  }
}

export function decodeServer(buf: Uint8Array): ServerMessage {
  if (buf.length > MAX_PAYLOAD_BYTES) throw new Error('payload too large');
  const r = new Reader(buf);
  const op = r.u8();
  switch (op) {
    case OPCODE.welcome: {
      const playerId = r.u16();
      const roomId = r.str();
      const roomCode = r.str();
      const tick = r.u32();
      const tickHz = r.u8();
      const snapshotHz = r.u8();
      const seed = r.u32();
      const width = r.u32();
      const height = r.u32();
      const maxPlayers = r.u8();
      const players = r.u8();
      const host = r.u8() !== 0;
      const resumeToken = r.str();
      return {
        playerId, roomId, roomCode, tick, tickHz, snapshotHz, seed,
        world: { width, height }, room: { maxPlayers, players, host }, resumeToken,
      };
    }
    case OPCODE.snapshot: {
      const tick = r.u32();
      const ackSeq = r.u32();
      const full = r.u8() !== 0;
      const counts = [r.u16(), r.u16(), r.u16(), r.u16(), r.u16(), r.u16()] as const;
      const players: Array<EntityPatch<PlayerState>> = [];
      const enemies: Array<EntityPatch<EnemyState>> = [];
      const projectiles: Array<EntityPatch<ProjectileState>> = [];
      const areas: Array<EntityPatch<AreaState>> = [];
      const pickups: Array<EntityPatch<PickupState>> = [];
      const props: Array<EntityPatch<PropState>> = [];
      for (let i = 0; i < counts[0]; i += 1) players.push(readPlayer(r));
      for (let i = 0; i < counts[1]; i += 1) enemies.push(readEnemy(r));
      for (let i = 0; i < counts[2]; i += 1) projectiles.push(readProjectile(r));
      for (let i = 0; i < counts[3]; i += 1) areas.push(readArea(r));
      for (let i = 0; i < counts[4]; i += 1) pickups.push(readPickup(r));
      for (let i = 0; i < counts[5]; i += 1) props.push(readProp(r));
      const world = readWorld(r);
      return {
        tick, ackSeq, full,
        players, enemies, projectiles, areas, pickups, props, world,
        removed: {
          players: readRemoved(r),
          enemies: readRemoved(r),
          projectiles: readRemoved(r),
          areas: readRemoved(r),
          pickups: readRemoved(r),
          props: readRemoved(r),
        },
      };
    }
    case OPCODE.event: {
      r.str();
      return JSON.parse(r.str()) as EventMessage;
    }
    case OPCODE.pong:
      return { nonce: r.u32(), clientTime: r.u32(), serverTime: r.u32() };
    case OPCODE.reject:
      return { reason: r.str() as RejectReason, ...(r.remaining > 0 ? { message: r.str() } : {}) };
    default:
      throw new Error(`unknown server opcode ${op}`);
  }
}

/** 客户端与服务端做版本校验的快捷方法。 */
export function isSupportedProtocol(version: number): boolean {
  return version === PROTOCOL_VERSION;
}

export { FIELD, FULL_MASK };
