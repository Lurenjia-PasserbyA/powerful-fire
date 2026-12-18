# Powerful Fire 服务器（v1.0）

专用服务器负责 **客户端托管 + 房间发现 + WebSocket 转发**，不参与游戏模拟。浏览器房主仍是唯一权威端（host-authoritative），因此服务器无状态、可水平扩展，宕机不会影响单机与同浏览器联机。

```
浏览器房主 ──WS──┐
浏览器客机 ──WS──┼──> Powerful Fire Server ──> /api/rooms 房间列表
浏览器观战/大厅 ──┘        │
                           └── dist/ 静态客户端（可选同源托管）
```

## 能力

| 能力 | 说明 |
| --- | --- |
| 静态托管 | 自动托管 `dist/`，SPA 回退 `index.html`，`assets/*` 长缓存 |
| 健康检查 | `GET /health` 返回版本、协议、房间数、玩家数、uptime |
| 房间发现 | `GET /api/rooms?joinable=1` 返回房间码、人数、容量、群系、波次 |
| 服务器发现 | `GET /api/servers` 返回自身与 `PF_ADVERTISE` 对等服务器 |
| 局域网地址 | `GET /api/network` 返回本机非回环 IPv4 与推荐地址，开始菜单据此预填 |
| 客户端配置 | `GET /api/config` 返回协议版本、人数上限、快照/输入频率 |
| 房间生命周期 | 房主断线保留 10s，空房 15min 回收，客户端断线令牌保留 45s |
| 容量控制 | 默认房主 + 3 客机 = 4 人；第 5 人收到 `room-full` |
| 心跳 | 20s WebSocket ping/pong，失活连接自动清理 |
| 限流/限包 | 64KB 最大消息、单连接 240 msg/s、昵称/房间码校验 |
| Web 控制台 | `--gui` 启用 `/console`；实时房间、连接数、事件日志、关闭房间；`--nogui` 关闭 |

## 启动

```bash
pnpm install
pnpm build                 # 产出 dist/
pnpm server                # http://0.0.0.0:8787 + ws://…/ws（默认 nogui）
# 或
PF_PORT=9000 PF_REGION=cn-east pnpm server
# 带 Web 控制台（本机默认可直接访问）
pnpm server -- --gui
# 远程控制台：设置 token 后访问 /console?token=xxx
PF_CONSOLE_TOKEN=change-me pnpm server -- --gui
```

无 `dist/` 时服务器仍可运行，只提供 API 与 WebSocket。

### 控制台参数

| 参数 | 说明 |
| --- | --- |
| `--gui` | 启用 `/console` 与 `/api/admin/*` |
| `--nogui` | 关闭控制台（默认） |
| `--port=8787` | 覆盖端口 |
| `--host=0.0.0.0` | 覆盖监听地址 |
| `--static=0` | 关闭静态客户端 |
| `--console-token=xxx` | 设置控制台 token |

未设置 `PF_CONSOLE_TOKEN` 时，控制台和管理 API 只接受本机回环请求；公网部署必须设置 token。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PF_PORT` / `PORT` | `8787` | HTTP + WS 端口 |
| `PF_GUI` | `0` | `1` 等同 `--gui`，启用 Web 控制台 |
| `PF_CONSOLE_TOKEN` | 空 | 控制台与管理 API 的访问令牌；为空时仅允许本机 |
| `PF_HOST` | `0.0.0.0` | 监听地址 |
| `PF_PROTOCOL` | `2` | 协议版本，不匹配直接关闭连接 |
| `PF_MAX_CLIENTS` | `3` | 客机上限（1–3），总人数 +1 |
| `PF_MAX_ROOMS` | `500` | 房间上限 |
| `PF_ROOM_TTL_MS` | `900000` | 空房回收时间 |
| `PF_HOST_GRACE_MS` | `10000` | 房主断线保留时间 |
| `PF_RECONNECT_MS` | `45000` | 客机重连令牌有效期 |
| `PF_HEARTBEAT_MS` | `20000` | 心跳间隔 |
| `PF_STATIC` | `dist` | 静态目录；`0` 关闭 |
| `PF_CORS_ORIGIN` | `*` | CORS 来源，生产建议收敛到游戏域名 |
| `PF_ADVERTISE` | 空 | 逗号分隔的对等服务器 URL |
| `PF_SERVER_NAME` | `Powerful Fire Server` | 大厅显示名 |
| `PF_REGION` | `local` | 区域标识 |

## HTTP API

```http
GET /health
{"ok":true,"name":"powerful-fire-server","version":"1.0.0","protocol":2,"uptimeMs":1234,"rooms":1,"players":2,"region":"local"}

GET /api/rooms?joinable=1
{"rooms":[{"code":"PFM7","players":2,"capacity":4,"joinable":true,"host":"Host","biome":"ember","wave":3,"mode":"coop","ageMs":12000}],"roomCount":1,"playerCount":2}

GET /api/servers
{"servers":[{"id":"self-local","name":"Powerful Fire Server","url":"http://host:8787","ws":"ws://host:8787/ws","players":2,"rooms":1,"capacity":4,"version":"1.0.0","official":true}]}
```

## WebSocket 协议

连接：`ws://host:8787/ws`。所有消息为 JSON。

注册（客户端/房主都必须先注册）：

```json
{"type":"register","protocol":2,"room":"PFM7","role":"lan-host","name":"Host"}
{"type":"register","protocol":2,"room":"PFM7","role":"lan-client","name":"Guest","token":"<可选重连令牌>"}
```

注册响应（包在 `{from:"server",data:{…}}`）：

```json
{"type":"register-ok","role":"client","id":"c1","token":"…","room":"PFM7","roomInfo":{…}}
{"type":"register-error","code":"room-full|room-taken|bad-room|protocol-mismatch|server-full"}
```

游戏消息沿用 M7 封装：

```json
{"to":"all","data":{"type":"snapshot","snapshot":{…}}}
{"to":"c1","data":{"type":"welcome",…}}
{"data":{"type":"input","input":{…}}}
```

服务器附加消息：`server-info`、`room-state`、`pong`、`host-left`。
房主可发 `{"type":"meta","meta":{"biome":"grove","wave":5}}` 更新大厅展示。

## 部署

### Docker Compose（推荐）

```bash
docker compose up -d --build
curl http://127.0.0.1:8787/health
```

`docker-compose.yml` 会构建客户端并同源托管，端口 `8787`。

### systemd

```bash
sudo useradd -r -s /bin/false pf
sudo mkdir -p /opt/powerful-fire && sudo chown -R pf:pf /opt/powerful-fire
# 把 dist/、server/、package.json、node_modules 放进去
sudo cp deploy/powerful-fire-server.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now powerful-fire-server
```

### Nginx + TLS

```nginx
server {
  listen 443 ssl;
  server_name pf.example.com;
  ssl_certificate     /etc/letsencrypt/live/pf.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/pf.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-Host $host;
  }

  location /ws {
    proxy_pass http://127.0.0.1:8787/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
```

HTTPS 下客户端会自动把 `http(s)` 地址转成 `ws(s)`。

## 容量与扩展

- 单房间 4 人、20Hz 快照，单实例可承载数百房间；瓶颈是 WebSocket 连接数与出口带宽。
- 服务器无共享状态也可工作；多实例做大厅时，把 `/api/rooms` 汇总到网关，或后续接入 Redis 房间索引。
- 房间码 2–8 位 `A-Z0-9_-`，建议客户端生成 4–6 位随机码避免碰撞。
- 生产建议：限制 `PF_CORS_ORIGIN`、前置 Nginx 限流、开启 TLS、容器内存限制 256–512MB。

## 安全

- 不信任客户端消息：所有字段服务端校验/截断；非法 JSON 丢弃。
- 重连令牌只返回给对应连接，不进入房间列表。
- 服务器不存储任何玩家账号或存档；存档仍在客户端 IndexedDB。
- 若需公网大厅，建议增加房间密码、举报与昵称过滤（当前版本仅基础清洗）。

## v2.0.0：权威服务端（协议 v3）与运维

### 接口

| 路由 | 说明 |
| --- | --- |
| `POST /api/v3/rooms` | 建房 `{code?, seed?, maxPlayers?, password?}` → `{code, roomId, seed, maxPlayers, ws, protocol: 3}` |
| `GET /api/v3/rooms` | v3 房间列表（含 `players/online/maxPlayers/host/names/wave/tick/paused`） |
| `WS /ws/v3` | 协议 v3 二进制通道：hello → welcome → 30Hz 输入 / 15Hz 增量快照，`resume` 令牌重连 |
| `GET /api/config` | 增加 `v3: true` 与 `wsV3` |
| `GET /api/servers` | 自身条目带 `v3: true` |
| `GET /health?deep=1` | tick 心跳检查（`tickAgeMs > 2000` → HTTP 503 `tick_stalled`），返回 `v3Rooms/v3Players/tickAgeMs` |
| `GET /metrics` | Prometheus 文本指标（见下） |

客户端默认走 v3：主菜单「联机服务器」→ 服务器列表/房间列表 → 加入或创建世界；`?proto=2` 可强制使用旧 v2 中继，同浏览器 BroadcastChannel（存档内局域网）保持 v2。

### 指标（`/metrics`）

`pf_rooms`、`pf_players_online`、`pf_tick_ms_p50`、`pf_tick_ms_p95`、`pf_snapshot_bytes_per_sec`、`pf_connections_total`、`pf_disconnects_total`、`pf_rejects_total`、`pf_rooms_closed_total`、`pf_uptime_seconds`、`pf_memory_rss_bytes`。tick 耗时取最近 600 次步进样本。

### 环境变量（v2.0.0 新增/相关）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PF_SAVE_DIR` | `rooms` | v3 房间存档目录（`SAVE_VERSION 4`，60s 或关房时 tmp+rename 落盘）；`0` 关闭；容器内为 `/data` |
| `PF_ROOM_CAPACITY` | `4` | v3 房间默认人数上限（2–8） |
| `PF_LOG` | `info` | 结构化 JSON 行日志 `{ts, level, room, event, ...}`；`debug` 打开调试级，`silent`/`0` 关闭 |
| `PF_CONSOLE_TOKEN` | 空 | 配置后控制台与 `/api/admin/*` 需要 `X-PF-Console-Token` 或 `?token=`；未配置时仅允许 loopback |
| `PF_GUI` | `1` | 设为 `0` 关闭 `/console` 与 `/api/admin/*` |

### 控制台（`/console`）

- 概览卡：Uptime / Rooms / Players / Connections / Version；v2 房间表与事件日志。
- **V3 ROOMS**：房间码、在线/总数/上限、房主、波次/tick、暂停标记；每个玩家名可点击**踢出**（`POST /api/admin/v3/rooms/:code/kick {name}`），整房**关闭**（`POST /api/admin/v3/rooms/:code/close`）。
- **ADMIN**：向所有 v3 房间**广播**（`POST /api/admin/broadcast {text}`），tick 曲线（`GET /api/admin/metrics`，最近 120 样本）+ P50/P95/快照字节每秒读数。
- 访问令牌保存在 `localStorage['pf-console-token']`，也可用 `?token=` 传入。

### 压测

```bash
pnpm build:shared
node server/index.mjs &                       # 或 docker compose up -d
node server/tools/loadtest.mjs --rooms 8 --players 4 --seconds 30 --url http://127.0.0.1:8787
```

脚本用 `dist/netv3/pf-net.mjs` 起 8 房间 × 4 人（32 个机器人），30Hz 发送输入，统计握手错误、解码错误、断线、每玩家快照字节/秒与服务端 tick P50/P95。达标条件：全部握手、错误率 ≤ 0.1%、快照 ≤ 3072 B/s/玩家、tick P95 < 4ms；不达标退出码 1。

本地实测（2026-12-18，单核容器，32 客户端）：30s → 32/32 握手、快照 2185 B/s/玩家（服务端合计 68.7 KB/s）、tick P50 1.40ms / P95 2.99ms、0 错误 0 断线 → PASS。1 小时级长稳：把 `--seconds` 改为 `3600` 运行（PRD 验收为 30min：`--seconds 1800`）。

### Docker / Compose / systemd / Nginx

- `Dockerfile`：`build` 阶段 `pnpm build`（含 `tsc --noEmit`、`vite build`、`build:shared`）产出前端 `dist/` 与共享包 `dist/shared/pf-sim.mjs`、`dist/netv3/pf-net.mjs`；运行时 `PF_SAVE_DIR=/data`（`VOLUME /data`，`USER node` 已 chown），`HEALTHCHECK` 访问 `/health?deep=1`。
- `docker-compose.yml`：镜像 `powerful-fire:2.0.0`，数据卷 `pf-data:/data`，`PF_ROOM_CAPACITY=4`、`PF_LOG`，内存限制 512M；设置 `PF_CONSOLE_TOKEN` 后访问 `http://<host>:8787/console`。
- `deploy/powerful-fire-server.service`：systemd 单元（`WorkingDirectory` 指向仓库，`ExecStart=/usr/bin/node server/index.mjs`），环境变量写入 `EnvironmentFile`。
- Nginx TLS：沿用上文 `location /` 与 `location /ws`，**再增加一组 `/ws/v3` 升级配置**（`proxy_http_version 1.1`、`Upgrade/Connection` 头、`proxy_read_timeout 120s`）与 `/metrics` 仅内网可访问的限制建议。

```nginx
location /ws/v3 {
  proxy_pass http://127.0.0.1:8787/ws/v3;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_read_timeout 120s;
}
```

## 测试

```bash
pnpm test:server
```

覆盖：健康检查/发现 API（v2）、房主+客机注册与双向转发、房间列表、容量上限、重连令牌；v3 房间权威模拟/指令/重连/存档/房间管理；硬核物理层与 Education；运维接口（`/metrics`、deep health、控制台 v3 踢人/广播/关房）；物理 Backlog（布娃娃、声呐、锁链、尖刺）。共 49 例。

## 后续路线

1. Redis 房间索引 + 多区域大厅聚合（跨实例房间发现）。
2. 客户端预测与命中反馈延迟补偿。
3. 公共实例部署托管的运营工具（举报、封禁、昵称过滤）。
