import { BIOMES, HAZARDS, LANDMARKS, ZONES } from '../shared/data/biomes';
import { config } from '../shared/data/config';
import type { Vec2 } from '../shared/types.ts';
import type { GameWorld } from '../shared/sim/world';

export interface WorldMapCheck {
  ok: boolean;
  message: string;
  delay: number;
  target: Vec2;
}

export interface WorldMapOptions {
  host: HTMLElement;
  world: GameWorld;
  check(target: Vec2, base: boolean): WorldMapCheck;
  commit(target: Vec2, base: boolean): boolean;
}

export interface WorldMapHandle {
  open(): void;
  close(): void;
  toggle(): void;
  readonly isOpen: boolean;
}

function hex(value: number, alpha = 1): string {
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function createWorldMap(options: WorldMapOptions): WorldMapHandle {
  const el = document.createElement('div');
  el.className = 'world-map';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="world-map__panel">
      <header class="world-map__head">
        <div>
          <span class="world-map__kicker">STRATEGIC MAP / Z</span>
          <b>战略地图</b>
        </div>
        <div class="world-map__coords" data-role="coords">0, 0</div>
        <button type="button" class="world-map__close" data-role="close">关闭 Z</button>
      </header>
      <div class="world-map__stage">
        <canvas data-role="canvas"></canvas>
        <div class="world-map__channel" data-role="channel" hidden>
          <span>回基地引导</span>
          <b data-role="countdown">3.0</b>
          <small>移动或关闭地图会取消</small>
        </div>
      </div>
      <footer class="world-map__foot">
        <div class="world-map__stats">
          <span>体力 <b data-role="stamina">0</b></span>
          <span>传送冷却 <b data-role="cooldown">0.0s</b></span>
          <span class="world-map__cost">远距传送消耗 80% 体力 · 回基地 3s 引导 · 冷却 12s</span>
        </div>
        <div class="world-map__actions">
          <button type="button" data-role="base">回基地 · 3s</button>
          <button type="button" data-role="close">关闭</button>
        </div>
      </footer>
    </div>`;
  options.host.appendChild(el);

  const canvas = el.querySelector<HTMLCanvasElement>('[data-role="canvas"]')!;
  const ctx = canvas.getContext('2d')!;
  const coords = el.querySelector<HTMLElement>('[data-role="coords"]')!;
  const stamina = el.querySelector<HTMLElement>('[data-role="stamina"]')!;
  const cooldown = el.querySelector<HTMLElement>('[data-role="cooldown"]')!;
  const channel = el.querySelector<HTMLElement>('[data-role="channel"]')!;
  const countdown = el.querySelector<HTMLElement>('[data-role="countdown"]')!;
  let open = false;
  let channelStarted = 0;
  let channelTarget: Vec2 | null = null;
  let channelBase = false;
  let timer = 0;

  const player = (): { x: number; y: number; stamina: number; staminaMax: number; teleportCooldown: number } | null => {
    const id = options.world.playerId;
    if (id === null) return null;
    const p = options.world.players.get(id);
    const t = options.world.transforms.get(id);
    if (!p || !t) return null;
    return { x: t.x, y: t.y, stamina: p.stamina, staminaMax: p.staminaMax, teleportCooldown: p.teleportCooldown };
  };

  const draw = (): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    const sx = w / config.world.width;
    const sy = h / config.world.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050a10';
    ctx.fillRect(0, 0, w, h);

    // 群系底图
    for (const zone of ZONES) {
      const def = BIOMES[zone.id];
      ctx.fillStyle = hex(def?.accent ?? 0x888888, zone.id === 'ember' ? 0.055 : 0.14);
      ctx.fillRect(zone.x * sx, zone.y * sy, zone.width * sx, zone.height * sy);
      ctx.strokeStyle = hex(def?.accent ?? 0x888888, 0.42);
      ctx.lineWidth = 1;
      ctx.strokeRect(zone.x * sx + 0.5, zone.y * sy + 0.5, zone.width * sx - 1, zone.height * sy - 1);
      if (def) {
        ctx.fillStyle = hex(def.accent, 0.7);
        ctx.font = `600 ${Math.max(9, Math.min(13, w / 95))}px Inter, sans-serif`;
        const labelX = zone.id === 'ember' ? Math.max(8, w - 58) : zone.x * sx + 8;
        ctx.fillText(def.name, labelX, zone.y * sy + 18);
      }
    }

    // 空格网格
    ctx.strokeStyle = 'rgba(94, 242, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 9; i += 1) {
      const x = (w / 9) * i;
      const y = (h / 7) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      if (i < 7) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    // 危害圈
    for (const hazard of HAZARDS) {
      ctx.beginPath();
      ctx.arc(hazard.x * sx, hazard.y * sy, Math.max(2, hazard.radius * sx), 0, Math.PI * 2);
      ctx.fillStyle =
        hazard.kind === 'lava'
          ? 'rgba(255, 92, 45, 0.22)'
          : hazard.kind === 'crystal'
            ? 'rgba(122, 245, 255, 0.18)'
            : 'rgba(155, 209, 122, 0.14)';
      ctx.fill();
      ctx.strokeStyle =
        hazard.kind === 'lava'
          ? 'rgba(255, 92, 45, 0.5)'
          : hazard.kind === 'crystal'
            ? 'rgba(122, 245, 255, 0.45)'
            : 'rgba(155, 209, 122, 0.4)';
      ctx.stroke();
    }

    // 基地
    const baseX = config.base.x * sx;
    const baseY = config.base.y * sy;
    const baseW = config.base.width * sx;
    const baseH = config.base.height * sy;
    ctx.fillStyle = 'rgba(94, 242, 255, 0.16)';
    ctx.fillRect(baseX, baseY, baseW, baseH);
    ctx.strokeStyle = 'rgba(94, 242, 255, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(baseX + 0.5, baseY + 0.5, baseW - 1, baseH - 1);
    ctx.fillStyle = '#5ef2ff';
    ctx.font = '600 10px Inter, sans-serif';
    ctx.fillText('基地 / BASE', baseX + baseW + 6, baseY + 10);

    // 地标
    ctx.font = '500 9px Inter, sans-serif';
    for (const mark of LANDMARKS) {
      const x = mark.x * sx;
      const y = mark.y * sy;
      const r = Math.max(3, Math.min(10, mark.radius * sx * 0.7));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 154, 74, 0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 154, 74, 0.72)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(245, 239, 233, 0.72)';
      ctx.fillText(mark.name, x + r + 4, y + 3);
    }

    // 玩家与队友
    const me = player();
    if (me) {
      const x = me.x * sx;
      const y = me.y * sy;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#5ef2ff';
      ctx.fill();
      ctx.strokeStyle = '#050a10';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(94, 242, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const ids = options.world.playerIds;
    for (const id of ids) {
      if (id === options.world.playerId) continue;
      const t = options.world.transforms.get(id);
      if (!t) continue;
      ctx.beginPath();
      ctx.arc(t.x * sx, t.y * sy, 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 154, 74, 0.9)';
      ctx.fill();
    }

    // 坐标刻度
    ctx.fillStyle = 'rgba(94, 242, 255, 0.5)';
    ctx.font = '8px "JetBrains Mono", monospace';
    ctx.fillText('0', 4, h - 4);
    ctx.fillText(`${config.world.width}`, w - 34, h - 4);
    ctx.fillText(`${config.world.height}`, 4, 10);
    if (me) coords.textContent = `${Math.round(me.x)}, ${Math.round(me.y)}`;
  };

  const updateStats = (): void => {
    const me = player();
    if (!me) return;
    stamina.textContent = `${Math.floor(me.stamina)} / ${Math.round(me.staminaMax)}`;
    cooldown.textContent = me.teleportCooldown > 0 ? `${me.teleportCooldown.toFixed(1)}s` : 'READY';
    cooldown.classList.toggle('is-hot', me.teleportCooldown > 0);
    if (channelTarget) {
      const left = Math.max(0, 3 - (performance.now() - channelStarted) / 1000);
      countdown.textContent = left.toFixed(1);
      if (left <= 0) finishChannel();
    }
    draw();
  };

  const finishChannel = (): void => {
    if (!channelTarget) return;
    const target = channelTarget;
    const base = channelBase;
    channelTarget = null;
    channel.hidden = true;
    const ok = options.commit(target, base);
    if (!ok) options.world.bus.emit('ui:notice', { text: '传送失败', kind: 'warn' });
    close();
  };

  const startChannel = (target: Vec2, base: boolean): void => {
    channelStarted = performance.now();
    channelTarget = target;
    channelBase = base;
    channel.hidden = false;
    countdown.textContent = '3.0';
  };

  const request = (target: Vec2, base: boolean): void => {
    if (channelTarget) return;
    const check = options.check(target, base);
    if (!check.ok) {
      options.world.bus.emit('ui:notice', { text: check.message, kind: 'warn' });
      return;
    }
    if (check.delay > 0) {
      startChannel(check.target, base);
      return;
    }
    clampAndCommit(check.target, base);
  };

  const clampAndCommit = (target: Vec2, base: boolean): void => {
    const ok = options.commit(target, base);
    if (!ok) options.world.bus.emit('ui:notice', { text: '传送失败', kind: 'warn' });
    close();
  };

  const onCanvasClick = (event: MouseEvent): void => {
    if (channelTarget) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (event.clientY - rect.top) / Math.max(1, rect.height);
    if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return;
    const target = { x: nx * config.world.width, y: ny * config.world.height };
    const inBase =
      target.x >= config.base.x &&
      target.x <= config.base.x + config.base.width &&
      target.y >= config.base.y &&
      target.y <= config.base.y + config.base.height;
    request(target, inBase);
  };

  const close = (): void => {
    open = false;
    channelTarget = null;
    channel.hidden = true;
    el.classList.remove('is-open');
    el.setAttribute('aria-hidden', 'true');
    window.clearInterval(timer);
  };

  canvas.addEventListener('click', onCanvasClick);
  el.querySelectorAll<HTMLButtonElement>('[data-role="close"]').forEach((button) => {
    button.addEventListener('click', close);
  });
  el.querySelector<HTMLButtonElement>('[data-role="base"]')?.addEventListener('click', () => {
    request({ ...config.base.spawn }, true);
  });

  return {
    get isOpen() {
      return open;
    },
    open(): void {
      if (open) return;
      open = true;
      el.classList.add('is-open');
      el.setAttribute('aria-hidden', 'false');
      draw();
      window.clearInterval(timer);
      timer = window.setInterval(updateStats, 160);
    },
    close,
    toggle(): void {
      if (open) close();
      else this.open();
    },
  };
}
