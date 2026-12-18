#!/usr/bin/env node
/**
 * Powerful Fire 压测脚本：N 房间 × M 机器人客户端，走协议 v3（/ws/v3）。
 *
 *   node server/tools/loadtest.mjs --rooms 8 --players 4 --seconds 30 --url http://127.0.0.1:8787
 *
 * 输出：每玩家快照字节/秒、握手错误率、tick P50/P95（取服务端 /metrics）、断线数。
 * 退出码：0 = 达标；1 = 未达标（未连上或超出预算）。
 */
import WebSocket from 'ws';
import * as net from '../../dist/netv3/pf-net.mjs';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const ROOMS = Number(arg('rooms', 8));
const PLAYERS = Number(arg('players', 4));
const SECONDS = Number(arg('seconds', 30));
const BASE = String(arg('url', 'http://127.0.0.1:8787')).replace(/\/$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws') + '/ws/v3';
const SNAPSHOT_BUDGET = Number(arg('snapshot-budget', 3072)); // 字节/秒/玩家
const ERROR_BUDGET = Number(arg('error-budget', 0.001)); // 0.1%

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function createRoom(index) {
  const code = `LD${String(index + 1).padStart(2, '0')}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetch(`${BASE}/api/v3/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, seed: 1000 + index, maxPlayers: PLAYERS }),
    });
    if (res.ok) return code;
    // 已存在（上次残留）：直接复用
    const listing = await fetch(`${BASE}/api/v3/rooms`).then((r) => r.json());
    if ((listing.rooms ?? []).some((r) => r.code === code)) return code;
    await sleep(200);
  }
  throw new Error(`无法创建房间 ${code}`);
}

function spawnBot(roomCode, name, stats) {
  return new Promise((resolve) => {
    const ws = new WebSocket(WS_BASE);
    const state = { ws, welcomed: false, seq: 0, bytes: 0, snapshots: 0, errors: 0, disconnects: 0 };
    ws.binaryType = 'arraybuffer';
    const onHelloTimeout = setTimeout(() => {
      if (!state.welcomed) { state.errors += 1; stats.handshakeErrors += 1; try { ws.close(); } catch { /* ignore */ } resolve(state); }
    }, 5000);
    ws.on('open', () => {
      ws.send(net.encodeClient({ protocol: 3, clientVersion: 'loadtest', roomCode, nickname: name }));
    });
    ws.on('message', (raw) => {
      const bytes = raw.byteLength ?? raw.length ?? 0;
      state.bytes += bytes;
      try {
        const msg = net.decodeServer(new Uint8Array(raw));
        if (msg && 'playerId' in msg && 'resumeToken' in msg) {
          if (!state.welcomed) { state.welcomed = true; clearTimeout(onHelloTimeout); resolve(state); }
        }
      } catch { state.errors += 1; stats.decodeErrors += 1; }
    });
    ws.on('error', () => { if (!state.welcomed) { state.errors += 1; stats.handshakeErrors += 1; } else state.disconnects += 1; });
    ws.on('close', () => {
      if (!state.welcomed) { state.errors += 1; clearTimeout(onHelloTimeout); resolve(state); }
      else stats.disconnects += 1;
    });
  });
}

async function main() {
  console.log(`[loadtest] ${ROOMS} 房间 × ${PLAYERS} 玩家，持续 ${SECONDS}s，目标 ${BASE}`);
  const health = await fetch(`${BASE}/health?deep=1`).then((r) => r.json()).catch(() => null);
  if (!health?.ok) { console.error('[loadtest] 服务端不可用或深度健康检查失败'); process.exit(1); }

  const stats = { handshakeErrors: 0, decodeErrors: 0, disconnects: 0 };
  const codes = [];
  for (let i = 0; i < ROOMS; i += 1) codes.push(await createRoom(i));

  const bots = [];
  for (const code of codes) {
    const batch = [];
    for (let p = 0; p < PLAYERS; p += 1) batch.push(spawnBot(code, `Bot${p + 1}`, stats));
    const results = await Promise.all(batch);
    bots.push(...results);
  }
  const live = bots.filter((b) => b.welcomed);
  console.log(`[loadtest] 握手完成 ${live.length}/${bots.length} 个客户端`);

  const startedAt = Date.now();
  const meters = await fetch(`${BASE}/metrics`).then((r) => r.text()).catch(() => '');
  const tickBefore = Number(/^pf_tick_ms_p95 ([\d.]+)$/m.exec(meters)?.[1] ?? 0);

  const inputTimer = setInterval(() => {
    for (const bot of live) {
      if (bot.ws.readyState !== 1) continue;
      bot.seq += 1;
      const t = Date.now() / 1000;
      bot.ws.send(net.encodeClient({
        seq: bot.seq,
        tick: bot.seq,
        moveX: Math.cos(t + bot.seq * 0.02) > 0 ? 1 : -1,
        moveY: Math.sin(t + bot.seq * 0.02) > 0 ? 1 : -1,
        aimX: 800 + bot.seq,
        aimY: 800,
        fire: false,
        dodge: false,
        ult: false,
        sprint: false,
        slot: 0,
      }));
    }
  }, 1000 / 30);

  await sleep(SECONDS * 1000);
  clearInterval(inputTimer);
  const elapsedSec = Math.max(1, (Date.now() - startedAt) / 1000);
  const metricsAfter = await fetch(`${BASE}/metrics`).then((r) => r.text()).catch(() => '');
  const num = (name, text) => Number(new RegExp(`^${name} ([\\d.]+)$`, 'm').exec(text)?.[1] ?? 0);

  const totalBytes = live.reduce((sum, b) => sum + b.bytes, 0);
  const bytesPerSecPerPlayer = live.length ? totalBytes / elapsedSec / live.length : 0;
  const sends = live.reduce((sum, b) => sum + b.seq, 0);
  const errorRate = sends > 0 ? (stats.decodeErrors + stats.handshakeErrors) / sends : 1;

  const report = {
    rooms: codes.length,
    clients: bots.length,
    welcomed: live.length,
    seconds: Number(elapsedSec.toFixed(1)),
    snapshotBytesPerSecPerPlayer: Math.round(bytesPerSecPerPlayer),
    snapshotBudget: SNAPSHOT_BUDGET,
    tickP50Ms: num('pf_tick_ms_p50', metricsAfter),
    tickP95Ms: num('pf_tick_ms_p95', metricsAfter),
    tickP95Before: tickBefore,
    snapshotBytesPerSecServer: num('pf_snapshot_bytes_per_sec', metricsAfter),
    handshakeErrors: stats.handshakeErrors,
    decodeErrors: stats.decodeErrors,
    disconnects: stats.disconnects,
    errorRate: Number(errorRate.toFixed(5)),
  };
  console.log('[loadtest] 结果', JSON.stringify(report, null, 2));

  for (const bot of bots) { try { bot.ws.close(); } catch { /* ignore */ } }

  const ok = live.length === bots.length
    && errorRate <= ERROR_BUDGET
    && bytesPerSecPerPlayer <= SNAPSHOT_BUDGET
    && report.tickP95Ms < 4;
  console.log(ok ? '[loadtest] PASS 达标' : '[loadtest] FAIL 未达标');
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error('[loadtest] 异常：', error);
  process.exit(1);
});