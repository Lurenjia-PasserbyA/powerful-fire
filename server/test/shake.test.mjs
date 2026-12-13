/**
 * 晃动闪避判定：纯函数，覆盖触发、冷却与灵敏度三档。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShakeDetector, SHAKE_THRESHOLD } from '../../dist/shared/pf-sim.mjs';

const G = 9.81;

test('静止与轻微抖动不触发', () => {
  const d = new ShakeDetector('mid');
  let fired = false;
  for (let i = 0; i < 60; i += 1) {
    fired = d.push(0, 0, G + (i % 2 === 0 ? 2 : -2), i * 16) || fired;
  }
  assert.equal(fired, false);
});

test('明显晃动触发一次闪避', () => {
  const d = new ShakeDetector('mid');
  assert.equal(d.push(0, 0, G, 0), false);
  assert.equal(d.push(0, 0, G + 30, 16), true);
});

test('冷却期内重复晃动不再触发，冷却结束后恢复', () => {
  const d = new ShakeDetector('mid');
  d.push(0, 0, G, 0);
  assert.equal(d.push(0, 0, G + 30, 100), true);
  assert.equal(d.push(0, 0, G - 30, 300), false);
  assert.equal(d.push(0, 0, G + 30, 1500), true);
});

test('灵敏度三档阈值递增，低档忽略中等晃动', () => {
  assert.ok(SHAKE_THRESHOLD.low > SHAKE_THRESHOLD.mid && SHAKE_THRESHOLD.mid > SHAKE_THRESHOLD.high);
  const spike = SHAKE_THRESHOLD.mid + 2;
  const low = new ShakeDetector('low');
  low.push(0, 0, G, 0);
  assert.equal(low.push(0, 0, G + spike, 16), false);
  const high = new ShakeDetector('high');
  high.push(0, 0, G, 0);
  assert.equal(high.push(0, 0, G + spike, 16), true);
});

test('重力归一化为 1 的设备也能识别', () => {
  const d = new ShakeDetector('mid');
  d.push(0, 0, 1, 0);
  assert.equal(d.push(0, 0, 2.9, 16), true);
});
