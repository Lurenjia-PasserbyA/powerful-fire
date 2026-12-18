import { Container, Graphics } from 'pixi.js';
import type { GameWorld } from '../shared/sim/world';
import { pendulumAngleOf } from '../shared/sim/hardcore';
import type { RenderLayers } from './layers';
import { TERRAIN_CELL } from '../shared/sim/terrain';

/**
 * 地面材质与火/蒸汽的渲染。静态材质只在 version 变化时重建，
 * 动态层（火、蒸汽）按 10Hz 重画，避免每帧重建上千个矩形。
 */
export class TerrainView {
  readonly root = new Container();
  private readonly staticLayer = new Graphics();
  private readonly dynamicLayer = new Graphics();
  private version = -1;
  private accumulator = 0;

  constructor(layers: RenderLayers) {
    this.root.label = 'terrain';
    this.root.addChild(this.staticLayer, this.dynamicLayer);
    layers.groundFx.addChild(this.root);
  }

  sync(world: GameWorld, dt: number): void {
    if (world.terrain.version !== this.version) {
      this.version = world.terrain.version;
      this.drawStatic(world);
    }
    this.accumulator += dt;
    if (this.accumulator < 0.1) return;
    this.accumulator = 0;
    this.drawDynamic(world);
  }

  private drawStatic(world: GameWorld): void {
    const g = this.staticLayer;
    g.clear();
    for (const cell of world.terrain.cells.values()) {
      const x = cell.cx * TERRAIN_CELL + 2;
      const y = cell.cy * TERRAIN_CELL + 2;
      const size = TERRAIN_CELL - 4;
      if (cell.material === 'ice') {
        g.rect(x, y, size, size).fill({ color: 0x8ff0ff, alpha: 0.16 });
        g.rect(x + 6, y + 6, size - 12, size - 12).fill({ color: 0xd8ffff, alpha: 0.08 });
      } else if (cell.material === 'mud') {
        g.rect(x, y, size, size).fill({ color: 0x6b4a2f, alpha: 0.34 });
      } else if (cell.material === 'oil') {
        g.rect(x, y, size, size).fill({ color: 0x0d0a06, alpha: 0.55 });
        g.rect(x + 10, y + 10, size - 20, size - 20).fill({ color: 0x2a1a10, alpha: 0.3 });
      } else if (cell.material === 'ramp_up' || cell.material === 'ramp_down') {
        const up = cell.material === 'ramp_up';
        g.rect(x, y, size, size).fill({ color: up ? 0xffb066 : 0x7af5ff, alpha: 0.08 });
        g.moveTo(x + 24, y + size * 0.5)
          .lineTo(x + size - 24, y + size * 0.5)
          .stroke({ color: up ? 0xffb066 : 0x7af5ff, alpha: 0.35, width: 3 });
      } else if (cell.material === 'water') {
        g.rect(x, y, size, size).fill({ color: 0x3aa0c8, alpha: 0.22 });
      }
    }
  }

  private drawDynamic(world: GameWorld): void {
    const g = this.dynamicLayer;
    g.clear();
    let fires = 0;
    for (const cell of world.terrain.cells.values()) {
      if (cell.fire <= 0) continue;
      fires += 1;
      if (fires > 260) break;
      const x = cell.cx * TERRAIN_CELL;
      const y = cell.cy * TERRAIN_CELL;
      const flicker = 0.55 + Math.random() * 0.25;
      g.rect(x, y, TERRAIN_CELL, TERRAIN_CELL).fill({ color: 0xff7a2a, alpha: 0.28 * flicker });
      g.rect(x + 12, y + 12, TERRAIN_CELL - 24, TERRAIN_CELL - 24).fill({ color: 0xffd07a, alpha: 0.18 * flicker });
    }
    for (const cloud of world.terrain.steam) {
      const alpha = 0.16 * Math.min(1, cloud.life / cloud.max);
      g.circle(cloud.x, cloud.y, 46).fill({ color: 0xdff6ff, alpha });
    }
  }
}

/** 机关可视化：柱子、箱子、闸刀、电磁铁、电极与电弧。 */
export class PropsView {
  readonly root = new Container();
  private readonly g = new Graphics();
  private accumulator = 0;

  constructor(layers: RenderLayers) {
    this.root.label = 'props';
    this.root.addChild(this.g);
    layers.props.addChild(this.root);
  }

  sync(world: GameWorld, dt: number): void {
    this.accumulator += dt;
    if (this.accumulator < 0.12) return;
    this.accumulator = 0;
    const g = this.g;
    g.clear();
    for (const prop of world.props) {
      if (prop.kind === 'pillar') {
        if (prop.hardness > 0) {
          g.circle(prop.x, prop.y, prop.r).fill({ color: 0x2a2630, alpha: 0.95 });
          g.circle(prop.x, prop.y, prop.r).stroke({ color: 0x7af5ff, alpha: 0.35, width: 2 });
          g.circle(prop.x, prop.y, prop.r * 0.55).fill({ color: 0x14121a, alpha: 0.9 });
        } else {
          // 已塌落：只剩碎块
          g.circle(prop.x - 6, prop.y + 4, prop.r * 0.7).fill({ color: 0x3a3440, alpha: 0.9 });
          g.circle(prop.x + 8, prop.y - 3, prop.r * 0.5).fill({ color: 0x2a2630, alpha: 0.9 });
          g.circle(prop.x, prop.y, prop.r * 1.6).stroke({ color: 0xff8a3d, alpha: 0.25, width: 1.5 });
        }
      } else if (prop.kind === 'crate') {
        const color = prop.metal ? 0x8fa3ad : 0x7a5636;
        g.rect(prop.x - prop.r, prop.y - prop.r, prop.r * 2, prop.r * 2).fill({ color, alpha: 0.9 });
        g.rect(prop.x - prop.r, prop.y - prop.r, prop.r * 2, prop.r * 2).stroke({ color: 0x11151a, width: 2 });
        if (prop.metal) g.rect(prop.x - prop.r * 0.4, prop.y - prop.r * 0.4, prop.r * 0.8, prop.r * 0.8).fill({ color: 0xd8e6ea, alpha: 0.35 });
      } else if (prop.kind === 'lever') {
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0x1a1f26, alpha: 0.95 });
        g.circle(prop.x, prop.y, prop.r).stroke({ color: prop.on ? 0x7af5ff : 0x5a4034, width: 2 });
        const angle = prop.on ? -0.9 : 0.9;
        g.moveTo(prop.x, prop.y).lineTo(prop.x + Math.cos(angle) * 26, prop.y + Math.sin(angle) * 26).stroke({ color: prop.on ? 0xffb066 : 0x8a7a6a, width: 4 });
      } else if (prop.kind === 'magnet') {
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0x1a1f26, alpha: 0.95 });
        g.circle(prop.x, prop.y, prop.r).stroke({ color: prop.powered ? 0x7af5ff : 0x3a4a52, width: 3 });
        g.moveTo(prop.x - 12, prop.y - 8).lineTo(prop.x - 12, prop.y + 10).stroke({ color: 0xc0d8e0, width: 5 });
        g.moveTo(prop.x + 12, prop.y - 8).lineTo(prop.x + 12, prop.y + 10).stroke({ color: 0xc0d8e0, width: 5 });
        if (prop.powered) g.circle(prop.x, prop.y, prop.r + 10).stroke({ color: 0x7af5ff, alpha: 0.35, width: 2 });
      } else if (prop.kind === 'electrode') {
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0x14181e, alpha: 0.95 });
        g.circle(prop.x, prop.y, prop.r).stroke({ color: prop.powered ? 0xa0f0ff : 0x3a4a52, width: 2 });
        g.moveTo(prop.x, prop.y - 14).lineTo(prop.x, prop.y + 14).stroke({ color: prop.powered ? 0xd8fbff : 0x6a7a82, width: 3 });
      } else if (prop.kind === 'spring') {
        // 弹簧板：同心圆 + 蓄力进度
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0x1c2430, alpha: 0.95 });
        g.circle(prop.x, prop.y, prop.r).stroke({ color: 0x7af5ff, alpha: 0.7, width: 2 });
        g.circle(prop.x, prop.y, prop.r * 0.55).stroke({ color: 0xffb066, alpha: 0.8, width: 2 });
      } else if (prop.kind === 'barrel') {
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0xb23a2a, alpha: 0.95 });
        g.circle(prop.x, prop.y, prop.r).stroke({ color: 0xffd166, width: 2 });
        g.moveTo(prop.x, prop.y - prop.r * 0.6).lineTo(prop.x, prop.y + prop.r * 0.6).stroke({ color: 0x1a120c, width: 2 });
      } else if (prop.kind === 'plate') {
        g.rect(prop.x - prop.r, prop.y - prop.r * 0.6, prop.r * 2, prop.r * 1.2)
          .fill({ color: prop.powered ? 0xffd166 : 0x2a3440, alpha: 0.95 });
        g.rect(prop.x - prop.r, prop.y - prop.r * 0.6, prop.r * 2, prop.r * 1.2)
          .stroke({ color: 0x7af5ff, alpha: 0.6, width: 2 });
      } else if (prop.kind === 'pendulum') {
        const angle = pendulumAngleOf(world, prop.id);
        const bobX = prop.x + Math.sin(angle) * 130;
        const bobY = prop.y + Math.cos(angle) * 130;
        g.circle(prop.x, prop.y, 6).fill({ color: 0x7af5ff, alpha: 0.8 });
        g.moveTo(prop.x, prop.y).lineTo(bobX, bobY).stroke({ color: 0x9aa4b2, width: 3 });
        g.circle(bobX, bobY, prop.r).fill({ color: 0x7a2e2e, alpha: 0.95 });
        g.circle(bobX, bobY, prop.r).stroke({ color: 0xffb066, width: 2 });
      } else if (prop.kind === 'crowbar') {
        g.rect(prop.x - prop.r, prop.y - prop.r * 0.5, prop.r * 2, prop.r)
          .fill({ color: prop.on ? 0x7af5ff : 0x4a4038, alpha: 0.9 });
        g.rect(prop.x - 3, prop.y - prop.r * 1.3, 6, prop.r * 2.6).stroke({ color: 0xd8e6ea, width: 2 });
      } else if (prop.kind === 'pulley') {
        g.circle(prop.x, prop.y, prop.r * 0.6).stroke({ color: 0xd8e6ea, width: 3 });
        g.circle(prop.x, prop.y, prop.r * 0.2).fill({ color: 0x7af5ff, alpha: 0.9 });
        g.moveTo(prop.x, prop.y + prop.r * 0.6).lineTo(prop.x, prop.y + prop.r * 2).stroke({ color: 0x9aa4b2, width: 2 });
        g.circle(prop.x, prop.y + prop.r * 2.2, prop.on ? prop.r * 0.3 : prop.r * 0.8)
          .fill({ color: 0xffd166, alpha: 0.85 });
      } else if (prop.kind === 'debris') {
        g.circle(prop.x, prop.y, prop.r).fill({ color: 0x3a3440, alpha: 0.6 });
      }
    }
    // 通电电极之间拉一条电弧
    const electrodes = world.props.filter((prop) => prop.kind === 'electrode');
    for (let i = 0; i < electrodes.length; i += 1) {
      const a = electrodes[i];
      if (!a || !a.powered) continue;
      for (let j = i + 1; j < electrodes.length; j += 1) {
        const b = electrodes[j];
        if (!b || b.circuit !== a.circuit) continue;
        const midX = (a.x + b.x) / 2 + (Math.random() - 0.5) * 14;
        const midY = (a.y + b.y) / 2 + (Math.random() - 0.5) * 14;
        g.moveTo(a.x, a.y).lineTo(midX, midY).lineTo(b.x, b.y).stroke({ color: 0xaef4ff, alpha: 0.85, width: 2 });
      }
    }
  }
}
