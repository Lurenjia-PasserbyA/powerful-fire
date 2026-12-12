/**
 * 连续碰撞：判断线段 A→B 是否穿过圆（实体），返回首次接触参数 t（0–1）。
 * 投射物一帧位移可能远大于目标半径，必须按扫掠而不是采样点判定。
 */
export function segmentCircleHit(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number,
): number | null {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;

  // 起点已在圆内：直接算命中，避免高速弹“出生在敌人体内”漏判。
  if (fx * fx + fy * fy <= radius * radius) return 0;

  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrt = Math.sqrt(disc);
  const t = (-b - sqrt) / (2 * a);
  if (t < 0 || t > 1) return null;
  return t;
}
