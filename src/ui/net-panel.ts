import { VERSION } from '../app/version';
import { storage } from '../core/storage';

import {
  fetchRooms,
  fetchServers,
  probeServer,
  randomRoomCode,
  recentServers,
  saveRecentServer,
  toHttpBase,
  toWsUrl,
  type RoomEntry,
  type ServerEntry,
} from '../net/discovery';

const BIOME_LABEL: Record<string, string> = {
  ember: '灰烬荒原',
  grove: '焦木林',
  rift: '熔岩裂谷',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

function trim(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function defaultBase(): string {
  if (window.location.protocol.startsWith('http') && window.location.port === '8787') return window.location.origin;
  return `http://${window.location.hostname || '127.0.0.1'}:8787`;
}

function pingBars(latency: number | null | undefined): string {
  const bars = latency == null ? 0 : latency < 50 ? 5 : latency < 110 ? 4 : latency < 220 ? 3 : latency < 420 ? 2 : 1;
  return `<span class="mc-ping${bars ? ` is-${bars}` : ''}" title="${latency == null ? '离线' : `${latency}ms`}">${[6, 10, 14, 18, 22]
    .map((width) => `<i style="width:${width}px"></i>`)
    .join('')}</span>`;
}

/** HUD 多人游戏窗口：服务器列表、世界/房间、本机联机、创建世界与直接连接。 */
export interface NetPanelHandle {
  open(): void;
  close(): void;
}

export interface NetPanelOptions {
  button?: boolean;
  /** 开始菜单的公网服务器入口：只展示服务器与房间，不展示本机联机入口。 */
  serversOnly?: boolean;
}

export function createNetPanel(host: HTMLElement, options: NetPanelOptions = {}): NetPanelHandle {
  const withButton = options.button !== false;
  const serversOnly = options.serversOnly === true;
  const params = new URLSearchParams(window.location.search);
  const active = ['host', 'join', 'client', 'server'].includes(params.get('net') ?? '');
  const room = (params.get('room') ?? 'PF').toUpperCase();
  const name = params.get('name') ?? '';
  const addrParam = params.get('addr') ?? '';
  const touch = params.get('touch') === '1';

  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'hud-net-btn';
  button.className = 'audio-btn net-btn';
  button.title = '多人游戏';
  button.innerHTML = '<span class="audio-btn__icon">⇄</span>';

  const panel = document.createElement('div');
  panel.className = 'net-panel mc-net';
  panel.setAttribute('aria-hidden', 'true');

  const closeMarkup = '<button type="button" class="mc-net__close" data-role="close" aria-label="关闭">×</button>';
  const headerMarkup = (kicker: string, title: string): string => `
    <header class="mc-net__head">
      <span class="mc-net__block" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <div class="mc-net__brand"><b>${title}</b><small>${kicker}</small></div>
      ${closeMarkup}
    </header>`;

  if (active) {
    const invite = new URL(window.location.href);
    invite.search = '';
    invite.searchParams.set('net', 'join');
    invite.searchParams.set('room', room);
    if (name) invite.searchParams.set('name', name);
    if (addrParam) invite.searchParams.set('addr', addrParam);
    if (touch) invite.searchParams.set('touch', '1');
    const isHost = params.get('net') === 'host' || params.get('net') === 'server';
    panel.innerHTML = `
      <div class="mc-net__window">
        ${headerMarkup('MULTIPLAYER / SESSION', '多人游戏')}
        <div class="mc-net__active">
          <div class="mc-net__active-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          <h2>${isHost ? '世界已开启' : '已加入世界'}</h2>
          <p class="mc-net__active-sub">${isHost ? '房主权威模拟 · 队友可通过下方链接加入' : '客机输入已接入房主世界'}</p>
          <div class="mc-net__facts">
            <div><span>身份</span><b>${isHost ? '房主 / HOST' : '客机 / CLIENT'}</b></div>
            <div><span>房间码</span><b>${escapeHtml(room)}</b></div>
            <div><span>连接</span><b>${addrParam ? escapeHtml(addrParam) : '同浏览器 / 本机'}</b></div>
          </div>
          <label class="mc-net__field">邀请链接
            <input class="mc-net__input" data-role="invite" readonly value="${escapeHtml(invite.toString())}" />
          </label>
          <div class="mc-net__form-actions">
            <button type="button" class="mc-btn mc-btn--stone" data-role="copy">复制邀请链接</button>
            <button type="button" class="mc-btn mc-btn--danger" data-role="leave">离开世界</button>
          </div>
          <p class="mc-net__hint">2–4 人 · 20Hz 快照 · ${addrParam ? `服务器 ${escapeHtml(addrParam)}` : '同浏览器联机'}</p>
        </div>
      </div>`;
  } else {
    const recent = recentServers();
    const initialBase = toHttpBase(addrParam) || recent[0] || defaultBase();
    panel.innerHTML = `
      <div class="mc-net__window">
        ${headerMarkup(serversOnly ? 'SERVER BROWSER / ONLINE' : 'MULTIPLAYER / CO-OP', serversOnly ? '联机服务器' : '多人游戏')}
        <div class="mc-net__body">
          <section class="mc-net__screen" data-screen="worlds">
            <div class="mc-net__toolbar">
              <label class="mc-net__field mc-net__field--grow">玩家
                <input class="mc-net__input" data-role="name" maxlength="12" value="${escapeHtml(name || storage.getItem('pf.lastName') || 'Player')}" />
              </label>
              <label class="mc-net__field mc-net__field--grow">服务器地址
                <input class="mc-net__input" data-role="addr" list="pf-recent-servers" maxlength="200" value="${escapeHtml(initialBase)}" />
              </label>
              <div class="mc-net__toolbar-actions">
                <button type="button" class="mc-btn mc-btn--stone" data-role="refresh">刷新</button>
                <button type="button" class="mc-btn mc-btn--stone" data-role="add">保存地址</button>
              </div>
            </div>
            <datalist id="pf-recent-servers">${recent.map((item) => `<option value="${escapeHtml(item)}"></option>`).join('')}</datalist>

            <div class="mc-net__section"><span>服务器</span><small data-role="server-count"></small></div>
            <div class="mc-net__server-list" data-role="server-list"><p class="mc-net__empty">正在扫描服务器…</p></div>

            <div class="mc-net__section"><span>世界 / 房间</span><small data-role="room-count"></small></div>
            <div class="mc-net__world-list" data-role="world-list"><p class="mc-net__empty">选择服务器后查看公开世界。</p></div>

            <div class="mc-net__local" data-role="local-panel">
              <span class="mc-net__local-icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
              <div class="mc-net__local-main"><b>本机世界</b><small>同浏览器 · 无需服务器</small></div>
              <input class="mc-net__input mc-net__local-code" data-role="local-room" maxlength="8" value="${escapeHtml(room)}" aria-label="本机房间码" />
              <div class="mc-net__local-actions">
                <button type="button" class="mc-btn mc-btn--stone" data-role="local-create">创建</button>
                <button type="button" class="mc-btn mc-btn--stone" data-role="local-join">加入</button>
              </div>
            </div>
          </section>

          <section class="mc-net__screen" data-screen="create" hidden>
            <div class="mc-net__form-head"><span class="mc-net__block mc-net__block--green" aria-hidden="true"><i></i><i></i><i></i><i></i></span><div><b>创建世界</b><small>NEW WORLD</small></div></div>
            <div class="mc-net__form">
              <label class="mc-net__field">世界名称 / 房间码
                <span class="mc-net__inline"><input class="mc-net__input" data-role="create-room" maxlength="8" value="${escapeHtml(randomRoomCode())}" /><button type="button" class="mc-btn mc-btn--mini mc-btn--stone" data-role="create-random">随机</button></span>
              </label>
              <label class="mc-net__field">玩家昵称
                <input class="mc-net__input" data-role="create-name" maxlength="12" value="${escapeHtml(name || storage.getItem('pf.lastName') || 'Player')}" />
              </label>
              <div class="mc-net__field-label">运行位置</div>
              <div class="mc-net__segment">
                <button type="button" class="is-active" data-create-kind="local">本机世界</button>
                <button type="button" data-create-kind="server">专用服务器</button>
              </div>
              <label class="mc-net__field" data-role="create-addr-row" hidden>服务器地址（HTTP / WS）
                <input class="mc-net__input" data-role="create-addr" maxlength="200" value="${escapeHtml(initialBase)}" />
              </label>
              <p class="mc-net__hint" data-role="create-hint">本机世界使用 BroadcastChannel，同一浏览器双窗口即可联机；专用服务器需要先运行 <code>node server/index.mjs</code>。</p>
            </div>
            <div class="mc-net__form-actions">
              <button type="button" class="mc-btn mc-btn--stone" data-role="create-back">返回</button>
              <button type="button" class="mc-btn mc-btn--green" data-role="create-go">创建并进入</button>
            </div>
          </section>

          <section class="mc-net__screen" data-screen="direct" hidden>
            <div class="mc-net__form-head"><span class="mc-net__block mc-net__block--blue" aria-hidden="true"><i></i><i></i><i></i><i></i></span><div><b>直接连接</b><small>DIRECT CONNECT</small></div></div>
            <div class="mc-net__form">
              <label class="mc-net__field">玩家昵称
                <input class="mc-net__input" data-role="direct-name" maxlength="12" value="${escapeHtml(name || storage.getItem('pf.lastName') || 'Player')}" />
              </label>
              <label class="mc-net__field">房间码
                <input class="mc-net__input" data-role="direct-room" maxlength="8" value="${escapeHtml(room)}" />
              </label>
              <div class="mc-net__field-label">连接类型</div>
              <div class="mc-net__segment">
                <button type="button" class="is-active" data-direct-kind="local">本机世界</button>
                <button type="button" data-direct-kind="server">服务器 / 直连</button>
              </div>
              <label class="mc-net__field" data-role="direct-addr-row" hidden>服务器地址（HTTP / WS）
                <input class="mc-net__input" data-role="direct-addr" maxlength="200" value="${escapeHtml(initialBase)}" />
              </label>
              <p class="mc-net__hint" data-role="direct-hint">本机世界使用同浏览器 BroadcastChannel；连接服务器请填写开服电脑地址。</p>
            </div>
            <div class="mc-net__form-actions">
              <button type="button" class="mc-btn mc-btn--stone" data-role="direct-back">返回</button>
              <button type="button" class="mc-btn mc-btn--green" data-role="direct-go">加入世界</button>
            </div>
          </section>
        </div>
        <footer class="mc-net__footer" data-role="footer">
          <span class="mc-net__footer-hint" data-role="hint">选择世界后加入</span>
          <div class="mc-net__footer-actions">
            <button type="button" class="mc-btn mc-btn--stone" data-role="goto-direct">直接连接</button>
            <button type="button" class="mc-btn mc-btn--stone" data-role="goto-create">创建世界</button>
            <button type="button" class="mc-btn mc-btn--green" data-role="join" disabled>加入世界</button>
          </div>
        </footer>
      </div>`;
    if (serversOnly) {
      panel.querySelector<HTMLElement>('[data-role="local-panel"]')?.setAttribute('hidden', '');
    }
  }

  if (withButton) host.append(button, panel);
  else host.append(panel);

  const setOpen = (open: boolean): void => {
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
  };
  const close = (): void => setOpen(false);
  panel.querySelector('[data-role="close"]')?.addEventListener('click', close);
  panel.addEventListener('click', (event) => {
    if (event.target === panel) close();
  });
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && panel.classList.contains('is-open')) {
      event.stopPropagation();
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);

  if (active) {
    panel.querySelector('[data-role="copy"]')?.addEventListener('click', () => {
      const invite = panel.querySelector<HTMLInputElement>('[data-role="invite"]');
      if (invite) {
        void navigator.clipboard?.writeText(invite.value);
        const copy = panel.querySelector<HTMLButtonElement>('[data-role="copy"]');
        if (copy) {
          const original = copy.textContent ?? '复制邀请链接';
          copy.textContent = '已复制';
          window.setTimeout(() => (copy.textContent = original), 1500);
        }
      }
    });
    panel.querySelector('[data-role="leave"]')?.addEventListener('click', () => {
      const target = new URL(window.location.href);
      target.search = '';
      if (touch) target.searchParams.set('touch', '1');
      window.location.href = target.toString();
    });
    if (withButton) button.addEventListener('click', () => setOpen(!panel.classList.contains('is-open')));
    return { open: () => setOpen(true), close };
  }

  const nameInput = panel.querySelector<HTMLInputElement>('[data-role="name"]');
  const addrInput = panel.querySelector<HTMLInputElement>('[data-role="addr"]');
  const localRoom = panel.querySelector<HTMLInputElement>('[data-role="local-room"]');
  const serverList = panel.querySelector<HTMLElement>('[data-role="server-list"]');
  const worldList = panel.querySelector<HTMLElement>('[data-role="world-list"]');
  const serverCount = panel.querySelector<HTMLElement>('[data-role="server-count"]');
  const roomCount = panel.querySelector<HTMLElement>('[data-role="room-count"]');
  const hint = panel.querySelector<HTMLElement>('[data-role="hint"]');
  const footer = panel.querySelector<HTMLElement>('[data-role="footer"]');
  const joinBtn = panel.querySelector<HTMLButtonElement>('[data-role="join"]');
  const refreshBtn = panel.querySelector<HTMLButtonElement>('[data-role="refresh"]');
  const createRoomInput = panel.querySelector<HTMLInputElement>('[data-role="create-room"]');
  const createNameInput = panel.querySelector<HTMLInputElement>('[data-role="create-name"]');
  const createAddrInput = panel.querySelector<HTMLInputElement>('[data-role="create-addr"]');
  const createAddrRow = panel.querySelector<HTMLElement>('[data-role="create-addr-row"]');
  const createHint = panel.querySelector<HTMLElement>('[data-role="create-hint"]');
  const directNameInput = panel.querySelector<HTMLInputElement>('[data-role="direct-name"]');
  const directRoomInput = panel.querySelector<HTMLInputElement>('[data-role="direct-room"]');
  const directAddrInput = panel.querySelector<HTMLInputElement>('[data-role="direct-addr"]');
  const directAddrRow = panel.querySelector<HTMLElement>('[data-role="direct-addr-row"]');
  const directHint = panel.querySelector<HTMLElement>('[data-role="direct-hint"]');

  let currentServers: ServerEntry[] = [];
  let currentRooms: RoomEntry[] = [];
  let selectedServer: ServerEntry | null = null;
  let selectedRoom: RoomEntry | null = null;
  let createKind: 'local' | 'server' = 'local';
  let directKind: 'local' | 'server' = 'local';
  let loaded = false;
  let refreshing = false;

  const setHint = (text: string): void => {
    if (hint) hint.textContent = text;
  };
  const currentName = (): string => trim(nameInput?.value, 12) || 'Player';
  const saveName = (): string => {
    const value = currentName();
    storage.setItem('pf.lastName', value);
    return value;
  };
  const navigate = (role: 'host' | 'join' | 'server', roomCode: string, addr?: string): void => {
    const playerName = saveName();
    const target = new URL(window.location.href);
    target.search = '';
    target.searchParams.set('net', role);
    target.searchParams.set('room', trim(roomCode, 8).toUpperCase() || 'PF');
    target.searchParams.set('name', playerName);
    if (addr) target.searchParams.set('addr', trim(addr, 200));
    if (touch) target.searchParams.set('touch', '1');
    window.location.href = target.toString();
  };
  const updateJoin = (): void => {
    if (!joinBtn) return;
    joinBtn.disabled = !selectedRoom;
    setHint(selectedRoom ? `已选择世界 ${selectedRoom.code}` : '选择世界后加入');
  };

  const setScreen = (screen: 'worlds' | 'create' | 'direct'): void => {
    for (const section of panel.querySelectorAll<HTMLElement>('[data-screen]')) {
      section.hidden = section.dataset.screen !== screen;
    }
    if (footer) footer.hidden = screen !== 'worlds';
    if (screen === 'create') {
      if (createRoomInput && !createRoomInput.value.trim()) createRoomInput.value = randomRoomCode();
      if (createNameInput) createNameInput.value = currentName();
    }
    if (screen === 'direct') {
      if (directNameInput) directNameInput.value = currentName();
      if (directRoomInput && !directRoomInput.value.trim()) directRoomInput.value = (localRoom?.value || room || 'PF').toUpperCase();
    }
  };

  const renderServers = (): void => {
    if (!serverList) return;
    if (serverCount) serverCount.textContent = `${currentServers.length} 个服务器`;
    if (!currentServers.length) {
      serverList.innerHTML = '<p class="mc-net__empty">没有发现服务器。检查地址后点刷新，或直接创建本机世界。</p>';
      return;
    }
    serverList.innerHTML = currentServers
      .map(
        (server, index) => `
        <button type="button" class="mc-server${selectedServer?.url === server.url ? ' is-selected' : ''}" data-server="${index}">
          <span class="mc-server__icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span class="mc-server__main">
            <b>${escapeHtml(server.name)}</b>
            <small>${escapeHtml(server.region)} · ${escapeHtml(server.version)} · ${server.players}/${server.capacity}P · ${server.rooms} 个世界</small>
          </span>
          <span class="mc-server__right">${pingBars(server.latency)}<em>${server.latency == null ? '离线' : `${server.latency}ms`}</em></span>
        </button>`,
      )
      .join('');
    for (const row of serverList.querySelectorAll<HTMLButtonElement>('[data-server]')) {
      row.addEventListener('click', () => {
        const server = currentServers[Number(row.dataset.server)];
        if (server) void selectServer(server);
      });
    }
  };

  const renderRooms = (): void => {
    if (!worldList) return;
    if (roomCount) roomCount.textContent = selectedServer ? `${currentRooms.length} 个世界` : '';
    if (!selectedServer) {
      worldList.innerHTML = '<p class="mc-net__empty">先在服务器列表选择一个服务器，或使用上方的本机世界。</p>';
      return;
    }
    if (!currentRooms.length) {
      worldList.innerHTML = `
        <div class="mc-net__empty-block">
          <p class="mc-net__empty">这个服务器还没有公开世界。</p>
          <button type="button" class="mc-btn mc-btn--green" data-role="create-on-server">创建世界并开服</button>
        </div>`;
      worldList.querySelector('[data-role="create-on-server"]')?.addEventListener('click', () => {
        if (addrInput) addrInput.value = selectedServer?.url ?? addrInput.value;
        showCreate('server');
      });
      return;
    }
    const serverVersion = selectedServer.version;
    worldList.innerHTML = currentRooms
      .map(
        (entry, index) => `
        <button type="button" class="mc-room${selectedRoom?.code === entry.code ? ' is-selected' : ''}" data-room="${index}">
          <span class="mc-room__icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span class="mc-room__main">
            <b>世界 ${escapeHtml(entry.code)}</b>
            <small>${escapeHtml(entry.host ?? '未知房主')} · ${BIOME_LABEL[entry.biome] ?? escapeHtml(entry.biome)} · 第 ${entry.wave} 波</small>
          </span>
          <span class="mc-room__right">
            <em>${entry.players}/${entry.capacity}P</em>
            <small>${serverVersion}</small>
          </span>
        </button>`,
      )
      .join('');
    for (const row of worldList.querySelectorAll<HTMLButtonElement>('[data-room]')) {
      row.addEventListener('click', () => {
        selectedRoom = currentRooms[Number(row.dataset.room)] ?? null;
        renderRooms();
        updateJoin();
      });
      row.addEventListener('dblclick', () => {
        selectedRoom = currentRooms[Number(row.dataset.room)] ?? null;
        updateJoin();
        joinSelected();
      });
    }
  };

  const loadRooms = async (server: ServerEntry): Promise<void> => {
    if (!worldList) return;
    selectedServer = server;
    selectedRoom = null;
    currentRooms = [];
    renderServers();
    renderRooms();
    updateJoin();
    worldList.innerHTML = '<p class="mc-net__empty">读取世界…</p>';
    try {
      currentRooms = await fetchRooms(server.url, true);
      if (selectedServer?.url !== server.url) return;
      renderRooms();
      updateJoin();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      worldList.innerHTML = `<p class="mc-net__empty">世界读取失败：${escapeHtml(message)}</p>`;
    }
  };

  const selectServer = async (server: ServerEntry): Promise<void> => {
    if (addrInput) addrInput.value = server.url;
    await loadRooms(server);
  };

  const refreshServers = async (): Promise<void> => {
    if (refreshing || !addrInput || !serverList) return;
    const base = toHttpBase(addrInput.value);
    if (!base) {
      serverList.innerHTML = '<p class="mc-net__empty">请填写服务器地址。</p>';
      return;
    }
    refreshing = true;
    if (refreshBtn) refreshBtn.disabled = true;
    serverList.innerHTML = '<p class="mc-net__empty">扫描服务器…</p>';
    setHint('扫描服务器…');
    try {
      let servers = await fetchServers(base);
      if (!servers.length) {
        servers = [
          {
            id: base,
            name: '本地服务器',
            region: '本机',
            url: base,
            ws: toWsUrl(base),
            players: 0,
            rooms: 0,
            capacity: 4,
            version: VERSION,
          },
        ];
      }
      await Promise.all(
        servers.map(async (server) => {
          server.latency = await probeServer(server.ws || toWsUrl(server.url));
        }),
      );
      currentServers = servers;
      selectedServer = servers[0] ?? null;
      if (selectedServer && addrInput) addrInput.value = selectedServer.url;
      renderServers();
      if (selectedServer) await loadRooms(selectedServer);
      setHint(selectedServer ? `已连接 ${selectedServer.name}` : '没有发现服务器');
      loaded = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      currentServers = [];
      selectedServer = null;
      currentRooms = [];
      if (serverList) serverList.innerHTML = `<p class="mc-net__empty">无法连接服务器：${escapeHtml(message)}</p>`;
      if (worldList) worldList.innerHTML = '<p class="mc-net__empty">服务器离线。仍可使用本机世界，或检查地址后重试。</p>';
      setHint('服务器离线');
      loaded = true;
    } finally {
      refreshing = false;
      if (refreshBtn) refreshBtn.disabled = false;
      updateJoin();
    }
  };

  const joinSelected = (): void => {
    if (!selectedServer || !selectedRoom) return;
    navigate('join', selectedRoom.code, selectedServer.url);
  };

  const showCreate = (kind: 'local' | 'server'): void => {
    createKind = kind;
    if (kind === 'server' && addrInput && createAddrInput) createAddrInput.value = addrInput.value || defaultBase();
    for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-create-kind]')) {
      btn.classList.toggle('is-active', btn.dataset.createKind === kind);
    }
    if (createAddrRow) createAddrRow.hidden = kind !== 'server';
    if (createHint) {
      createHint.innerHTML =
        kind === 'local'
          ? '本机世界使用 BroadcastChannel，同一浏览器双窗口即可联机；无需服务器。'
          : '专用服务器需要先运行 <code>node server/index.mjs</code>，再把地址发给队友。';
    }
    setScreen('create');
  };

  const showDirect = (kind: 'local' | 'server'): void => {
    directKind = kind;
    if (kind === 'server' && addrInput && directAddrInput) directAddrInput.value = addrInput.value || defaultBase();
    for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-direct-kind]')) {
      btn.classList.toggle('is-active', btn.dataset.directKind === kind);
    }
    if (directAddrRow) directAddrRow.hidden = kind !== 'server';
    if (directHint) {
      directHint.textContent = kind === 'local' ? '本机世界使用同浏览器 BroadcastChannel。' : '填写开服电脑地址，例如 http://192.168.1.10:8787。';
    }
    setScreen('direct');
  };

  panel.querySelector('[data-role="refresh"]')?.addEventListener('click', () => void refreshServers());
  panel.querySelector('[data-role="add"]')?.addEventListener('click', () => {
    const base = toHttpBase(addrInput?.value ?? '');
    if (!base) {
      setHint('先填写服务器地址');
      return;
    }
    saveRecentServer(base);
    setHint('已保存服务器地址');
    void refreshServers();
  });
  panel.querySelector('[data-role="join"]')?.addEventListener('click', joinSelected);
  panel.querySelector('[data-role="goto-create"]')?.addEventListener('click', () => showCreate(selectedServer ? 'server' : 'local'));
  panel.querySelector('[data-role="goto-direct"]')?.addEventListener('click', () => showDirect('server'));
  panel.querySelector('[data-role="local-create"]')?.addEventListener('click', () => {
    if (createRoomInput) createRoomInput.value = (localRoom?.value || randomRoomCode()).toUpperCase();
    showCreate('local');
  });
  panel.querySelector('[data-role="local-join"]')?.addEventListener('click', () => {
    navigate('join', localRoom?.value || 'PF');
  });
  panel.querySelector('[data-role="create-back"]')?.addEventListener('click', () => setScreen('worlds'));
  panel.querySelector('[data-role="direct-back"]')?.addEventListener('click', () => setScreen('worlds'));
  panel.querySelector('[data-role="create-random"]')?.addEventListener('click', () => {
    if (createRoomInput) createRoomInput.value = randomRoomCode();
  });
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-create-kind]')) {
    btn.addEventListener('click', () => showCreate(btn.dataset.createKind as 'local' | 'server'));
  }
  for (const btn of panel.querySelectorAll<HTMLButtonElement>('[data-direct-kind]')) {
    btn.addEventListener('click', () => showDirect(btn.dataset.directKind as 'local' | 'server'));
  }
  panel.querySelector('[data-role="create-go"]')?.addEventListener('click', () => {
    const code = trim(createRoomInput?.value, 8).toUpperCase() || randomRoomCode();
    const playerName = trim(createNameInput?.value, 12) || currentName();
    if (nameInput) nameInput.value = playerName;
    storage.setItem('pf.lastName', playerName);
    if (createKind === 'local') navigate('host', code);
    else {
      const addr = trim(createAddrInput?.value, 200);
      if (!addr) {
        if (createHint) createHint.textContent = '请填写服务器地址。';
        return;
      }
      navigate('server', code, addr);
    }
  });
  panel.querySelector('[data-role="direct-go"]')?.addEventListener('click', () => {
    const code = trim(directRoomInput?.value, 8).toUpperCase() || 'PF';
    const playerName = trim(directNameInput?.value, 12) || currentName();
    if (nameInput) nameInput.value = playerName;
    storage.setItem('pf.lastName', playerName);
    if (directKind === 'local') navigate('join', code);
    else {
      const addr = trim(directAddrInput?.value, 200);
      if (!addr) {
        if (directHint) directHint.textContent = '请填写服务器地址。';
        return;
      }
      navigate('join', code, addr);
    }
  });

  const open = (): void => {
    setOpen(true);
    if (!loaded) void refreshServers();
  };
  if (withButton) {
    button.addEventListener('click', () => (panel.classList.contains('is-open') ? close() : open()));
  }

  setScreen('worlds');
  updateJoin();
  return { open, close };
}
