import { Application } from 'pixi.js';
import type { GameConfig } from '../shared/data/config';
import { palette } from '../shared/data/palette';
import { createLayers, type RenderLayers } from './layers';
import { Viewport } from './viewport';

export interface RenderBootOptions {
  /** auto：WebGPU → WebGL → Canvas 依次回落；指定档失败时继续向后回落。 */
  preference: 'auto' | 'webgpu' | 'webgl' | 'canvas';
  antialias: boolean;
  /** 内部渲染分辨率倍率。 */
  resolution: number;
}

export interface RenderApp {
  app: Application;
  viewport: Viewport;
  layers: RenderLayers;
  /** 把逻辑坐标系铺满窗口（等比缩放 + 居中） */
  applyLayout(): void;
  resize(): void;
  dispose(): void;
}

/**
 * Pixi 应用装配：WebGPU 优先、自动降级 WebGL2 / Canvas（第 2 节）。
 * 帧驱动权交给 GameLoop（ticker 停止），渲染由外部显式调用。
 */
export async function createRenderApp(
  host: HTMLElement,
  cfg: GameConfig,
  onLayout?: (viewport: Viewport) => void,
  boot?: RenderBootOptions,
): Promise<RenderApp> {
  let app = new Application();

  const baseOptions = {
    width: Math.max(1, host.clientWidth),
    height: Math.max(1, host.clientHeight),
    backgroundColor: palette.background,
    antialias: boot?.antialias ?? true,
    autoDensity: true,
    resolution: Math.max(0.5, boot?.resolution ?? Math.min(window.devicePixelRatio || 1, 2)),
    hello: false,
  };
  const preference = boot?.preference ?? 'auto';
  const chain: Array<'webgpu' | 'webgl' | 'canvas'> =
    preference === 'auto' ? ['webgpu', 'webgl', 'canvas']
    : preference === 'webgpu' ? ['webgpu', 'webgl', 'canvas']
    : preference === 'webgl' ? ['webgl', 'canvas']
    : ['canvas'];

  let ready = false;
  for (const pref of chain) {
    try {
      await app.init({ ...baseOptions, preference: pref });
      ready = true;
      break;
    } catch (error) {
      console.warn(`[powerful-fire] ${pref} 初始化失败，尝试下一个后端`, error);
      // 失败的 Application 可能只完成了一半初始化，换一个干净实例再试。
      try {
        app.destroy({ removeView: true }, { children: true });
      } catch {
        /* 忽略销毁异常 */
      }
      app = new Application();
    }
  }
  if (!ready) throw new Error('没有可用的渲染后端（WebGPU / WebGL / Canvas 均初始化失败）');

  app.ticker.stop();
  const canvas = app.canvas;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.classList.add('game-canvas');
  host.appendChild(canvas);

  const viewport = new Viewport(cfg.viewport.logicalWidth, cfg.viewport.logicalHeight);
  viewport.resize(app.screen.width, app.screen.height);

  const layers = createLayers();
  app.stage.addChild(layers.root);

  const applyLayout = (): void => {
    layers.root.scale.set(viewport.scale);
    layers.root.position.set(viewport.offsetX, viewport.offsetY);
    onLayout?.(viewport);
  };

  const resize = (): void => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    app.renderer.resize(width, height);
    viewport.resize(app.screen.width, app.screen.height);
    applyLayout();
  };

  const onWindowResize = (): void => {
    resize();
  };
  window.addEventListener('resize', onWindowResize);
  applyLayout();

  return {
    app,
    viewport,
    layers,
    applyLayout,
    resize,
    dispose(): void {
      window.removeEventListener('resize', onWindowResize);
      app.destroy({ removeView: true }, { children: true, texture: true });
    },
  };
}

/** 让世界层按相机位置滚动：world 容器负责平移 + 缩放，screen 层保持逻辑坐标不动。 */
export function applyCamera(
  layers: RenderLayers,
  viewport: Viewport,
  cameraPos: { x: number; y: number },
  zoom: number,
): void {
  const center = viewport.center;
  layers.world.scale.set(zoom);
  layers.world.position.set(center.x - cameraPos.x * zoom, center.y - cameraPos.y * zoom);
}


/** 当前渲染后端标签（Canvas 软渲染时 UI 会切换 perf-lite）。 */
export function detectBackend(app: Application): string {
  const name = app.renderer.name;
  if (name === 'webgpu') return 'WEBGPU';
  if (name === 'webgl') return 'WEBGL';
  if (name === 'canvas') return 'CANVAS 2D';
  const type: unknown = app.renderer.type;
  if (typeof type === 'string') return type.toUpperCase();
  if (type === 1) return 'WEBGL';
  if (type === 2) return 'WEBGPU';
  return `GPU:${String(type)}`;
}
