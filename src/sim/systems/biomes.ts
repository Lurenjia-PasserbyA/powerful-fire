import { biomeAtSafe, biomeDef, hazardAt } from '../../data/biomes';
import { damagePlayer } from './damage';
import { lavaDepthAt } from '../terrain';
import type { GameWorld } from '../world';

/**
 * 群系系统：写入玩家所在群系、雾区减速、岩浆持续伤害，并在本地玩家跨群系时播报。
 * 环境伤害按 0.5s 结算，避免 60Hz 刷屏伤害数字。
 */
export function biomeSystem(world: GameWorld, dt: number): void {
  world.hazardTimer -= dt;
  const applyHazardDamage = world.hazardTimer <= 0;
  if (applyHazardDamage) world.hazardTimer = 0.5;

  for (const id of world.players.keys()) {
    const transform = world.transforms.get(id);
    const player = world.players.get(id);
    if (!transform || !player) continue;
    const biome = biomeAtSafe(transform);
    player.biome = biome;
    const hazard = hazardAt(transform, biome);
    player.envSlow =
      hazard?.kind === 'fog' || hazard?.kind === 'crystal'
        ? hazard.slow ?? 1
        : hazard?.kind === 'lava'
          ? 0.65
          : 1;
    player.envImpactCooldown = Math.max(0, (player.envImpactCooldown ?? 0) - dt);
    if (applyHazardDamage && (hazard?.kind === 'lava' || hazard?.kind === 'crystal') && hazard.dps) {
      if (hazard.kind === 'lava') {
        // 熔岩分浅/深：外层 5 DPS，内层 18 DPS。
        const distance = Math.hypot(transform.x - hazard.x, transform.y - hazard.y);
        const deep = lavaDepthAt(hazard, distance) === 'deep';
        damagePlayer(world, (deep ? 18 : 5) * 0.5, id);
      } else {
        damagePlayer(world, hazard.dps * 0.5, id);
      }
    }
    // 环境致死：被冲量高速推进熔岩时额外结算一次撞击伤害（15% 最大生命）。
    if (hazard?.kind === 'lava') {
      const velocity = world.velocities.get(id);
      const knockback = world.knockbacks.get(id);
      const speed = Math.hypot(
        (velocity?.x ?? 0) + (knockback?.x ?? 0),
        (velocity?.y ?? 0) + (knockback?.y ?? 0),
      );
      if (speed > world.config.physics.lavaImpactSpeed && (player.envImpactCooldown ?? 0) <= 0) {
        player.envImpactCooldown = 2;
        damagePlayer(world, player.maxHp * world.config.physics.lavaImpactDamage, id);
        world.bus.emit('fx:impact', { x: transform.x, y: transform.y, power: 1.4 });
      }
    }
  }

  if (world.playerId === null) return;
  const transform = world.transforms.get(world.playerId);
  if (!transform) return;
  const biome = biomeAtSafe(transform);
  if (biome === world.biomeId) return;
  world.biomeId = biome;
  const def = biomeDef(biome);
  world.biomeName = def.name;
  world.bus.emit('biome:enter', { id: biome, name: def.name });
}
