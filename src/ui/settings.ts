import type { AudioBus } from '../audio/audiobus';
import {
  DEFAULT_SETTINGS,
  type GameSettings,
  type Quality,
  type AimAssist,
  type Feel,
  type SelfDamage,
} from '../app/settings';

export interface SettingsPanelOptions {
  settings: GameSettings;
  audio: AudioBus;
  version: string;
  /** 当前实际生效的渲染后端（WEBGPU / WEBGL / CANVAS 2D）。 */
  backend: string;
  saveInfo: { level: number; kills: number; playtimeSec: number } | null;
  onChange(patch: Partial<GameSettings>): void;
  onAudio(volumes: { master: number; sfx: number; ui: number; music: number }, muted: boolean): void;
  /** 渲染器参数改动后重载页面。 */
  onReload(): void;
  /** 切换全屏，返回切换后的状态。 */
  onFullscreen(): boolean;
}

export interface SettingsPanel {
  open(tab?: string): void;
  close(): void;
  toggle(): void;
  readonly isOpen: boolean;
}

const TABS: Array<{ id: string; label: string; en: string }> = [
  { id: 'graphics', label: '画面', en: 'GRAPHICS' },
  { id: 'render', label: '渲染', en: 'RENDER' },
  { id: 'audio', label: '音频', en: 'AUDIO' },
  { id: 'controls', label: '操作', en: 'CONTROLS' },
  { id: 'feel', label: '手感', en: 'PHYSICS' },
  { id: 'about', label: '存档', en: 'PROFILE' },
];

function seg(key: string, options: Array<{ value: string; label: string }>): string {
  return `<div class="settings__seg" data-seg="${key}">${options
    .map((o) => `<button type="button" data-value="${o.value}">${o.label}</button>`)
    .join('')}</div>`;
}

function slider(key: string, min: number, max: number, step: number, hint: string): string {
  return `<label class="settings__slider">
    <input type="range" data-slider="${key}" min="${min}" max="${max}" step="${step}" />
    <b data-out="${key}">100%</b>
    <em>${hint}</em>
  </label>`;
}

function toggle(key: string, hint: string): string {
  return `<div class="settings__toggle-wrap">
    <button type="button" class="settings__toggle" data-toggle="${key}" role="switch" aria-checked="true"><i></i></button>
    <em>${hint}</em>
  </div>`;
}

function row(name: string, en: string, control: string): string {
  return `<div class="settings__row"><div class="settings__label"><b>${name}</b><span>${en}</span></div>${control}</div>`;
}

/** 全局设置页：画面 / 音频 / 操作 / 手感 / 存档，开始菜单与 HUD 齿轮共用。 */
export function createSettingsPanel(host: HTMLElement, options: SettingsPanelOptions): SettingsPanel {
  const { settings, audio } = options;
  const root = document.createElement('div');
  root.className = 'settings';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="settings__panel">
      <header class="settings__head">
        <div class="settings__title">
          <span>SYSTEM</span>
          <h2>游戏设置</h2>
        </div>
        <button type="button" class="settings__close" data-close aria-label="关闭设置">×</button>
      </header>
      <div class="settings__restart" data-role="restart" hidden>
        <span>渲染器参数已修改，重载后生效</span>
        <button type="button" data-role="reload">立即重载</button>
      </div>
      <div class="settings__body">
        <nav class="settings__nav">
          ${TABS.map((tab, index) => `<button type="button" data-tab="${tab.id}"${index === 0 ? ' class="is-active"' : ''}><b>${tab.label}</b><span>${tab.en}</span></button>`).join('')}
          <p class="settings__nav-note">改动即时生效<br>并写入本地存档</p>
        </nav>
        <div class="settings__content">
          <section class="settings__pane is-active" data-pane="graphics">
            ${row('画质档位', 'QUALITY', seg('quality', [
              { value: 'low', label: '低配' },
              { value: 'medium', label: '均衡' },
              { value: 'high', label: '高配' },
            ]))}
            <p class="settings__note">低配关闭面板模糊与光晕，弱机可稳 60 帧；均衡为默认。</p>
            ${row('粒子密度', 'PARTICLES', slider('particles', 0, 1.4, 0.1, '命中火花 / 爆炸 / 拖尾'))}
            ${row('屏幕震动', 'SHAKE', slider('shake', 0, 1.5, 0.1, '受击与爆炸的镜头冲击'))}
            ${row('镜头后坐', 'RECOIL', slider('recoil', 0, 1.5, 0.1, '开枪时朝反方向的短促偏移'))}
            ${row('伤害数字', 'DAMAGE NUMBERS', toggle('damageNumbers', '关闭后只留血条变化'))}
            ${row('准星', 'CROSSHAIR', toggle('crosshair', '触屏模式始终隐藏系统准星'))}
            ${row('性能诊断', 'DIAGNOSTICS', toggle('diag', '左下角 FPS / 坐标 / 实体数'))}
          </section>

          <section class="settings__pane" data-pane="render">
            ${row('渲染后端', `ACTIVE · ${options.backend}`, seg('backend', [
              { value: 'auto', label: '自动' },
              { value: 'webgpu', label: 'WebGPU' },
              { value: 'webgl', label: 'WebGL' },
              { value: 'canvas', label: 'Canvas' },
            ]))}
            <p class="settings__note">自动档按 WebGPU → WebGL → Canvas 依次回落；指定档失败也会继续回落，并在控制台留警告。Canvas 是 CPU 软渲染，最慢但兼容性最好。</p>
            ${row('分辨率倍率', 'RESOLUTION', seg('pixelRatio', [
              { value: '0', label: '自动' },
              { value: '0.75', label: '0.75×' },
              { value: '1', label: '1×' },
              { value: '1.5', label: '1.5×' },
            ]))}
            <p class="settings__note">决定内部渲染分辨率。自动 = 设备像素比（上限 2）；0.75× 适合高分屏弱 GPU，会略糊但明显省性能。</p>
            ${row('抗锯齿', 'ANTIALIAS', toggle('antialias', '关闭后边缘更硬，低端 GPU 可提速'))}
            ${row('渲染帧率上限', 'FRAME CAP', seg('renderHz', [
              { value: '0', label: '不限' },
              { value: '30', label: '30' },
              { value: '60', label: '60' },
              { value: '120', label: '120' },
            ]))}
            <p class="settings__note">只限制绘制，逻辑仍按 60Hz 固定步长推进，手感和判定不受影响；限帧后画面报告里的 FPS 仍是显示器刷新率。</p>
            ${row('HUD 缩放', 'HUD SCALE', slider('hudScale', 0.8, 1.4, 0.05, '0.85–1.25 之间最稳，4K 屏可调大'))}
            <div class="settings__row">
              <div class="settings__label"><b>显示模式</b><span>DISPLAY</span></div>
              <button type="button" class="settings__wide" data-role="fullscreen">进入全屏</button>
            </div>
            ${row('切后台自动暂停', 'AUTO PAUSE', toggle('autoPause', '单机切走窗口时自动开暂停菜单；联机不生效'))}
          </section>

          <section class="settings__pane" data-pane="audio">
            <div class="settings__audio" data-role="audio-rows"></div>
            <div class="settings__row">
              <div class="settings__label"><b>总静音</b><span>MUTE</span></div>
              <button type="button" class="settings__wide" data-role="mute">静音</button>
            </div>
            <p class="settings__note">32 音上限；机械层与法术层独立增益，音频按钮里有同一套滑杆。</p>
          </section>

          <section class="settings__pane" data-pane="controls">
            ${row('瞄准辅助', 'AIM ASSIST', seg('aimAssist', [
              { value: 'off', label: '关闭' },
              { value: 'normal', label: '标准' },
              { value: 'strong', label: '强' },
            ]))}
            <p class="settings__note">辅助只在目标与指向夹角很小时吸附；强档锥角 ×1.6，硬核手感本身更窄。</p>
            ${row('晃动闪避', 'SHAKE DODGE', toggle('shakeDodge', '触屏下快速晃动设备触发闪避，等同右下角闪避键'))}
            ${row('晃动灵敏度', 'SHAKE SENSITIVITY', seg('shakeSensitivity', [
              { value: 'low', label: '低' },
              { value: 'mid', label: '中' },
              { value: 'high', label: '高' },
            ]))}
            <p class="settings__note">高灵敏度容易误触；iOS 首次使用需在弹窗里允许「运动与方向」访问，桌面端无陀螺仪时不生效。</p>
            <div class="settings__keys">
              <div><b>WASD</b><span>移动（方向键同样可用）</span></div>
              <div><b>左键 / 右键</b><span>开火 / 闪避</span></div>
              <div><b>1 - 3 · 滚轮</b><span>切换技能槽</span></div>
              <div><b>R</b><span>大招（充能满）</span></div>
              <div><b>Z</b><span>战略地图 · 点击传送</span></div>
              <div><b>E / F</b><span>交互：商店、升级台、闸刀</span></div>
              <div><b>Tab</b><span>商店</span></div>
              <div><b>Esc</b><span>暂停 / 关闭面板</span></div>
            </div>
          </section>

          <section class="settings__pane" data-pane="feel">
            ${row('手感档位', 'FEEL', seg('feel', [
              { value: 'arcade', label: 'ARCADE' },
              { value: 'hardcore', label: 'HARDCORE' },
            ]))}
            <p class="settings__note">街机：加速快、刹车强、瞄准辅助宽。硬核：动量更足、后坐更明显、辅助收窄。</p>
            ${row('自伤', 'SELF DAMAGE', seg('selfDamage', [
              { value: 'off', label: '关闭' },
              { value: 'half', label: '半伤' },
              { value: 'full', label: '全额' },
            ]))}
            <p class="settings__note">只影响爆炸类法术对自己的伤害与推力；跳弹打到自己也按此结算。</p>
          </section>

          <section class="settings__pane" data-pane="about">
            <div class="settings__profile">
              <div><span>存档</span><b data-role="save-level">${options.saveInfo ? `LV ${options.saveInfo.level}` : '暂无'}</b></div>
              <div><span>击杀</span><b>${options.saveInfo ? options.saveInfo.kills : 0}</b></div>
              <div><span>行动时长</span><b>${options.saveInfo ? `${Math.floor(options.saveInfo.playtimeSec / 60)} 分钟` : '0 分钟'}</b></div>
              <div><span>版本</span><b>v${options.version}</b></div>
            </div>
            <p class="settings__note">设置保存在本机浏览器/客户端，不写入战斗存档，切换设备需重新调整。</p>
            <button type="button" class="settings__wide" data-role="reset">恢复默认设置</button>
          </section>
        </div>
      </div>
      <footer class="settings__foot">
        <span>ESC 关闭 · 设置立即生效</span>
        <button type="button" data-close>返回</button>
      </footer>
    </div>
  `;
  host.appendChild(root);

  const AUDIO_TRACKS: Array<{ key: 'master' | 'sfx' | 'ui' | 'music'; label: string }> = [
    { key: 'master', label: 'Master' },
    { key: 'sfx', label: 'SFX' },
    { key: 'ui', label: 'UI' },
    { key: 'music', label: 'Music' },
  ];
  const audioRows = root.querySelector<HTMLElement>('[data-role="audio-rows"]');
  if (audioRows) {
    audioRows.innerHTML = AUDIO_TRACKS.map(
      (track) => `<label class="settings__audio-row"><span>${track.label}</span>
        <input type="range" min="0" max="100" step="1" data-track="${track.key}" />
        <b data-track-out="${track.key}">100%</b></label>`,
    ).join('');
  }

  let open = false;

  /** 这些键只能在建渲染器时生效，改完提示重载。 */
  const RESTART_KEYS = new Set(['backend', 'pixelRatio', 'antialias']);
  const NUMERIC_KEYS = new Set(['pixelRatio', 'renderHz']);
  const restartBar = root.querySelector<HTMLElement>('[data-role="restart"]');
  let restartPending = false;

  const markRestart = (key: string): void => {
    if (!RESTART_KEYS.has(key)) return;
    restartPending = true;
    if (restartBar) restartBar.hidden = false;
  };

  root.querySelector('[data-role="reload"]')?.addEventListener('click', () => options.onReload());

  const paintSegs = (): void => {
    for (const group of root.querySelectorAll<HTMLElement>('[data-seg]')) {
      const key = group.dataset.seg as keyof GameSettings;
      for (const btn of group.querySelectorAll<HTMLButtonElement>('[data-value]')) {
        btn.classList.toggle('is-active', String(settings[key]) === btn.dataset.value);
      }
    }
  };

  const paintSliders = (): void => {
    for (const input of root.querySelectorAll<HTMLInputElement>('[data-slider]')) {
      const key = input.dataset.slider as 'shake' | 'recoil' | 'particles' | 'hudScale';
      input.value = String(settings[key]);
      const out = root.querySelector<HTMLElement>(`[data-out="${key}"]`);
      if (out) out.textContent = `${Math.round(settings[key] * 100)}%`;
    }
  };

  const paintToggles = (): void => {
    for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-toggle]')) {
      const key = btn.dataset.toggle as 'damageNumbers' | 'crosshair' | 'diag' | 'antialias' | 'autoPause';
      const on = Boolean(settings[key]);
      btn.setAttribute('aria-checked', String(on));
      btn.classList.toggle('is-on', on);
    }
  };

  const paintAudio = (): void => {
    const volumes = audio.settings;
    for (const track of AUDIO_TRACKS) {
      const input = root.querySelector<HTMLInputElement>(`[data-track="${track.key}"]`);
      const out = root.querySelector<HTMLElement>(`[data-track-out="${track.key}"]`);
      if (input) input.value = String(Math.round(volumes[track.key] * 100));
      if (out) out.textContent = `${Math.round(volumes[track.key] * 100)}%`;
    }
    const mute = root.querySelector<HTMLButtonElement>('[data-role="mute"]');
    if (mute) {
      mute.textContent = audio.isMuted ? '取消静音' : '静音';
      mute.classList.toggle('is-on', audio.isMuted);
    }
  };

  const paintAll = (): void => {
    paintSegs();
    paintSliders();
    paintToggles();
    paintAudio();
  };

  const setTab = (id: string): void => {
    for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      btn.classList.toggle('is-active', btn.dataset.tab === id);
    }
    for (const pane of root.querySelectorAll<HTMLElement>('[data-pane]')) {
      pane.classList.toggle('is-active', pane.dataset.pane === id);
    }
  };

  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    btn.addEventListener('click', () => {
      setTab(btn.dataset.tab ?? 'graphics');
      audio.playUi('uiClick');
    });
  }

  for (const group of root.querySelectorAll<HTMLElement>('[data-seg]')) {
    group.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-value]');
      if (!target) return;
      const key = group.dataset.seg as keyof GameSettings;
      const value = target.dataset.value;
      if (!value) return;
      const coerced = NUMERIC_KEYS.has(key) ? Number(value) : value;
      const changed = String(settings[key]) !== String(coerced);
      Object.assign(settings, { [key]: coerced });
      paintSegs();
      if (changed) markRestart(key);
      options.onChange({ [key]: coerced } as Partial<GameSettings>);
      audio.playUi('uiClick');
    });
  }

  for (const input of root.querySelectorAll<HTMLInputElement>('[data-slider]')) {
    input.addEventListener('input', () => {
      const key = input.dataset.slider as 'shake' | 'recoil' | 'particles' | 'hudScale';
      settings[key] = Number(input.value);
      const out = root.querySelector<HTMLElement>(`[data-out="${key}"]`);
      if (out) out.textContent = `${Math.round(settings[key] * 100)}%`;
      options.onChange({ [key]: settings[key] });
    });
  }

  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-toggle]')) {
    btn.addEventListener('click', () => {
      const key = btn.dataset.toggle as 'damageNumbers' | 'crosshair' | 'diag' | 'antialias' | 'autoPause';
      settings[key] = !settings[key];
      paintToggles();
      options.onChange({ [key]: settings[key] });
      audio.playUi('uiClick');
    });
  }

  for (const track of AUDIO_TRACKS) {
    const input = root.querySelector<HTMLInputElement>(`[data-track="${track.key}"]`);
    input?.addEventListener('input', () => {
      audio.setVolume(track.key, Number(input.value) / 100);
      const out = root.querySelector<HTMLElement>(`[data-track-out="${track.key}"]`);
      if (out) out.textContent = `${input.value}%`;
      options.onAudio(audio.settings, audio.isMuted);
    });
  }

  root.querySelector('[data-role="mute"]')?.addEventListener('click', () => {
    audio.setMuted(!audio.isMuted);
    paintAudio();
    options.onAudio(audio.settings, audio.isMuted);
  });

  root.querySelector('[data-role="reset"]')?.addEventListener('click', () => {
    Object.assign(settings, DEFAULT_SETTINGS);
    paintAll();
    markRestart('backend');
    options.onChange({ ...DEFAULT_SETTINGS });
    audio.playUi('uiClick');
  });

  const fullscreenBtn = root.querySelector<HTMLButtonElement>('[data-role="fullscreen"]');
  const paintFullscreen = (): void => {
    if (fullscreenBtn) fullscreenBtn.textContent = document.fullscreenElement ? '退出全屏' : '进入全屏';
  };
  fullscreenBtn?.addEventListener('click', () => {
    options.onFullscreen();
    paintFullscreen();
    audio.playUi('uiClick');
  });
  document.addEventListener('fullscreenchange', paintFullscreen);
  paintFullscreen();

  const close = (): void => {
    open = false;
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
  };

  for (const btn of root.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => {
      close();
      audio.playUi('uiClick');
    });
  }
  root.addEventListener('pointerdown', (event) => {
    if (event.target === root) close();
  });

  audio.onChange(paintAudio);
  paintAll();

  return {
    get isOpen(): boolean {
      return open;
    },
    open(tab = 'graphics'): void {
      open = true;
      paintAll();
      if (restartBar) restartBar.hidden = !restartPending;
      setTab(tab);
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
    },
    close,
    toggle(): void {
      if (open) close();
      else this.open();
    },
  } as SettingsPanel;
}
