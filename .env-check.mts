/* 临时无头校验：M3 环境层与 M4 机关层。 */
import { createGameWorld } from './src/sim/world';
import { buildRegistry } from './src/skills/registry';
import { spawnPlayer, spawnEnemy } from './src/sim/spawn';
import { playerSystem } from './src/sim/systems/player';
import { movementSystem } from './src/sim/systems/movement';
import { terrainSystem, igniteAt, cellAt, cellKey, TERRAIN_CELL, materialAt, lavaDepthAt } from './src/sim/terrain';
import { propSystem, toggleLever, resolvePropContacts, kineticContacts, nearestLever } from './src/sim/props';
import { hazardsOf, biomeAt } from './src/data/biomes';
import { spawnProjectile } from './src/skills/helpers';
import { projectileSystem } from './src/sim/systems/projectiles';
import { config } from './src/data/config';
import type { GameWorld } from './src/sim/world';

const registry = buildRegistry();
const dt = 1 / 60;

function makeWorld(): GameWorld {
  const world = createGameWorld({ registry });
  spawnPlayer(world, { x: 1200, y: 1200 });
  return world;
}

function findCell(world: GameWorld, material: string, near?: { x: number; y: number }): { cx: number; cy: number } | null {
  let best: { cx: number; cy: number } | null = null;
  let bestDist = Infinity;
  for (const cell of world.terrain.cells.values()) {
    if (cell.material !== material) continue;
    if (material === 'ice') {
      const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
      if (around.some(([dx, dy]) => world.terrain.cells.get(cellKey(cell.cx + dx!, cell.cy + dy!))?.material !== 'ice')) continue;
    }
    const x = cell.cx * TERRAIN_CELL + TERRAIN_CELL / 2;
    const y = cell.cy * TERRAIN_CELL + TERRAIN_CELL / 2;
    const d = near ? Math.hypot(x - near.x, y - near.y) : 0;
    if (d < bestDist) { bestDist = d; best = { cx: cell.cx, cy: cell.cy }; }
  }
  return best;
}

// 1) 冰面滑行
{
  for (const material of ['stone', 'ice'] as const) {
    const world = makeWorld();
    const id = world.playerId!;
    const t = world.transforms.get(id)!;
    const v = world.velocities.get(id)!;
    let x0 = 1200, y0 = 1200;
    if (material === 'stone') {
      let found = false;
      for (let gy = 600; gy < 3000 && !found; gy += 160) {
        for (let gx = 600; gx < 3000 && !found; gx += 160) {
          if (materialAt(world.terrain, gx, gy) === 'stone') { x0 = gx; y0 = gy; found = true; }
        }
      }
    }
    if (material === 'ice') {
      const cell = findCell(world, 'ice');
      if (cell) { x0 = cell.cx * TERRAIN_CELL + 80; y0 = cell.cy * TERRAIN_CELL + 80; }
    }
    t.x = x0; t.y = y0; v.x = 240; v.y = 0;
    console.log('friction start material=', materialAt(world.terrain, x0, y0));
    const startX = t.x;
    let frames = 0;
    while (Math.abs(v.x) > 1 && frames < 600) { playerSystem(world, dt); movementSystem(world, dt); frames += 1; }
    console.log('friction', material, 'slide=', (t.x - startX).toFixed(1), 'ms=', (frames * dt * 1000).toFixed(0));
  }
}

// 2) 油渍火线蔓延与烧尽
{
  const world = makeWorld();
  const cell = findCell(world, 'oil');
  if (cell) {
    const x = cell.cx * TERRAIN_CELL + 80;
    const y = cell.cy * TERRAIN_CELL + 80;
    igniteAt(world, x, y, 120);
    let maxFire = 0;
    for (let i = 0; i < 300; i += 1) {
      terrainSystem(world, dt);
      const fires = [...world.terrain.cells.values()].filter((c) => c.fire > 0).length;
      maxFire = Math.max(maxFire, fires);
    }
    const after = [...world.terrain.cells.values()].filter((c) => c.fire > 0).length;
    console.log('fire spread max=', maxFire, 'after 5s=', after, 'oil left=', [...world.terrain.cells.values()].filter((c) => c.material === 'oil').length);
  }
}

// 3) 冰面融化
{
  const world = makeWorld();
  const cell = findCell(world, 'ice');
  if (cell) {
    const neighbor = world.terrain.cells.get(cellKey(cell.cx + 1, cell.cy));
    if (neighbor) {
      neighbor.material = 'oil';
      neighbor.fire = 8;
    }
    const x = cell.cx * TERRAIN_CELL + 80;
    const y = cell.cy * TERRAIN_CELL + 80;
    for (let i = 0; i < 600; i += 1) terrainSystem(world, dt);
    console.log('ice material now=', materialAt(world.terrain, x, y));
  }
}

// 4) 蒸汽
{
  const world = makeWorld();
  const cell = findCell(world, 'ice');
  if (cell) {
    const key = cellKey(cell.cx, cell.cy);
    const target = world.terrain.cells.get(key)!;
    target.material = 'water';
    const neighbor = world.terrain.cells.get(cellKey(cell.cx + 1, cell.cy));
    if (neighbor) {
      neighbor.material = 'oil';
      neighbor.fire = 6;
      for (let i = 0; i < 300; i += 1) terrainSystem(world, dt);
      console.log('steam clouds=', world.terrain.steam.length, 'water left=', world.terrain.cells.get(key)?.material);
    }
  }
}

// 5) 熔岩深浅
{
  const hazard = hazardsOf('caldera').find((h) => h.kind === 'lava')!;
  console.log('lava deep at 30%=', lavaDepthAt(hazard, hazard.radius * 0.3), 'shallow at 90%=', lavaDepthAt(hazard, hazard.radius * 0.9));
}

// 6) 辐射热
{
  const world = makeWorld();
  const hazard = hazardsOf('rift').find((h) => h.kind === 'lava')!;
  const id = world.playerId!;
  const t = world.transforms.get(id)!;
  t.x = hazard.x + hazard.radius + 120;
  t.y = hazard.y;
  console.log('radiation biome/pos', biomeAt(t), t.x.toFixed(0));
  const hp0 = world.players.get(id)!.hp;
  for (let i = 0; i < 180; i += 1) terrainSystem(world, dt);
  console.log('radiation hp', hp0, '->', world.players.get(id)!.hp.toFixed(1));
}

// 7) 串联/并联/过载
{
  const world = makeWorld();
  const levers = world.props.filter((p) => p.kind === 'lever');
  const s1 = levers.find((l) => l.label.includes('S1'))!;
  const s2 = levers.find((l) => l.label.includes('S2'))!;
  const p1 = levers.find((l) => l.label.includes('P1'))!;
  const id = world.playerId!;
  const t = world.transforms.get(id)!;
  const press = (lever: typeof s1): void => { t.x = lever.x; t.y = lever.y + 20; toggleLever(world, id); propSystem(world, dt); };
  press(s1);
  console.log('series one lever powered=', world.circuits.get('series')!.powered);
  press(s2);
  console.log('series both powered=', world.circuits.get('series')!.powered);
  press(s2);
  press(s1);
  press(p1);
  console.log('parallel one lever powered=', world.circuits.get('parallel')!.powered, 'tripped=', world.circuits.get('series')!.tripped);
  console.log('overload levers on=', levers.filter((l) => l.on).length);
}

// 8) 电磁铁吸箱
{
  const world = makeWorld();
  const p1 = world.props.find((p) => p.label === '闸刀 P1')!;
  const crate = world.props.find((p) => p.label === '铁箱')!;
  const magnet = world.props.find((p) => p.kind === 'magnet')!;
  p1.on = true;
  world.circuits.get('parallel')!.powered = true;
  magnet.powered = true;
  const x0 = crate.x;
  for (let i = 0; i < 90; i += 1) propSystem(world, dt);
  console.log('magnet crate dx=', (crate.x - x0).toFixed(1), 'dist=', Math.hypot(magnet.x - crate.x, magnet.y - crate.y).toFixed(1));
}

// 9) 柱子挡弹
{
  const world = makeWorld();
  const pillar = world.props.find((p) => p.kind === 'pillar')!;
  const enemy = spawnEnemy(world, 'ashwalker', pillar.x + 120, pillar.y);
  const p = spawnProjectile(world, { kind: 'fireball', x: pillar.x - 160, y: pillar.y, angle: 0, speed: 900, damage: 50, radius: 8, life: 2 })!;
  for (let i = 0; i < 40; i += 1) projectileSystem(world, dt);
  console.log('cover blocks=', !p.active, 'enemy hp=', world.healths.get(enemy)?.hp);
  config.physics.penetrationBase = 20;
  const p2 = spawnProjectile(world, { kind: 'fireball', x: pillar.x - 160, y: pillar.y, angle: 0, speed: 900, damage: 50, radius: 8, life: 2, penetration: 16 })!;
  for (let i = 0; i < 40; i += 1) projectileSystem(world, dt);
  console.log('high pen passes=', p2.active || (world.healths.get(enemy)?.hp ?? 0) < 46);
  config.physics.penetrationBase = 10;
}

// 10) 动能伤害
{
  const world = makeWorld();
  const id = world.playerId!;
  const t = world.transforms.get(id)!;
  const v = world.velocities.get(id)!;
  const enemy = spawnEnemy(world, 'ashwalker', t.x + 20, t.y);
  v.x = 600;
  const hp0 = world.healths.get(enemy)!.hp;
  kineticContacts(world, dt);
  console.log('kinetic damage=', (hp0 - (world.healths.get(enemy)?.hp ?? 0)).toFixed(1));
}

// 11) 推箱消耗体力
{
  const world = makeWorld();
  const id = world.playerId!;
  const t = world.transforms.get(id)!;
  const crate = world.props.find((p) => p.label === '木箱')!;
  t.x = crate.x - crate.r - 10;
  t.y = crate.y;
  const stamina0 = world.players.get(id)!.stamina;
  for (let i = 0; i < 60; i += 1) resolvePropContacts(world, dt);
  console.log('crate moved=', (crate.x - (t.x + crate.r + 10)).toFixed(1), 'stamina', stamina0, '->', world.players.get(id)!.stamina.toFixed(1));
}
