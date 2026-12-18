import test from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../../dist/shared/pf-sim.mjs';

const SIM_KEYS = [
  'lever', 'overload', 'magnet', 'arc', 'crate', 'kinetic', 'steam', 'pressure', 'melt', 'radiation',
  'collapse', 'barrel', 'plate', 'pendulum', 'spring', 'crowbar', 'pulley', 'buoyancy', 'static',
];

test('Education Edition：知识卡覆盖全部物理现象，公式/实验步骤非空', () => {
  const ids = new Set(sim.KNOWLEDGE.map((entry) => entry.id));
  for (const key of SIM_KEYS) assert.equal(ids.has(key), true, `缺少知识卡：${key}`);
  for (const entry of sim.KNOWLEDGE) {
    assert.ok(entry.formula.length > 0, `${entry.id} 缺少公式`);
    assert.ok(entry.experiment.length > 0, `${entry.id} 缺少实验步骤`);
    assert.ok(entry.grade.length > 0, `${entry.id} 缺少学段`);
    assert.ok(entry.xp > 0, `${entry.id} 缺少 XP`);
  }
});

test('Education Edition：实验任务与知识卡一一对应，且不含问答选项', () => {
  const knowledgeIds = new Set(sim.KNOWLEDGE.map((entry) => entry.id));
  const questIds = new Set();
  for (const quest of sim.QUESTS) {
    assert.equal(questIds.has(quest.id), false, `任务 id 重复：${quest.id}`);
    questIds.add(quest.id);
    assert.equal(knowledgeIds.has(quest.knowledgeId), true, `任务 ${quest.id} 指向未知知识卡 ${quest.knowledgeId}`);
    assert.ok(quest.goal.length > 0);
    assert.equal('choices' in quest, false);
    assert.equal('answer' in quest, false);
  }
});

test('Education Edition：触发物理现象即完成任务（做中学，不答题）', () => {
  const world = sim.createGameWorld({ registry: sim.buildRegistry(), seed: 1 });
  const progress = { completed: new Set(), pending: 0 };
  assert.equal(sim.evaluateEducation(world, progress).length, 0, '什么都没做时不应完成任务');
  world.physicsSeen.add('spring');
  world.physicsSeen.add('crowbar');
  world.circuits.get('series').powered = true;
  const newly = sim.evaluateEducation(world, progress);
  const ids = newly.map((quest) => quest.id).sort();
  assert.deepEqual(ids, ['circuit-series', 'crowbar', 'spring']);
  // 再评估不会重复完成
  assert.equal(sim.evaluateEducation(world, progress).length, 0);
});
