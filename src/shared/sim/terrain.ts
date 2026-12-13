import { biomeAt, hazardsOf, ZONES, type Hazard } from '../data/biomes';
import type { GameWorld } from './world';
import { applyDamage, damagePlayer } from './systems/damage';
import { sendNotice } from './systems/notice';

/**
 * 地面材质与热系统（M3 环境层）。
 *
 * 世界按 160px 网格保存"特殊格"：冰、泥、油、水。石地不存格，查不到即石地。
 * 火只在油/泥上持续燃烧，向相邻油格蔓延；烧完变石地；冰受热融成水，火遇到水产生蒸汽。
 * 所有状态都在主机权威步内推进，客机只收快照与视觉事件。
 */

export type Material = 'stone' | 'ice' | 'mud' | 'oil' | 'water' | 'ramp_up' | 'ramp_down';

export const TERRAIN_CELL = 160;

export interface TerrainCell {
  cx: number;
  cy: number;
  material: Material;
  /** 0–1，石地残温用于"熄灭后仍烫 4 秒"。 */
  heat: number;
  /** 剩余燃烧秒数。 */
  fire: number;
  /** 冰的融化进度，>1 变水。 */
  melt: number;
}

export interface SteamCloud {
  x: number;
  y: number;
  life: number;
  max: number;
}

export interface TerrainState {
  cells: Map<string, TerrainCell>;
  steam: SteamCloud[];
  /** 环境伤害结算节流累加器，避免每帧不足 1 点被丢弃。 */
  tick: number;
  /** 材质变化时自增，渲染层据此重建静态图层。 */
  version: number;
}

export function cellKey(cx: number, cy: number): string {
  return cx + ':' + cy;
}

function hash2(x: number, y: number, seed: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + seed * 0.017) * 43758.5453;
  return v - Math.floor(v);
}

export function createTerrain(seed: number, width: number, height: number): TerrainState {
  const cells = new Map<string, TerrainCell>();
  const cols = Math.ceil(width / TERRAIN_CELL);
  const rows = Math.ceil(height / TERRAIN_CELL);

  const paint = (cx: number, cy: number, material: Material): void => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
    const x = cx * TERRAIN_CELL + TERRAIN_CELL / 2;
    const y = cy * TERRAIN_CELL + TERRAIN_CELL / 2;
    // 基地周围保持石地，避免安全区被油/冰覆盖
    if (x < 620 && y < 620) return;
    const key = cellKey(cx, cy);
    const existing = cells.get(key);
    if (existing && existing.material !== 'mud') return;
    cells.set(key, { cx, cy, material, heat: 0, fire: 0, melt: 0 });
  };

  const patch = (cx: number, cy: number, radius: number, material: Material, seedOffset: number): void => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.hypot(dx, dy) > radius + 0.15) continue;
        if (hash2(cx + dx, cy + dy, seed + seedOffset) < 0.15) continue;
        paint(cx + dx, cy + dy, material);
      }
    }
  };

  // 每个群系在自己的矩形里铺片，保证冰/油/泥一定会被玩家遇到。
  for (const zone of ZONES) {
    const x0 = Math.floor(zone.x / TERRAIN_CELL);
    const y0 = Math.floor(zone.y / TERRAIN_CELL);
    const w = Math.floor(zone.width / TERRAIN_CELL);
    const h = Math.floor(zone.height / TERRAIN_CELL);
    const spot = (i: number, salt: number): { cx: number; cy: number } => ({
      cx: x0 + Math.floor(hash2(i, salt, seed) * w),
      cy: y0 + Math.floor(hash2(i, salt + 1, seed) * h),
    });
    if (zone.id === 'crystal') {
      for (let i = 0; i < 34; i += 1) {
        const p = spot(i, 11);
        patch(p.cx, p.cy, 2 + Math.floor(hash2(i, 13, seed) * 2), 'ice', 17);
      }
    }
    if (zone.id === 'grove' || zone.id === 'ember' || zone.id === 'rift') {
      for (let i = 0; i < 24; i += 1) {
        const p = spot(i, 21);
        patch(p.cx, p.cy, 1 + Math.floor(hash2(i, 23, seed) * 2), 'oil', 27);
      }
    }
    if (zone.id === 'ember' || zone.id === 'rift') {
      for (let i = 0; i < 10; i += 1) {
        const p = spot(i, 41);
        patch(p.cx, p.cy, 1, i % 2 === 0 ? 'ramp_up' : 'ramp_down', 47);
      }
    }
    if (zone.id === 'grove' || zone.id === 'ember') {
      for (let i = 0; i < 14; i += 1) {
        const p = spot(i, 31);
        patch(p.cx, p.cy, 1 + Math.floor(hash2(i, 33, seed) * 2), 'mud', 37);
      }
    }
  }
  return { cells, steam: [], tick: 0, version: 1 };
}

export function cellAt(state: TerrainState, x: number, y: number): TerrainCell | null {
  return state.cells.get(cellKey(Math.floor(x / TERRAIN_CELL), Math.floor(y / TERRAIN_CELL))) ?? null;
}

export function materialAt(state: TerrainState, x: number, y: number): Material {
  return cellAt(state, x, y)?.material ?? 'stone';
}

/** 摩擦系数：刹车与转向按这个比例缩放，冰面几乎不减速。 */
export function frictionOf(material: Material): number {
  switch (material) {
    case 'ice':
      return 0.08;
    case 'water':
      return 0.45;
    case 'oil':
      return 0.35;
    case 'mud':
      return 0.6;
    case 'ramp_up':
      return 0.85;
    case 'ramp_down':
      return 0.9;
    default:
      return 1;
  }
}

/** 地面速度倍率：泥地拖慢，冰面略快。 */
export function gripOf(material: Material): number {
  switch (material) {
    case 'ice':
      return 1.05;
    case 'water':
      return 0.8;
    case 'mud':
      return 0.78;
    case 'oil':
      return 0.9;
    case 'ramp_up':
      return 0.75;
    case 'ramp_down':
      return 1.25;
    default:
      return 1;
  }
}

/** 点火：爆炸、火焰技能与燃烧区域都从这里写入火与热。 */
export function igniteAt(world: GameWorld, x: number, y: number, radius: number): void {
  const state = world.terrain;
  const cellRadius = Math.max(1, Math.ceil(radius / TERRAIN_CELL));
  const ccx = Math.floor(x / TERRAIN_CELL);
  const ccy = Math.floor(y / TERRAIN_CELL);
  for (let cy = ccy - cellRadius; cy <= ccy + cellRadius; cy += 1) {
    for (let cx = ccx - cellRadius; cx <= ccx + cellRadius; cx += 1) {
      const cell = state.cells.get(cellKey(cx, cy));
      if (!cell) continue;
      const dx = cx * TERRAIN_CELL + TERRAIN_CELL / 2 - x;
      const dy = cy * TERRAIN_CELL + TERRAIN_CELL / 2 - y;
      if (Math.hypot(dx, dy) > radius + TERRAIN_CELL * 0.5) continue;
      if (cell.material === 'oil' || cell.material === 'mud') {
        cell.fire = Math.max(cell.fire, cell.material === 'oil' ? 4.5 : 2.2);
        cell.heat = 1;
      } else if (cell.material === 'ice') {
        cell.heat = Math.max(cell.heat, 0.8);
      }
    }
  }
}

/** 熔岩深浅：同一片熔岩按半径分浅层/深层。 */
export function lavaDepthAt(hazard: Hazard, distance: number): 'shallow' | 'deep' {
  return distance <= hazard.radius * 0.55 ? 'deep' : 'shallow';
}

function nearbySteam(state: TerrainState, x: number, y: number): boolean {
  for (const cloud of state.steam) {
    if (cloud.life > 0.2 && Math.hypot(cloud.x - x, cloud.y - y) < TERRAIN_CELL * 1.4) return true;
  }
  return false;
}

export function terrainSystem(world: GameWorld, dt: number): void {
  const state = world.terrain;
  const seen = world.physicsSeen;

  // 1) 逐格推进燃烧/热/融化
  // 先收集重甲单位位置，供"压强踩碎薄冰"判定，避免每格重复遍历敌人。
  const heavyPoints: Array<{ x: number; y: number }> = [];
  for (const id of world.enemies.keys()) {
    const enemy = world.enemies.get(id);
    if (!enemy) continue;
    if (enemy.type !== 'caldera_hulk' && enemy.type !== 'lavaback' && enemy.type !== 'obsidian_knight') continue;
    const transform = world.transforms.get(id);
    if (transform) heavyPoints.push({ x: transform.x, y: transform.y });
  }
  let dirty = false;
  for (const cell of state.cells.values()) {
    if (cell.heat > 0) cell.heat = Math.max(0, cell.heat - dt * 0.25);
    if (cell.fire > 0) {
      cell.fire = Math.max(0, cell.fire - dt);
      cell.heat = 1;
      if (cell.fire === 0 && cell.material === 'oil') {
        cell.material = 'stone';
        dirty = true;
      }
      // 火焰把热传给相邻格：石地留残温、冰面开始融化。
      const heated: Array<[number, number]> = [
        [cell.cx + 1, cell.cy],
        [cell.cx - 1, cell.cy],
        [cell.cx, cell.cy + 1],
        [cell.cx, cell.cy - 1],
      ];
      for (const [cx, cy] of heated) {
        const neighbor = state.cells.get(cellKey(cx, cy));
        if (!neighbor) continue;
        neighbor.heat = Math.min(1, neighbor.heat + dt * 1.4);
      }
      // 蔓延：油渍 120px/s，约等于每 1.3 秒烧到相邻格；水面阻断。
      const neighbors: Array<[number, number]> = [
        [cell.cx + 1, cell.cy],
        [cell.cx - 1, cell.cy],
        [cell.cx, cell.cy + 1],
        [cell.cx, cell.cy - 1],
      ];
      for (const [cx, cy] of neighbors) {
        const next = state.cells.get(cellKey(cx, cy));
        if (!next) continue;
        if (next.material === 'water') {
          if (!nearbySteam(state, cx * TERRAIN_CELL, cy * TERRAIN_CELL) && state.steam.length < 48) {
            state.steam.push({ x: cx * TERRAIN_CELL + TERRAIN_CELL / 2, y: cy * TERRAIN_CELL + TERRAIN_CELL / 2, life: 6, max: 6 });
            if (!seen.has('steam')) {
              seen.add('steam');
              sendNotice(world, '水被烧开：蒸汽会遮挡视线并造成烫伤', 'info');
            }
          }
          continue;
        }
        if (next.material === 'oil' && next.fire <= 0 && world.rng.float(0, 1) < dt * 0.8) {
          next.fire = 4.5;
          next.heat = 1;
        }
      }
    }
    if (cell.material === 'ice') {
      const cellCenterX = cell.cx * TERRAIN_CELL + TERRAIN_CELL / 2;
      const cellCenterY = cell.cy * TERRAIN_CELL + TERRAIN_CELL / 2;
      const crushed = heavyPoints.some(
        (p) => Math.abs(p.x - cellCenterX) < TERRAIN_CELL / 2 && Math.abs(p.y - cellCenterY) < TERRAIN_CELL / 2,
      );
      if (crushed) {
        cell.melt += dt * 1.6;
        if (cell.melt >= 1.4) {
          cell.material = 'water';
          cell.melt = 0;
          dirty = true;
          if (!seen.has('pressure')) {
            seen.add('pressure');
            sendNotice(world, '压强：重甲单位踩碎了薄冰，冰面变成水', 'info');
          }
        }
      }
      if (cell.heat > 0.55) {
        cell.melt += dt * cell.heat;
        if (cell.melt >= 1.4) {
          cell.material = 'water';
          cell.melt = 0;
          cell.heat = 0.4;
          dirty = true;
          if (!seen.has('melt')) {
            seen.add('melt');
            sendNotice(world, '冰面融化：摩擦系数上升，滑步明显变短', 'info');
          }
        }
      }
    }
  }
  if (dirty) state.version += 1;

  // 2) 火、残温、蒸汽与辐射按 0.25s 一跳结算，保证小额持续伤害不被丢弃
  state.tick += dt;
  if (state.tick < 0.25) return;
  const tickDt = state.tick;
  state.tick = 0;

  for (const id of [...world.players.keys(), ...world.enemies.keys()]) {
    const transform = world.transforms.get(id);
    if (!transform) continue;
    const cell = cellAt(state, transform.x, transform.y);
    if (!cell) continue;
    let dps = 0;
    if (cell.fire > 0) dps += 16;
    if (cell.material === 'stone' && cell.heat > 0.15) dps += 3 * cell.heat;
    if (dps <= 0) continue;
    if (world.players.has(id)) damagePlayer(world, dps * tickDt, id);
    else applyDamage(world, id, Math.max(1, dps * tickDt), { kind: 'burn', silent: true });
  }

  // 3) 蒸汽：遮挡与烫伤
  for (const cloud of state.steam) cloud.life -= tickDt;
  for (let i = state.steam.length - 1; i >= 0; i -= 1) {
    if ((state.steam[i]?.life ?? 0) <= 0) state.steam.splice(i, 1);
  }
  if (state.steam.length > 0) {
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      for (const cloud of state.steam) {
        if (Math.hypot(transform.x - cloud.x, transform.y - cloud.y) < 52) {
          damagePlayer(world, Math.max(1, 2 * tickDt), id);
          break;
        }
      }
    }
  }

  // 4) 火焰辐射热：靠近熔岩边缘 300px 内持续掉血，越近越快
  for (const id of world.players.keys()) {
    const transform = world.transforms.get(id);
    if (!transform) continue;
    const biome = biomeAt(transform);
    let radiation = 0;
    for (const hazard of hazardsOf(biome)) {
      if (hazard.kind !== 'lava') continue;
      const distance = Math.hypot(transform.x - hazard.x, transform.y - hazard.y) - hazard.radius;
      if (distance > 0 && distance < 300) radiation = Math.max(radiation, 6 * (1 - distance / 300));
    }
    if (radiation > 0) {
      damagePlayer(world, Math.max(1, radiation * tickDt), id);
      if (!seen.has('radiation')) {
        seen.add('radiation');
        sendNotice(world, '靠近熔岩会受辐射热，距离越近掉血越快', 'info');
      }
    }
  }
}

/** 高温导致的热浪强度，供渲染层画热浪。 */
export function heatIntensityAt(state: TerrainState, x: number, y: number): number {
  const cell = cellAt(state, x, y);
  if (!cell) return 0;
  return Math.min(1, cell.heat + (cell.fire > 0 ? 0.6 : 0));
}
