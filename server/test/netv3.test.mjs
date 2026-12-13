/**
 * 协议 v3 验收：编解码往返、增量合并、插值、预测收敛与客户端握手。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROTOCOL_VERSION,
  FULL_MASK,
  encodeClient,
  encodeServer,
  decodeClient,
  decodeServer,
  encodeReady,
  mergeSnapshot,
  SnapshotBuffer,
  Predictor,
  NetClientV3,
  emptyWorldSnapshot,
} from '../../dist/netv3/pf-net.mjs';

const player = (id, x, y, extra = {}) => ({
  id,
  mask: FULL_MASK.player,
  value: {
    reg: 0,
    x, y, angle: 0.5, hp: 88, maxHp: 100, level: 3, stamina: 90, slot: 1,
    remote: false, dead: false, ...extra,
  },
});

test('hello 往返保留协议版本、房间码与密码', () => {
  const bytes = encodeClient({
    protocol: PROTOCOL_VERSION, clientVersion: '2.0.0', roomCode: 'AB12', password: 'p@ss', nickname: '灰烬',
  });
  const back = decodeClient(bytes);
  assert.equal(back.protocol, 3);
  assert.equal(back.roomCode, 'AB12');
  assert.equal(back.password, 'p@ss');
  assert.equal(back.nickname, '灰烬');
});

test('welcome 往返保留 tick 频率、种子与容量', () => {
  const bytes = encodeServer({
    playerId: 7, roomId: 'room-1', roomCode: 'AB12', tick: 1234, tickHz: 30, snapshotHz: 15,
    seed: 987654, world: { width: 13500, height: 10500 },
    room: { maxPlayers: 8, players: 3, host: false }, resumeToken: 'tok-9',
  });
  const back = decodeServer(bytes);
  assert.equal(back.playerId, 7);
  assert.equal(back.tickHz, 30);
  assert.equal(back.world.width, 13500);
  assert.equal(back.room.maxPlayers, 8);
  assert.equal(back.resumeToken, 'tok-9');
});

test('input 往返：移动轴精度 0.001，坐标系量化 0.1px', () => {
  const bytes = encodeClient({
    seq: 42, tick: 900, moveX: 0.707, moveY: -0.707, aimX: 1234.56, aimY: 987.65,
    fire: true, dodge: false, ult: true, sprint: true, slot: 2,
  });
  const back = decodeClient(bytes);
  assert.equal(back.seq, 42);
  assert.ok(Math.abs(back.moveX - 0.707) < 0.002);
  assert.ok(Math.abs(back.aimX - 1234.56) < 0.06);
  assert.equal(back.fire, true);
  assert.equal(back.ult, true);
  assert.equal(back.sprint, true);
  assert.equal(back.slot, 2);
});

test('快照往返：字段掩码、世界与 Boss、销毁列表', () => {
  const snapshot = {
    tick: 300, ackSeq: 12, full: false,
    players: [player(1, 250.4, 320.6)],
    enemies: [{ id: 5, mask: 0x7f, value: { type: 'ashwalker', x: 100.2, y: 90.1, angle: 1.2, hp: 30, maxHp: 40, state: 'active' } }],
    projectiles: [{ id: 9, mask: 0x0f, value: { kind: 'fireball', x: 10.5, y: 20.5, angle: 0.2 } }],
    areas: [],
    pickups: [],
    props: [{ id: 3, mask: 0x1f, value: { x: 50, y: 60, angle: 0, kind: 'lever', on: true } }],
    world: { wave: 4, biome: 'ember', paused: false, boss: { name: '灰烬领主', hp: 500, maxHp: 800, phase: 2 } },
    removed: { players: [], enemies: [77], projectiles: [], areas: [], pickups: [], props: [] },
  };
  const back = decodeServer(encodeServer(snapshot));
  assert.equal(back.tick, 300);
  assert.equal(back.players[0].id, 1);
  assert.ok(Math.abs(back.players[0].value.x - 250.4) < 0.05);
  assert.equal(back.enemies[0].value.type, 'ashwalker');
  assert.equal(back.props[0].value.kind, 'lever');
  assert.equal(back.world.boss.name, '灰烬领主');
  assert.deepEqual(back.removed.enemies, [77]);
});

test('增量合并：未带字段沿用上一帧，销毁的实体被移除', () => {
  const full = {
    tick: 1, ackSeq: 0, full: true,
    players: [player(1, 100, 100), player(2, 300, 300)],
    enemies: [], projectiles: [], areas: [], pickups: [], props: [],
    world: { wave: 1, biome: 'ember', paused: false, boss: null },
    removed: { players: [], enemies: [], projectiles: [], areas: [], pickups: [], props: [] },
  };
  let merged = mergeSnapshot(null, full);
  const delta = {
    tick: 2, ackSeq: 1, full: false,
    players: [{ id: 1, mask: FULL_MASK.player.x | FULL_MASK.player.y, value: { x: 120.5, y: 110.5 } }],
    enemies: [], projectiles: [], areas: [], pickups: [], props: [],
    world: null,
    removed: { players: [2], enemies: [], projectiles: [], areas: [], pickups: [], props: [] },
  };
  merged = mergeSnapshot(merged, delta);
  assert.equal(merged.players.size, 1);
  const p1 = merged.players.get(1);
  assert.ok(Math.abs(p1.x - 120.5) < 0.06);
  assert.equal(p1.hp, 88, '未变化的生命值必须沿用');
  assert.equal(merged.world.wave, 1, 'world 为 null 时沿用上一帧');
});

test('插值：100ms 延迟下取到两帧中点，离散血量取最新', () => {
  const buffer = new SnapshotBuffer(100, 6);
  const frame = (tick, x, hp) => {
    const s = emptyWorldSnapshot();
    s.tick = tick;
    s.players.set(1, { id: 1, x, y: 0, angle: 0, hp, maxHp: 100, level: 1, stamina: 100, slot: 0, remote: false, dead: false });
    return s;
  };
  buffer.push(frame(1, 0, 100), 1000);
  buffer.push(frame(2, 100, 80), 1100);
  const mid = buffer.sample(1150);
  assert.ok(Math.abs(mid.players.get(1).x - 50) < 1);
  assert.equal(mid.players.get(1).hp, 80);
});

test('预测：8px 内不修、40px 内回拉、超过 40px 吸附', () => {
  const p = new Predictor();
  p.reset(100, 100);
  assert.equal(p.reconcile(105, 100), 5);
  assert.equal(p.x, 100);

  p.reset(100, 100);
  const err = p.reconcile(130, 100);
  assert.equal(err, 30);
  assert.ok(p.x > 100 && p.x < 130);

  p.reset(100, 100);
  p.reconcile(400, 100);
  assert.equal(p.x, 400);
  assert.equal(p.y, 100);
});

test('客户端握手：hello(3) → ready → 收 welcome 进入 playing，按 30Hz 发输入并裁剪已确认', async () => {
  const sent = [];
  let messageCb = null;
  const transport = {
    async connect() {},
    send(bytes) { sent.push(bytes); },
    onMessage(cb) { messageCb = cb; },
    onClose() {},
    close() {},
  };
  const client = new NetClientV3(transport, '2.0.0', 30);
  const states = [];
  client.on('state', (s) => states.push(s));
  await client.connect({ clientVersion: '2.0.0', roomCode: 'AB12' });

  const hello = decodeClient(sent[0]);
  assert.equal(hello.protocol, 3);
  assert.equal(hello.roomCode, 'AB12');

  const welcome = {
    playerId: 2, roomId: 'r', roomCode: 'AB12', tick: 10, tickHz: 30, snapshotHz: 15, seed: 1,
    world: { width: 100, height: 100 }, room: { maxPlayers: 4, players: 2, host: false }, resumeToken: 't',
  };
  messageCb(encodeServer(welcome));
  assert.equal(client.state, 'playing');
  assert.equal(sent[1][0], 3, '收到 welcome 后应发送 ready(0x03)');
  assert.deepEqual(states, ['connecting', 'auth', 'lobby', 'playing']);

  const before = sent.length;
  client.setInput({ moveX: 1, fire: true });
  client.update(1000);
  client.update(1040);
  assert.ok(sent.length > before, 'playing 后应按 tick 发输入');

  // 服务端 ack 后，本地未确认队列被裁剪
  const inputs = sent.slice(2).filter((b) => b[0] === 4).map((b) => decodeClient(b));
  const ackSeq = inputs[inputs.length - 1].seq;
  messageCb(encodeServer({
    tick: 20, ackSeq, full: false,
    players: [], enemies: [], projectiles: [], areas: [], pickups: [], props: [],
    world: null,
    removed: { players: [], enemies: [], projectiles: [], areas: [], pickups: [], props: [] },
  }));
  assert.equal(client.lastAckSeq, ackSeq);
  assert.equal(client.pendingInputs.length, 0);
});

test('协议版本不符时服务端 reject 会进入 closed 并回调原因', async () => {
  let messageCb = null;
  const transport = {
    async connect() {},
    send() {},
    onMessage(cb) { messageCb = cb; },
    onClose() {},
    close() {},
  };
  const client = new NetClientV3(transport, '2.0.0');
  const rejects = [];
  client.on('reject', (r) => rejects.push(r));
  await client.connect({ clientVersion: '2.0.0', roomCode: 'AB12' });
  messageCb(encodeServer({ reason: 'unsupported-protocol', message: 'need v3' }));
  assert.equal(client.state, 'closed');
  assert.equal(rejects[0].reason, 'unsupported-protocol');
});
