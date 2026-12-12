/* 临时无头校验：M2 硬核层（动量、护甲硬度、贯穿衰减、跳弹、质量分级）。 */
import { createGameWorld } from './src/sim/world';
import { buildRegistry } from './src/skills/registry';
import { spawnPlayer, spawnEnemy } from './src/sim/spawn';
import { spawnProjectile } from './src/skills/helpers';
import { projectileSystem } from './src/sim/systems/projectiles';
import { movementSystem } from './src/sim/systems/movement';
import { playerSystem } from './src/sim/systems/player';
import { resolveOverlaps, applyRadialImpulse } from './src/physics/bodies';
import { config } from './src/data/config';
import type { GameWorld } from './src/sim/world';

const registry = buildRegistry();
const dt = 1 / 60;

function makeWorld(): GameWorld {
  const world = createGameWorld({ registry });
  spawnPlayer(world, { x: 1200, y: 1200 });
  return world;
}

function clear(world: GameWorld): void {
  for (const id of world.enemies.keys()) world.ecs.destroy(id);
  world.projectiles.length = 0;
}

// 1) 动量：满速松键后的滑行距离与停止时间
{
  const world = makeWorld();
  const id = world.playerId!;
  const t = world.transforms.get(id)!;
  const v = world.velocities.get(id)!;
  const startX = t.x;
  v.x = 240;
  let frames = 0;
  const before = { ...t };
  while (Math.abs(v.x) > 1 && frames < 300) {
    playerSystem(world, dt);
    movementSystem(world, dt);
    frames += 1;
  }
  const slide = world.transforms.get(id)!.x - before.x;
  console.log('momentum arcade slide px=', slide.toFixed(1), 'stop ms=', (frames * dt * 1000).toFixed(0));
}

// 2) 护甲硬度：同一发弹打无甲与重甲，伤害对比
for (const [label, type] of [['soft', 'ash_priest'], ['hard', 'obsidian_knight']] as const) {
  {
    const world = makeWorld();
    const tid = spawnEnemy(world, type, 1500, 1200);
    const maxHp = world.healths.get(tid)!.maxHp;
    const p = spawnProjectile(world, {
      kind: 'fireball', x: 1300, y: 1200, angle: 0, speed: 900, damage: 40, radius: 8, life: 2,
    })!;
    for (let i = 0; i < 40 && world.healths.get(tid); i += 1) projectileSystem(world, dt);
    const health = world.healths.get(tid);
    console.log('armor', label, 'dealt=', (maxHp - (health?.hp ?? 0)).toFixed(1), 'pen=', p.penetration);
  }
}

// 3) 贯穿衰减：一发弹穿三个目标，看每个目标的伤害
{
  const world = makeWorld();
  const ids = [spawnEnemy(world, 'ashwalker', 1400, 1200), spawnEnemy(world, 'ashwalker', 1450, 1200), spawnEnemy(world, 'ashwalker', 1500, 1200)];
  const maxHps = ids.map((id) => world.healths.get(id)!.maxHp);
  const p = spawnProjectile(world, {
    kind: 'fireball', x: 1300, y: 1200, angle: 0, speed: 900, damage: 100, radius: 8, life: 2, pierce: 5,
  })!;
  for (let i = 0; i < 60; i += 1) projectileSystem(world, dt);
  console.log('pierce hitCount=', p.hitCount, 'damage=', p.damage.toFixed(1), 'dealt=', ids.map((id, i) => (maxHps[i]! - (world.healths.get(id)?.hp ?? 0)).toFixed(1)).join(' / '));
}

// 4) 跳弹：浅角度打硬目标，角度应反射、伤害降为 60%
{
  const world = makeWorld();
  const target = spawnEnemy(world, 'obsidian_knight', 1500, 1235);
  const p = spawnProjectile(world, {
    kind: 'fireball', x: 1300, y: 1200, angle: 0, speed: 900, damage: 100, radius: 8, life: 2, bounce: 2,
  })!;
  let bounced = false;
  const startAngle = p.angle;
  for (let i = 0; i < 40; i += 1) {
    projectileSystem(world, dt);
    if (p.bounceLeft < 2) { bounced = true; break; }
    if (world.healths.get(target)!.hp <= 0) break;
  }
  console.log('bounce triggered=', bounced, 'angle', startAngle.toFixed(3), '->', p.angle.toFixed(3), 'dmg=', p.damage.toFixed(1), 'left=', p.bounceLeft, 'hits=', p.hitIds.length, 'hp=', world.healths.get(target)?.hp);
}

// 5) 质量分级：同一次爆炸对轻甲与重甲的位移比
{
  const world = makeWorld();
  const light = spawnEnemy(world, 'emberling', 1000, 1000);
  const heavy = spawnEnemy(world, 'caldera_hulk', 1060, 1000);
  const lx0 = world.transforms.get(light)!.x;
  const hx0 = world.transforms.get(heavy)!.x;
  applyRadialImpulse(world, 980, 1000, 300);
  for (let i = 0; i < 30; i += 1) movementSystem(world, dt);
  const lightDx = Math.hypot(world.transforms.get(light)!.x - lx0, world.transforms.get(light)!.y - 1000);
  const heavyDx = Math.hypot(world.transforms.get(heavy)!.x - hx0, world.transforms.get(heavy)!.y - 1000);
  console.log('mass light=', lightDx.toFixed(1), 'heavy=', heavyDx.toFixed(1), 'ratio=', (lightDx / Math.max(0.01, heavyDx)).toFixed(2));
}

// 6) 物理关闭时不分离
{
  const world = makeWorld();
  spawnEnemy(world, 'ashwalker', 1600, 1600);
  spawnEnemy(world, 'ashwalker', 1600, 1600);
  config.physics.enabled = false;
  resolveOverlaps(world);
  const xs = [...world.enemies.keys()].map((id) => world.transforms.get(id)!.x);
  console.log('disabled keeps overlap=', xs[0] === xs[1]);
  config.physics.enabled = true;
}
void clear;
