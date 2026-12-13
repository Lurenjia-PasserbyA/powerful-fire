import type { GameWorld } from '../world';
import { resolveOverlaps } from '../../physics/bodies';

/**
 * 物理系统：在位移积分之后解一次实体重叠。
 * 只做位置修正，不接管速度，所以不影响现有的移动手感与击退曲线。
 */
export function physicsSystem(world: GameWorld): void {
  resolveOverlaps(world);
}
