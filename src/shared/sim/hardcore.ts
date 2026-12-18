import type { GameWorld } from './world';
import type { EntityId, Vec2 } from '../types';
import { applyDamage, damagePlayer } from './systems/damage';
import { sendNotice } from './systems/notice';
import { biomeAt, hazardsOf } from '../data/biomes';
import { controlInput } from './player-input';
import { onEnemyDeath } from './death-hooks';

/**
 * 硬核物理层（M5）：PRD-PHYSICS 第 20 章 P2 条目中不依赖新输入通道的部分。
 *
 * - FR-16 结构坍塌：岩柱被打断 → 0.6s 预警 → 塌落范围伤害（r 缩小为碎块，弹道可穿过）
 * - FR-17 物理机关：压力板 / 摆锤 / 可推爆桶（推动 200px 后点燃→爆炸）
 * - FR-33 浮力：熔岩中玩家移速 -35%（envSlow 0.65），离开后恢复
 * - FR-34 撬棍：站在靠近支点一侧更省体力（消耗差 ≥40%），1.2s 撬动反馈
 * - FR-35 动滑轮：拉绳 1.5s 后吊灯砸落造成范围伤害
 * - FR-39 弹簧板：站上去 0.5s 蓄力弹起（顶点约 300px），落地后重新蓄力
 * - FR-54 静电蓄能：持续移动 6s 蓄满，下一次开火附带 40% 伤害放电
 *
 * 状态挂在 WeakMap 上，不进存档格式（联机以服务端世界为准）。
 */
export interface HardcoreState {
  time: number;
  pillarHp: Map<number, number>;
  collapsed: Set<number>;
  collapses: Array<{ propId: number; at: number; radius: number }>;
  springCharge: Map<number, number>;
  jumps: Map<EntityId, { z: number; vz: number }>;
  barrelTravel: Map<number, number>;
  barrelFuse: Map<number, number>;
  exploded: Set<number>;
  pendulum: Map<number, { angle: number; vel: number; cooldown: number }>;
  crowbar: Map<number, { progress: number; by: EntityId }>;
  pulley: Map<number, { progress: number; by: EntityId }>;
  buoyant: Set<EntityId>;
  staticCharge: Map<EntityId, number>;
  staticReady: Set<EntityId>;
  staticBuff: Map<EntityId, { until: number }>;
  sonar: Map<EntityId, { until: number; next: number; x: number; y: number }>;
  ragdolls: Ragdoll[];
  chained: Map<EntityId, { propId: number; until: number; hpAt: number }>;
  chainFree: Map<EntityId, number>;
  spikeCooldown: Map<EntityId, number>;
}

export interface Ragdoll {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  radius: number;
}

const RAGDOLL_MAX = 8;
const RAGDOLL_LIFE = 2.4;
const CHAIN_DURATION = 2;
const CHAIN_COOLDOWN = 3;
const SPIKE_COOLDOWN = 0.6;
const SPIKE_DAMAGE = 14;
const SPIKE_SCALE = 2;
const SONAR_DURATION = 2;
const SONAR_COOLDOWN = 8;
const SONAR_RADIUS = 620;

onEnemyDeath((world, id, x, y, _type, radius, boss) => {
  if (boss || radius > 30) return;
  const state = hardcoreState(world);
  const vel = world.velocities.get(id);
  let vx = vel?.x ?? 0;
  let vy = vel?.y ?? 0;
  if (Math.hypot(vx, vy) < 20) {
    const angle = world.rng.float(0, Math.PI * 2);
    vx = Math.cos(angle) * 140;
    vy = Math.sin(angle) * 140;
  }
  state.ragdolls.push({
    x, y, vx, vy,
    angle: world.transforms.get(id)?.angle ?? 0,
    spin: world.rng.float(-5, 5) || 3,
    life: RAGDOLL_LIFE,
    maxLife: RAGDOLL_LIFE,
    radius,
  });
  while (state.ragdolls.length > RAGDOLL_MAX) state.ragdolls.shift();
});

const states = new WeakMap<GameWorld, HardcoreState>();

export function hardcoreState(world: GameWorld): HardcoreState {
  let state = states.get(world);
  if (!state) {
    const pillarHp = new Map<number, number>();
    for (const prop of world.props) if (prop.kind === 'pillar') pillarHp.set(prop.id, 140);
    state = {
      time: 0,
      pillarHp,
      collapsed: new Set(),
      collapses: [],
      springCharge: new Map(),
      jumps: new Map(),
      barrelTravel: new Map(),
      barrelFuse: new Map(),
      exploded: new Set(),
      pendulum: new Map(),
      crowbar: new Map(),
      pulley: new Map(),
      buoyant: new Set(),
      staticCharge: new Map(),
      staticReady: new Set(),
      staticBuff: new Map(),
      sonar: new Map(),
      ragdolls: [],
      chained: new Map(),
      chainFree: new Map(),
      spikeCooldown: new Map(),
    };
    states.set(world, state);
  }
  return state;
}

const SPRING_CHARGE = 0.5;
const SPRING_APEX = 300;
const SPRING_GRAVITY = 1400;
const BARREL_TRAVEL = 200;
const BARREL_FUSE = 2.2;
const CROWBAR_DURATION = 1.2;
const PULLEY_DURATION = 1.5;
const STATIC_CHARGE_TIME = 6;
const STATIC_BUFF = 1.4;
const STATIC_BUFF_TIME = 0.6;
const COLLAPSE_WARN = 0.6;

function firstTime(world: GameWorld, key: string, text: string): void {
  if (world.physicsSeen.has(key)) return;
  world.physicsSeen.add(key);
  sendNotice(world, text, 'info');
}

function inLava(world: GameWorld, point: Vec2): boolean {
  for (const hazard of hazardsOf(biomeAt(point))) {
    if (hazard.kind !== 'lava') continue;
    if (Math.hypot(point.x - hazard.x, point.y - hazard.y) <= hazard.radius) return true;
  }
  return false;
}

/** 弹道命中岩柱时由投射物系统调用：累计伤害，打断后进入 0.6s 预警。 */
export function damagePillar(world: GameWorld, propId: number, amount: number): void {
  const state = hardcoreState(world);
  if (state.collapsed.has(propId)) return;
  const hp = (state.pillarHp.get(propId) ?? 140) - amount;
  state.pillarHp.set(propId, hp);
  if (hp > 0) return;
  if (state.collapses.some((item) => item.propId === propId)) return;
  const prop = world.props.find((item) => item.id === propId);
  if (!prop) return;
  state.collapses.push({ propId, at: state.time + COLLAPSE_WARN, radius: prop.r + 70 });
  sendNotice(world, '结构坍塌：岩柱裂开了，0.6 秒后塌落，快离开！', 'warn');
  firstTime(world, 'collapse', '结构坍塌：沉重结构被打断会先预警再塌落，离开阴影范围');
}

/** 爆桶/坍塌等 AOE：按半径结算敌人与玩家。 */
function areaDamage(world: GameWorld, x: number, y: number, radius: number, damage: number, exclude?: number): void {
  world.bus.emit('fx:explosion', { x, y, radius, power: damage / 60 });
  for (const id of [...world.enemies.keys()]) {
    const t = world.transforms.get(id);
    if (!t) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d > radius) continue;
    const falloff = 1 - (d / radius) * 0.5;
    applyDamage(world, id, damage * falloff, { kind: 'hit', silent: true });
    const k = world.knockbacks.get(id);
    if (k && d > 0.001) {
      const push = (1 - d / radius) * 520;
      k.x += ((t.x - x) / d) * push;
      k.y += ((t.y - y) / d) * push;
    }
  }
  for (const id of world.players.keys()) {
    if (exclude !== undefined && id === exclude) continue;
    const t = world.transforms.get(id);
    if (!t) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d > radius) continue;
    const falloff = 1 - (d / radius) * 0.5;
    damagePlayer(world, damage * falloff * 0.6, id);
  }
}

/** 玩家按交互键时：先找闸刀（props.ts 处理），没有闸刀时找撬棍/滑轮/摆锤。 */
export function interactHardcoreProp(world: GameWorld, playerId: EntityId): boolean {
  const transform = world.transforms.get(playerId);
  const player = world.players.get(playerId);
  if (!transform || !player) return false;
  const state = hardcoreState(world);

  for (const prop of world.props) {
    const dist = Math.hypot(transform.x - prop.x, transform.y - prop.y);
    if (dist > 96) continue;
    if (prop.kind === 'crowbar' && prop.on === false) {
      // 站得靠近「重物侧」（右侧）代表支点靠近重物：更省力
      const nearPivot = transform.x > prop.x;
      const cost = Math.round(player.staminaMax * (nearPivot ? 0.18 : 0.32));
      if (player.stamina < cost) {
        sendNotice(world, `体力不足：撬棍需要 ${cost} 体力（靠近重物侧更省力）`, 'warn');
        return true;
      }
      player.stamina = Math.max(0, player.stamina - cost);
      player.staminaDelay = world.config.stamina.regenDelay;
      state.crowbar.set(prop.id, { progress: 0, by: playerId });
      sendNotice(world, `撬动中…（消耗 ${cost} 体力，${nearPivot ? '省力档' : '费力档'}）`, 'info');
      firstTime(world, 'crowbar', '杠杆：支点越靠近重物越省力，F₁L₁ = F₂L₂');
      return true;
    }
    if (prop.kind === 'pulley' && !prop.on) {
      if (state.pulley.has(prop.id)) return true;
      state.pulley.set(prop.id, { progress: 0, by: playerId });
      sendNotice(world, '正在拉动动滑轮…（省力但更慢）', 'info');
      firstTime(world, 'pulley', '动滑轮：省力一半，但拉绳时间增加 50%');
      return true;
    }
    if (prop.kind === 'pendulum') {
      const swing = state.pendulum.get(prop.id) ?? { angle: 0, vel: 0, cooldown: 0 };
      swing.vel += 4.2;
      state.pendulum.set(prop.id, swing);
      firstTime(world, 'pendulum', '摆锤：推动后按单摆规律来回摆动，撞到会受到伤害');
      return true;
    }
  }
  return false;
}

export function isPropBroken(world: GameWorld, propId: number): boolean {
  return hardcoreState(world).collapsed.has(propId) || hardcoreState(world).exploded.has(propId);
}

export function barrelTravelOf(world: GameWorld, propId: number): number {
  return hardcoreState(world).barrelTravel.get(propId) ?? 0;
}

export function setBarrelTravel(world: GameWorld, propId: number, value: number): void {
  hardcoreState(world).barrelTravel.set(propId, value);
}

/** 供渲染层查询跳跃高度（0 表示地面）。 */
export function jumpHeightOf(world: GameWorld, id: EntityId): number {
  return hardcoreState(world).jumps.get(id)?.z ?? 0;
}

/** 供渲染层查询摆锤角度。 */
export function pendulumAngleOf(world: GameWorld, propId: number): number {
  return hardcoreState(world).pendulum.get(propId)?.angle ?? 0;
}

/** 熔岩浮力的垂直下沉量（0..1），供渲染层把身体往下沉一点表现半浮。 */
export function buoyancySinkOf(world: GameWorld, id: EntityId): number {
  return hardcoreState(world).buoyant.has(id) ? 1 : 0;
}

export function ragdollsOf(world: GameWorld): Ragdoll[] {
  return hardcoreState(world).ragdolls;
}

/** 声呐脉冲：持续 2s、冷却 8s；返回当前正在扩散的波前进度（0..1）。 */
export function sonarPulseOf(world: GameWorld, id: EntityId): { x: number; y: number; progress: number; radius: number } | null {
  const state = hardcoreState(world);
  const pulse = state.sonar.get(id);
  if (!pulse || state.time >= pulse.until) return null;
  const progress = 1 - (pulse.until - state.time) / SONAR_DURATION;
  return { x: pulse.x, y: pulse.y, progress, radius: SONAR_RADIUS };
}

export function chainOf(world: GameWorld, id: EntityId): { propId: number; until: number } | null {
  const state = hardcoreState(world);
  const item = state.chained.get(id);
  if (!item) return null;
  return { propId: item.propId, until: item.until };
}

export function triggerSonar(world: GameWorld, playerId: EntityId): boolean {
  const t = world.transforms.get(playerId);
  if (!t) return false;
  const state = hardcoreState(world);
  const current = state.sonar.get(playerId);
  if (current && state.time < current.next) {
    sendNotice(world, `声呐冷却中：还有 ${Math.ceil(current.next - state.time)} 秒`, 'info');
    return true;
  }
  state.sonar.set(playerId, { until: state.time + SONAR_DURATION, next: state.time + SONAR_COOLDOWN, x: t.x, y: t.y });
  sendNotice(world, '声呐脉冲：2 秒内显示周围障碍轮廓（静止的敌人不会被探测到）', 'info');
  firstTime(world, 'sonar', '声呐：障碍物与移动中的敌人会反射声波，静止的敌人不可见');
  return true;
}

export function hardcoreSystem(world: GameWorld, dt: number): void {
  const state = hardcoreState(world);
  state.time += dt;
  const players = world.players;

  // ---- FR-16 坍塌结算 ----
  for (let i = state.collapses.length - 1; i >= 0; i -= 1) {
    const item = state.collapses[i];
    if (!item || state.time < item.at) continue;
    state.collapses.splice(i, 1);
    const prop = world.props.find((p) => p.id === item.propId);
    if (!prop) continue;
    state.collapsed.add(prop.id);
    areaDamage(world, prop.x, prop.y, item.radius, 45);
    const frac = (prop.x % 300) / 300;
    prop.r = 12;
    prop.hardness = 0;
    prop.label = `${prop.label}（已塌落）`;
    // 塌落位置保留碎块，但把坐标挪一点让渲染上能看出区别
    prop.x += frac > 0.5 ? 6 : -6;
  }

  // ---- FR-39 弹簧板 ----
  for (const prop of world.props) {
    if (prop.kind !== 'spring') continue;
    const charge = state.springCharge.get(prop.id) ?? 0;
    let anyOn = false;
    for (const id of world.ecs.ids()) {
      const t = world.transforms.get(id);
      const m = world.movements.get(id);
      if (!t || !m) continue;
      const on = Math.hypot(t.x - prop.x, t.y - prop.y) < prop.r + m.radius * 0.6;
      if (!on) continue;
      anyOn = true;
      if (state.jumps.has(id)) continue;
      const next = charge + dt;
      if (next >= SPRING_CHARGE) {
        const vz = Math.sqrt(2 * SPRING_GRAVITY * SPRING_APEX);
        state.jumps.set(id, { z: 0.01, vz });
        state.springCharge.set(prop.id, 0);
        const player = players.get(id);
        if (player) {
          player.invulnerable = Math.max(player.invulnerable, 0.3);
          sendNotice(world, '弹簧板弹起！', 'info');
        }
        firstTime(world, 'spring', '弹性势能：压得越久弹得越高，落地后可以再次蓄力');
      } else {
        state.springCharge.set(prop.id, next);
      }
      if (next >= SPRING_CHARGE) break;
    }
    if (!anyOn && charge > 0) state.springCharge.set(prop.id, Math.max(0, charge - dt * 2));
    else if (!anyOn) state.springCharge.delete(prop.id);
  }

  // 跳跃（垂直方向用 z 表示）：顶点 SPRING_APEX，落地清空
  for (const [id, jump] of [...state.jumps]) {
    jump.vz -= SPRING_GRAVITY * dt;
    jump.z += jump.vz * dt;
    const player = players.get(id);
    if (player && player.hp > 0) player.invulnerable = Math.max(player.invulnerable, 0.04);
    if (jump.z <= 0) state.jumps.delete(id);
  }

  // ---- FR-17 爆桶 ----
  for (const prop of world.props) {
    if (prop.kind !== 'barrel' || state.exploded.has(prop.id)) continue;
    const travel = state.barrelTravel.get(prop.id) ?? 0;
    let fuse = state.barrelFuse.get(prop.id);
    if (fuse === undefined && travel >= BARREL_TRAVEL) {
      fuse = BARREL_FUSE;
      sendNotice(world, '爆桶被推了 200px 以上，引信已点燃！', 'warn');
      firstTime(world, 'barrel', '可推爆桶：推动 200px 以上就会点燃引信');
    }
    if (fuse === undefined) continue;
    fuse -= dt;
    if (fuse > 0) {
      state.barrelFuse.set(prop.id, fuse);
      continue;
    }
    state.barrelFuse.delete(prop.id);
    state.exploded.add(prop.id);
    areaDamage(world, prop.x, prop.y, 160, 70);
    prop.r = 6;
    prop.hardness = 0;
    prop.kind = 'debris' as never;
  }

  // ---- FR-17 压力板 ----
  for (const prop of world.props) {
    if (prop.kind !== 'plate') continue;
    let pressed = false;
    for (const id of world.ecs.ids()) {
      const t = world.transforms.get(id);
      const m = world.movements.get(id);
      if (!t || !m) continue;
      if (Math.hypot(t.x - prop.x, t.y - prop.y) > prop.r + m.radius) continue;
      const heavyEnemy = world.enemies.get(id);
      if (heavyEnemy) {
        // 只有重甲单位能压动压力板（p = F / S）
        if (heavyEnemy.type === 'caldera_hulk' || heavyEnemy.type === 'lavaback' || heavyEnemy.type === 'obsidian_knight' || heavyEnemy.type === 'ashwalker') {
          pressed = true;
          break;
        }
        continue;
      }
      pressed = true; // 玩家或箱子
      break;
    }
    if (!pressed) {
      for (const crate of world.props) {
        if (crate.kind !== 'crate' && crate.kind !== 'barrel') continue;
        if (Math.hypot(crate.x - prop.x, crate.y - prop.y) <= prop.r + crate.r) {
          pressed = true;
          break;
        }
      }
    }
    if (pressed && !prop.powered) firstTime(world, 'plate', '压力板：足够重的物体压住才会触发');
    prop.on = pressed;
    prop.powered = pressed;
  }

  // ---- FR-17 摆锤 ----
  for (const prop of world.props) {
    if (prop.kind !== 'pendulum') continue;
    const swing = state.pendulum.get(prop.id) ?? { angle: 0, vel: 0, cooldown: 0 };
    // 每次交互给一次角冲量；阻尼让摆幅逐渐衰减
    swing.vel += (-2.6 * Math.sin(swing.angle) - 1.1 * swing.vel) * dt;
    swing.angle = Math.max(-1.1, Math.min(1.1, swing.angle + swing.vel * dt));
    swing.cooldown = Math.max(0, swing.cooldown - dt);
    state.pendulum.set(prop.id, swing);
    const bobX = prop.x + Math.sin(swing.angle) * 130;
    const bobY = prop.y + Math.cos(swing.angle) * 130;
    if (swing.cooldown > 0 || Math.abs(swing.vel) < 0.6) continue;
    for (const id of [...world.enemies.keys(), ...players.keys()]) {
      const t = world.transforms.get(id);
      const m = world.movements.get(id);
      if (!t || !m) continue;
      if (Math.hypot(t.x - bobX, t.y - bobY) > prop.r + m.radius) continue;
      swing.cooldown = 0.6;
      if (players.has(id)) damagePlayer(world, 18, id);
      else applyDamage(world, id, 34, { kind: 'hit', silent: true });
      const k = world.knockbacks.get(id);
      if (k) {
        k.x += Math.sign(swing.vel) * 380;
        k.y += 120;
      }
    }
  }

  // ---- FR-34 撬棍 / FR-35 滑轮：持续进度 ----
  for (const [propId, task] of [...state.crowbar]) {
    task.progress += dt;
    const prop = world.props.find((p) => p.id === propId);
    if (!prop || task.progress < CROWBAR_DURATION) continue;
    state.crowbar.delete(propId);
    prop.on = true;
    prop.powered = true;
    sendNotice(world, `${prop.label} 撬开了！`, 'info');
  }
  for (const [propId, task] of [...state.pulley]) {
    task.progress += dt;
    const prop = world.props.find((p) => p.id === propId);
    if (!prop || task.progress < PULLEY_DURATION) continue;
    state.pulley.delete(propId);
    prop.on = true;
    areaDamage(world, prop.x, prop.y, 140, 60);
    sendNotice(world, '吊灯砸落！', 'warn');
  }

  // ---- FR-33 浮力 ----
  for (const id of players.keys()) {
    const t = world.transforms.get(id);
    const player = players.get(id);
    if (!t || !player) continue;
    const lava = inLava(world, t);
    if (lava) {
      if (!state.buoyant.has(id)) {
        state.buoyant.add(id);
        firstTime(world, 'buoyancy', '浮力：熔岩里身体半浮，移速下降 35%');
      }
      player.envSlow = Math.min(player.envSlow, 0.65);
    } else if (state.buoyant.delete(id)) {
      player.envSlow = Math.max(player.envSlow, 1);
    }
  }

  // ---- FR-54 静电蓄能 ----
  for (const id of players.keys()) {
    const player = players.get(id);
    const velocity = world.velocities.get(id);
    if (!player || !velocity) continue;
    const moving = Math.hypot(velocity.x, velocity.y) > 24;
    const charge = (state.staticCharge.get(id) ?? 0) + (moving ? dt : 0);
    if (charge >= STATIC_CHARGE_TIME && !state.staticReady.has(id)) {
      state.staticReady.add(id);
      state.staticCharge.set(id, STATIC_CHARGE_TIME);
      if (id === world.playerId) sendNotice(world, '静电蓄满：下一次开火附带 40% 放电伤害', 'info');
      firstTime(world, 'static', '静电：持续移动 6 秒蓄满，下次攻击附带 40% 放电伤害');
      continue;
    }
    state.staticCharge.set(id, Math.min(charge, STATIC_CHARGE_TIME));
    if (state.staticReady.has(id) && !state.staticBuff.has(id)) {
      const input = controlInput(world, id);
      if (input.fireHeld) {
        state.staticReady.delete(id);
        state.staticCharge.set(id, 0);
        player.damageMult *= STATIC_BUFF;
        state.staticBuff.set(id, { until: state.time + STATIC_BUFF_TIME });
        world.bus.emit('fx:explosion', { x: world.transforms.get(id)?.x ?? 0, y: world.transforms.get(id)?.y ?? 0, radius: 80, power: 0.5 });
      }
    }
  }
  for (const [id, buff] of [...state.staticBuff]) {
    if (state.time < buff.until) continue;
    state.staticBuff.delete(id);
    const player = players.get(id);
    if (player) player.damageMult /= STATIC_BUFF;
  }

  // ---- FR-18 局部布娃娃：小型敌人死亡后刚体化（同屏 ≤8 具，超限淘汰最旧） ----
  for (let i = state.ragdolls.length - 1; i >= 0; i -= 1) {
    const rag = state.ragdolls[i];
    if (!rag) continue;
    rag.life -= dt;
    if (rag.life <= 0) { state.ragdolls.splice(i, 1); continue; }
    rag.x += rag.vx * dt;
    rag.y += rag.vy * dt;
    const damp = Math.exp(-4 * dt);
    rag.vx *= damp;
    rag.vy *= damp;
    rag.spin *= damp;
    rag.angle += rag.spin * dt;
    const bounds = world.bounds;
    if (bounds) {
      if (rag.x < rag.radius) { rag.x = rag.radius; rag.vx = Math.abs(rag.vx) * 0.5; }
      if (rag.x > bounds.x - rag.radius) { rag.x = bounds.x - rag.radius; rag.vx = -Math.abs(rag.vx) * 0.5; }
      if (rag.y < rag.radius) { rag.y = rag.radius; rag.vy = Math.abs(rag.vy) * 0.5; }
      if (rag.y > bounds.y - rag.radius) { rag.y = bounds.y - rag.radius; rag.vy = -Math.abs(rag.vy) * 0.5; }
    }
  }

  // ---- FR-17 锁链：缠住玩家 ≤2s，限制移动；受到伤害或闪避可提前打断 ----
  for (const prop of world.props) {
    if (prop.kind !== 'chain' || prop.on) continue;
    for (const id of players.keys()) {
      if (state.chained.has(id)) continue;
      if ((state.chainFree.get(id) ?? 0) > state.time) continue;
      const t = world.transforms.get(id);
      const player = players.get(id);
      if (!t || !player || player.hp <= 0) continue;
      if (Math.hypot(t.x - prop.x, t.y - prop.y) > prop.r + 16) continue;
      state.chained.set(id, { propId: prop.id, until: state.time + CHAIN_DURATION, hpAt: player.hp });
      if (id === world.playerId) sendNotice(world, '被锁链缠住了！2 秒内受伤或闪避可挣脱', 'warn');
      firstTime(world, 'chain', '锁链：缠住后 2 秒内难以移动，受到伤害或闪避可以打断');
    }
  }
  for (const [id, chain] of [...state.chained]) {
    const player = players.get(id);
    const prop = world.props.find((p) => p.id === chain.propId);
    if (!player || player.hp <= 0 || !prop || prop.on) {
      state.chained.delete(id);
      continue;
    }
    const broke = player.hp < chain.hpAt - 0.5 || player.invulnerable > 0.05;
    if (broke || state.time >= chain.until) {
      state.chained.delete(id);
      state.chainFree.set(id, state.time + CHAIN_COOLDOWN);
      if (broke && id === world.playerId) sendNotice(world, '挣脱了锁链！', 'info');
      continue;
    }
    player.envSlow = Math.min(player.envSlow, 0.2);
    const t = world.transforms.get(id);
    if (t) {
      const maxLen = prop.r + 90;
      const dx = t.x - prop.x;
      const dy = t.y - prop.y;
      const d = Math.hypot(dx, dy);
      if (d > maxLen && d > 0.001) {
        t.x = prop.x + (dx / d) * maxLen;
        t.y = prop.y + (dy / d) * maxLen;
      }
    }
  }

  // ---- FR-31 尖刺：接触面积小压强大，伤害为普通接触的 2 倍 ----
  for (const prop of world.props) {
    if (prop.kind !== 'spike') continue;
    for (const id of world.ecs.ids()) {
      const t = world.transforms.get(id);
      const m = world.movements.get(id);
      if (!t || !m) continue;
      if (Math.hypot(t.x - prop.x, t.y - prop.y) > prop.r + m.radius * 0.7) continue;
      if ((state.spikeCooldown.get(id) ?? 0) > state.time) continue;
      state.spikeCooldown.set(id, state.time + SPIKE_COOLDOWN);
      const damage = SPIKE_DAMAGE * SPIKE_SCALE;
      if (players.has(id)) damagePlayer(world, damage, id);
      else applyDamage(world, id, damage, { kind: 'hit', silent: true });
      firstTime(world, 'spike', '压强 p = F / S：尖刺接触面积小，同样的力伤害翻倍');
    }
  }

  // 声呐脉冲生命周期：持续 2s 后不再显示，冷却 8s 结束后清理记录
  for (const [id, pulse] of [...state.sonar]) {
    if (state.time >= pulse.next) state.sonar.delete(id);
  }

  // 清理已不存在玩家的状态
  for (const id of [...state.staticCharge.keys()]) if (!players.has(id)) state.staticCharge.delete(id);
  for (const id of [...state.staticReady]) if (!players.has(id)) state.staticReady.delete(id);
  for (const id of [...state.buoyant]) if (!players.has(id)) state.buoyant.delete(id);
  for (const id of [...state.chained.keys()]) if (!players.has(id)) state.chained.delete(id);
  for (const id of [...state.chainFree.keys()]) if (!players.has(id)) state.chainFree.delete(id);
  for (const id of [...state.spikeCooldown.keys()]) if (!world.ecs.isAlive?.(id) && !players.has(id)) state.spikeCooldown.delete(id);
  for (const id of [...state.sonar.keys()]) if (!players.has(id)) state.sonar.delete(id);
}