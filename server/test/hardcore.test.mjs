import test from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../../dist/shared/pf-sim.mjs';

const DT = 1 / 60;

function makeWorld() {
  const world = sim.createGameWorld({ registry: sim.buildRegistry(), seed: 4242 });
  const playerId = sim.spawnPlayer(world);
  return { world, playerId };
}

function place(world, id, x, y) {
  const t = world.transforms.get(id);
  t.x = x;
  t.y = y;
  t.prevX = x;
  t.prevY = y;
}

function run(world, seconds) {
  const steps = Math.ceil(seconds / DT);
  for (let i = 0; i < steps; i += 1) sim.tickWorld(world, DT);
}

test('硬核物理：弹簧板蓄力 0.5s 后把玩家弹起（顶点约 300px）', () => {
  const { world, playerId } = makeWorld();
  const spring = world.props.find((p) => p.kind === 'spring');
  assert.ok(spring, '应存在弹簧板');
  place(world, playerId, spring.x, spring.y);
  // 站在弹簧板上 0.4s 还没蓄满
  run(world, 0.4);
  assert.equal(sim.jumpHeightOf(world, playerId), 0, '蓄力不足 0.5s 不应弹起');
  let maxZ = 0;
  for (let i = 0; i < 120; i += 1) {
    sim.tickWorld(world, DT);
    maxZ = Math.max(maxZ, sim.jumpHeightOf(world, playerId));
    place(world, playerId, spring.x, spring.y);
  }
  assert.ok(maxZ > 250 && maxZ <= 320, `弹起顶点应接近 300px，实际 ${maxZ.toFixed(1)}`);
  assert.equal(world.physicsSeen.has('spring'), true);
});

test('硬核物理：岩柱被击断 → 0.6s 预警 → 塌落并改变碰撞体（FR-16）', () => {
  const { world } = makeWorld();
  const pillar = world.props.find((p) => p.kind === 'pillar');
  assert.ok(pillar);
  const r0 = pillar.r;
  sim.damagePillar(world, pillar.id, 10);
  assert.equal(sim.isPropBroken(world, pillar.id), false, '小伤害不应打断');
  sim.damagePillar(world, pillar.id, 999);
  // 预警期内还没塌
  run(world, 0.3);
  assert.equal(sim.isPropBroken(world, pillar.id), false, '0.3s 时仍在预警');
  run(world, 0.5);
  assert.equal(sim.isPropBroken(world, pillar.id), true, '0.6s 后应塌落');
  assert.ok(pillar.r < r0 * 0.6, '塌落后碰撞半径应缩小为碎块');
  assert.equal(pillar.hardness, 0, '塌落后不再挡弹');
  assert.equal(world.physicsSeen.has('collapse'), true);
});

test('硬核物理：爆桶推动 200px 后点燃引信并爆炸（FR-17）', () => {
  const { world } = makeWorld();
  const barrel = world.props.find((p) => p.kind === 'barrel');
  assert.ok(barrel);
  sim.setBarrelTravel(world, barrel.id, 199);
  run(world, 0.2);
  assert.equal(sim.isPropBroken(world, barrel.id), false, '不足 200px 不应点燃');
  sim.setBarrelTravel(world, barrel.id, 201);
  run(world, 0.2);
  assert.equal(world.physicsSeen.has('barrel'), true, '超过 200px 应点燃引信');
  assert.equal(sim.isPropBroken(world, barrel.id), false, '引信期间还没爆');
  run(world, 2.4);
  assert.equal(sim.isPropBroken(world, barrel.id), true, '引信烧完应爆炸');
  assert.equal(barrel.r, 6, '爆后只剩残骸');
});

test('硬核物理：压力板被箱子/重物压住才触发（FR-17）', () => {
  const { world, playerId } = makeWorld();
  const plate = world.props.find((p) => p.kind === 'plate');
  const crate = world.props.find((p) => p.kind === 'crate');
  assert.ok(plate && crate);
  // 玩家站上去也会触发（轻量校验）；先把玩家挪开
  place(world, playerId, 250, 320);
  run(world, 0.1);
  assert.equal(plate.powered, false, '没有重物时压力板不通电');
  crate.x = plate.x;
  crate.y = plate.y;
  run(world, 0.1);
  assert.equal(plate.powered, true, '重物压住时压力板应通电');
  assert.equal(world.physicsSeen.has('plate'), true);
  crate.x = plate.x + 400;
  run(world, 0.1);
  assert.equal(plate.powered, false, '重物移开后复位');
});

test('硬核物理：撬棍支点距离影响体力消耗，1.2s 后撬开（FR-34）', () => {
  const { world, playerId } = makeWorld();
  const crowbar = world.props.find((p) => p.kind === 'crowbar');
  assert.ok(crowbar);
  const player = world.players.get(playerId);
  const staminaMax = player.staminaMax;

  // 站在左侧（支点远离重物）：费力档
  place(world, playerId, crowbar.x - 40, crowbar.y);
  player.stamina = staminaMax;
  assert.equal(sim.interactHardcoreProp(world, playerId), true);
  const farCost = staminaMax - player.stamina;
  // 取消任务，换右侧再试
  sim.hardcoreState(world).crowbar.clear();
  place(world, playerId, crowbar.x + 40, crowbar.y);
  player.stamina = staminaMax;
  assert.equal(sim.interactHardcoreProp(world, playerId), true);
  const nearCost = staminaMax - player.stamina;
  assert.ok(farCost >= nearCost * 1.4 - 0.01, `两档体力消耗差应 ≥40%：近 ${nearCost} / 远 ${farCost}`);

  assert.equal(crowbar.on, false, '撬动需要反馈时间');
  run(world, 0.6);
  assert.equal(crowbar.on, false, '0.6s 时仍在撬动');
  run(world, 0.8);
  assert.equal(crowbar.on, true, '1.2s 后撬开');
  assert.equal(world.physicsSeen.has('crowbar'), true);
});

test('硬核物理：动滑轮 1.5s 后吊灯砸落造成范围伤害（FR-35）', () => {
  const { world, playerId } = makeWorld();
  const pulley = world.props.find((p) => p.kind === 'pulley');
  assert.ok(pulley);
  place(world, playerId, pulley.x + 40, pulley.y);
  assert.equal(sim.interactHardcoreProp(world, playerId), true);
  run(world, 1.0);
  assert.equal(pulley.on, false, '拉绳时间未到');
  run(world, 0.8);
  assert.equal(pulley.on, true, '1.5s 后吊灯砸落');
  assert.equal(world.physicsSeen.has('pulley'), true);
});

test('硬核物理：持续移动 6s 蓄满静电，开火附带 40% 伤害后恢复（FR-54）', () => {
  const { world, playerId } = makeWorld();
  const player = world.players.get(playerId);
  const baseMult = player.damageMult;
  world.input.move.x = 1;
  world.input.move.y = 0;
  // 保持在地图内：每 0.2s 复位位置，速度不受影响
  const start = world.transforms.get(playerId);
  for (let i = 0; i < Math.ceil(6.3 / DT); i += 1) {
    sim.tickWorld(world, DT);
    const t = world.transforms.get(playerId);
    if (i % 12 === 0) { t.x = 300 + (i % 60); t.y = 320; }
  }
  const state = sim.hardcoreState(world);
  assert.equal(state.staticReady.has(playerId), true, '6s 后应蓄满静电');
  assert.equal(world.physicsSeen.has('static'), true);

  world.input.fireHeld = true;
  sim.tickWorld(world, DT);
  assert.ok(Math.abs(player.damageMult - baseMult * 1.4) < 1e-6, '开火瞬间应附加 40% 伤害倍率');
  world.input.fireHeld = false;
  run(world, 0.8);
  assert.ok(Math.abs(player.damageMult - baseMult) < 1e-6, '0.6s 后倍率应恢复');
  void start;
});