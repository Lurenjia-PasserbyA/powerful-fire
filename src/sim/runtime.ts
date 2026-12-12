import type { Rng } from '../core/rng';
import type { SkillData } from '../data/skills';
import type { EntityId, Vec2 } from '../types';
import type { GameWorld } from './world';

export type ProjectileKind = 'fireball' | 'rocket' | 'baguette' | 'nail' | 'ghost' | 'ult' | 'boomerang';

export interface Projectile {
  active: boolean;
  serial?: number;
  /** 造成该投射物的玩家，用于伤害加成、击杀归属与回旋返回。 */
  ownerId?: number | null;
  kind: ProjectileKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  speed: number;
  life: number;
  radius: number;
  damage: number;
  pierce: number;
  /** 穿透力：与目标硬度对抗，决定伤害衰减与是否被挡。 */
  penetration: number;
  /** 已经命中的目标数量，用于贯穿衰减与三目标上限。 */
  hitCount: number;
  /** 剩余跳弹次数。 */
  bounceLeft: number;
  hitIds: EntityId[];
  explodeRadius: number;
  explodeDamage: number;
  chain: number;
  chainFalloff: number;
  splitAfter: number;
  splitCount: number;
  splitTimer: number;
  homing: number;
  ignite: number;
  flammable: number;
  corroding: number;
  knockback: number;
  spin: number;
  scale: number;
  angle: number;
  boomerang: boolean;
  boomerangOut: number;
  originX: number;
  originY: number;
  maxTravel: number;
}

export type AreaKind =
  | 'pool'
  | 'wall'
  | 'pillar'
  | 'rain'
  | 'meteor'
  | 'telegraph'
  | 'slash'
  | 'dash'
  | 'beam';

export interface Area {
  active: boolean;
  serial?: number;
  ownerId?: number | null;
  kind: AreaKind;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  radius: number;
  life: number;
  maxLife: number;
  dps: number;
  tickTimer: number;
  ignite: number;
  damage: number;
  applied: boolean;
  delay: number;
  /** 敌方区域：伤害玩家而不是敌人。 */
  hostile?: boolean;
}

export interface XpOrb {
  active: boolean;
  serial?: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  value: number;
  life: number;
  attracted: boolean;
}

export type DamageKind = 'hit' | 'crit' | 'burn' | 'explosion';

export interface DamageNumber {
  active: boolean;
  x: number;
  y: number;
  amount: number;
  kind: DamageKind;
  life: number;
  maxLife: number;
}

export interface CastContext {
  caster: EntityId;
  origin: Vec2;
  aim: Vec2;
  world: GameWorld;
  rng: Rng;
}

export type Behavior = (ctx: CastContext, data: SkillData) => void;
