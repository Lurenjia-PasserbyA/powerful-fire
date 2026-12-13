# 协议 v3（客户端侧实现）

> 状态：M2 完成。客户端编解码、快照合并/插值、预测收敛、状态机已落地；服务端侧在 M3 接入。
> 源码：`src/net/v3/`（protocol / codec / snapshot / client / transport）。

## 1. 帧格式

每条消息 = 1 字节 opcode + 消息体，二进制大端。

| opcode | 名称 | 方向 |
| --- | --- | --- |
| 1 | hello | C→S |
| 2 | welcome | S→C |
| 3 | ready | C→S |
| 4 | input | C→S |
| 5 | snapshot | S→C |
| 6 | event | S→C |
| 7 | command | C→S |
| 8 | resume | C→S |
| 9 | ping | 双向 |
| 10 | pong | S→C |
| 11 | reject | S→C |

限制：单帧 ≤ 16KB；协议版本固定 3；坐标量化 0.1px，角度 1/256 圈，生命/体力 0.1。

## 2. 握手

```
C: hello{protocol=3, clientVersion, roomCode, password?, nickname?, resumeToken?}
S: welcome{playerId, roomId, roomCode, tick, tickHz, snapshotHz, seed, world, room, resumeToken}
C: ready{}
→ 循环 input / snapshot / event
```

拒绝原因：`unsupported-protocol`、`room-not-found`、`room-full`、`bad-password`、`rate-limit`、`payload-too-large`、`invalid-message`、`resume-expired`。

## 3. 输入

`input{seq, tick, moveX, moveY, aimX, aimY, buttons, slot}`

- `moveX/moveY`：i16，×1000 量化，范围 [-1,1]
- `aimX/aimY`：世界坐标，0.1px
- `buttons` 位：1 开火、2 闪避、4 大招、8 冲刺
- 客户端 30Hz 发送；未确认输入保留 1s（30 帧）环形队列，收到 `snapshot.ackSeq` 后裁剪

## 4. 快照（增量）

`snapshot{tick, ackSeq, full, players[], enemies[], projectiles[], areas[], pickups[], props[], world, removed{}}`

实体记录 = `id(u16) + mask + 字段`，字段顺序固定：

| 类型 | 掩码位（按字段顺序） |
| --- | --- |
| player | x, y, angle, hp, maxHp, level, stamina, slot（另带 1 字节 flags：remote/dead） |
| enemy | type, x, y, angle, hp, maxHp, state |
| projectile | kind, x, y, angle |
| area | kind, x, y, angle, radius, length, width, life, maxLife |
| pickup | x, y, value |
| prop | x, y, angle, kind, on |

- `full=true` 只在进房/重连补发，客户端清空基线
- 未携带的字段沿用上一帧；`removed` 按类型列 id
- 客户端保留 6 帧，按 `now - 100ms` 插值；生命/波次等离散值取最新帧
- 丢包超过 3 帧（>198ms）时 `SnapshotBuffer.starving = true`，渲染层可短暂加速追帧

## 5. 预测与重连

- 本地位移立即生效；权威误差 < 8px 不处理，8–40px 每帧回拉 25%，> 40px 直接吸附
- `resume{token, ackSeq}` 60s 内有效；重连成功后服务端补发 `full` 快照
- `ping/pong` 每秒一次，`rttMs` 驱动插值延迟上限

## 6. 测试

`server/test/netv3.test.mjs`（9 例）：hello/welcome/input 往返、快照字段与销毁列表、增量合并、插值中点、预测三档、握手状态序列与输入裁剪、reject 收尾。
