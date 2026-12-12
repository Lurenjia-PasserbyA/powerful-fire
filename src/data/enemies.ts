import rawEnemies from './enemies.json';

export interface EnemyData {
  name: string;
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  attackRange: number;
  windup: number;
  attackCooldown: number;
  xp: number;
  knockbackResist: number;
  boss?: boolean;
  summonType?: string;
  summonCount?: number;
  role?: 'melee' | 'charger' | 'caster' | 'summoner' | 'bomber';
  preferredRange?: number;
  dashSpeed?: number;
  dashDuration?: number;
  explodeRadius?: number;
  explodeDamage?: number;
  projectileDelay?: number;
  projectileRadius?: number;
  armor?: number;
  /** 质量：分离与冲量按质量反比分配，Boss 远重于小怪。 */
  mass?: number;
  /** 硬度：与投射物穿透力对抗，越高越吃穿透衰减，浅角度命中会跳弹。 */
  hardness?: number;
}

export type EnemyKey = keyof typeof rawEnemies;

export const enemies: Record<EnemyKey, EnemyData> = rawEnemies as Record<EnemyKey, EnemyData>;

export function enemyData(key: string): EnemyData {
  const data = (enemies as Record<string, EnemyData>)[key];
  if (!data) throw new Error(`未知敌人类型: ${key}`);
  return data;
}
