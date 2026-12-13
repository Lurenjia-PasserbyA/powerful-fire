/**
 * 快照合并、插值与本地预测。
 *
 * 这里刻意不依赖任何渲染/DOM：服务端测试可以直接喂合成快照，
 * 客户端只负责把「权威状态」以固定延迟平滑地交给渲染层。
 */
import type { SnapshotMessage } from './protocol';
import type {
  AreaState,
  EnemyState,
  PickupState,
  PlayerState,
  ProjectileState,
  PropState,
  WorldState,
} from './protocol';

export interface WorldSnapshot {
  tick: number;
  players: Map<number, PlayerState>;
  enemies: Map<number, EnemyState>;
  projectiles: Map<number, ProjectileState>;
  areas: Map<number, AreaState>;
  pickups: Map<number, PickupState>;
  props: Map<number, PropState>;
  world: WorldState | null;
}

export function emptyWorldSnapshot(): WorldSnapshot {
  return {
    tick: 0,
    players: new Map(),
    enemies: new Map(),
    projectiles: new Map(),
    areas: new Map(),
    pickups: new Map(),
    props: new Map(),
    world: null,
  };
}

function mergeMap<T extends { id: number }>(
  base: Map<number, T>,
  patches: Array<{ id: number; value: Partial<T> }>,
  removed: number[],
): Map<number, T> {
  const next = new Map(base);
  for (const id of removed) next.delete(id);
  for (const patch of patches) {
    const prev = next.get(patch.id);
    next.set(patch.id, { ...(prev ?? {}), ...patch.value } as T);
  }
  return next;
}

/** 把增量快照合并到上一帧，得到可直接渲染的完整状态。 */
export function mergeSnapshot(prev: WorldSnapshot | null, patch: SnapshotMessage): WorldSnapshot {
  const base = prev ?? emptyWorldSnapshot();
  return {
    tick: patch.tick,
    players: mergeMap(base.players, patch.players, patch.removed.players),
    enemies: mergeMap(base.enemies, patch.enemies, patch.removed.enemies),
    projectiles: mergeMap(base.projectiles, patch.projectiles, patch.removed.projectiles),
    areas: mergeMap(base.areas, patch.areas, patch.removed.areas),
    pickups: mergeMap(base.pickups, patch.pickups, patch.removed.pickups),
    props: mergeMap(base.props, patch.props, patch.removed.props),
    world: patch.world ?? base.world,
  };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let delta = b - a;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

function lerpEntityMap<T extends { x: number; y: number; angle?: number }>(
  older: Map<number, T>,
  newer: Map<number, T>,
  t: number,
): Map<number, T> {
  const out = new Map<number, T>();
  for (const [id, b] of newer) {
    const a = older.get(id);
    if (!a) {
      out.set(id, b);
      continue;
    }
    out.set(id, {
      ...b,
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      ...(b.angle === undefined ? {} : { angle: lerpAngle(a.angle ?? 0, b.angle, t) }),
    });
  }
  return out;
}

/**
 * 保留最近 6 帧快照，按「最早帧时间 + 100ms」取样。
 *
 * 插值只作用于位置与朝向；生命、波次等离散状态永远取最新帧，避免血条回跳。
 */
export class SnapshotBuffer {
  private frames: Array<{ snapshot: WorldSnapshot; receivedAt: number }> = [];

  constructor(private readonly delayMs = 100, private readonly maxFrames = 6) {}

  get latest(): WorldSnapshot | null {
    return this.frames.length ? this.frames[this.frames.length - 1]!.snapshot : null;
  }

  push(snapshot: WorldSnapshot, nowMs: number): void {
    this.frames.push({ snapshot, receivedAt: nowMs });
    while (this.frames.length > this.maxFrames) this.frames.shift();
  }

  clear(): void {
    this.frames = [];
  }

  /** 丢包超过 3 帧时返回 true，调用方可短暂加速追帧。 */
  get starving(): boolean {
    if (this.frames.length < 2) return true;
    const last = this.frames[this.frames.length - 1]!;
    const prev = this.frames[this.frames.length - 2]!;
    return last.receivedAt - prev.receivedAt > 66 * 3;
  }

  sample(nowMs: number): WorldSnapshot | null {
    if (!this.frames.length) return null;
    if (this.frames.length === 1) return this.frames[0]!.snapshot;
    const target = nowMs - this.delayMs;
    let older = this.frames[0]!;
    let newer = this.frames[this.frames.length - 1]!;
    for (let i = 1; i < this.frames.length; i += 1) {
      if (this.frames[i]!.receivedAt >= target) {
        older = this.frames[i - 1]!;
        newer = this.frames[i]!;
        break;
      }
    }
    const span = newer.receivedAt - older.receivedAt;
    const t = span <= 0 ? 1 : Math.max(0, Math.min(1, (target - older.receivedAt) / span));
    const base = newer.snapshot;
    return {
      tick: base.tick,
      players: lerpEntityMap(older.snapshot.players, base.players, t),
      enemies: lerpEntityMap(older.snapshot.enemies, base.enemies, t),
      projectiles: lerpEntityMap(older.snapshot.projectiles, base.projectiles, t),
      // 区域与掉落不插值：范围伤害的半径/剩余寿命必须严格对齐权威帧
      areas: base.areas,
      pickups: base.pickups,
      props: base.props,
      world: base.world,
    };
  }
}

/**
 * 本地玩家预测：位移立即生效，收到权威位置后平滑收敛。
 * 误差 < 8px 视为一致；8–40px 按比例回拉；> 40px 直接吸附（穿墙/传送）。
 */
export class Predictor {
  x = 0;
  y = 0;
  private authoritativeX = 0;
  private authoritativeY = 0;

  reset(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.authoritativeX = x;
    this.authoritativeY = y;
  }

  /** 用权威位置校正；返回本次校正的误差（像素）。 */
  reconcile(x: number, y: number): number {
    this.authoritativeX = x;
    this.authoritativeY = y;
    const error = Math.hypot(this.x - x, this.y - y);
    if (error > 40) {
      this.x = x;
      this.y = y;
    } else if (error > 8) {
      this.x = lerp(this.x, x, 0.25);
      this.y = lerp(this.y, y, 0.25);
    }
    return error;
  }

  /** 本地积分：与共享层相同的「加速度 + 上限」手感，dt 用真实帧间隔。 */
  step(dt: number, moveX: number, moveY: number, speed: number, accel = 2600, maxDt = 0.1): void {
    const clamped = Math.min(maxDt, Math.max(0, dt));
    const length = Math.hypot(moveX, moveY);
    if (length === 0) {
      this.x = lerp(this.x, this.authoritativeX, 0.12);
      this.y = lerp(this.y, this.authoritativeY, 0.12);
      return;
    }
    const ratio = Math.min(1, length);
    const targetX = (moveX / length) * speed * ratio;
    const targetY = (moveY / length) * speed * ratio;
    const maxDelta = accel * clamped;
    const dx = targetX * clamped;
    const dy = targetY * clamped;
    const stepLength = Math.hypot(dx, dy);
    const scale = stepLength > maxDelta ? maxDelta / stepLength : 1;
    this.x += dx * scale;
    this.y += dy * scale;
  }
}
