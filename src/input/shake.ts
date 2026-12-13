/**
 * 触屏「晃动闪避」：监听 devicemotion，晃动达到阈值时触发一次闪避。
 * 判定逻辑在 shared/input/shake.ts，这里只做浏览器 API 胶水与 iOS 授权。
 */
import { ShakeDetector, type ShakeSensitivity } from '../shared/input/shake';

export interface ShakeDodge {
  /** 设备是否暴露 devicemotion（桌面浏览器通常为 false）。 */
  readonly supported: boolean;
  setEnabled(on: boolean): void;
  setSensitivity(sensitivity: ShakeSensitivity): void;
  /** iOS 13+ 必须在用户手势里调用；其他平台直接返回 true。 */
  requestPermission(): Promise<boolean>;
}

interface MotionValue {
  x: number | null;
  y: number | null;
  z: number | null;
}

interface MotionEventLike {
  accelerationIncludingGravity: MotionValue | null;
  acceleration: MotionValue | null;
}

const GRAVITY = 9.81;

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied' | 'default'> };

export function createShakeDodge(options: {
  sensitivity: ShakeSensitivity;
  onShake: () => void;
}): ShakeDodge {
  const supported = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  const detector = new ShakeDetector(options.sensitivity);
  let enabled = false;
  let permitted = !(supported && 'requestPermission' in (window.DeviceMotionEvent as unknown as MotionCtor));

  const handler = (event: Event): void => {
    if (!enabled) return;
    const motion = event as unknown as MotionEventLike;
    const withGravity = motion.accelerationIncludingGravity;
    const linear = motion.acceleration;
    const now = performance.now();
    if (withGravity && withGravity.x !== null && withGravity.y !== null && withGravity.z !== null) {
      if (detector.push(withGravity.x, withGravity.y, withGravity.z, now)) options.onShake();
      return;
    }
    // 少数实现只给去重力后的线性加速度：静息为 0，用「1g + 线性模长」折算回含重力口径
    if (linear && linear.x !== null && linear.y !== null && linear.z !== null) {
      const extra = Math.hypot(linear.x, linear.y, linear.z);
      if (detector.push(0, 0, GRAVITY + extra, now)) options.onShake();
    }
  };

  const sync = (): void => {
    const active = enabled && permitted;
    window.removeEventListener('devicemotion', handler);
    if (active) window.addEventListener('devicemotion', handler);
  };

  return {
    supported,
    setEnabled(on: boolean): void {
      enabled = on;
      sync();
    },
    setSensitivity(sensitivity: ShakeSensitivity): void {
      detector.setSensitivity(sensitivity);
    },
    async requestPermission(): Promise<boolean> {
      if (!supported) return false;
      if (permitted) return true;
      const ctor = window.DeviceMotionEvent as unknown as MotionCtor;
      if (!ctor.requestPermission) {
        permitted = true;
        sync();
        return true;
      }
      try {
        const result = await ctor.requestPermission();
        permitted = result === 'granted';
      } catch {
        permitted = false;
      }
      sync();
      return permitted;
    },
  };
}
