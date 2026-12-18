import type { GameWorld } from '../shared/sim/world';
import type { EntityId } from '../shared/types';
import { KNOWLEDGE } from '../shared/education/knowledge';
import { evaluateEducation, QUESTS, type EducationProgress } from '../shared/education/quests';
import { hardcoreState } from '../shared/sim/hardcore';
import { cellAt } from '../shared/sim/terrain';

/**
 * Education Edition 面板（按 G 开关）：
 * 1) 实时物理量读数（速度 / 动能 / 静电荷 / 串联并联 / 地面材质与温度）
 * 2) 实验任务进度（做出来即完成，不发问答）
 * 3) 物理知识卡：已解锁条目展示公式 + 现象 + 实验步骤
 */
export interface EducationPanel {
  readonly isOpen: boolean;
  toggle(): void;
  close(): void;
  update(world: GameWorld, dt: number): void;
  progress: EducationProgress;
  destroy(): void;
}

const PANEL_ID = 'pf-edu-panel';
const READOUT_ID = 'pf-edu-readouts';

export function createEducationPanel(host: HTMLElement, world: GameWorld, playerId: EntityId): EducationPanel {
  const progress: EducationProgress = {
    completed: new Set<string>(world.physicsSeen),
    pending: 0,
  };

  // ---------- 实时读数条 ----------
  const readouts = document.createElement('div');
  readouts.id = READOUT_ID;
  Object.assign(readouts.style, {
    position: 'absolute',
    left: '12px',
    top: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '8px 10px',
    borderRadius: '10px',
    border: '1px solid rgba(94, 242, 255, 0.35)',
    background: 'rgba(8, 14, 24, 0.72)',
    color: '#d7f6ff',
    fontSize: '12px',
    lineHeight: '1.5',
    pointerEvents: 'none',
    zIndex: '15',
  });
  host.appendChild(readouts);

  // ---------- 图鉴按钮 ----------
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hud-map-btn';
  button.textContent = 'EDU G';
  button.title = '物理知识卡与实验任务 (G)';
  Object.assign(button.style, { position: 'absolute', right: '12px', top: '104px' });
  host.appendChild(button);

  // ---------- 知识卡面板 ----------
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  Object.assign(panel.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(4, 8, 14, 0.72)',
    zIndex: '70',
    padding: '24px',
  });
  const card = document.createElement('div');
  Object.assign(card.style, {
    width: 'min(760px, 94vw)',
    maxHeight: '86vh',
    overflowY: 'auto',
    padding: '18px 20px',
    borderRadius: '14px',
    border: '1px solid rgba(94, 242, 255, 0.55)',
    background: 'rgba(10, 18, 30, 0.96)',
    color: '#e6f7ff',
    fontFamily: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: '13px',
    lineHeight: '1.6',
    boxShadow: '0 0 32px rgba(45, 212, 255, 0.25)',
  });
  panel.appendChild(card);
  document.body.appendChild(panel);
  panel.addEventListener('click', (event) => {
    if (event.target === panel) close();
  });

  function close(): void {
    panel.style.display = 'none';
  }

  function rebuild(): void {
    const doneQuests = QUESTS.filter((quest) => progress.completed.has(quest.id)).length;
    const unlocked = KNOWLEDGE.filter((entry) => world.physicsSeen.has(entry.id)).length;
    card.innerHTML = '';
    const title = document.createElement('div');
    title.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px';
    title.innerHTML =
      `<b style="font-size:16px;color:#5ef2ff">物理知识卡 · Education Edition</b>` +
      `<span style="color:#9fb8c8">实验任务 ${doneQuests}/${QUESTS.length} · 知识卡 ${unlocked}/${KNOWLEDGE.length} · 按 G 关闭</span>`;
    card.appendChild(title);

    const questTitle = document.createElement('div');
    questTitle.style.cssText = 'margin:12px 0 6px;color:#ffb066;font-weight:700';
    questTitle.textContent = '实验任务';
    card.appendChild(questTitle);
    for (const quest of QUESTS) {
      const done = progress.completed.has(quest.id);
      const row = document.createElement('div');
      row.style.cssText =
        'display:flex;gap:8px;padding:5px 8px;border-radius:8px;margin-bottom:4px;border:1px solid ' +
        (done ? 'rgba(94,242,255,0.45)' : 'rgba(255,255,255,0.12)') +
        ';background:' + (done ? 'rgba(94,242,255,0.10)' : 'rgba(255,255,255,0.03)');
      row.innerHTML =
        `<span style="width:18px">${done ? '✅' : '⬜'}</span>` +
        `<span style="flex:1"><b>${escapeHtml(quest.title)}</b><br><span style="color:#9fb8c8">${escapeHtml(quest.goal)}</span></span>` +
        `<span style="color:#ffd166">+${quest.xp} XP</span>`;
      card.appendChild(row);
    }

    const kTitle = document.createElement('div');
    kTitle.style.cssText = 'margin:14px 0 6px;color:#ffb066;font-weight:700';
    kTitle.textContent = '知识卡';
    card.appendChild(kTitle);
    for (const entry of KNOWLEDGE) {
      const unlockedEntry = world.physicsSeen.has(entry.id);
      const block = document.createElement('div');
      block.style.cssText =
        'padding:8px 10px;border-radius:10px;margin-bottom:6px;border:1px solid ' +
        (unlockedEntry ? 'rgba(94,242,255,0.4)' : 'rgba(255,255,255,0.1)') +
        ';background:' + (unlockedEntry ? 'rgba(94,242,255,0.07)' : 'rgba(255,255,255,0.02)') +
        ';opacity:' + (unlockedEntry ? '1' : '0.72');
      block.innerHTML = unlockedEntry
        ? `<div style="display:flex;justify-content:space-between"><b>${escapeHtml(entry.title)}</b><span style="color:#9fb8c8">${escapeHtml(entry.grade)}</span></div>` +
          `<div style="color:#5ef2ff;font-family:monospace">${escapeHtml(entry.formula)}</div>` +
          `<div>${escapeHtml(entry.phenomenon)}</div>` +
          `<div style="color:#9fb8c8">实验：${escapeHtml(entry.experiment)}</div>`
        : `<div style="display:flex;justify-content:space-between"><b>${escapeHtml(entry.title)}</b><span style="color:#9fb8c8">未发现</span></div>` +
          `<div style="color:#9fb8c8">去基地东侧试验场：${escapeHtml(entry.experiment)}</div>`;
      card.appendChild(block);
    }
  }

  function toggle(): void {
    if (panel.style.display === 'none') {
      rebuild();
      panel.style.display = 'flex';
    } else {
      close();
    }
  }
  button.addEventListener('click', toggle);

  let readoutTimer = 0;
  let questTimer = 0;

  function updateReadouts(): void {
    const transform = world.transforms.get(playerId);
    const player = world.players.get(playerId);
    const velocity = world.velocities.get(playerId);
    if (!transform || !player || !velocity) return;
    // 40px = 1m，玩家质量按 60kg 计
    const speed = Math.hypot(velocity.x, velocity.y) / 40;
    const kinetic = 0.5 * 60 * speed * speed;
    const staticCharge = hardcoreState(world).staticCharge.get(playerId) ?? 0;
    const cell = cellAt(world.terrain, transform.x, transform.y);
    const materialName: Record<string, string> = {
      stone: '石地', ice: '冰面', mud: '泥地', oil: '油渍', water: '水面', ramp_up: '上坡', ramp_down: '下坡',
    };
    const material = cell?.material ?? 'stone';
    const heat = cell?.heat ?? 0;
    const fire = cell?.fire ?? 0;
    const series = world.circuits.get('series');
    const parallel = world.circuits.get('parallel');
    const lines = [
      `v = ${speed.toFixed(1)} m/s　Eₖ = ½mv² = ${kinetic.toFixed(0)} J`,
      `静电荷 ${(staticCharge / 6 * 100).toFixed(0)}%（蓄满 6s）`,
      `地面：${materialName[material] ?? material}　温度 ${(heat * 100).toFixed(0)}%${fire > 0 ? '　燃烧中 🔥' : ''}`,
      `串联 ${series?.powered ? '通' : '断'}${series?.tripped ? '（跳闸）' : ''}　并联 ${parallel?.powered ? '通' : '断'}${parallel?.tripped ? '（跳闸）' : ''}`,
    ];
    readouts.innerHTML = lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
  }

  return {
    progress,
    get isOpen() {
      return panel.style.display !== 'none';
    },
    toggle,
    close,
    update(w: GameWorld, dt: number) {
      readoutTimer += dt;
      if (readoutTimer >= 0.2) {
        readoutTimer = 0;
        if (w === world) updateReadouts();
      }
      questTimer += dt;
      if (questTimer >= 0.5) {
        questTimer = 0;
        const newly = evaluateEducation(world, progress);
        if (newly.length > 0) {
          const player = world.players.get(playerId);
          for (const quest of newly) {
            if (player) player.xp += quest.xp;
            world.bus.emit('ui:notice', { text: `实验完成：${quest.title}（+${quest.xp} XP），按 G 查看知识卡`, kind: 'info' });
            world.physicsSeen.add(quest.knowledgeId);
          }
          if (panel.style.display !== 'none') rebuild();
        }
      }
    },
    destroy() {
      readouts.remove();
      button.remove();
      panel.remove();
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;',
  );
}