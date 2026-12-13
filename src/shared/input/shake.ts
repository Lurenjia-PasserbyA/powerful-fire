/**
 * 晃动闪避的纯判定逻辑（无 DOM，可在 Node 里单测）。
 *
 * 输入是 devicemotion 上报的含重力加速度（m/s²）。判定用「偏离 1g 的程度」，
 * 不做积分也不看方向，因此横竖屏、握持角度都不影响触发。
 */
export type ShakeSensitivity = 'low' | 'mid' | 'high';

export const SHAKE_THRESHOLD: Record<ShakeSensitivity, number> = {
  low: 22,
  mid: 16,
  high: 11,
};

const GRAVITY = 9.81;
/** 两次闪避之间的最短间隔：比闪避冷却略长，避免连续抖动把体力掏空。 */
export const SHAKE_COOLDOWN_MS = 1100;

export class ShakeDetector {
  private threshold: number;
  private prevMagnitude = GRAVITY;
  private primed = false;
  private lastTriggerAt = Number.NEGATIVE_INFINITY;

  constructor(sensitivity: ShakeSensitivity = 'mid', private readonly cooldownMs = SHAKE_COOLDOWN_MS) {
    this.threshold = SHAKE_THRESHOLD[sensitivity];
  }

  setSensitivity(sensitivity: ShakeSensitivity): void {
    this.threshold = SHAKE_THRESHOLD[sensitivity];
  }

  /** 上报一帧加速度，达到阈值且不在冷却中时返回 true。 */
  push(x: number, y: number, z: number, nowMs: number): boolean {
    if (![x, y, z].every(Number.isFinite)) return false;
    // 部分设备把重力归一化成 1，这里统一换算到 m/s²
    let magnitude = Math.hypot(x, y, z);
    if (magnitude < 3) magnitude *= GRAVITY;

    if (!this.primed) {
      this.prevMagnitude = magnitude;
      this.primed = true;
      return false;
    }

    const deviation = Math.max(Math.abs(magnitude - GRAVITY), Math.abs(magnitude - this.prevMagnitude));
    this.prevMagnitude = magnitude;

    if (deviation < this.threshold) return false;
    if (nowMs - this.lastTriggerAt < this.cooldownMs) return false;
    this.lastTriggerAt = nowMs;
    return true;
  }
}
