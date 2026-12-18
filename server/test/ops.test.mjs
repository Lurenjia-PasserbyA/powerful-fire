import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createPfServer } from '../app.mjs';
import * as net from '../../dist/netv3/pf-net.mjs';

async function boot(overrides = {}) {
  const server = createPfServer({
    port: 0,
    host: '127.0.0.1',
    protocol: 2,
    maxClients: 3,
    staticDir: null,
    version: 'test',
    gui: false,
    consoleToken: '',
    saveDir: null,
    ...overrides,
  });
  await server.start();
  const port = server.address().port;
  return { server, base: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/ws/v3` };
}

function waitOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

function nextMessage(ws, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('message timeout')), timeout);
    ws.once('message', (raw) => {
      clearTimeout(timer);
      resolve(net.decodeServer(new Uint8Array(raw)));
    });
  });
}

test('M6：/metrics 暴露房间、玩家、tick 与快照指标', async () => {
  const { server, base, ws: wsUrl } = await boot();
  try {
    const created = await fetch(`${base}/api/v3/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'METR', seed: 7 }),
    }).then((r) => r.json());
    assert.equal(created.code, 'METR');

    const ws = new WebSocket(wsUrl);
    await waitOpen(ws);
    const welcome = nextMessage(ws);
    ws.send(net.encodeClient({ protocol: 3, clientVersion: 'test', roomCode: 'METR', nickname: 'Probe' }));
    await welcome;
    await new Promise((r) => setTimeout(r, 150));

    const text = await fetch(`${base}/metrics`).then((r) => r.text());
    assert.match(text, /^# HELP pf_rooms /m);
    assert.match(text, /^pf_rooms 1$/m);
    assert.match(text, /^pf_players_online 1$/m);
    assert.match(text, /^pf_tick_ms_p50 [\d.]+$/m);
    assert.match(text, /^pf_tick_ms_p95 [\d.]+$/m);
    assert.match(text, /^pf_snapshot_bytes_per_sec \d+$/m);
    assert.match(text, /^pf_connections_total 1$/m);
    assert.match(text, /^pf_memory_rss_bytes \d+$/m);

    ws.close();
  } finally {
    await server.stop();
  }
});

test('M6：/health?deep=1 检查 tick 存活；/api/config 声明 v3 支持', async () => {
  const { server, base } = await boot();
  try {
    const cfg = await fetch(`${base}/api/config`).then((r) => r.json());
    assert.equal(cfg.v3, true);
    assert.match(String(cfg.wsV3), /\/ws\/v3$/);

    const deep = await fetch(`${base}/health?deep=1`);
    assert.equal(deep.status, 200);
    const body = await deep.json();
    assert.equal(body.ok, true);
    assert.ok(typeof body.tickAgeMs === 'number' && body.tickAgeMs < 2000);
    assert.ok('v3Rooms' in body && 'v3Players' in body);
  } finally {
    await server.stop();
  }
});

test('M6：控制台可列出 v3 房间、踢人与广播', async () => {
  const { server, base, ws: wsUrl } = await boot({ gui: true, consoleToken: 'secret-token' });
  try {
    await fetch(`${base}/api/v3/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'ADMN', seed: 11 }),
    });

    const ws = new WebSocket(wsUrl);
    await waitOpen(ws);
    const first = nextMessage(ws);
    ws.send(net.encodeClient({ protocol: 3, clientVersion: 'test', roomCode: 'ADMN', nickname: 'Bad' }));
    await first;

    const unauth = await fetch(`${base}/api/admin/status`);
    assert.equal(unauth.status, 401);

    const headers = { 'X-PF-Console-Token': 'secret-token' };
    const status = await fetch(`${base}/api/admin/status`, { headers }).then((r) => r.json());
    assert.equal(status.v3.rooms.length, 1);
    assert.deepEqual(status.v3.rooms[0].names, ['Bad']);
    assert.ok(status.v3.metrics.tickP95Ms >= 0);

    const metrics = await fetch(`${base}/api/admin/metrics`, { headers }).then((r) => r.json());
    assert.ok(Array.isArray(metrics.tickSamples));

    const broadcast = await fetch(`${base}/api/admin/broadcast`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '服务器将在 5 分钟后维护' }),
    }).then((r) => r.json());
    assert.equal(broadcast.ok, true);
    assert.equal(broadcast.rooms, 1);

    const kicked = await fetch(`${base}/api/admin/v3/rooms/ADMN/kick`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bad' }),
    }).then((r) => r.json());
    assert.equal(kicked.ok, true);
    assert.equal(kicked.name, 'Bad');

    const after = await fetch(`${base}/api/admin/status`, { headers }).then((r) => r.json());
    assert.equal(after.v3.rooms[0].players, 0);

    const closed = await fetch(`${base}/api/admin/v3/rooms/ADMN/close`, { method: 'POST', headers }).then((r) => r.json());
    assert.equal(closed.ok, true);
    const final = await fetch(`${base}/api/admin/status`, { headers }).then((r) => r.json());
    assert.equal(final.v3.rooms.length, 0);
  } finally {
    await server.stop();
  }
});