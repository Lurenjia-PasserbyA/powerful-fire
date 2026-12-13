import { clampToBounds } from '../core/math';
import { clampOutsideBase } from '../sim/base';
import { enemyData } from '../data/enemies';
import type { EntityId, Vec2 } from '../types';
import type { GameWorld } from '../sim/world';

/**
 * 轻量圆体物理：只做“实体不重叠”与“爆点径向冲量”。
 * 全部是圆、全部在固定 60Hz 逻辑步里跑，所以不引入外部引擎，
 * 也保持与主机权威快照一致（客机不跑这套）。
 */

export interface PhysicsBody {
  id: EntityId;
  x: number;
  y: number;
  r: number;
  mass: number;
  isPlayer: boolean;
}

const CELL = 96;

function cellKey(cx: number, cy: number): string {
  return cx + ':' + cy;
}

function bodyMass(world: GameWorld, id: EntityId, radius: number, isPlayer: boolean): number {
  const cfg = world.config.physics;
  if (isPlayer) return cfg.playerMass;
  const type = world.enemies.get(id)?.type;
  if (type) {
    const data = enemyData(type);
    if (typeof data.mass === 'number') return Math.max(0.2, data.mass * cfg.enemyMassBase);
  }
  const m = cfg.enemyMassBase * (radius / 14) * (radius / 14);
  return Math.max(0.35, m);
}

/** 收集参与碰撞的实体；死亡实体已从 ECS 移除，不用额外过滤。 */
export function collectBodies(world: GameWorld): PhysicsBody[] {
  const bodies: PhysicsBody[] = [];
  for (const id of world.ecs.ids()) {
    const transform = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!transform || !movement) continue;
    const isPlayer = world.players.has(id);
    if (!isPlayer && !world.enemies.has(id)) continue;
    bodies.push({
      id,
      x: transform.x,
      y: transform.y,
      r: movement.radius,
      mass: bodyMass(world, id, movement.radius, isPlayer),
      isPlayer,
    });
  }
  return bodies;
}

/**
 * 分离重叠的圆。位置修正是按质量反比分配的：质量小的被推得更远，
 * 玩家质量大，所以怪物会绕着玩家散开而不是把玩家顶飞。
 */
export function resolveOverlaps(world: GameWorld): void {
  const cfg = world.config.physics;
  if (!cfg.enabled) return;
  const bodies = collectBodies(world);
  if (bodies.length < 2) return;

  const grid = new Map<string, PhysicsBody[]>();
  for (const b of bodies) {
    const key = cellKey(Math.floor(b.x / CELL), Math.floor(b.y / CELL));
    const bucket = grid.get(key);
    if (bucket) bucket.push(b);
    else grid.set(key, [b]);
  }

  for (let iter = 0; iter < cfg.separationIterations; iter += 1) {
    for (const a of bodies) {
      const cx = Math.floor(a.x / CELL);
      const cy = Math.floor(a.y / CELL);
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const bucket = grid.get(cellKey(cx + ox, cy + oy));
          if (!bucket) continue;
          for (const b of bucket) {
            if (b.id <= a.id) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const minDist = a.r + b.r;
            const distSq = dx * dx + dy * dy;
            if (distSq >= minDist * minDist) continue;

            const dist = Math.sqrt(distSq) || 0.0001;
            const overlap = Math.min(minDist - dist, cfg.maxPushPerStep);
            const nx = dx / dist;
            const ny = dy / dist;
            const invSum = 1 / a.mass + 1 / b.mass;
            const aShare = overlap * (1 / a.mass) / invSum;
            const bShare = overlap * (1 / b.mass) / invSum;
            a.x -= nx * aShare;
            a.y -= ny * aShare;
            b.x += nx * bShare;
            b.y += ny * bShare;
          }
        }
      }
    }
  }

  for (const b of bodies) {
    const transform = world.transforms.get(b.id);
    if (!transform) continue;
    let next: Vec2 = { x: b.x, y: b.y };
    next = clampToBounds(next, b.r, world.bounds.x, world.bounds.y);
    if (!b.isPlayer) next = clampOutsideBase(world, next, b.r);
    transform.x = next.x;
    transform.y = next.y;
  }
}

/** 爆点径向冲量：距离越近推得越远，按敌人质量与击退抗性衰减。 */
export function applyRadialImpulse(world: GameWorld, x: number, y: number, radius: number): void {
  const cfg = world.config.physics;
  if (!cfg.enabled || radius <= 0) return;
  // 自伤开启时，爆炸同样推玩家：half 档推力减半，full 档与敌人同力度。
  if (cfg.selfDamage !== 'off') {
    const playerScale = cfg.selfDamage === 'full' ? 1 : 0.5;
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      const dx = transform.x - x;
      const dy = transform.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;
      const falloff = Math.pow(1 - dist / radius, 1 + cfg.impulseFalloff);
      const force = (Math.min(cfg.impulseMax, cfg.explosionImpulse * falloff) / cfg.playerMass) * playerScale;
      if (force < 1) continue;
      const dir = dist < 0.001 ? { x: 1, y: 0 } : { x: dx / dist, y: dy / dist };
      applyImpulse(world, id, dir, force);
    }
  }
  for (const id of world.enemies.keys()) {
    const transform = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!transform || !movement) continue;
    const dx = transform.x - x;
    const dy = transform.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;

    const falloff = 1 - dist / radius;
    const mass = bodyMass(world, id, movement.radius, false);
    const shaped = Math.pow(falloff, 1 + cfg.impulseFalloff);
    const force = Math.min(cfg.impulseMax, cfg.explosionImpulse * shaped) / mass;
    if (force < 1) continue;
    const dir = dist < 0.001 ? { x: 1, y: 0 } : { x: dx / dist, y: dy / dist };
    // 复用击退存储，让冲量按既有曲线衰减，避免另开一套速度通道。
    applyImpulse(world, id, dir, force);
  }
}

function applyImpulse(world: GameWorld, id: EntityId, dir: Vec2, force: number): void {
  const kb = world.knockbacks.get(id);
  if (!kb) return;
  kb.x += dir.x * force;
  kb.y += dir.y * force;
}
