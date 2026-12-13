/**
 * 协议 v3：权威服务端（30Hz tick / 15Hz 快照）与客户端之间的消息定义。
 *
 * 与 v2 的区别：
 * - 握手带协议版本与房间码，服务端先校验再分配玩家 id；
 * - 快照是二进制增量（实体级字段掩码），不再整包 JSON；
 * - 输入走固定 tick 的 seq，服务端 ackSeq 回传用于丢弃已确认输入；
 * - 聊天与系统提示统一走 event 通道。
 */

export const PROTOCOL_VERSION = 3;
export const MAX_PAYLOAD_BYTES = 16 * 1024;

export const OPCODE = {
  hello: 1,
  welcome: 2,
  ready: 3,
  input: 4,
  snapshot: 5,
  event: 6,
  command: 7,
  resume: 8,
  ping: 9,
  pong: 10,
  reject: 11,
} as const;

export type Opcode = (typeof OPCODE)[keyof typeof OPCODE];

export type RejectReason =
  | 'unsupported-protocol'
  | 'room-not-found'
  | 'room-full'
  | 'bad-password'
  | 'rate-limit'
  | 'payload-too-large'
  | 'invalid-message'
  | 'resume-expired';

export interface HelloMessage {
  protocol: number;
  clientVersion: string;
  roomCode: string;
  password?: string;
  nickname?: string;
  resumeToken?: string;
}

export interface WelcomeMessage {
  playerId: number;
  roomId: string;
  roomCode: string;
  tick: number;
  tickHz: number;
  snapshotHz: number;
  seed: number;
  world: { width: number; height: number };
  room: { maxPlayers: number; players: number; host: boolean };
  resumeToken: string;
}

export interface InputMessage {
  seq: number;
  tick: number;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  fire: boolean;
  dodge: boolean;
  ult: boolean;
  sprint: boolean;
  slot: number;
}

export interface PlayerState {
  id: number;
  x: number;
  y: number;
  angle: number;
  hp: number;
  maxHp: number;
  level: number;
  stamina: number;
  slot: number;
  remote: boolean;
  dead: boolean;
}

export interface EnemyState {
  id: number;
  type: string;
  x: number;
  y: number;
  angle: number;
  hp: number;
  maxHp: number;
  state: string;
}

export interface ProjectileState {
  id: number;
  kind: string;
  x: number;
  y: number;
  angle: number;
}

export interface AreaState {
  id: number;
  kind: string;
  x: number;
  y: number;
  angle: number;
  radius: number;
  length: number;
  width: number;
  life: number;
  maxLife: number;
}

export interface PickupState {
  id: number;
  x: number;
  y: number;
  value: number;
}

/** 机关状态：闸刀/箱子这类可交互物，v2 快照里缺失的那部分。 */
export interface PropState {
  id: number;
  x: number;
  y: number;
  angle: number;
  kind: string;
  on: boolean;
}

export interface WorldState {
  wave: number;
  biome: string;
  paused: boolean;
  boss: { name: string; hp: number; maxHp: number; phase: number } | null;
}

/** 快照里的稀疏实体：mask 标记本次带了哪些字段，其余字段沿用地上一帧。 */
export interface EntityPatch<T> {
  id: number;
  mask: number;
  value: Partial<T>;
}

export interface SnapshotMessage {
  tick: number;
  ackSeq: number;
  full: boolean;
  players: Array<EntityPatch<PlayerState>>;
  enemies: Array<EntityPatch<EnemyState>>;
  projectiles: Array<EntityPatch<ProjectileState>>;
  areas: Array<EntityPatch<AreaState>>;
  pickups: Array<EntityPatch<PickupState>>;
  props: Array<EntityPatch<PropState>>;
  world: WorldState | null;
  /** 本帧被销毁的实体 id（按类型分段）。 */
  removed: { players: number[]; enemies: number[]; projectiles: number[]; areas: number[]; pickups: number[]; props: number[] };
}

export type EventMessage =
  | { kind: 'chat'; from: string; text: string }
  | { kind: 'notice'; text: string; tone: 'info' | 'warn' | 'error' }
  | { kind: 'kill'; playerId: number; enemyType: string }
  | { kind: 'levelup'; playerId: number; level: number }
  | { kind: 'purchase'; playerId: number; skillId: string; ok: boolean }
  | { kind: 'prop'; propId: number; on: boolean }
  | { kind: 'system'; text: string };

export type CommandMessage =
  | { kind: 'buy'; seq: number; skillId: string }
  | { kind: 'upgrade'; seq: number; upgrade: string }
  | { kind: 'teleport'; seq: number; x: number; y: number; toBase: boolean }
  | { kind: 'equip'; seq: number; slot: number; skillId: string | null }
  | { kind: 'interact'; seq: number; propId: number }
  | { kind: 'chat'; text: string };

export interface PingMessage {
  nonce: number;
  clientTime: number;
}

export interface PongMessage {
  nonce: number;
  clientTime: number;
  serverTime: number;
}

export interface ResumeMessage {
  token: string;
  ackSeq: number;
}

export interface RejectMessage {
  reason: RejectReason;
  message?: string;
}

export type ClientMessage = HelloMessage | InputMessage | CommandMessage | PingMessage | ResumeMessage;
export type ServerMessage = WelcomeMessage | SnapshotMessage | EventMessage | PongMessage | RejectMessage;

/** 输入按键位。 */
export const BUTTON = { fire: 1, dodge: 2, ult: 4, sprint: 8 } as const;

/** 快照实体字段位：顺序即写入顺序，客户端按同一张表读取。 */
export const FIELD = {
  player: {
    x: 1, y: 2, angle: 4, hp: 8, maxHp: 16, level: 32, stamina: 64, slot: 128,
  },
  enemy: {
    type: 1, x: 2, y: 4, angle: 8, hp: 16, maxHp: 32, state: 64,
  },
  projectile: { kind: 1, x: 2, y: 4, angle: 8 },
  area: { kind: 1, x: 2, y: 4, angle: 8, radius: 16, length: 32, width: 64, life: 128, maxLife: 256 },
  pickup: { x: 1, y: 2, value: 4 },
  prop: { x: 1, y: 2, angle: 4, kind: 8, on: 16 },
} as const;

export const FULL_MASK = {
  player: 0xff,
  enemy: 0x7f,
  projectile: 0x0f,
  area: 0x1ff,
  pickup: 0x07,
  prop: 0x1f,
} as const;

/** 量化：坐标 0.1px，角度 1/256 圈，生命与体力 0.1。 */
export const QUANT = { pos: 10, angle: 256, hp: 10 } as const;
