import type { GameWorld } from './world';
import type { EntityId } from '../types';

/** 敌人死亡回调（避免 damage.ts 与 hardcore.ts 循环依赖）。 */
export type EnemyDeathHook = (world: GameWorld, id: EntityId, x: number, y: number, type: string, radius: number, boss: boolean) => void;

const hooks: EnemyDeathHook[] = [];

export function onEnemyDeath(hook: EnemyDeathHook): void {
  hooks.push(hook);
}

export function emitEnemyDeath(
  world: GameWorld,
  id: EntityId,
  x: number,
  y: number,
  type: string,
  radius = 16,
  boss = false,
): void {
  for (const hook of hooks) {
    try { hook(world, id, x, y, type, radius, boss); } catch { /* ignore */ }
  }
}