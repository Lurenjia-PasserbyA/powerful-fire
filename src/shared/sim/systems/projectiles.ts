import { angleBetween, clampToBounds } from '../../core/math';
import type { GameWorld } from '../world';
import { applyDamage, damagePlayer } from './damage';
import { circleDamage, nearestEnemy, playerSnapshot } from '../../skills/helpers';
import { applyRadialImpulse } from '../../physics/bodies';
import { segmentCircleHit } from '../../physics/sweep';
import { enemyData } from '../../data/enemies';
import { igniteAt } from '../terrain';
import { damagePillar } from '../hardcore';
import type { Projectile } from '../runtime';

/** 投射物：飞行、追踪、回旋、分裂、连锁与命中结算。 */
export function projectileSystem(world: GameWorld, dt: number): void {

  for (const p of world.projectiles) {
    if (!p.active) continue;
    p.prevX = p.x;
    p.prevY = p.y;

    steer(world, p, dt, ownerPoint(world, p.ownerId));
    if (!p.active) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.spin += 18 * dt;
    p.life -= dt;

    if (p.splitAfter > 0) {
      p.splitTimer += dt;
      if (p.splitTimer >= p.splitAfter) {
        splitProjectile(world, p);
        releaseProjectile(world, p);
        continue;
      }
    }

    if (p.life <= 0) {
      if (p.explodeRadius > 0) explode(world, p.x, p.y, p.explodeRadius, p.explodeDamage, p.ignite, p.knockback, p.ownerId ?? null);
      releaseProjectile(world, p);
      continue;
    }

    if (p.x < 0 || p.y < 0 || p.x > world.bounds.x || p.y > world.bounds.y) {
      releaseProjectile(world, p);
      continue;
    }

    // 掩体硬度：穿透力不足的弹被柱子/箱子挡下；打到岩柱会累计结构伤害（FR-16）。
    for (const prop of world.props) {
      if (prop.kind === 'lever' || prop.kind === 'electrode' || prop.kind === 'plate' || prop.kind === 'spring' ||
        prop.kind === 'pendulum' || prop.kind === 'crowbar' || prop.kind === 'pulley' || prop.kind === 'debris') continue;
      if (p.penetration >= prop.hardness) continue;
      const propHit = segmentCircleHit(p.prevX, p.prevY, p.x, p.y, prop.x, prop.y, prop.r + p.radius);
      if (propHit === null) continue;
      world.bus.emit('fx:spark', { x: p.x, y: p.y, angle: p.angle + Math.PI, power: 1 });
      if (prop.kind === 'pillar') damagePillar(world, prop.id, Math.max(1, p.damage));
      releaseProjectile(world, p);
      break;
    }
    if (!p.active) continue;

    const hits: Array<{ id: number; t: number }> = [];
    for (const id of world.enemies.keys()) {
      if (p.hitIds.includes(id)) continue;
      const t = world.transforms.get(id);
      const movement = world.movements.get(id);
      if (!t || !movement) continue;
      const hitT = segmentCircleHit(
        p.prevX,
        p.prevY,
        p.x,
        p.y,
        t.x,
        t.y,
        p.radius + movement.radius,
      );
      if (hitT === null) continue;
      hits.push({ id, t: hitT });
    }
    hits.sort((a, b) => a.t - b.t);

    const phys = world.config.physics;
    let released = false;
    for (const hit of hits) {
      if (p.hitCount >= phys.maxPierceTargets) break;
      const id = hit.id;
      p.hitIds.push(id);

      const target = world.transforms.get(id);
      const enemy = world.enemies.get(id);
      const hardness = enemy ? enemyData(enemy.type).hardness ?? 0 : 0;
      // 硬度对抗穿透力：穿透力低于硬度时伤害被显著吃掉，但不至于完全免疫。
      const armorMult = hardness > 0 ? Math.max(0.35, p.penetration / (p.penetration + hardness)) : 1;
      // 贯穿衰减：第 2 个目标 62%、第 3 个 38%。
      const orderMult = Math.pow(phys.pierceDamageFalloff, p.hitCount);
      let dealtDamage = p.damage * armorMult * orderMult;

      // 跳弹：浅角度命中硬目标时按反射定律弹开，伤害降为 60%。
      let bounced = false;
      if (hardness > 0 && p.bounceLeft > 0 && target) {
        // 用本帧路径上的实际接触点求法线，否则整帧位移会把入射角算成正面命中。
        const contactX = p.prevX + (p.x - p.prevX) * hit.t;
        const contactY = p.prevY + (p.y - p.prevY) * hit.t;
        const nx = contactX - target.x;
        const ny = contactY - target.y;
        const len = Math.hypot(nx, ny) || 1;
        const ux = nx / len;
        const uy = ny / len;
        const vLen = Math.hypot(p.vx, p.vy) || 1;
        const vx = p.vx / vLen;
        const vy = p.vy / vLen;
        const cosIncidence = Math.abs(vx * ux + vy * uy);
        if (cosIncidence < Math.sin(phys.grazeAngle)) {
          const dot = vx * ux + vy * uy;
          const rx = vx - 2 * dot * ux;
          const ry = vy - 2 * dot * uy;
          p.angle = Math.atan2(ry, rx);
          p.vx = Math.cos(p.angle) * p.speed;
          p.vy = Math.sin(p.angle) * p.speed;
          p.damage *= phys.bounceDamage;
          p.bounceLeft -= 1;
          dealtDamage *= phys.bounceDamage;
          bounced = true;
          world.bus.emit('fx:spark', { x: p.x, y: p.y, angle: p.angle, power: 1.2 });
        }
      }

      const dealt = applyDamage(world, id, dealtDamage, {
        ownerId: p.ownerId ?? null,
        ignite: p.ignite,
        flammable: p.flammable,
        corroding: p.corroding,
        knockback: p.knockback,
        dir: { x: p.vx, y: p.vy },
        fromPlayer: true,
      });
      p.hitCount += 1;

      if (bounced) {
        // 跳弹后继续飞，不消耗穿透次数。
        continue;
      }

      if (p.explodeRadius > 0) {
        explode(world, p.x, p.y, p.explodeRadius, p.explodeDamage, p.ignite, p.knockback, p.ownerId ?? null);
      }
      if (p.chain > 0) {
        chainProjectile(world, p, id, dealt);
      }
      if (p.boomerang) {
        // 回旋镖穿透，不因命中而消失
        p.speed *= phys.pierceSpeedFalloff;
        p.vx = Math.cos(p.angle) * p.speed;
        p.vy = Math.sin(p.angle) * p.speed;
        continue;
      }
      p.pierce -= 1;
      const spent = p.pierce < 0 || p.hitCount >= phys.maxPierceTargets;
      if (spent) {
        releaseProjectile(world, p);
        released = true;
        break;
      }
      // 贯穿后逐个减速
      p.speed *= phys.pierceSpeedFalloff;
      p.vx = Math.cos(p.angle) * p.speed;
      p.vy = Math.sin(p.angle) * p.speed;
    }
    void released;
  }

  for (let i = world.projectiles.length - 1; i >= 0; i -= 1) {
    const p = world.projectiles[i];
    if (p && !p.active) world.projectiles.splice(i, 1);
  }
}

function steer(world: GameWorld, p: Projectile, dt: number, player: { x: number; y: number } | null): void {
  if (p.homing > 0) {
    const target = nearestEnemy(world, p, 340, new Set(p.hitIds));
    if (target) {
      const desired = Math.atan2(target.y - p.y, target.x - p.x);
      p.angle = rotateToward(p.angle, desired, p.homing * dt);
    }
  }
  if (p.boomerang) {
    p.boomerangOut += Math.hypot(p.vx, p.vy) * dt;
    if (p.boomerangOut > p.maxTravel) {
      if (player) {
        const desired = angleBetween(p, player);
        p.angle = rotateToward(p.angle, desired, 10 * dt);
        if (Math.hypot(player.x - p.x, player.y - p.y) < 26) {
          releaseProjectile(world, p);
          return;
        }
      }
    }
  }
  p.vx = Math.cos(p.angle) * p.speed;
  p.vy = Math.sin(p.angle) * p.speed;
}

function rotateToward(current: number, target: number, maxStep: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}

function explode(
  world: GameWorld,
  x: number,
  y: number,
  radius: number,
  damage: number,
  ignite: number,
  knockback: number,
  ownerId: number | null,
): void {
  world.bus.emit('fx:explosion', { x, y, radius, power: Math.max(1, radius / 90) });
  circleDamage(world, { x, y }, radius, damage, {
    fromPlayer: true,
    ownerId,
    ignite,
    knockback,
    kind: 'explosion',
  });
  applyRadialImpulse(world, x, y, radius);
  if (ignite > 0) igniteAt(world, x, y, radius);

  // 自伤档位：off 完全不伤玩家，half 减半，full 全量；伤害按距离衰减。
  const mode = world.config.physics.selfDamage;
  if (mode !== 'off') {
    const scale = mode === 'full' ? 1 : 0.5;
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      const dist = Math.hypot(transform.x - x, transform.y - y);
      if (dist > radius) continue;
      const falloff = 1 - dist / radius;
      damagePlayer(world, damage * scale * falloff, id);
    }
  }
}

function ownerPoint(world: GameWorld, ownerId: number | null | undefined): { x: number; y: number } | null {
  if (ownerId == null) return playerSnapshot(world);
  const transform = world.transforms.get(ownerId);
  return transform ? { x: transform.x, y: transform.y } : playerSnapshot(world);
}

function chainProjectile(world: GameWorld, source: Projectile, hitId: number, dealt: number): void {
  const from = world.transforms.get(hitId);
  if (!from) return;
  const next = nearestEnemy(world, from, 340, new Set(source.hitIds));
  if (!next) return;
  const angle = Math.atan2(next.y - from.y, next.x - from.x);
  const p = world.pools.projectile.acquire();
  if (!p) return;
  p.kind = 'fireball';
  p.x = from.x;
  p.y = from.y;
  p.prevX = from.x;
  p.prevY = from.y;
  p.speed = source.speed;
  p.angle = angle;
  p.vx = Math.cos(angle) * p.speed;
  p.vy = Math.sin(angle) * p.speed;
  p.life = 1;
  p.radius = source.radius;
  p.damage = dealt * source.chainFalloff;
  p.pierce = 0;
  p.hitIds.length = 0;
  p.explodeRadius = 0;
  p.explodeDamage = 0;
  p.chain = source.chain - 1;
  p.chainFalloff = source.chainFalloff;
  p.splitAfter = 0;
  p.splitCount = 0;
  p.splitTimer = 0;
  p.homing = 0;
  p.ignite = source.ignite;
  p.flammable = 0;
  p.corroding = 0;
  p.knockback = 0;
  p.spin = 0;
  p.scale = 0.9;
  p.boomerang = false;
  p.boomerangOut = 0;
  p.originX = from.x;
  p.originY = from.y;
  p.maxTravel = 0;
  p.ownerId = source.ownerId ?? null;
  world.projectiles.push(p);
}

function splitProjectile(world: GameWorld, source: Projectile): void {
  const count = Math.max(1, source.splitCount);
  const baseAngle = Math.atan2(source.vy, source.vx);
  for (let i = 0; i < count; i += 1) {
    const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * ((35 * Math.PI) / 180);
    const angle = baseAngle + offset;
    const p = world.pools.projectile.acquire();
    if (!p) return;
    p.kind = 'fireball';
    p.x = source.x;
    p.y = source.y;
    p.prevX = p.x;
    p.prevY = p.y;
    p.speed = source.speed;
    p.angle = angle;
    p.vx = Math.cos(angle) * p.speed;
    p.vy = Math.sin(angle) * p.speed;
    p.life = 0.9;
    p.radius = source.radius * 0.75;
    p.damage = source.damage * 0.6;
    p.pierce = 0;
    p.hitIds.length = 0;
    p.explodeRadius = 0;
    p.explodeDamage = 0;
    p.chain = 0;
    p.chainFalloff = 0.7;
    p.splitAfter = 0;
    p.splitCount = 0;
    p.splitTimer = 0;
    p.homing = 0;
    p.ignite = source.ignite;
    p.flammable = 0;
    p.corroding = 0;
    p.knockback = 0;
    p.spin = 0;
    p.scale = 0.7;
    p.boomerang = false;
    p.boomerangOut = 0;
    p.originX = p.x;
    p.originY = p.y;
    p.maxTravel = 0;
    p.ownerId = source.ownerId ?? null;
    world.projectiles.push(p);
  }
}

function releaseProjectile(world: GameWorld, p: Projectile): void {
  world.pools.projectile.release(p);
}
