/**
 * 共享模拟层的唯一公开入口。
 *
 * 浏览器主线程、Web Worker 局域网宿主与 Node 权威服务端都必须从这里取世界与步进函数，
 * 不允许任何一端绕过它直接引用 internal 模块，以免三端行为漂移。
 * 本文件及其依赖禁止触碰 DOM / Pixi / window 等宿主 API。
 */
export { createGameWorld, type GameWorld } from './sim/world';
export { tickWorld } from './sim/tick';
export { spawnPlayer, spawnRemotePlayer, spawnEnemy } from './sim/spawn';
export { applyDamage, damagePlayer } from './sim/systems/damage';
export { buildRegistry } from './skills/registry';
export { enemyData } from './data/enemies';
export { skills } from './data/skills';
export { config } from './data/config';
export type { GameConfig } from './data/config';
export type { EntityId, Vec2 } from './types';
export { ShakeDetector, SHAKE_THRESHOLD, SHAKE_COOLDOWN_MS } from './input/shake';
export type { ShakeSensitivity } from './input/shake';

/** 权威服务端需要的玩法操作（购买 / 升级 / 传送 / 机关交互）。 */
export { buySkill } from './sim/systems/economy';
export { applyUpgrade, upgradeKinds, upgradeCost, upgradeLevel, upgradeMaxLevel, upgradeLabel } from './sim/upgrades';
export type { UpgradeKind } from './sim/upgrades';
export {
  checkTeleport,
  commitTeleport,
  inBaseArea,
  TELEPORT_COOLDOWN,
  TELEPORT_STAMINA_RATIO,
  TELEPORT_BASE_DELAY,
} from './sim/teleport';
export { toggleLever, nearestLever } from './sim/props';
export { isInBase } from './sim/base';
export { controlInput, alivePlayers } from './sim/player-input';
/** 硬核物理层（M5）：坍塌 / 弹簧 / 爆桶 / 撬棍 / 滑轮 / 浮力 / 静电。 */
export {
  hardcoreState,
  hardcoreSystem,
  jumpHeightOf,
  pendulumAngleOf,
  damagePillar,
  interactHardcoreProp,
  isPropBroken,
  barrelTravelOf,
  setBarrelTravel,
  buoyancySinkOf,
  ragdollsOf,
  sonarPulseOf,
  triggerSonar,
  chainOf,
} from './sim/hardcore';
export type { Ragdoll } from './sim/hardcore';

/** Education Edition：知识卡与实验任务（纯数据 + 纯检查函数）。 */
export { KNOWLEDGE, KNOWLEDGE_BY_ID } from './education/knowledge';
export type { KnowledgeEntry } from './education/knowledge';
export { QUESTS, evaluateEducation, createDefaultQuests } from './education/quests';
export type { EduQuest, EducationProgress } from './education/quests';
