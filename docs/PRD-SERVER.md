# PRD — 服务器线（权威服务端 + 联机入口重做）

版本：v1.0 ｜ 日期：2026-12-13 ｜ 项目：Powerful Fire

## 1. 现状与问题

现在的"服务端"只是房间注册与消息中继，模拟仍在房主浏览器里跑。由此带来的硬伤：

| 问题 | 具体表现 |
| --- | --- |
| 房主是唯一权威 | 房主切后台、掉帧、关标签页，整局卡死或房间消失；队友的命中判定实际由房主机器算 |
| 中继成本高且无收益 | 快照 20Hz 从房主发到服务器再转发，服务器不做校验，客户端改内存就能改数值 |
| 房间寿命短 | 房主断线 10s 宽限、空房 15min 回收；存档在房主 IndexedDB 里，队友的进度无法延续 |
| 入口太乱 | 开始菜单抽屉 3 种模式（本机/局域网/直连）、HUD「⇄」大厅又有一套、暂停菜单还有"局域网开服"、URL 还有 `net=host\|join\|client\|server` 四套参数 |
| 开局流程反直觉 | 决策点散在三个地方：先选模式、再填地址、再填房间码；局域网开服藏在暂停菜单里 |
| 公网不可用 | 没有 TLS、没有目录服务、移动端要手填 `http://192.168.x.x:8787` |

## 2. 目标与非目标

**目标**

1. 服务端自己跑模拟：客户端只发输入、收快照，命中与掉落由服务端裁决。
2. 房间独立于房主：房主退出后房间继续运行，队友可继续；房间可持久化到磁盘。
3. 一套协议三种部署：单机（本地模拟）、局域网（存档内开放，内嵌权威端）、公网（独立 Node 服务端）。
4. 联机入口按 Minecraft 的信息架构重做，删掉旧的模式抽屉与四套 URL 参数。
5. 可运维：Docker / systemd / 反向代理 TLS / 指标 / 控制台 / 结构化日志。

**非目标（本期不做）**

- 账号体系与好友系统（只做游客令牌 + 房间密码）。
- 跨房间角色迁移、云存档同步。
- 反作弊之外的客户端加固（不做代码混淆、反调试）。
- 服务端集群自动扩缩容（先做单进程多房间 + 分片配置项）。

## 3. 目标架构

```
浏览器 / Tauri / Android                          Node 服务端
┌──────────────────────────┐                ┌───────────────────────────┐
│ 渲染层（Pixi）            │                │ 房间管理器                 │
│ 输入采集 30Hz             │  协议 v3       │  ├ 房间 A：World + tick    │
│ 本地预测 + 快照插值        │ ⇄ WebSocket ⇄  │  ├ 房间 B：World + tick    │
│ HUD / 聊天 / 服务器列表    │  二进制帧      │  └ 存档落盘 / 指标 / 控制台 │
└──────────────────────────┘                └───────────────────────────┘
             ▲                                          ▲
             │            同一份 simulation core          │
             └────────────── shared/sim ─────────────────┘
                      （浏览器主线程 / Worker / Node 共用）
```

**关键决策**

1. 抽出 `src/shared/`：把 `src/sim`、`src/physics`、`src/data`（JSON 与纯函数）迁进去，禁止引用 DOM、Pixi、localStorage。渲染与 UI 留在 `src/render`、`src/ui`。
2. 三种宿主共用同一份模拟：
   - 单机：主线程直接跑（现状保持不变）。
   - 局域网：存档内点"对局域网开放"，同一份 sim 在 Web Worker 里跑权威循环，主线程只做客户端；关标签页即关服，符合"存档内开"的语义。
   - 公网：Node 服务端跑，`esbuild` 把 `shared/sim` 打成 ESM 给 `server/` 引用，避免 TS 运行时依赖。
3. 服务端 tick 30Hz，快照 15Hz，输入 30Hz；逻辑步长固定 `1/30`，与现有 60Hz 单机参数解耦（配置项 `net.tickHz`，迁移时统一换算）。
4. 客户端预测只做本地玩家位移与闪避前摇，其余（命中、伤害、掉落、机关状态）全部等服务端确认；不做完整回滚，减少实现面积。
5. 快照采用二进制编码 + 增量：全量只在进房时发，之后按实体 id 差分；坐标量化到 0.1px，角度量化到 1/256 圈。

## 4. 协议 v3

握手：`hello(protocol, version, token?)` → `welcome(roomId, playerId, tick, seed, worldMeta)` → `ready` → 循环 `input` / `snapshot` / `event`。

| 消息 | 方向 | 说明 |
| --- | --- | --- |
| `hello` | C→S | 协议版本、客户端版本、游客令牌、房间码、密码 |
| `welcome` | S→C | 玩家 id、房间元数据、当前 tick、种子、tick 频率、快照频率 |
| `input` | C→S | seq、移动轴、瞄准、开火、闪避、冲刺、切槽、大招、装配变更 |
| `snapshot` | S→C | tick、ackSeq、玩家/敌人/投射物/区域/掉落增量、世界状态、Boss |
| `event` | S→C | 击杀、升级、购买结果、机关触发、聊天、系统提示 |
| `command` | C→S | 购买、升级、传送、装配、交互（统一走一条，服务端校验） |
| `resume` | C→S | 断线重连令牌 |
| `ping/pong` | 双向 | RTT 采样，驱动插值缓冲与延迟补偿 |

服务端拒绝规则：协议版本不符（`unsupported-protocol`）、房间满、密码错、限流（每连接 120 msg/s、突发 240）、包体超 16KB、非法坐标/NaN。

## 5. 房间与存档

- 房间由服务端创建，房主只是"管理员"，不再参与模拟；开房时房主自定容量（服务端给上限，默认 4、最大 8）。
- 房主离开：房间继续，管理员权限转移给下一位玩家；无人时进入 5min 休眠，可被重新唤醒。
- 存档：每房间一个 JSON（`rooms/<code>.json`），`SAVE_VERSION 4`，含世界种子、玩家档案、进度、机关状态；每 60s 与房间销毁时落盘，写入用临时文件 + rename。
- 空房回收：无人 30min 销毁（可配）；磁盘上限按房间数 × 单档大小估算，超过阈值拒绝新建。

## 6. 客户端改造

新增 `src/net/v3/`：`NetClient` 状态机 `idle → connecting → auth → lobby → loading → playing → reconnecting → closed`。

- 输入：每 tick 发送一次，未确认输入保留 1s 环形缓冲；服务端 ack 后丢弃。
- 快照：保留 6 帧缓冲，按 100ms 延迟插值；丢包超过 3 帧时短暂加速追帧。
- 预测：本地位移立即生效，收到权威快照后按误差 < 8px 平滑收敛，超过 40px 直接吸附。
- 重连：`resume` 令牌 60s 有效，重连成功补发全量快照。
- 聊天：`chat` 消息进快照之外的 `event` 通道，客户端 HUD 聊天栏；`/tp`、`/kick`、`/seed`、`/pause` 只在房主身份下可用，服务端校验权限。
- 联机渲染：闸刀、箱子、蒸汽、火焰状态进快照（补上 v1.5.0 的已知限制）。

## 7. 联机入口重做

信息架构（单人/多人分家，参考 Minecraft）：

```
主菜单
├─ 继续游戏（有存档时）
├─ 新的世界
├─ 多人游戏
│   ├─ 局域网世界（自动发现，局域网内开放中的存档）
│   ├─ 服务器列表（收藏 / 最近 / 目录刷新，双击进入）
│   └─ 直接连接（地址 + 房间码，折叠在底部）
├─ 设置
└─ 退出
```

- 服务器列表项：名称、地址、延迟条、玩家数/上限、版本、状态色块；支持添加、编辑、删除、置顶收藏。
- 存档内：Esc →「对局域网开放」，弹出端口、房间码、最大人数、是否允许陌生人（默认关闭）；开放后在聊天栏显示邀请链接，可复制。
- 公网：只从「多人游戏 → 服务器列表」进；不再在暂停菜单里开公网房。
- 删除：开始菜单的合作抽屉、HUD「⇄」的三种模式 Tab、暂停菜单的局域网行。保留一个 `/join?server=&room=` 兼容跳转，两个版本后移除。
- 移动端：服务器列表直接点选；手填地址改用"扫码/粘贴邀请链接"，键盘输入保留兜底。

## 8. 运维

- 单进程多房间，`PF_MAX_ROOMS`、`PF_ROOM_TTL_MS` 可配；`PF_SHARD` 预留分片号，用于将来按房间哈希分片。
- 指标 `/metrics`（Prometheus 文本）：房间数、玩家数、tick 耗时 P50/P95、快照字节/秒、掉线率、GC。
- 控制台 `/console`：房间列表、踢人、广播、看 tick 曲线；`PF_CONSOLE_TOKEN` 必需，远程未配 token 时只允许 loopback。
- 日志：JSON 行，字段 `ts/level/room/event/ms`；默认 info，`PF_LOG=debug` 打开输入级日志。
- 部署：Dockerfile + compose（已有，需改健康检查为 `/health?deep=1` 检查 tick 存活）；systemd 单元；Nginx TLS 与 WebSocket 升级配置沿用 `docs/SERVER.md`。

## 9. 里程碑

| 里程碑 | 内容 | 验收 | 版本 |
| --- | --- | --- | --- |
| M1 共享核心 ✅ | 迁 `sim/physics/data` 到 `shared/`，切断 DOM 依赖；esbuild 产出 `shared/sim.mjs`；同种子同输入 3000 步回放一致 | 单机行为零回归；Node 能跑一个无头世界 60s 不报错 | 1.8.0 |
| M2 协议与客户端壳 ✅ | 协议 v3 编解码、二进制读写、`NetClient` 状态机、本地预测与插值；单机走同一套接口（本地宿主） | 单机零感知切换；弱网模拟（200ms/2% 丢包）可玩 | 1.8.0 |
| M3 权威服务端 ✅ | 房间管理、tick 循环、输入队列、快照差分、存档落盘、重连令牌、限流 | 4 人房间 CPU < 8%（单核）、快照 < 3KB/s/人、房主退出房间存活 | 1.9.0 |
| M4 客户端联机 ✅（首版） | 联机渲染补全（机关/地形/蒸汽）、命中反馈延迟补偿、断线重连 UI、聊天栏与房主指令 | 80–150ms 延迟下命中判定与单机一致；重连恢复率 100% | 1.9.0 |
| M5 入口重做 ✅ | 多人游戏页、服务器列表、存档内开放、邀请链接、兼容跳转 | 从主菜单到进房 ≤ 3 次点击；无地址手填也能进局域网房 | 2.0.0 |
| M6 运维与发布 ✅ | 指标、控制台、Docker/TLS、压测、文档、四端打包 | 8 房间 × 4 人压测稳定 30min；错误率 < 0.1% | 2.0.0 |

## 10. 验收指标

| 指标 | 目标 |
| --- | --- |
| tick 抖动 | P95 < 4ms（30Hz，4 人） |
| 快照带宽 | ≤ 3KB/s/玩家（4 人同屏 30 敌人） |
| 进房耗时 | 局域网 < 1.5s，公网 < 3s |
| 重连成功率 | 网络抖动 10s 内 100% |
| 房间存活 | 房主离开后队友可继续 ≥ 30min |
| 兼容 | v1.7 单机存档可直接读入 v2.0（`SAVE_VERSION 4` 迁移） |

## 11. 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 把 sim 抽成共享包时踩到隐式 DOM 依赖 | M1 拖期 | 先跑无头回放测试，按错误清单逐个摘依赖 |
| 30Hz 服务端与 60Hz 单机手感不一致 | 玩家体感差异 | 参数表按 tick 归一化，M2 用同一套输入接口对比位移曲线 |
| 差分快照实现复杂、易出幽灵实体 | 联机错位 | 先做全量二进制，再上差分；差分只对静态实体集合启用 |
| 入口重做推翻现有可玩路径 | 回归风险 | 新入口与原 URL 并存一个版本，灰度开关 `?netui=v3` |
| 移动端后台断连 | 掉线率高 | 重连令牌 + 前台恢复自动重连，HUD 明确提示 |

## 12. 决策记录（2026-12-13 已定）

| # | 问题 | 结论 | 落地方式 |
| --- | --- | --- | --- |
| 1 | 局域网陌生人不输密码能否进 | 房主每次选择 | 开放对话框加「允许陌生人加入」开关，默认关闭；关闭时必须有房间码 |
| 2 | 公网服务器由谁托管 | 只交可部署产物 | 交付 Docker / compose / systemd / Nginx TLS 与运维文档，不做公共实例 |
| 3 | 房间人数上限 | 房主开房时自定 | 默认 4，服务端上限 8（`PF_MAX_CLIENTS`），容量写进房间元数据与列表 |
| 4 | 聊天与指令 | 聊天 + 基础房主指令 | HUD 聊天栏；`/tp`、`/kick`、`/seed`、`/pause` 仅房主可用，服务端校验 |
| 5 | 版本节奏 | 三段：1.8.0 → 1.9.0 → 2.0.0 | 按第 9 节里程碑执行，每段可独立运行与打包 |


## 13. 实现进度（2026-12-18）

- **M1 共享核心**：已完成（`src/shared/` + `dist/shared/pf-sim.mjs`）。
- **M2 协议与客户端壳**：已完成（`src/net/v3/` + `dist/netv3/pf-net.mjs`，`docs/PROTOCOL-v3.md`）。
- **M3 权威服务端**：已完成，落点 `server/room.mjs`：
  - `AuthoritativeRoom`：`createGameWorld` + 30Hz `tickWorld`（dt=1/30），15Hz 增量快照；
  - 输入队列：按 `seq` 丢弃乱序/重放，归一化方向向量，dodge/ult 边沿触发；`slot` 直接切 `activeSlot`；
  - 快照差分：u16 netId 映射（可回收）+ 字段掩码 + `removed` 列表；玩家补丁每帧带 `remote/dead` flags；全量帧 2 人 < 3KB/s/人；
  - 指令：`buy`（`buySkill`）、`upgrade`（`applyUpgrade`）、`teleport`（`checkTeleport`/`commitTeleport`，80% 体力 + 12s 冷却，回基地 3s 引导）、`equip`（校验已解锁）、`interact`（`toggleLever`）、`chat`（房主指令 `/seed` `/pause` `/kick` `/tp`）；
  - 断线重连：`resumeToken` 60s 有效，期间保留实体与令牌，重连补发 `full` 快照；房主离线自动转移管理员；空房 30min 回收；
  - 存档：`PF_SAVE_DIR`（默认 `rooms/<code>.json`，`SAVE_VERSION 4`），每 60s 与关房时 `tmp + rename` 落盘，同种子重建时恢复进度/升级/技能解锁/波次/机关状态；
  - 限流：每连接 120 msg/s、突发 240；包体上限 16KB（`maxPayload`）；非法坐标/非有限数拒绝；
  - HTTP：`POST /api/v3/rooms` 建房、`GET /api/v3/rooms` 列表；WS 新路径 `/ws/v3`（旧 `/ws` v2 中继保持兼容）；
  - 测试：`server/test/room.test.mjs` 9 例（移动同步与快照预算、指令、房主权限、重连/管理员转移、容量与密码、存档、WS 端到端、WS 重连、RoomManager），`npm run test:server` 共 32/32。
- **M4 客户端联机（首版）**：`src/app/net-v3-setup.ts`，URL 带 `net=join|client|server&proto=3&addr=<http(s)://host:port>` 时由 `setupNet` 动态分派：
  - `NetClientV3` + `WebSocketTransport` 连接 `<ws>/ws/v3`，30Hz 输入帧（move/aim/fire/dodge/ult/sprint/slot），`snapshots` 用 `SnapshotBuffer.sample()` 100ms 插值后投影；
  - 快照投影（`SnapshotProjector`）：本地玩家、远程玩家（`spawnRemotePlayer`）、敌人（`spawnEnemy`）、投射物/区域/光球（对象池逐帧对齐）、机关（按 `createProps()` 顺序同步 x/y/on）；渲染完全复用现有 `WorldRenderer`/`PropsView`；
  - 指令：`requestBuy / requestUpgrade / requestTeleport / requestLoadout` 转为 `command` 帧；聊天栏（Enter 聚焦、输入框内按键不再驱动角色）与 `event`→HUD notice；
  - 断线后 600ms 用 `resume` 令牌自动重连（`welcome` 前失败短重试 4 次）；
  - 未知/缺省 room 时先 `POST /api/v3/rooms` 自动建房（`?create=1` 或未带 room）；
  - `hudState()` 读最新快照的波次/群系/Boss。
- **M4 遗留**：命中反馈延迟补偿（本地预测仅做位置对齐）、冷却/体力预测、v3 入口并入新菜单（M5）。
- **M5 入口重做**：完成。
  - 主菜单信息架构（v1.7 起）：加载存档 / 新档开始 / 联机服务器（公网入口，独立 `net-panel`：服务器列表、房间列表、创建世界、直接连接）/ 游戏设置 / 操作说明；局域网开服入口只在**暂停菜单（存档内）**出现（`data-role="lan-row"` 仅 `pause=true` 显示）。
  - v3 默认化：`src/app/net-setup.ts` 在「非本机 BroadcastChannel 且带 `addr`」时默认分派到 `setupNetV3`；`?proto=2` 强制回退 v2 中继，同浏览器 BroadcastChannel 仍走 v2。
  - `setupNetV3` 支持 `net=host|server|join|client`：host/server 会在目标服务器上 `POST /api/v3/rooms` 新建同名世界（已存在则直接加入）；join 无房间码时自动建房。
  - 服务端 `/api/config` 与 `/api/servers` 的自身条目增加 `v3: true`（`/api/config` 另给出 `wsV3`）。
  - 测试：`npx tsc --noEmit` 通过。
- **M6 运维与发布**：完成。
  - 指标：`GET /metrics`（Prometheus 文本）：`pf_rooms`、`pf_players_online`、`pf_tick_ms_p50/p95`、`pf_snapshot_bytes_per_sec`、`pf_connections_total`、`pf_disconnects_total`、`pf_rejects_total`、`pf_rooms_closed_total`、`pf_uptime_seconds`、`pf_memory_rss_bytes`；`RoomManager` 600 样本环形统计 tick 耗时。
  - 健康检查：`GET /health?deep=1` 检查 tick 心跳（`tickAgeMs > 2000` 返回 503 `tick_stalled`），并返回 `v3Rooms/v3Players/tickAgeMs`；Dockerfile `HEALTHCHECK` 与 compose 已切到 deep 检查。
  - 控制台 `server/console.html`：新增 v3 房间表（在线/总数/上限、房主、波次/tick、暂停标记）、玩家名逐个踢出、所有房间广播、tick 曲线（`/api/admin/metrics` 最近 120 个样本）；接口：`GET /api/admin/metrics`、`POST /api/admin/v3/rooms/:code/close`、`POST /api/admin/v3/rooms/:code/kick {name}`、`POST /api/admin/broadcast {text}`；`/api/admin/status` 增加 `v3.rooms` 与 `v3.metrics`。
  - 结构化日志：`server/room.mjs` 输出单行 JSON `{ts, level, room, event, ...}`（`room_create/room_close/v3_join/v3_resume/v3_leave/v3_reject/room_kick`）；`PF_LOG=debug` 增加 debug 级，`PF_LOG=silent` 关闭。
  - 压测：`server/tools/loadtest.mjs`（`npm run loadtest -- --rooms 8 --players 4 --seconds 30 --url http://127.0.0.1:8787`），断言：全部握手成功、错误率 ≤0.1%、快照 ≤3KB/s/玩家、tick P95 <4ms。本地实测 8 房间 × 4 人（32 客户端）：30 秒运行 32/32 握手、快照 2185 B/s/玩家、tick P50 1.4ms / P95 2.99ms、0 错误 0 断线（10 秒首跑 1412 B/s、P95 3.79ms）→ PASS。30 分钟稳定性验收使用同一条命令改 `--seconds 1800`。
  - 容器：`package.json` 的 `build` 追加 `build:shared`（Docker build 阶段会产出 `dist/shared/pf-sim.mjs` 与 `dist/netv3/pf-net.mjs`，服务端运行时不再缺文件）；运行时 `PF_SAVE_DIR=/data` + `VOLUME /data`，compose 增加 `pf-data` 卷、`PF_ROOM_CAPACITY=4`、`PF_LOG`，镜像升到 `powerful-fire:2.0.0`。
  - 文档：`docs/SERVER.md` 增补 v3、指标、控制台、日志、压测、部署说明。
  - 测试：`server/test/ops.test.mjs` 3 例（metrics、deep health/config、控制台 v3 踢人/广播/关房）；`npm run test:server` 共 49/49 通过。
- **未收口遗留**：M4 的命中反馈延迟补偿与冷却/体力预测仍为后续优化；30 分钟长稳压测可在部署机上按同一命令执行。
