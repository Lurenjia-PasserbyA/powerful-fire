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

test('Backlog FR-18：小型敌人死亡生成布娃娃刚体，同屏最多 8 具且会淡出', () => {
  const { world } = makeWorld();
  assert.equal(sim.ragdollsOf(world).length, 0);
  for (let i = 0; i < 11; i += 1) {
    const id = sim.spawnEnemy(world, 'ashwalker', 420 + i * 12, 420);
    world.healths.get(id).hp = 1;
    sim.applyDamage(world, id, 999, { kind: 'hit', silent: true });
  }
  const rags = sim.ragdollsOf(world);
  assert.ok(rags.length > 0, '击杀小型敌人应产生布娃娃');
  assert.ok(rags.length <= 8, `布娃娃数量应 ≤8，实际 ${rags.length}`);
  const startX = rags[rags.length - 1].x;
  run(world, 0.4);
  assert.ok(sim.ragdollsOf(world).length <= 8);
  // 2.4s 后淡出清空
  run(world, 3.2);
  assert.equal(sim.ragdollsOf(world).length, 0, '超过生命周期后布娃娃应被清理');
  void startX;
});

test('Backlog FR-55：声呐脉冲持续 2s、冷却 8s', () => {
  const { world, playerId } = makeWorld();
  place(world, playerId, 500, 900);
  assert.equal(sim.sonarPulseOf(world, playerId), null);
  assert.equal(sim.triggerSonar(world, playerId), true);
  const pulse = sim.sonarPulseOf(world, playerId);
  assert.ok(pulse, '触发后应立即出现脉冲');
  assert.ok(pulse.progress >= 0 && pulse.progress <= 1);
  run(world, 1.0);
  const mid = sim.sonarPulseOf(world, playerId);
  assert.ok(mid && mid.progress > 0.3, '1 秒后波前应前进');
  run(world, 1.2);
  assert.equal(sim.sonarPulseOf(world, playerId), null, '2 秒后脉冲应结束');
  // 冷却期间再次触发不应开启新脉冲
  sim.triggerSonar(world, playerId);
  assert.equal(sim.sonarPulseOf(world, playerId), null, '冷却 8 秒内不应再次开启');
  run(world, 6.2);
  sim.triggerSonar(world, playerId);
  assert.ok(sim.sonarPulseOf(world, playerId), '冷却结束后可再次触发');
  assert.equal(world.physicsSeen.has('sonar'), true);
});

test('Backlog FR-17 锁链：缠住 ≤2s 限制移动，受伤可提前打断', () => {
  const { world, playerId } = makeWorld();
  const chain = world.props.find((p) => p.kind === 'chain');
  assert.ok(chain, '应存在锁链机关');
  place(world, playerId, chain.x + 10, chain.y);
  run(world, DT * 2);
  assert.ok(sim.chainOf(world, playerId), '踩到锁链应被缠住');
  const player = world.players.get(playerId);
  assert.ok(player.envSlow <= 0.25, `被缠住应大幅减速，实际 envSlow=${player.envSlow}`);
  assert.equal(world.physicsSeen.has('chain'), true);
  // 受伤挣脱：先清掉无敌帧避免被挡住
  player.invulnerable = 0;
  const hpBefore = player.hp;
  sim.damagePlayer(world, 15, playerId);
  assert.ok(player.hp < hpBefore);
  run(world, DT * 2);
  assert.equal(sim.chainOf(world, playerId), null, '受到伤害后应挣脱锁链');
  // 自动超时：等待冷却后再次缠住，2.1 秒后自动松开
  place(world, playerId, chain.x + 10, chain.y);
  run(world, 3.2);
  place(world, playerId, chain.x + 10, chain.y);
  run(world, DT * 2);
  assert.ok(sim.chainOf(world, playerId), '冷却后可再次被缠住');
  run(world, 2.2);
  assert.equal(sim.chainOf(world, playerId), null, '超过 2 秒应自动松开');
});

test('Backlog FR-31 尖刺陷阱：小接触面积压强翻倍', () => {
  const { world, playerId } = makeWorld();
  const spike = world.props.find((p) => p.kind === 'spike');
  assert.ok(spike, '应存在尖刺陷阱');
  const player = world.players.get(playerId);
  player.invulnerable = 0;
  const hpBefore = player.hp;
  place(world, playerId, spike.x, spike.y);
  run(world, DT * 2);
  const lost = hpBefore - player.hp;
  assert.ok(lost >= 20, `尖刺应造成 2 倍（约 28）伤害，实际 ${lost.toFixed(1)}`);
  assert.equal(world.physicsSeen.has('spike'), true);
});