/**
 * 协议 v3 的客户端状态机（与传输层解耦，可在 Node 里用假传输单测）。
 *
 * 状态：idle → connecting → auth → lobby → loading → playing ⇄ reconnecting → closed
 * 职责：握手、按 tick 发送输入、维护未确认输入队列、合并快照、RTT 采样。
 * 渲染与本地预测不在这里做，交给 snapshot.ts。
 */
import { decodeServer, encodeClient, encodeReady } from './codec';
import {
  PROTOCOL_VERSION,
  type CommandMessage,
  type EventMessage,
  type HelloMessage,
  type InputMessage,
  type RejectMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from './protocol';
import { Predictor, SnapshotBuffer, mergeSnapshot, type WorldSnapshot } from './snapshot';

export type ClientState =
  | 'idle'
  | 'connecting'
  | 'auth'
  | 'lobby'
  | 'loading'
  | 'playing'
  | 'reconnecting'
  | 'closed';

export interface ClientTransport {
  connect(): Promise<void>;
  send(bytes: Uint8Array): void;
  onMessage(cb: (bytes: Uint8Array) => void): void;
  onClose(cb: () => void): void;
  close(): void;
}

export interface NetClientEvents {
  state: (state: ClientState) => void;
  welcome: (welcome: WelcomeMessage) => void;
  snapshot: (snapshot: SnapshotMessage) => void;
  event: (event: EventMessage) => void;
  reject: (reject: RejectMessage) => void;
  close: () => void;
  rtt: (ms: number) => void;
}

export interface InputFrame {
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

const MAX_PENDING = 30;

export class NetClientV3 {
  state: ClientState = 'idle';
  welcome: WelcomeMessage | null = null;
  readonly buffer = new SnapshotBuffer(100, 6);
  readonly predictor = new Predictor();
  rttMs = 0;
  lastAckSeq = 0;
  lastSnapshotTick = 0;

  private seq = 0;
  private pending: InputMessage[] = [];
  private frame: InputFrame = {
    moveX: 0, moveY: 0, aimX: 0, aimY: 0,
    fire: false, dodge: false, ult: false, sprint: false, slot: 0,
  };
  private lastInputAt = 0;
  private lastPingAt = 0;
  private pingNonce = 0;
  private pingSentAt = 0;
  private resumeToken = '';
  private listeners: { [K in keyof NetClientEvents]: Array<NetClientEvents[K]> } = {
    state: [], welcome: [], snapshot: [], event: [], reject: [], close: [], rtt: [],
  };

  constructor(
    private readonly transport: ClientTransport,
    private readonly clientVersion: string,
    private readonly tickHz = 30,
  ) {
    this.transport.onMessage((bytes) => this.handle(bytes));
    this.transport.onClose(() => this.handleClose());
  }

  get pendingInputs(): readonly InputMessage[] {
    return this.pending;
  }

  get latest(): WorldSnapshot | null {
    return this.buffer.latest;
  }

  on<K extends keyof NetClientEvents>(event: K, cb: NetClientEvents[K]): void {
    this.listeners[event].push(cb);
  }

  private emit<K extends keyof NetClientEvents>(event: K, ...args: Parameters<NetClientEvents[K]>): void {
    for (const cb of this.listeners[event]) (cb as (...a: unknown[]) => void)(...args);
  }

  private setState(state: ClientState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }

  async connect(hello: Omit<HelloMessage, 'protocol'>): Promise<void> {
    if (this.state !== 'idle' && this.state !== 'closed') return;
    this.setState('connecting');
    this.resumeToken = hello.resumeToken ?? '';
    await this.transport.connect();
    this.setState('auth');
    this.transport.send(encodeClient({ ...hello, protocol: PROTOCOL_VERSION }));
  }

  /** 断线重连：沿用令牌，服务端会补发全量快照。 */
  async resume(): Promise<boolean> {
    if (!this.resumeToken) return false;
    this.setState('reconnecting');
    try {
      await this.transport.connect();
    } catch {
      this.setState('closed');
      return false;
    }
    this.transport.send(encodeClient({ token: this.resumeToken, ackSeq: this.lastAckSeq }));
    return true;
  }

  /** 由主循环每帧调用：按 tickHz 发输入，按固定间隔 ping。 */
  update(nowMs: number): void {
    if (this.state !== 'playing') return;
    const interval = 1000 / this.tickHz;
    if (nowMs - this.lastInputAt >= interval) {
      this.lastInputAt = nowMs - ((nowMs - this.lastInputAt) % interval);
      this.seq += 1;
      const message: InputMessage = {
        seq: this.seq,
        tick: Math.floor(nowMs / interval),
        ...this.frame,
      };
      this.pending.push(message);
      while (this.pending.length > MAX_PENDING) this.pending.shift();
      this.transport.send(encodeClient(message));
    }
    if (nowMs - this.lastPingAt >= 1000) {
      this.lastPingAt = nowMs;
      this.pingNonce = (this.pingNonce + 1) >>> 0;
      this.pingSentAt = nowMs;
      this.transport.send(encodeClient({ nonce: this.pingNonce, clientTime: Math.round(nowMs) }));
    }
  }

  setInput(frame: Partial<InputFrame>): void {
    Object.assign(this.frame, frame);
  }

  command(command: CommandMessage): void {
    if (this.state !== 'playing' && this.state !== 'reconnecting') return;
    this.transport.send(encodeClient(command));
  }

  sample(nowMs: number): WorldSnapshot | null {
    return this.buffer.sample(nowMs);
  }

  close(): void {
    this.transport.close();
    this.setState('closed');
  }

  private handle(bytes: Uint8Array): void {
    let message;
    try {
      message = decodeServer(bytes);
    } catch (error) {
      this.emit('event', { kind: 'notice', text: `协议解析失败：${(error as Error).message}`, tone: 'error' });
      return;
    }
    if ('tickHz' in message) {
      this.welcome = message;
      this.resumeToken = message.resumeToken;
      this.predictor.reset(0, 0);
      this.setState('lobby');
      this.transport.send(encodeReady());
      this.setState('playing');
      this.emit('welcome', message);
      return;
    }
    if ('reason' in message) {
      this.emit('reject', message);
      this.setState('closed');
      return;
    }
    if ('ackSeq' in message && 'players' in message) {
      this.lastSnapshotTick = message.tick;
      if (message.ackSeq > this.lastAckSeq) {
        this.lastAckSeq = message.ackSeq;
        this.pending = this.pending.filter((input) => input.seq > message.ackSeq);
      }
      const merged = mergeSnapshot(this.buffer.latest, message);
      this.buffer.push(merged, performance.now());
      const me = this.welcome ? merged.players.get(this.welcome.playerId) : undefined;
      if (me) this.predictor.reconcile(me.x, me.y);
      this.emit('snapshot', message);
      return;
    }
    if ('serverTime' in message) {
      if (message.nonce === this.pingNonce) {
        this.rttMs = Math.max(0, performance.now() - this.pingSentAt);
        this.emit('rtt', this.rttMs);
      }
      return;
    }
    this.emit('event', message);
  }

  private handleClose(): void {
    if (this.state === 'closed') return;
    this.emit('close');
    this.setState(this.resumeToken ? 'reconnecting' : 'closed');
  }
}
