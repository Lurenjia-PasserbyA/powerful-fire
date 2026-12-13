import { config } from '../shared/data/config';
import type { ShakeSensitivity } from '../shared/input/shake';
import { storage } from '../core/storage';

export type Quality = 'low' | 'medium' | 'high';
export type Backend = 'auto' | 'webgpu' | 'webgl' | 'canvas';
export type AimAssist = 'off' | 'normal' | 'strong';
export type Feel = 'arcade' | 'hardcore';
export type SelfDamage = 'off' | 'half' | 'full';
export type { ShakeSensitivity } from '../shared/input/shake';

export interface GameSettings {
  /** 画质档：低配关模糊与光晕，高配保留完整亚克力。 */
  quality: Quality;
  /** 屏幕震动强度倍率，0 = 完全关闭。 */
  shake: number;
  /** 镜头后坐倍率，0 = 固定视角。 */
  recoil: number;
  /** 粒子密度倍率。 */
  particles: number;
  damageNumbers: boolean;
  crosshair: boolean;
  /** HUD 左下角 FPS / 坐标诊断。 */
  diag: boolean;
  aimAssist: AimAssist;
  feel: Feel;
  selfDamage: SelfDamage;
  /** 渲染后端：自动优先 WebGPU，失败回落 WebGL；改动需重载。 */
  backend: Backend;
  /** 内部渲染分辨率倍率，0 = 跟随设备像素比（上限 2）；改动需重载。 */
  pixelRatio: number;
  /** 多重采样抗锯齿；改动需重载。 */
  antialias: boolean;
  /** 渲染帧率上限，0 = 跟随显示器刷新率。 */
  renderHz: number;
  /** HUD 界面缩放倍率。 */
  hudScale: number;
  /** 切到后台时自动暂停（单机）。 */
  autoPause: boolean;
  /** 触屏晃动闪避：检测到明显晃动时自动触发一次闪避。 */
  shakeDodge: boolean;
  /** 晃动判定灵敏度；越高越容易触发，也越容易误触。 */
  shakeSensitivity: ShakeSensitivity;
}

const KEY = 'pf.settings';
const FEEL_KEY = 'pf.feel';

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  shake: 1,
  recoil: 1,
  particles: 1,
  damageNumbers: true,
  crosshair: true,
  diag: true,
  aimAssist: 'normal',
  feel: 'arcade',
  selfDamage: 'off',
  backend: 'auto',
  pixelRatio: 0,
  antialias: true,
  renderHz: 0,
  hudScale: 1,
  autoPause: true,
  shakeDodge: true,
  shakeSensitivity: 'mid',
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** 读取本地设置；缺字段回落到默认值，旧版本只存手感档也能正确迁移。 */
export function loadSettings(): GameSettings {
  let raw: Record<string, unknown> = {};
  try {
    const text = storage.getItem(KEY);
    if (text) {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
    }
  } catch {
    raw = {};
  }
  const legacyFeel = storage.getItem(FEEL_KEY);
  return {
    quality: pick(raw.quality, ['low', 'medium', 'high'] as const, DEFAULT_SETTINGS.quality),
    shake: clamp(raw.shake, 0, 1.5, DEFAULT_SETTINGS.shake),
    recoil: clamp(raw.recoil, 0, 1.5, DEFAULT_SETTINGS.recoil),
    particles: clamp(raw.particles, 0, 1.4, DEFAULT_SETTINGS.particles),
    damageNumbers: typeof raw.damageNumbers === 'boolean' ? raw.damageNumbers : DEFAULT_SETTINGS.damageNumbers,
    crosshair: typeof raw.crosshair === 'boolean' ? raw.crosshair : DEFAULT_SETTINGS.crosshair,
    diag: typeof raw.diag === 'boolean' ? raw.diag : DEFAULT_SETTINGS.diag,
    aimAssist: pick(raw.aimAssist, ['off', 'normal', 'strong'] as const, DEFAULT_SETTINGS.aimAssist),
    feel: pick(raw.feel ?? legacyFeel, ['arcade', 'hardcore'] as const, DEFAULT_SETTINGS.feel),
    selfDamage: pick(raw.selfDamage, ['off', 'half', 'full'] as const, DEFAULT_SETTINGS.selfDamage),
    backend: pick(raw.backend, ['auto', 'webgpu', 'webgl', 'canvas'] as const, DEFAULT_SETTINGS.backend),
    pixelRatio: clamp(raw.pixelRatio, 0, 2, DEFAULT_SETTINGS.pixelRatio),
    antialias: typeof raw.antialias === 'boolean' ? raw.antialias : DEFAULT_SETTINGS.antialias,
    renderHz: clamp(raw.renderHz, 0, 240, DEFAULT_SETTINGS.renderHz),
    hudScale: clamp(raw.hudScale, 0.8, 1.4, DEFAULT_SETTINGS.hudScale),
    autoPause: typeof raw.autoPause === 'boolean' ? raw.autoPause : DEFAULT_SETTINGS.autoPause,
    shakeDodge: typeof raw.shakeDodge === 'boolean' ? raw.shakeDodge : DEFAULT_SETTINGS.shakeDodge,
    shakeSensitivity: pick(raw.shakeSensitivity, ['low', 'mid', 'high'] as const, DEFAULT_SETTINGS.shakeSensitivity),
  };
}

export function saveSettings(settings: GameSettings): void {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 存储不可用时仅本次生效 */
  }
  storage.setItem(FEEL_KEY, settings.feel);
}

/** 把设置写进运行时：全局标记 + 物理手感档位。 */
export function applySettings(settings: GameSettings): void {
  config.physics.feel = settings.feel;
  config.physics.selfDamage = settings.selfDamage;
  const body = document.body;
  body.classList.toggle('quality-low', settings.quality === 'low');
  body.classList.toggle('quality-high', settings.quality === 'high');
  body.classList.toggle('fx-no-shake', settings.shake <= 0.001);
}

/** 渲染器初始化参数：后端、分辨率与抗锯齿都只能在建渲染器时决定，改完要重载。 */
export function renderBootOptions(settings: GameSettings): {
  preference: 'auto' | 'webgpu' | 'webgl' | 'canvas';
  antialias: boolean;
  resolution: number;
} {
  const dpr = window.devicePixelRatio || 1;
  return {
    preference: settings.backend,
    antialias: settings.antialias,
    resolution: settings.pixelRatio > 0 ? settings.pixelRatio : Math.min(dpr, 2),
  };
}
