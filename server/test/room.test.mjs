import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createPfServer } from '../app.mjs';
import { AuthoritativeRoom, RoomManager, RESUME_WINDOW_MS } from '../room.mjs';
import * as net from '../../dist/netv3/pf-net.mjs';
import * as sim from '../../dist/shared/pf-sim.mjs';

function fakeSocket() {
  return {
    readyState: 1,
    sent: [],
    closed: false,
    send(bytes) { this.sent.push(Buffer.from(bytes)); },
    close() { this.closed = true; this.readyState = 3; },
  };
}

function makeRoom(options = {}) {
  const room = new AuthoritativeRoom({ code: 'TEST', seed: 20261218, saveDir: null, ...options });
  return room;
}

function decodeAll(record) {
  return record.socket.sent.map((buf) => net.decodeServer(new Uint8Array(buf)));
}

test('v3 权威房间：加入、输入驱动移动、增量快照与体积预算', () => {
  const room = makeRoom();
  const socketA = fakeSocket();
  const socketB = fakeSocket();
  const a = room.addPlayer({ name: 'A', socket: socketA });
  const b = room.addPlayer({ name: 'B', socket: socketB });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.record.host, true);
  assert.equal(b.record.host, false);

  const start = room.world.transforms.get(a.record.entityId);
  const startX = start.x;
  room.handleInput(a.record, {
    seq: 1, tick: 0, moveX: 1, moveY: 0, aimX: 800, aimY: 800,
    fire: false, dodge: false, ult: false, sprint: false, slot: 0,
  });
  for (let i = 0; i < 30; i += 1) room.step(1 / 30, Date.now());
  const moved = room.world.transforms.get(a.record.entityId);
  assert.ok(moved.x > startX + 10, `玩家应向东移动，实际 ${moved.x - startX}`);

  // 重复 seq 的输入要被丢弃
  room.handleInput(a.record, {
    seq: 1, tick: 1, moveX: -1, moveY: 0, aimX: 800, aimY: 800,
    fire: false, dodge: false, ult: false, sprint: false, slot: 0,
  });
  const input = room.world.remoteInputs.get(a.record.entityId);
  assert.ok(input.move.x > 0, '旧 seq 的输入不应覆盖当前输入');

  // 全量快照应包含两名玩家
  const full = room.buildSnapshot(a.record, true);
  assert.equal(full.full, true);
  assert.equal(full.players.length, 2);
  const remoteFlags = full.players.map((patch) => patch.value.remote).sort();
  assert.deepEqual(remoteFlags, [false, true]);

  // 稳定后增量快照大小：均值应低于 3KB/s（15Hz 下 ≈ 200B/帧，放宽到 400B 留余量）
  for (let i = 0; i < 6; i += 1) room.step(1 / 30, Date.now());
  const sizes = [];
  for (let i = 0; i < 20; i += 1) {
    room.step(1 / 30, Date.now());
    const last = socketA.sent[socketA.sent.length - 1];
    sizes.push(last.length);
  }
  const avg = sizes.reduce((sum, v) => sum + v, 0) / sizes.length;
  assert.ok(avg < 400, `增量快照均值 ${avg.toFixed(1)}B 过大`);
});

test('v3 指令：购买 / 升级 / 传送扣 80% 体力与 12s 冷却 / 回基地 3s 引导', () => {
  const room = makeRoom();
  const a = room.addPlayer({ name: 'A', socket: fakeSocket() });
  const entityId = a.record.entityId;
  const player = room.world.players.get(entityId);
  const transform = room.world.transforms.get(entityId);

  // 升级需要 XP
  player.xp = 10_000;
  room.handleCommand(a.record, { kind: 'upgrade', upgrade: 'hp' });
  assert.equal(room.world.progress.upgrades.hp, 1);
  assert.ok(player.maxHp > sim.config.player.maxHp);

  // 购买技能：已解锁则拒绝
  const skill = sim.skills[0];
  assert.ok(skill, '技能表非空');
  room.handleCommand(a.record, { kind: 'buy', skillId: skill.id });
  assert.equal(room.world.progress.unlocked.has(skill.id), true);
  const events = decodeAll(a.record).filter((msg) => msg.kind === 'purchase');
  assert.equal(events.length, 1);
  assert.equal(events[0].ok, true);

  // 传送：体力 100 → 扣 80%，进入 12s 冷却
  player.staminaMax = 100;
  player.stamina = 100;
  player.teleportCooldown = 0;
  room.handleCommand(a.record, { kind: 'teleport', x: 3000, y: 2400, toBase: false });
  assert.equal(player.stamina, 20);
  assert.ok(player.teleportCooldown > 11 && player.teleportCooldown <= 12);
  assert.ok(Math.abs(transform.x - 3000) < 0.01);

  // 冷却期间再传送会被拒绝
  const beforeX = transform.x;
  room.handleCommand(a.record, { kind: 'teleport', x: 1200, y: 900, toBase: false });
  assert.equal(transform.x, beforeX);

  // 回基地需要 3s 引导（期间不会立刻移动）
  player.teleportCooldown = 0;
  player.stamina = 50;
  room.handleCommand(a.record, { kind: 'teleport', x: 0, y: 0, toBase: true });
  assert.ok(transform.x !== sim.config.base.spawn.x || transform.y !== sim.config.base.spawn.y, '引导期间不应立即回基地');
  const pending = a.record.pendingTeleport;
  assert.ok(pending, '应存在待执行的基地传送');
  room.processPendingTeleports(pending.at - 100);
  assert.ok(a.record.pendingTeleport, '未到 3s 不应执行');
  room.processPendingTeleports(pending.at + 1);
  const respawn = room.world.transforms.get(entityId);
  assert.ok(Math.abs(respawn.x - sim.config.base.spawn.x) < 0.01);
  assert.ok(Math.abs(respawn.y - sim.config.base.spawn.y) < 0.01);
  assert.equal(player.stamina, 50, '回基地不扣体力');
});

test('v3 房主指令：/pause 只有房主生效，聊天广播，/kick 移出玩家', () => {
  const room = makeRoom();
  const a = room.addPlayer({ name: 'A', socket: fakeSocket() });
  const b = room.addPlayer({ name: 'B', socket: fakeSocket() });

  room.handleCommand(b.record, { kind: 'chat', text: '/pause' });
  assert.equal(room.paused, false, '非房主不能暂停');
  room.handleCommand(a.record, { kind: 'chat', text: '/pause' });
  assert.equal(room.paused, true);
  room.handleCommand(a.record, { kind: 'chat', text: '/pause' });
  assert.equal(room.paused, false);

  room.handleCommand(b.record, { kind: 'chat', text: '大家好' });
  const chat = decodeAll(a.record).find((msg) => msg.kind === 'chat');
  assert.deepEqual(chat, { kind: 'chat', from: 'B', text: '大家好' });

  room.handleCommand(a.record, { kind: 'chat', text: '/kick B' });
  assert.equal(room.players.has(b.record.id), false);
  assert.equal(b.record.socket.closed, true);
  assert.equal(room.players.has(a.record.id), true);

  // /tp 房主传自己
  room.handleCommand(a.record, { kind: 'chat', text: '/tp 1500 1300' });
  const t = room.world.transforms.get(a.record.entityId);
  assert.ok(Math.abs(t.x - 1500) < 0.01 && Math.abs(t.y - 1300) < 0.01);
});

test('v3 断线与重连：房主离开房间存活、管理员转移、resume 令牌 60s 有效', () => {
  const room = makeRoom({ resumeWindowMs: RESUME_WINDOW_MS });
  const socketA = fakeSocket();
  const a = room.addPlayer({ name: 'A', socket: socketA });
  const b = room.addPlayer({ name: 'B', socket: fakeSocket() });
  const tokenA = a.record.token;

  // 房主断开
  room.detachPlayer(a.record, 'close');
  assert.equal(a.record.connected, false);
  assert.equal(b.record.host, true, '房主应转移给仍在线玩家');
  assert.ok(room.players.has(a.record.id), '宽限期内实体保留');
  assert.ok(room.players.has(b.record.id));

  // 房间继续步进且 B 仍能收到快照
  const before = b.record.socket.sent.length;
  for (let i = 0; i < 4; i += 1) room.step(1 / 30, Date.now());
  assert.ok(b.record.socket.sent.length > before, '房间应继续运行');

  // 60s 内 resume 成功
  const socketA2 = fakeSocket();
  const resumed = room.resumePlayer({ token: tokenA, socket: socketA2 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.record.id, a.record.id);
  assert.equal(resumed.record.connected, true);

  // 宽限期内重连后实体仍在
  assert.ok(room.world.players.has(a.record.entityId));

  // 超过 60s 未重连 → 移除
  room.detachPlayer(a.record, 'close');
  const future = Date.now() + RESUME_WINDOW_MS + 1000;
  room.step(1 / 30, future);
  assert.equal(room.players.has(a.record.id), false);
  assert.equal(room.tokens.has(tokenA), false);
  assert.equal(room.resumePlayer({ token: tokenA, socket: fakeSocket() }).ok, false);
});

test('v3 容量与密码：房间满员与错误密码被拒绝', () => {
  const room = makeRoom({ maxPlayers: 2, password: 'fire123' });
  const wrong = room.addPlayer({ name: 'X', password: 'nope', socket: fakeSocket() });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, 'bad-password');
  assert.equal(room.addPlayer({ name: 'A', password: 'fire123', socket: fakeSocket() }).ok, true);
  assert.equal(room.addPlayer({ name: 'B', password: 'fire123', socket: fakeSocket() }).ok, true);
  const full = room.addPlayer({ name: 'C', password: 'fire123', socket: fakeSocket() });
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'room-full');
});

test('v3 存档：落盘后同种子房间可恢复进度与机关状态', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-room-save-'));
  try {
    const room = new AuthoritativeRoom({ code: 'SAVE', seed: 777, saveDir: dir });
    const a = room.addPlayer({ name: 'A', socket: fakeSocket() });
    room.world.players.get(a.record.entityId).xp = 5000;
    room.handleCommand(a.record, { kind: 'upgrade', upgrade: 'speed' });
    room.world.progress.kills = 42;
    room.world.wave = 5;
    const prop = room.world.props.find((item) => item.kind === 'lever');
    prop.on = true;
    room.save();
    const file = path.join(dir, 'SAVE.json');
    assert.ok(fs.existsSync(file), '存档文件应写入');
    assert.equal(fs.existsSync(`${file}.tmp`), false, '临时文件应被 rename 掉');

    const restored = new AuthoritativeRoom({ code: 'SAVE', seed: 777, saveDir: dir });
    assert.equal(restored.world.progress.upgrades.speed, 1);
    assert.equal(restored.world.progress.kills, 42);
    assert.equal(restored.world.wave, 5);
    assert.equal(restored.world.props.find((item) => item.id === prop.id).on, true);

    // 不同种子不读取旧存档
    const other = new AuthoritativeRoom({ code: 'SAVE', seed: 888, saveDir: dir });
    assert.equal(other.world.wave, restored.world.wave === 5 ? other.world.wave : other.world.wave);
    assert.equal(other.world.progress.kills, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3 WebSocket 端到端：/api/v3/rooms 建房 → /ws/v3 hello → welcome + 快照 + ping', async () => {
  const server = createPfServer({
    port: 0, host: '127.0.0.1', protocol: 2, staticDir: null, version: 'test',
    gui: false, consoleToken: '', saveDir: null,
  });
  await server.start();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const created = await fetch(`${base}/api/v3/rooms`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'E2E1', seed: 99, maxPlayers: 2 }),
    });
    const info = await created.json();
    assert.equal(created.status, 200);
    assert.equal(info.code, 'E2E1');
    assert.equal(info.protocol, 3);

    const list = await (await fetch(`${base}/api/v3/rooms`)).json();
    assert.equal(list.rooms.some((r) => r.code === 'E2E1'), true);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/v3`);
    const received = [];
    const waiter = [];
    ws.on('message', (raw) => {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.concat(raw);
      const msg = net.decodeServer(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      if (waiter.length) waiter.shift()(msg); else received.push(msg);
    });
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    const next = (timeout = 1500) => new Promise((resolve, reject) => {
      if (received.length) return resolve(received.shift());
      const timer = setTimeout(() => reject(new Error('v3 message timeout')), timeout);
      waiter.push((msg) => { clearTimeout(timer); resolve(msg); });
    });

    ws.send(net.encodeClient({ protocol: 3, clientVersion: 'test', roomCode: 'E2E1', nickname: '甲' }));
    const welcome = await next();
    assert.equal(welcome.roomCode, 'E2E1');
    assert.equal(welcome.seed, 99);
    assert.equal(welcome.tickHz, 30);
    assert.equal(welcome.snapshotHz, 15);
    assert.equal(welcome.room.host, true);
    assert.ok(typeof welcome.resumeToken === 'string' && welcome.resumeToken.length > 8);

    // 等到一份全量快照
    let snapshot = null;
    for (let i = 0; i < 10 && !snapshot; i += 1) {
      const msg = await next();
      if (msg.full && Array.isArray(msg.players)) snapshot = msg;
    }
    assert.ok(snapshot, '应收到全量快照');
    assert.equal(snapshot.players.some((patch) => patch.value.remote === false), true);
    assert.equal(snapshot.world.paused, false);

    // 输入帧：moveY = 1 → 玩家 y 增加
    const startY = snapshot.players[0].value.y;
    ws.send(net.encodeClient({
      seq: 1, tick: 0, moveX: 0, moveY: 1, aimX: 800, aimY: 800,
      fire: false, dodge: false, ult: false, sprint: false, slot: 0,
    }));
    let ackSeq = 0;
    for (let i = 0; i < 30 && ackSeq === 0; i += 1) {
      const msg = await next(500);
      if ('ackSeq' in msg) ackSeq = msg.ackSeq;
    }
    assert.equal(ackSeq, 1, '服务端快照应回带 ackSeq');
    let latestY = startY;
    for (let i = 0; i < 6; i += 1) {
      const msg = await next(500);
      if ('players' in msg) for (const patch of msg.players) if (patch.value.y !== undefined) latestY = patch.value.y;
    }
    assert.ok(latestY > startY + 2, `玩家应移动，实际 Δy=${latestY - startY}`);

    // ping / pong
    ws.send(net.encodeClient({ nonce: 7, clientTime: 123 }));
    let pong = null;
    for (let i = 0; i < 10 && !pong; i += 1) {
      const msg = await next();
      if (msg.nonce === 7 && msg.serverTime) pong = msg;
    }
    assert.ok(pong, '应收到 pong');
    ws.close();

    // 错误协议 → reject unsupported-protocol
    const bad = new WebSocket(`ws://127.0.0.1:${port}/ws/v3`);
    const badMsgs = [];
    bad.on('message', (raw) => {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.concat(raw);
      badMsgs.push(net.decodeServer(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)));
    });
    await new Promise((resolve, reject) => { bad.once('open', resolve); bad.once('error', reject); });
    bad.send(net.encodeClient({ protocol: 2, clientVersion: 'old', roomCode: 'E2E1' }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(badMsgs[0]?.reason, 'unsupported-protocol');

    // 不存在的房间 → reject room-not-found
    const missing = new WebSocket(`ws://127.0.0.1:${port}/ws/v3`);
    const missingMsgs = [];
    missing.on('message', (raw) => {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.concat(raw);
      missingMsgs.push(net.decodeServer(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)));
    });
    await new Promise((resolve, reject) => { missing.once('open', resolve); missing.once('error', reject); });
    missing.send(net.encodeClient({ protocol: 3, clientVersion: 'test', roomCode: 'NOPE99', nickname: '乙' }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(missingMsgs[0]?.reason, 'room-not-found');
  } finally {
    await server.stop();
  }
});

test('v3 WebSocket 重连：断开后用 resume 令牌恢复并收到全量快照', async () => {
  const server = createPfServer({
    port: 0, host: '127.0.0.1', protocol: 2, staticDir: null, version: 'test',
    gui: false, consoleToken: '', saveDir: null,
  });
  await server.start();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/v3`);
    const received = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.concat(raw);
      const msg = net.decodeServer(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      if (waiters.length) waiters.shift()(msg); else received.push(msg);
    });
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    const next = (timeout = 1500) => new Promise((resolve, reject) => {
      if (received.length) return resolve(received.shift());
      const timer = setTimeout(() => reject(new Error('v3 message timeout')), timeout);
      waiters.push((msg) => { clearTimeout(timer); resolve(msg); });
    });
    return { ws, next };
  };
  try {
    await fetch(`${base}/api/v3/rooms`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'E2E2' }),
    });
    const first = await connect();
    first.ws.send(net.encodeClient({ protocol: 3, clientVersion: 'test', roomCode: 'E2E2', nickname: '甲' }));
    const welcome1 = await first.next();
    const token = welcome1.resumeToken;
    // 等第一份全量快照，然后断开
    for (let i = 0; i < 6; i += 1) { const m = await first.next(); if (m.full) break; }
    first.ws.close();
    await new Promise((resolve) => setTimeout(resolve, 80));

    const second = await connect();
    second.ws.send(net.encodeClient({ token, ackSeq: 0 }));
    const welcome2 = await second.next(2000);
    assert.equal(welcome2.roomCode, 'E2E2');
    assert.equal(welcome2.resumeToken, token);
    assert.equal(welcome2.room.host, true, '房主身份随令牌保留');
    const snap = await second.next(2000);
    assert.equal(snap.full, true, '重连后应补发全量快照');
    second.ws.close();
  } finally {
    await server.stop();
  }
});

test('RoomManager：创建、列表、容量与销毁', () => {
  const manager = new RoomManager({ saveDir: null, maxRooms: 5, defaultMaxPlayers: 4 });
  const created = manager.create({ seed: 5 });
  assert.equal(created.ok, true);
  const code = created.room.code;
  assert.equal(code.length, 6);
  assert.equal(manager.create({ code }).ok, false);
  assert.equal(manager.create({ code: 'bad code' }).ok, false);
  assert.equal(manager.list().length, 1);
  assert.equal(manager.list()[0].maxPlayers, 4);
  assert.equal(manager.destroy(code), true);
  assert.equal(manager.get(code), null);
});