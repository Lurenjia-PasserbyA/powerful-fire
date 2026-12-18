import type { GameWorld } from '../sim/world';
import { KNOWLEDGE_BY_ID } from './knowledge';

/**
 * Education Edition 实验任务：每张知识卡对应一个"做出来就解锁"的目标，
 * 不答题、不选选项，只检查游戏世界里的真实物理状态。
 */
export interface EduQuest {
  id: string;
  knowledgeId: string;
  title: string;
  goal: string;
  /** 完成后奖励的 XP（0 表示只解锁知识卡） */
  xp: number;
  check: (world: GameWorld) => boolean;
}

export function createDefaultQuests(entries: Array<{ id: string; title: string; experiment: string; xp: number }>): EduQuest[] {
  return entries.map((entry) => ({
    id: entry.id,
    knowledgeId: entry.id,
    title: entry.title,
    goal: entry.experiment,
    xp: entry.xp,
    check: (world: GameWorld) => world.physicsSeen.has(entry.id),
  }));
}

export const QUESTS: EduQuest[] = [
  ...createDefaultQuests(Object.values(KNOWLEDGE_BY_ID)),
  {
    id: 'circuit-series',
    knowledgeId: 'lever',
    title: '让串联电路通电',
    goal: '把 S1 与 S2 都合上，直到串联电极亮起电弧。',
    xp: 20,
    check: (world: GameWorld) => Boolean(world.circuits.get('series')?.powered),
  },
  {
    id: 'circuit-parallel',
    knowledgeId: 'lever',
    title: '让并联电路通电',
    goal: '合上任一并联闸刀 P1 或 P2。',
    xp: 20,
    check: (world: GameWorld) => Boolean(world.circuits.get('parallel')?.powered),
  },
];

export interface EducationProgress {
  completed: Set<string>;
  /** 尚未领取的知识卡 XP 总数（用于 HUD 显示） */
  pending: number;
}

/** 推进任务检查，返回本次新完成的任务（由调用方发放 XP 与提示）。 */
export function evaluateEducation(world: GameWorld, progress: EducationProgress): EduQuest[] {
  const newly: EduQuest[] = [];
  for (const quest of QUESTS) {
    if (progress.completed.has(quest.id)) continue;
    let done = false;
    try {
      done = quest.check(world);
    } catch {
      done = false;
    }
    if (!done) continue;
    progress.completed.add(quest.id);
    newly.push(quest);
  }
  return newly;
}