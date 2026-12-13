/**
 * M1 验收：共享模拟层能否在无 DOM 的 Node 里独立跑起来，且同种子同输入完全一致。
 * 这里只依赖 dist/shared/pf-sim.mjs，不 import 任何 ui/render 代码。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameWorld, tickWorld, spawnPlayer, buildRegistry, config } from '../../dist/shared/pf-sim.mjs';

const DT = 1 / 60;

function runScript(seed, steps) {
  const registry = buildRegistry();
  const world = createGameWorld({ registry, seed });
  // 出生点默认在基地安全区内，刷怪会被暂停；无头测试固定生成到野外，才能覆盖战斗链路
  const playerId = spawnPlayer(world, {
    x: config.base.spawn.x + 1300,
    y: config.base.spawn.y + 1200,
  });
  for (let i = 0; i < steps; i += 1) {
    // 固定脚本输入：四个方向轮转 + 周期性开火/闪避，覆盖移动、瞄准、施法、刷怪、物理分支。
    // 用短周期方向块而不是大圈绕行，避免玩家绕回基地导致刷怪暂停。
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const [dx, dy] = dirs[Math.floor(i / 90) % 4];
    world.input.move.x = dx * 0.6;
    world.input.move.y = dy * 0.6;
    world.input.pointerLogical.x = 640 + dx * 200;
    world.input.pointerLogical.y = 360 + dy * 200;
    world.input.fireHeld = i % 7 < 4;
    world.input.dodgePressed = i % 97 === 0;
    world.input.ultPressed = i % 211 === 0;
    tickWorld(world, DT);
  }
  return digest(world, playerId);
}

function digest(world, playerId) {
  let sx = 0;
  let sy = 0;
  for (const [, t] of world.transforms.entries()) {
    sx += t.x;
    sy += t.y;
  }
  const player = world.transforms.get(playerId);
  const playerState = world.players.get(playerId);
  return {
    elapsed: Number(world.elapsed.toFixed(6)),
    entities: world.transforms.size,
    enemies: world.enemies.size,
    projectiles: world.projectiles.length,
    kills: world.progress.kills,
    sumX: Number(sx.toFixed(4)),
    sumY: Number(sy.toFixed(4)),
    playerX: Number((player?.x ?? 0).toFixed(4)),
    playerY: Number((player?.y ?? 0).toFixed(4)),
    hp: Number((playerState?.hp ?? 0).toFixed(4)),
  };
}

test('无头世界可以独立步进 900 帧', () => {
  const d = runScript(20261213, 900);
  assert.equal(d.elapsed, 15);
  assert.ok(d.entities > 1, '野外应刷出敌人');
  assert.ok(d.enemies > 0, '15 秒内应至少存在一波敌人');
  assert.ok(d.projectiles >= 0);
  assert.ok(Number.isFinite(d.playerX) && Number.isFinite(d.playerY));
});

test('同种子同输入两次运行结果逐字段一致', () => {
  const a = runScript(424242, 600);
  const b = runScript(424242, 600);
  assert.deepEqual(a, b);
});

test('不同种子产生不同的世界演化', () => {
  const a = runScript(1, 600);
  const b = runScript(2, 600);
  assert.notDeepEqual(a, b);
});
