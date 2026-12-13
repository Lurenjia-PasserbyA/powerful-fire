import { config } from '../data/config';
import type { Vec2 } from '../types';
import type { GameWorld } from './world';

export interface TeleportCheck {
  ok: boolean;
  message: string;
  /** 目标点；回基地时由服务端/本地统一改写到基地出生点。 */
  target: Vec2;
  /** 需要引导的秒数；普通传送为 0，回基地为 3。 */
  delay: number;
  cost: number;
  cooldown: number;
}

export const TELEPORT_COOLDOWN = 12;
export const TELEPORT_STAMINA_RATIO = 0.8;
export const TELEPORT_BASE_DELAY = 3;

export function inBaseArea(point: Vec2): boolean {
  return (
    point.x >= config.base.x &&
    point.x <= config.base.x + config.base.width &&
    point.y >= config.base.y &&
    point.y <= config.base.y + config.base.height
  );
}

function clampTarget(target: Vec2): Vec2 {
  const margin = config.player.radius + 4;
  return {
    x: Math.max(margin, Math.min(config.world.width - margin, target.x)),
    y: Math.max(margin, Math.min(config.world.height - margin, target.y)),
  };
}

/** 传送前置校验：体力、冷却、存活状态与目标位置。 */
export function checkTeleport(world: GameWorld, id: number | null, rawTarget: Vec2, base: boolean): TeleportCheck {
  const player = id !== null ? world.players.get(id) : undefined;
  const target = base ? { ...config.base.spawn } : clampTarget(rawTarget);
  // 回基地是保底撤离：不额外扣体力，但仍受 12s 冷却与 3s 引导限制。
  const cost = base ? 0 : Math.max(1, Math.round((player?.staminaMax ?? config.stamina.max) * TELEPORT_STAMINA_RATIO));
  if (!player) {
    return { ok: false, message: '玩家未就绪', target, delay: 0, cost, cooldown: TELEPORT_COOLDOWN };
  }
  if (player.hp <= 0) {
    return { ok: false, message: '阵亡状态无法传送', target, delay: 0, cost, cooldown: TELEPORT_COOLDOWN };
  }
  if (player.teleportCooldown > 0) {
    return {
      ok: false,
      message: `传送冷却中 ${player.teleportCooldown.toFixed(1)}s`,
      target,
      delay: 0,
      cost,
      cooldown: TELEPORT_COOLDOWN,
    };
  }
  if (player.stamina < cost) {
    return {
      ok: false,
      message: `体力不足：需要 ${cost}，当前 ${Math.floor(player.stamina)}`,
      target,
      delay: 0,
      cost,
      cooldown: TELEPORT_COOLDOWN,
    };
  }
  return { ok: true, message: '', target, delay: base ? TELEPORT_BASE_DELAY : 0, cost, cooldown: TELEPORT_COOLDOWN };
}

/** 真正落点：扣体力、进入冷却、清零速度并移动到目标。 */
export function commitTeleport(world: GameWorld, id: number | null, target: Vec2, cost: number): boolean {
  const player = id !== null ? world.players.get(id) : undefined;
  const transform = id !== null ? world.transforms.get(id) : undefined;
  const velocity = id !== null ? world.velocities.get(id) : undefined;
  if (!player || !transform || !velocity) return false;
  player.stamina = Math.max(0, player.stamina - cost);
  player.staminaDelay = config.stamina.regenDelay;
  player.teleportCooldown = TELEPORT_COOLDOWN;
  player.dodgeTimer = 0;
  velocity.x = 0;
  velocity.y = 0;
  transform.x = target.x;
  transform.y = target.y;
  transform.prevX = target.x;
  transform.prevY = target.y;
  world.bus.emit('player:teleport', { x: target.x, y: target.y });
  return true;
}
