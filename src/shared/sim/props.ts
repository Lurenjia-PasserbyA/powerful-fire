import type { GameWorld } from './world';
import { clampToBounds } from '../core/math';
import { damagePlayer } from './systems/damage';
import { sendNotice } from './systems/notice';
import { materialAt } from './terrain';
import { barrelTravelOf, interactHardcoreProp, setBarrelTravel, triggerSonar } from './hardcore';

/**
 * 物理机关（M4）。全部是简单圆体：柱子挡弹、箱子可推、闸刀控制电路、
 * 电磁铁吸金属箱、电极之间放电。放在基地东侧的试验场，后续可以按关卡摆放。
 */

export type PropKind =
  | 'pillar' | 'crate' | 'lever' | 'magnet' | 'electrode'
  // 硬核物理层（M5）：结构坍塌用 pillar，新增机关见 hardcore.ts
  | 'spring' | 'barrel' | 'plate' | 'pendulum' | 'crowbar' | 'pulley' | 'debris' | 'chain' | 'spike';

export interface Prop {
  id: number;
  kind: PropKind;
  label: string;
  x: number;
  y: number;
  r: number;
  mass: number;
  hardness: number;
  metal: boolean;
  circuit?: string;
  mode?: 'series' | 'parallel';
  /** 闸刀是否合上。 */
  on: boolean;
  /** 由电路解算出来的通电状态。 */
  powered: boolean;
}

export interface CircuitState {
  mode: 'series' | 'parallel';
  powered: boolean;
  /** 通电持续秒数，用于焦耳热爬升。 */
  liveFor: number;
  tripped: number;
}

export function createProps(): Prop[] {
  const props: Prop[] = [];
  let id = 1;
  const add = (
    kind: PropKind,
    label: string,
    x: number,
    y: number,
    r: number,
    extra: Partial<Prop> = {},
  ): void => {
    props.push({
      id: id++,
      kind,
      label,
      x,
      y,
      r,
      mass: kind === 'crate' ? 8 : 999,
      hardness: kind === 'pillar' ? 14 : kind === 'crate' ? 6 : 4,
      metal: kind === 'crate',
      on: false,
      powered: false,
      ...extra,
    });
  };

  // 掩体
  add('pillar', '岩柱', 720, 300, 36);
  add('pillar', '岩柱', 1080, 180, 32);
  // 可推箱与电磁铁
  add('crate', '铁箱', 820, 360, 26, { metal: true });
  add('crate', '木箱', 1060, 360, 24, { metal: false, mass: 6 });
  add('magnet', '电磁铁', 1000, 300, 28, { circuit: 'parallel' });
  // 串联电路：两个闸刀都合上才通电
  add('lever', '闸刀 S1', 600, 180, 16, { circuit: 'series', mode: 'series' });
  add('lever', '闸刀 S2', 660, 180, 16, { circuit: 'series', mode: 'series' });
  add('electrode', '电极 A', 700, 120, 18, { circuit: 'series' });
  add('electrode', '电极 B', 780, 120, 18, { circuit: 'series' });
  // 并联电路：任一闸刀合上就通电
  add('lever', '闸刀 P1', 920, 180, 16, { circuit: 'parallel', mode: 'parallel' });
  add('lever', '闸刀 P2', 980, 180, 16, { circuit: 'parallel', mode: 'parallel' });

  // 硬核物理层试验场（基地东侧）
  add('spring', '弹簧板', 1180, 300, 30, { hardness: 0, mass: 1 });
  add('barrel', '爆桶', 900, 260, 22, { mass: 5, hardness: 0 });
  add('plate', '压力板', 760, 460, 26, { hardness: 0, mass: 1 });
  add('pendulum', '摆锤', 1240, 200, 26, { hardness: 0, mass: 999 });
  add('crowbar', '撬棍机关', 640, 400, 22, { hardness: 0, mass: 999 });
  add('pulley', '动滑轮吊灯', 860, 480, 24, { hardness: 0, mass: 999 });
  add('chain', '锁链', 1350, 400, 18, { hardness: 0, mass: 999 });
  add('spike', '尖刺陷阱', 1320, 320, 22, { hardness: 0, mass: 999 });
  return props;
}

export function createCircuits(): Map<string, CircuitState> {
  return new Map([
    ['series', { mode: 'series', powered: false, liveFor: 0, tripped: 0 }],
    ['parallel', { mode: 'parallel', powered: false, liveFor: 0, tripped: 0 }],
  ]);
}

export function nearestLever(world: GameWorld, x: number, y: number, range = 90): Prop | null {
  let best: Prop | null = null;
  let bestDist = range;
  for (const prop of world.props) {
    if (prop.kind !== 'lever') continue;
    const dist = Math.hypot(prop.x - x, prop.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = prop;
    }
  }
  return best;
}

export function toggleLever(world: GameWorld, playerId: number): void {
  const transform = world.transforms.get(playerId);
  if (!transform) return;
  const lever = nearestLever(world, transform.x, transform.y);
  if (!lever) {
    // 没有闸刀时尝试撬棍 / 滑轮 / 摆锤（hardcore.ts）；仍没有目标则释放声呐脉冲
    if (interactHardcoreProp(world, playerId)) return;
    if (triggerSonar(world, playerId)) return;
    sendNotice(world, '附近没有可交互的机关（试验场在基地东侧）', 'info');
    return;
  }
  lever.on = !lever.on;
  const circuit = lever.circuit ? world.circuits.get(lever.circuit) : undefined;
  sendNotice(
    world,
    `${lever.label} ${lever.on ? '合闸' : '断开'}${circuit?.mode === 'parallel' ? '（并联：任一闸刀即可通电）' : '（串联：需全部合闸）'}`,
    'info',
  );
  if (!world.physicsSeen.has('lever')) {
    world.physicsSeen.add('lever');
    sendNotice(world, '物理图鉴：闸刀控制电路，串联断一路全断，并联互不影响', 'info');
  }
}

/**
 * 机关主循环：解算电路、过载跳闸、电磁铁吸附、电弧伤害。
 */
export function propSystem(world: GameWorld, dt: number): void {
  const props = world.props;
  const circuits = world.circuits;
  const phys = world.config.physics;

  for (const [name, circuit] of circuits) {
    if (circuit.tripped > 0) {
      circuit.tripped = Math.max(0, circuit.tripped - dt);
      circuit.powered = false;
      circuit.liveFor = 0;
      continue;
    }
    const levers = props.filter((prop) => prop.kind === 'lever' && prop.circuit === name);
    const onCount = levers.filter((lever) => lever.on).length;
    const powered = circuit.mode === 'series' ? levers.length > 0 && onCount === levers.length : onCount > 0;
    if (powered && !circuit.powered) circuit.liveFor = 0;
    circuit.powered = powered;
    if (powered) circuit.liveFor += dt;
  }

  // 过载：同时通电的支路超过预算，全场跳闸 3 秒，需要重新合闸。
  const liveCircuits = [...circuits.values()].filter((circuit) => circuit.powered).length;
  if (liveCircuits > phys.circuitBudget) {
    for (const circuit of circuits.values()) {
      circuit.tripped = 3;
      circuit.powered = false;
    }
    for (const prop of props) if (prop.kind === 'lever') prop.on = false;
    if (!world.physicsSeen.has('overload')) {
      world.physicsSeen.add('overload');
      sendNotice(world, '电功率过载：全场跳闸 3 秒，合闸前先减负载', 'warn');
    }
  }

  for (const prop of props) {
    if (prop.kind === 'lever') continue;
    prop.powered = prop.circuit ? circuits.get(prop.circuit)?.powered ?? false : false;
  }

  // 电磁铁：通电后把 200px 内的金属箱吸向自己。
  for (const prop of props) {
    if (prop.kind !== 'magnet' || !prop.powered) continue;
    for (const crate of props) {
      if (crate.kind !== 'crate' || !crate.metal) continue;
      const dx = prop.x - crate.x;
      const dy = prop.y - crate.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 200 || dist < prop.r + crate.r) continue;
      const step = Math.min(220 * dt, dist - prop.r - crate.r);
      crate.x += (dx / dist) * step;
      crate.y += (dy / dist) * step;
      if (!world.physicsSeen.has('magnet')) {
        world.physicsSeen.add('magnet');
        sendNotice(world, '电磁铁通电：200px 内的铁箱被吸过去', 'info');
      }
    }
  }

  // 电弧：通电电极之间放电，湿地面半径翻倍，伤害随时间爬升。
  for (const prop of props) {
    if (prop.kind !== 'electrode' || !prop.powered) continue;
    const liveFor = prop.circuit ? circuits.get(prop.circuit)?.liveFor ?? 0 : 0;
    const dps = Math.min(12, 3 + liveFor * 3);
    for (const id of [...world.players.keys(), ...world.enemies.keys()]) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      // 湿地面导电半径翻倍：站在水里会被更远的电弧打到。
      const wet = materialAt(world.terrain, transform.x, transform.y) === 'water';
      const radius = wet ? 240 : 120;
      if (Math.hypot(transform.x - prop.x, transform.y - prop.y) > radius) continue;
      if (world.players.has(id)) damagePlayer(world, dps * dt, id);
      else {
        const health = world.healths.get(id);
        if (health) health.hp = Math.max(0, health.hp - dps * dt);
      }
    }
    if (!world.physicsSeen.has('arc')) {
      world.physicsSeen.add('arc');
      sendNotice(world, '焦耳热：站在电弧里越久伤害越高，湿地面导电范围翻倍', 'info');
    }
  }
}

/** 机关与实体的圆体分离：柱子/电磁铁不动，箱子可被玩家推动并消耗体力。 */
export function resolvePropContacts(world: GameWorld, dt: number): void {
  const props = world.props;
  const ecs = world.ecs;
  const nonSolid: ReadonlySet<string> = new Set(['lever', 'electrode', 'plate', 'spring', 'pendulum', 'crowbar', 'pulley', 'debris', 'chain', 'spike']);
  for (const prop of props) {
    if (nonSolid.has(prop.kind)) continue;
    for (const id of ecs.ids()) {
      const transform = world.transforms.get(id);
      const movement = world.movements.get(id);
      if (!transform || !movement) continue;
      const dx = transform.x - prop.x;
      const dy = transform.y - prop.y;
      const minDist = movement.radius + prop.r;
      const dist = Math.hypot(dx, dy) || 0.0001;
      if (dist >= minDist) continue;
      const overlap = minDist - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      const player = world.players.get(id);

      if (prop.kind === 'crate' || prop.kind === 'barrel') {
        // 推重物：体力与推动距离成正比，体力不足时推不动（而不是慢慢推）。
        const canPush = player ? player.stamina > 0.5 : false;
        const share = canPush ? Math.min(overlap, 6) : 0;
        if (canPush) {
          prop.x -= nx * share;
          prop.y -= ny * share;
          if (player) {
            player.stamina = Math.max(0, player.stamina - share * (prop.kind === 'barrel' ? 0.12 : 0.18));
            player.staminaDelay = world.config.stamina.regenDelay;
          }
          if (prop.kind === 'barrel') {
            const travel = barrelTravelOf(world, prop.id) + share;
            setBarrelTravel(world, prop.id, travel);
          }
        }
        transform.x += nx * (overlap - share);
        transform.y += ny * (overlap - share);
        const clamp = clampToBounds({ x: prop.x, y: prop.y }, prop.r, world.bounds.x, world.bounds.y);
        prop.x = clamp.x;
        prop.y = clamp.y;
        if (!world.physicsSeen.has('crate')) {
          world.physicsSeen.add('crate');
          sendNotice(world, '功与功率：推箱子按距离消耗体力，体力见底就推不动', 'info');
        }
      } else {
        transform.x += nx * overlap;
        transform.y += ny * overlap;
      }
    }
  }
  void dt;
}

/** 动能伤害：冲刺/高速撞上敌人时按速度平方结算，静止接触没有额外伤害。 */
export function kineticContacts(world: GameWorld, dt: number): void {
  for (const [key, value] of world.contactCooldowns) {
    const next = value - dt;
    if (next <= 0) world.contactCooldowns.delete(key);
    else world.contactCooldowns.set(key, next);
  }

  for (const id of world.players.keys()) {
    const transform = world.transforms.get(id);
    const velocity = world.velocities.get(id);
    const movement = world.movements.get(id);
    if (!transform || !velocity || !movement) continue;
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed < world.config.physics.kineticThreshold) continue;
    for (const enemyId of world.enemies.keys()) {
      const enemyTransform = world.transforms.get(enemyId);
      const enemyMovement = world.movements.get(enemyId);
      if (!enemyTransform || !enemyMovement) continue;
      if (Math.hypot(enemyTransform.x - transform.x, enemyTransform.y - transform.y) > movement.radius + enemyMovement.radius) {
        continue;
      }
      const key = id + '>' + enemyId;
      if (world.contactCooldowns.has(key)) continue;
      world.contactCooldowns.set(key, 0.5);
      const damage = 0.00012 * speed * speed;
      if (damage < 6) continue;
      const health = world.healths.get(enemyId);
      if (!health) continue;
      health.hp = Math.max(0, health.hp - damage);
      world.bus.emit('enemy:hit', { x: enemyTransform.x, y: enemyTransform.y, amount: damage, kind: 'hit' });
      if (!world.physicsSeen.has('kinetic')) {
        world.physicsSeen.add('kinetic');
        sendNotice(world, '动能伤害：速度越快撞击越疼，伤害随速度平方增长', 'info');
      }
    }
  }
}
