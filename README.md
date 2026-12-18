# Powerful Fire — v2.0.0（权威联机服务器 v3 / 物理大成 / Education Edition / 渲染后端与游戏设置）

[![CI](https://github.com/Lurenjia-PasserbyA/powerful-fire/actions/workflows/ci.yml/badge.svg)](https://github.com/Lurenjia-PasserbyA/powerful-fire/actions/workflows/ci.yml)
[![Release](https://github.com/Lurenjia-PasserbyA/powerful-fire/actions/workflows/release.yml/badge.svg)](https://github.com/Lurenjia-PasserbyA/powerful-fire/actions/workflows/release.yml)

> 2D 俯视角火系动作 RPG，TypeScript strict + Pixi.js v8 + Vite + Tauri 2 桌面壳。
> v2.0.0 是服务器线与物理/教育支线全部里程碑收口后的大版本：**协议 v3 权威服务端 + 客户端 v3 联机、运维指标/控制台/压测、硬核物理层与 P2 Backlog（布娃娃/声呐/锁链/尖刺/浮力下沉）、Education Edition 教育模式**。
> 在线试玩：<https://lurenjia-passerbya.github.io/powerful-fire/>

## v2.0.0 更新：服务器线与物理大成版

**服务器线（`server/`，协议 v3，权威模拟）**

- **权威房间**：30Hz `tickWorld`、15Hz 增量快照、输入 seq 去重与限流、`resume` 令牌重连（60s）、房主自动转移、空房 30min 回收、存档 `rooms/<code>.json`（`SAVE_VERSION 4`，60s/关房落盘）；房主指令 `/seed /pause /kick /tp`；传送 80% 体力 + 12s 冷却、回基地 3s 引导。
- **接口**：`POST/GET /api/v3/rooms`、`WS /ws/v3`；`/api/config` 与 `/api/servers` 声明 `v3: true`。
- **入口（M5）**：主菜单 加载存档 / 新档开始 / 联机服务器（公网或局域网服务器列表 → 房间列表 → 加入或创建世界）/ 游戏设置；局域网开服入口在**存档内的暂停菜单**。客户端连接外部服务器**默认走 v3**（`?proto=2` 可强制旧 v2 中继；同浏览器 BroadcastChannel 仍走 v2）。
- **运维（M6）**：`/metrics`（Prometheus：房间、玩家、tick P50/P95、快照字节/秒、连接/断线/拒绝计数、内存）、`/health?deep=1`（tick 心跳 503 检查）、`/console`（v3 房间表、玩家踢出、全服广播、tick 曲线）、结构化 JSON 日志（`PF_LOG=info|debug|silent`）、压测脚本 `server/tools/loadtest.mjs`（8 房间 × 4 人：本地 30s 实测 32/32 握手、快照 2185 B/s/玩家、tick P95 2.99ms、0 错误）、Docker/compose（`PF_SAVE_DIR=/data`、`pf-data` 卷、deep 健康检查）与 systemd/Nginx TLS 文档。
- 详见 `docs/PRD-SERVER.md`、`docs/PROTOCOL-v3.md`、`docs/SERVER.md`。

**物理（`src/shared/sim/`）**

- **硬核层 M5**：岩柱结构坍塌（0.6s 预警 → 塌落）、弹簧板（蓄力 0.5s 弹起约 300px）、可推爆桶（200px 点燃引信）、压力板、摆锤、撬棍杠杆（支点档位体力差 ≈78%）、动滑轮吊灯、熔岩浮力减速 -35%、静电蓄能（6s 蓄满，下次开火 +40%）。
- **Backlog 补齐**：局部布娃娃（小型敌人死亡刚体化，同屏 ≤8 具，2.4s 淡出）、声呐脉冲（无目标交互触发，持续 2s / 冷却 8s，显示障碍轮廓与移动敌人，不显示静止敌人）、锁链（缠住 2s 限制移动，受伤/闪避打断，3s 冷却）、尖刺陷阱（压强小面积翻倍伤害）、熔岩浮力垂直下沉表现。
- 详见 `docs/PRD-PHYSICS.md`。

**Education Edition（`?edu=1`）**

- 19 张物理知识卡 + 实验任务（做出来即完成，无问答）+ HUD 实时物理量读数（v/Eₖ/静电荷/地面温度/串并联状态），按 `G` 打开图鉴。详见 `docs/PRD-EDUCATION.md`。

**测试**：`npm run test:server` 49/49 通过（含运维 3 例、物理 Backlog 4 例）；`npx tsc --noEmit`、`vite build` 通过。

## v1.7.0 更新：渲染与引擎设置

新增「渲染」分页，改动分两类：只能在建渲染器时决定的参数改完提示重载，运行期的参数即时生效。

- **渲染后端**：自动（WebGPU → WebGL → Canvas 依次回落）/ WebGPU / WebGL / Canvas。指定档不可用时继续向后回落并在控制台留警告，设置页顶部显示当前实际后端。
- **分辨率倍率**：自动（设备像素比，上限 2）/ 0.75× / 1× / 1.5×，直接决定内部渲染分辨率；0.75× 适合高分屏弱 GPU。
- **抗锯齿**：开/关，关闭后边缘更硬，低端 GPU 可提速。
- **渲染帧率上限**：不限 / 30 / 60 / 120。只限制绘制，逻辑仍按 60Hz 固定步长推进，判定与手感不变；跳帧的时间会累计到下一次绘制，粒子不会变慢动作。
- **HUD 缩放**：0.8–1.4，和原有的视口自适应相乘（手机上仍会自动放大到可读）。
- **全屏**：浏览器/桌面壳内切换全屏。
- **切后台自动暂停**：单机切走窗口自动开暂停菜单，联机不触发。
- 后端、分辨率、抗锯齿三项改完会在面板顶部出现「重载生效」条，点一下重载。

无头回归：`?backend=webgl` 在无 GPU 环境正确回落到 Canvas 不崩；`pixelRatio=0.75` 后画布内部 960×540、CSS 仍 1280×720；渲染限帧 30 实测 2 秒渲染 60 次（60fps 屏），60 档 120 次，不限 121 次；HUD 缩放 1.3 → `transform: scale(1.3)`；设置页在 1280×720 与 390×844 下均无滚动溢出。

## v1.6.0 更新：游戏设置

- **入口**：开始菜单/暂停菜单的「游戏设置」按钮、HUD 右侧「SET」按钮，Esc 或点遮罩关闭，关闭优先于暂停菜单（不会误退到桌面）。
- **画面**：画质档（低配关闭面板模糊与光晕、后台按性能兜底；均衡默认；高配保留完整亚克力）、粒子密度 0–140%、屏幕震动 0–150%、镜头后坐 0–150%、伤害数字、准星、性能诊断（左下 FPS/坐标）六个开关。
- **音频**：Master / SFX / UI / Music 四条增益 + 总静音，和 HUD 的 ♪ 面板共享同一套增益，任一处改动另一处同步。
- **操作**：瞄准辅助三档（关 / 标准 / 强，强档锥角 ×1.6；硬核手感本身锥角更窄），并列出键位表。
- **手感**：街机/硬核档位与自伤（关 / 半伤 / 全额）从原来的开始菜单按钮迁入设置页，仍支持 `?feel=`、`?self=` 链接参数覆盖。
- **存档**：显示当前等级/击杀/时长/版本，一键恢复默认。设置写 `pf.settings`，与战斗存档分离，换设备需重调。
- **持久化与兼容**：旧版只存 `pf.feel` 的客户端会自动迁移；字段缺省回落到默认值，配置损坏不会阻断启动。

无头回归：设置页在 1280×720 与 390×844 视口下均完整可用；改低配后 `body.quality-low` 生效、面板模糊关闭；震动 0 → `camera.shakeScale = 0` 且不再触发镜头冲击；粒子 40% → 火花数量按比例下降；`pf.settings` 正确落盘；Esc 先关设置再关暂停菜单；HUD 的 SET/MAP/♪ 三个按钮不再互相重叠。

## v1.5.0 更新：环境与机关

**地面与环境（M3）**

- **材质地面**：160px 网格按群系成片生成冰/泥/油/上坡/下坡，摩擦系数 0.08–1.0。冰面松键滑 261px，石地 39px；泥地降速 22%，上坡 −25%、下坡 +25%。
- **熔岩深浅**：同一片熔岩外圈 5 DPS、内圈 18 DPS；进入熔岩移速 −35%。
- **辐射热**：距熔岩边缘 300px 内持续掉血，最近 6 DPS，线性衰减到 0。
- **油渍火线**：爆炸与火焰技能点燃油面，火沿相邻油格蔓延（约 120px/s），烧尽后变焦土；火把热传给邻格，石地留 4 秒残温。
- **冰面融化 / 蒸汽**：冰受热或重甲单位踩压 1.4 秒变水，摩擦 0.08 → 0.45；火遇到水生成蒸汽，蒸汽内每秒 2 点并遮挡视线。
- **动能伤害**：速度超过 280px/s 撞上敌人按速度平方结算（600px/s ≈ 43 伤害），0.5 秒内同目标不重复。

**机关与电路（M4）**

- **掩体硬度**：岩柱硬度 14，穿透力不足的投射物直接被挡下，够高的穿透力则穿过去。
- **可推重物**：铁箱/木箱按推动距离扣体力，体力见底推不动；电磁铁通电把 200px 内铁箱吸过去。
- **串并联电路**：基地东侧试验场两组闸刀（E 合闸）。串联需全部合上，并联任一即可；两条支路同时通电触发过载，全场跳闸 3 秒。
- **焦耳热与湿地面**：电弧伤害随时间从 3 爬到 12 DPS；站在水里导电半径 120 → 240。
- **物理图鉴**：帮助面板新增 9 条图鉴，每种机制首次触发时弹一句说明。

无头校验：冰面滑行 261px、石地 39px；油火 5 秒内蔓延到 8 格、烧尽成焦土；冰受热变水并产生 2 团蒸汽；辐射 3 秒掉 11 血；串联单闸不通电/双闸通电；电磁铁把铁箱拉近 129px；岩柱挡下穿透 10 的弹、穿透 16 可穿过；600px/s 撞击 43 伤害；推箱 8px 耗 1.1 体力。

> 联机现状：地面与机关由主机权威推进，客机看到的是同一套确定性地形，但闸刀/箱子状态暂未进快照，属于已知限制。

## v1.4.0 更新：硬核层

M1 解决"不重叠、不穿透"，M2 解决"撞上去之后怎样"，全部参数在 `physics` 段可调，不新增依赖。

- **动量滑步**：玩家速度改为有限加速度（2600px/s²）与有限减速度，松键后 arcade 滑 39px / 0.35s 停下，hardcore 滑 76px，急停不再是瞬时清零。
- **质量分级**：`enemies.json` 增加 `mass`（余烬虫 0.6 → 灰烬领主 12），分离修正与爆炸冲量都按质量反比分配，同一发爆炸对小怪的位移约为巨兽的十余倍。
- **护甲硬度 × 穿透力**：敌人新增 `hardness`（焦棘壳 4 → 晶核守望者 14），伤害倍率为 `穿透力 / (穿透力 + 硬度)`，下限 35%。同一发 40 伤害的弹打祭司 40、打黑曜卫士 18。
- **贯穿衰减**：一发弹最多结算 3 个目标，逐个 ×0.62 伤害、×0.86 速度，第 3 个目标约为原伤害 38%。
- **跳弹（反射定律）**：浅角度（入射偏离法线 > 60°）命中硬目标时按入射角=反射角弹开，伤害降为 60%，且不消耗穿透次数；法线用本帧路径上的真实接触点计算。
- **环境致死**：被冲量以 >320px/s 推进熔岩时，额外结算 15% 最大生命的撞击伤害，2 秒内不重复触发。
- **自伤档位**：`selfDamage: off | half | full`，爆炸伤害与推力对玩家按距离衰减生效；默认 off。
- **手感档位**：开始菜单可切 `ARCADE / HARDCORE`（也支持 `?feel=hardcore`、`?self=half`）。hardcore 滑步更长、重击与大招后坐力真的推动角色、辅助瞄准锥从 20° 收窄到 10°。
- **击退合成**：同一帧多次击退先合成再取上限 1300，避免叠加成双倍击飞。

无头校验：动量滑步 39.2px/350ms；护甲 40 → 18.2；贯穿三目标 46/46/38.4；跳弹角度 0 → −0.473rad、伤害 60；轻甲与巨兽位移比 17:1。

## v1.3.0 更新：物理内核

物理走的是自研圆体内核，不是 Planck.js：全场实体都是圆、必须与主机权威 60Hz 逻辑步一致，零依赖零 WASM，单文件版与移动端都不用额外打包。

- **圆体分离**（`src/physics/bodies.ts`）：96px 空间哈希取邻居，按质量反比分配位置修正，单步最大推移 7px；出界回夹，敌人额外不进基地。只改位置不改速度，所以原有击退曲线与手感不变。
- **扫掠命中**（`src/physics/sweep.ts`）：线段与圆求首触时间，命中按 `t` 排序结算，1400px/s 的弹在半径 8 的目标上也不漏判；穿透、回旋、连锁语义保持。
- **径向冲量**：爆炸按 `pow(1-d/r, 1.55)` 衰减施力，除以质量、上限 780，走既有击退通道自然衰减。
- **物理系统接入**：`tick` 中 `movement → physics → projectile`，在权威逻辑步内完成，客机沿用同一套预测与快照。
- **配置开关**：`config.json` 的 `physics` 段可整体关闭（`enabled:false` 回到 v1.2.4 行为），质量、推力、最大单步修正都在这里调。

无头校验（24 个敌人叠在同一点跑 240 步）：最大重叠 0px、重叠对数 0，玩家在人群里被推开 50px 而不是被压住；扫掠测试 40px/80px 一帧位移均命中，偏移 6px 正确判为未命中。桌面 xvfb 实测敌人环形散开、彼此留缝、穿越人群不卡死。

## v1.2.0 更新

- **池化粒子层**：`src/render/effects.ts`，420 粒子上限对象池，程序化 `glow / ring / streak` 纹理，加色混合；帧率无关阻尼与按生命周期缩放。
- **战斗特效**：施法生成枪口闪光与方向火星；命中生成火花与高伤冲击环；击杀按敌人类型配色爆炸；Boss 转阶段与玩家死亡使用大范围冲击波。
- **拖尾**：高速移动玩家、敌人余烬、所有飞行投射物按固定采样生成局部拖尾，特效有独立粒子预算。
- **后坐力与准星**：按施法方向给相机反向偏移（普通/重击/光束/全自动分档），每次施法触发准星扩散，配合随机震屏与 hitstop。

## v1.1.0 更新

- **内容扩量**：技能 24 → **38**；敌人 7 → **16**（含晶核守望者 Boss），每种敌人有独立几何剪影。
- **世界扩量**：地图扩到 **13500×10500**，群系 5 个：灰烬荒原、焦木林、蓝晶回廊、熔岩裂谷、大火山口，含 8 个可导航地标。
- **开始菜单**：继续/新档/联机/操作说明，同时作为 Esc 暂停菜单；`net` / `autostart=1` 参数跳过菜单。
- **桌面与移动**：桌面壳改用 **Tauri 2**（系统 WebView，安装包 5MB 量级），Capacitor Android 工程产出 debug APK。
- **发布说明**：`docs/RELEASE-v1.1.0.md`、`docs/RELEASE-v1.2.0.md`、`docs/RELEASE-v1.3.0.md`。

## 正式服务器与联机

- `server/` 提供静态托管、`/health`、`/api/network`、`/api/config`、`/api/rooms`、`/api/servers`、`/api/stats` 与 `/ws` 房间协议 v2；房间码 2–8 位、容量 1+3、64KB 限包、240 msg/s 限流、20s 心跳、房主断线 10s 宽限、客机 45s 重连令牌、空房 15min 回收。含 Dockerfile / compose / systemd / Nginx TLS 文档。
- **多连接方式**：开始菜单与 HUD「⇄」联机大厅均支持「本机 BroadcastChannel / 局域网服务器 / 直连 WS」；可探测延迟、浏览公开房间、复用最近服务器、复制邀请链接；URL 参数 `net=host|join|client|server` 向后兼容。
- **双摇杆触控**：左半屏移动摇杆、右半屏浮动瞄准摇杆（按下出现、拖动定方向、松手停火）、自动开火开关、闪避/大招、HP/体力双状态条、槽位按钮、震动反馈、竖屏提示；自动开火时 20° 锥形辅助瞄准最近敌人。
- **全屏适配**：视口按屏幕比例扩展逻辑画布，无 letterbox 黑边；HUD 独立缩放（0.95–1.18），触屏隐藏重复的 HUD 状态面板。

## 运行

```bash
cd powerful-fire
pnpm install
pnpm dev            # http://localhost:5173
pnpm build          # tsc --noEmit + vite build
pnpm preview        # 预览生产构建
pnpm server         # 正式服务器：静态托管 dist + 房间 API + WS（默认 8787）
pnpm test:server    # node --test 服务端测试（sim / 协议 v3 / 房间 / 硬核物理 / 教育版）
pnpm desktop        # Tauri 开发窗口（自动起 vite）
pnpm desktop:build  # 桌面安装包 → src-tauri/target/release/bundle/
pnpm android:sync   # 同步 dist 到 Capacitor Android
pnpm android:apk    # Gradle assembleDebug → android/app/build/outputs/apk/debug/
```

联机：房主打开 `?net=host&room=ABCD&addr=http://<主机IP>:8787`，队友打开 `?net=join&room=ABCD&addr=http://<主机IP>:8787`；不填 `addr` 则走同浏览器 BroadcastChannel。也可点 HUD 右侧「⇄」，在「本机 / 直连 / 服务器」三个 Tab 中创建或加入房间。

触屏：浏览器打开 `?touch=1` 可强制启用虚拟摇杆（移动端 coarse pointer 会自动启用）。

### 打包环境

- 桌面：`pnpm build && pnpm desktop:build`，产物在 `src-tauri/target/release/bundle/`（Linux：`deb/Powerful Fire_1.2.4_amd64.deb`、`appimage/*.AppImage`；Windows 需在 Windows 上构建出 `.msi`，macOS 需在 macOS 上构建出 `.dmg`）。跨平台构建与签名要求见 `docs/DESKTOP-TAURI.md`。
- Android：需要 **JDK 21**、Android SDK Platform 36、Build-Tools 36.0.0，设置 `ANDROID_HOME` 并在 `android/local.properties` 写 `sdk.dir`；`pnpm build && pnpm android:sync && pnpm android:apk`。
- 服务端：`pnpm server`；容器部署见 `docs/SERVER.md`。

## CI / CD

流水线在 `.github/workflows/`，用 GitHub 托管 runner，不需要自备机器。

**CI（`ci.yml`，push 与 PR 触发）**

- `web`：`pnpm install --frozen-lockfile` → 类型检查 → 生产构建 → 服务端房间测试 → 单文件版构建，产物上传为 `web-dist` 与 `single-html`。
- `tauri-check`：装 webkit2gtk 依赖后跑 `cargo check --locked`，保证桌面壳配置与 Cargo.lock 不会在合并前悄悄坏掉。

**Release（`release.yml`，打 `v*` tag 或手动触发）**

| 任务 | 产物 |
| --- | --- |
| 桌面 linux-x64 | `PowerfulFire-<ver>-linux-x64.deb`、`.AppImage` |
| 桌面 windows-x64 | `PowerfulFire-<ver>-windows-x64.msi`、`-setup.exe` |
| 桌面 macos-universal | `PowerfulFire-<ver>-macos-universal.dmg`（arm64 + x64 通用） |
| Android APK | `PowerfulFire-<ver>-android-debug.apk`（JDK 21 + SDK 36） |
| 单文件 HTML | `PowerfulFire-<ver>.html` |

打 tag 时 `publish` 任务会把五份产物汇总成一个 GitHub Release（自动生成更新说明）；手动触发只跑构建、不发布，用来验证流水线。

发布正式版：

```bash
git tag v1.2.4 && git push origin v1.2.4
```

当前产物均为未签名版本：Windows 会弹 SmartScreen，macOS 首次打开需在隐私设置里放行。要签名就在 `release.yml` 里补签名证书相关的 secrets（Windows 用 `TAURI_SIGNING_PRIVATE_KEY`，macOS 用 Apple Developer ID + 公证）。

## 操作

| 操作 | 键鼠 | 触屏 |
| --- | --- | --- |
| 移动 | WASD / 方向键 | 左下虚拟摇杆 |
| 瞄准 | 鼠标（60ms 延迟 + lerp 0.35 平滑） | 右半屏第二摇杆（按下出现，拖动定准星） |
| 放技能 | 按住左键（按冷却节奏连发） | 按住右摇杆即持续开火 |
| 闪避 | 右键（210px / 0.22s，0.3s 无敌，耗 25 体力） | 闪避按钮 |
| 冲刺 | 按住 Shift（+45% 移速，14 体力/秒） | —（键盘专属） |
| 换槽 | 滚轮 / 数字 1-3 | 底部三个槽位按钮 |
| 大招 | R（能量满时，耗 18 体力） | 大招按钮（显示充能百分比） |
| 商店 | Tab / 走到摊位按 F 或 E | 商店按钮 / 点击「打开技能商店」 |
| 升级台 | 走到铁砧按 F 或 E（Esc 关闭） | 点击「打开升级台」 |
| 游戏设置 | HUD「SET」/ 开始菜单「游戏设置」（Esc 关闭） | 右侧「SET」按钮 |
| 战略地图 | Z（点击地标传送，耗 8 成体力，冷却 12s） | 「MAP Z」按钮 |

## 本次新增

### 数据层（全部数值表驱动）

| 文件 | 内容 |
| --- | --- |
| `src/data/skills.json` | **38 个技能**：法棍 9 / 热武器 9 / 火球 9 / 法术 8 / 大招 5，字段含冷却、前摇、伤害、行为与全部可选机制参数 |
| `src/data/enemies.json` | **16 种敌人**：7 种基础怪 + 9 种新增怪（冲锋/远程/召唤/自爆/重甲）+ 双 Boss；含 role、preferredRange、summonType、dashSpeed、explodeRadius 等 AI 字段 |
| `src/data/config.json` | 新增 `player.dodge`、`ultimateChargePerDamage/Kill`、`spawner`、`economy`、`combat`（点燃/易燃/熔蚀/过热/超载）、`startLoadout` |

### 战斗（M2）

- `src/sim/runtime.ts` 定义 `Projectile / Area / XpOrb / DamageNumber / CastContext / Behavior`。
- `src/sim/systems/`：
  - `damage.ts` 收口所有伤害：熔蚀增伤、护盾吸收、超载 ×2、击退、点火/易燃/熔蚀施加、伤害数字、击杀掉落；
  - `projectiles.ts` 处理直飞、追踪、回旋、分裂、连锁与爆炸；
  - `areas.ts` 处理延迟判定（陨石/地刺）与持续伤害（火池/火墙/火雨），火墙带侧向击退；
  - `status.ts` 负责点燃 DoT、易燃/熔蚀衰减、玩家计时器与伤害数字生命周期；
  - `enemies.ts` 为 idle → chase → windup → recover 状态机 + 受击硬直 + 分离；
  - `spawner.ts` 环形刷怪、波次成长、远距离回收；
  - `pickups.ts` 光球吸附/拾取与升级循环。
- 对象池：`src/core/pool.ts`（投射物 400 / 区域 / 光球 / 伤害数字 40 上限）。

### 技能（24 个行为全部可释放）

`src/skills/registry.ts` 把 24 个 `behavior` 绑定到实现，`SKILL_DEF.fire(ctx)` 只读 `SkillData`：

- 法棍系：90° 扇形三段连击、回旋镖（去程/回程穿透）、黄油标记（易燃层数）。
- 热武器：火焰喷射（持续锥形 + 过热）、灼烧弹（抛射火池）、火箭（爆炸 + 击退）、钉枪（穿透）、过热机枪（转速越快冷却越短）。
- 火球：火球、连锁（命中后跳向下一个目标并衰减）、分裂（0.4s 后三向分裂）、鬼火（追踪）。
- 法术：火墙、陨石、新星、烈焰冲刺（瞬移 + 路径火池）、火焰护盾、地刺、凤凰之羽（被动复活）。
- 大招：焚天（跟随玩家的全屏火雨）、法棍审判（12 根依次砸落）、熔核超载（8s 零冷却 + 双倍伤害 + 结束虚弱）、凤凰涅槃（满血 + 全屏爆发 + 净化火）。

### M3 初步

- `src/sim/systems/casting.ts`：滚轮/数字切槽（120ms ease-out 过渡）、前摇计时、冷却校验、大招充能释放、过热锁定（100% 锁、降到 45% 解锁）、超载期零冷却。
- `src/ui/shop.ts`：38 张技能卡、系别筛选、价格排序、已购态、购买扣单一 XP、装备到槽 1/2/3 或大招位、提示条；打开即暂停逻辑。
- HUD：血条 + 护盾条、三槽冷却扇形遮罩、大招充能百分比与就绪高亮、状态芯片（过热/虚弱/护盾/XP）、WAVE / KILL 计数。

### 触屏

`src/ui/touch.ts`：左下摇杆（归一化八向）、右半屏拖动瞄准并持续开火、闪避/大招/商店按钮、槽位切换按钮；触屏模式下 HUD 自动上移避让。


### M4：安全基地

- `src/sim/base.ts`：基地为地图左上 `(0,0)-(500,500)` 安全区；`isInBase` / `clampOutsideBase`（按最近边把敌人推出，杜绝贴墙抖动）/ `facilityAt`（商店与升级台触发半径 78）。
- **仇恨清零**：`enemySystem` 检测玩家在基地内时，所有敌人立即 `state='idle'`、清空 `timer` 与速度；`spawner` 在基地内完全暂停刷怪，并拒绝在基地 90 单位外沿内生成；`damagePlayer` 再加一道「玩家在基地内直接返回」的绝对兜底。
- **基地恢复**：`playerSystem` 内 `base.healPerSecond = 5` 缓慢回血；体力在基地内按 `30/s` 回复（野外 `16/s`）。
- **设施**：技能商店复用 Tab 商店 UI；升级台为独立面板（`ui/camp.ts`），三类升级（体质强化 +12 MaxHP / 疾行训练 +4% 移速 / 烈焰淬炼 +6% 技能伤害）共享击杀 XP，费用按 1.35~1.45 成长，等级上限 8/6/6，写回 `world.progress.upgrades`。
- **场景绘制**：`render/base-view.ts` 纯 Graphics：石地网格 + 暖色边界 + 四角护符、红白条纹商店摊、铁砧与旋转符文、篝火（火焰摆动 / 辉光呼吸）、出口光门；新增 `layers.base`，渲染顺序 ground → base → groundFx → orbs → actors → projectiles → vfx。
- 小地图左上角新增 10%×10% 基地区块；HUD 增加「基地 · 安全」标识与设施交互提示。

### M4：体力系统

- `config.stamina`：上限 100、野外回复 16/s、基地 30/s、动作结束延迟 0.5s、闪避 25、冲刺 14/s、冲刺倍率 1.45、见底阈值 25；高阶技能按 `skills.json` 的 `stamina` 字段或 tier 兜底（power 12 / ultimate 18）。
- 技能在 `tryCast` / `tryUltimate` 起始扣体力并重置回复延迟；不足时提示「体力不足，XX释放失败」且**不进入冷却**。闪避不足只提示、不位移。
- HUD 左下 HP 条下方新增 5px 细体力条（黄色，低于 25% 转红并发光）+ 数值；`ui:notice` 事件经 `sendNotice` 1.4s 节流后显示顶部 toast。
- 死亡复活回基地并把体力补满；升级台购买的伤害加成写 `player.damageMult`，在 `applyDamage` 中与熔蚀 / 超载乘区相乘。


### M5：音频与 UI 动效

- `src/audio/synth.ts`：纯 WebAudio 合成，无采样资源；振荡器 + 滤波包络 + 低噪缓冲。
- `src/audio/audiobus.ts`：master / sfx / ui / music 四轨独立增益，`DynamicsCompressor`（threshold -8dB、ratio 12）兜底防破音；32 音上限，超出按权重淘汰最轻音；每个音效 ±5% 随机音高；音乐强度随 900 单位内敌人数平滑上升，基地内回落。
- `src/audio/sfx-map.ts`：17 类事件的双分层音色表（机械层 + 法术层），覆盖火球 / 法棍 / 喷火 / 火箭 / 法术 / 陨石 / 大招 / 命中 / 击杀 / 闪避 / 受伤 / 升级 / UI 点击 / 购买 / 升级台 / Boss 咆哮与倒地。
- `src/audio/audio-hooks.ts`：订阅 `skill:cast`、`player:dodge`、`player:hurt`、`enemy:kill`、`shop:purchase`、`base:upgrade` 等逻辑事件，位置只用于声像。
- UI：HUD 右上角新增音频按钮与四轨滑块 + 静音（打开面板不暂停）；等级横幅（ease-out-back 弹入）、受伤红色暗角（380ms 缓出）、提示 toast、面板开合均使用 `--ease-out-*` 令牌，全项目无 `linear` 缓动（仅 `linear-gradient` 背景纹理）。

### M6：存档与迁移

- `src/save/schema.ts`：`SaveData v3` 字段（seed / player level·xp·hp·maxHp·pos·deaths / unlockedSkills / loadout / world exploredChunks·defeatedBosses·bonfires / stats kills·playtime·deaths / progress 升级 / settings 四轨音量与静音）；`migrateSave` 把 v1 / v2 旧档逐字段补默认值升级到 v3，绝不直接丢弃。
- `src/save/idb.ts`：原生 IndexedDB（库 `powerful-fire`、store `saves`、key `slot0`），失败回退 localStorage；`pagehide` / 页面隐藏时同步写 localStorage 兜底。
- `src/save/manager.ts`：读档时比较 IndexedDB 与 localStorage 的 `savedAt` 取较新者；`apply` 回写等级/XP/HP/位置/解锁/装配/大招/升级/统计/世界进度（位置 clamp，失效技能 ID 自动剔除）；速度与伤害按升级等级重算，MaxHP 直接采用存档值避免重复叠加。
- 自动保存：60 秒游戏时间 + 关键节点（购买技能、升级台、升级）+ 卸载兜底；HUD 右上角 `SAVED` 指示 900ms；设置变更立即入档；`bootstrap` 用存档 seed 创建世界，镜头从存档位置开始。

### M7：局域网联机（2–4 人）

- `src/net/transport.ts`：`Transport` 抽象（`lan-host` / `lan-client` / `server` / `local`）。同浏览器用 `BroadcastChannel`；局域网用 `WebSocketTransport` 连 `server/index.mjs` 中继，房间码隔离，主机浏览器仍是唯一权威模拟端。
- `src/net/protocol.ts` / `snapshot.ts`：输入包（move / aim / fire / dodge / ult / sprint / slot，30Hz）+ 快照包（玩家、敌人、投射物、区域、光球，20Hz，只带渲染/HUD 字段）。
- `src/net/host.ts`：主机给每个队友创建远端 Player 实体（基地偏移出生），把网络输入写进 `world.remoteInputs`，20Hz 广播快照；200ms 无输入自动松开移动/开火，30s 无输入回收槽位。
- `src/net/client.ts`：客机不跑模拟，只发输入；本地玩家按输入做位置预测，收到快照后以 4×dt 收敛，误差 >140 单位才硬同步；HP / 体力 / 等级 / 槽位 / 冷却 / 大招充能全部以主机快照为准，伤害结算只在主机发生。
- `src/render/net-view.ts`：客机轻量渲染快照实体（玩家色环 + 朝向、敌人血条、投射物、区域、光球），100ms 双点插值；主机用同一视图只画队友（`playersOnly`），本地玩家仍走原 `WorldRenderer`。
- 多玩家模拟重构：`world.playerIds` + `remoteInputs`，`playerSystem` / `castingSystem` / `statusSystem` 按玩家循环；敌人选最近的非基地玩家索敌，`damagePlayer(..., targetId)` 定点结算；刷怪 / XP 光球改为服务全体玩家。
- 联机时商店 / 升级台不暂停世界；客机禁用本地存档写入。

![LAN 2P](docs/m7-lan-preview.png)

### M8：Boss / 性能 / 平衡收尾

- Boss「灰烬领主」（`enemies.json` → `ashlord`）：HP 900 / 半径 40 / 震地 36 伤害 / 90% 击退抗性 / XP 220；血量 66% 与 33% 两阶段各召唤 4–5 只焦炭行者，攻击变为 190 半径范围震地；HUD 顶部 Boss 血条随阶段更新，击败写入 `progress.defeatedBosses`（存档保留）并触发 `boss:defeated` 音效与提示。
- 自动登场：波次每 6 波、玩家 ≥ LV3、场上无 Boss 且未击败过时，在玩家 360 距离外生成；`__PF__.debug.spawnBoss(x,y)` 可定点开战。
- 4 个大招全部可用：`ult_firesky`（跟随火雨）、`ult_baguette`（12 根法棍审判）、`ult_overload`（8s 零冷却）、`ult_rebirth`（满血复活）；均按 tier=ultimate 扣 18 体力、走能量条。
- 性能：对象池（投射物 400 / XP 光球 / 伤害数字 40 / 区域 96）；`GameLoop.currentStats` 新增 `tickMs` / `renderMs` 平滑值；`__PF__.debug.stress(120,400)` 一键压测。
- 平衡：Boss 伤害与召唤节奏按 1–2 人设计；玩家死亡保留 20% XP 惩罚 + 基地满血复活；基地内绝对安全、敌人丢失仇恨。

![Boss](docs/m8-boss-preview.png)

### 渲染

`src/render/enemy-view.ts`、`projectile-view.ts`、`area-view.ts`、`orb-view.ts`、`combat-views.ts`：
敌人角状几何体 + 受击白闪 + 头顶血条；投射物按种类预绘并复用一个 Graphics 池；区域按归一化图形缩放；XP 菱形光球；伤害数字走 DOM `#fx`（与 HUD 同一逻辑坐标系，避免 Canvas 文本开销）。

## 关键实现约束

- 逻辑层零 Pixi / 零 DOM：`sim/` 与 `skills/` 只依赖 `core/`、`data/`、`types`。
- 固定步长 60Hz；`Transform.prev*` 每步写入供 `alpha` 插值。
- 无 `setTimeout` 驱动玩法：技能多段（三段连击、12 根法棍）全部用 `world.timers.after`。
- 单文件 ≤ 300 行；色值集中在 `data/palette.ts`。
- 无 GPU 时自动进入 `perf-lite`（关闭面板背景模糊），有 GPU 时保留完整亚克力。

## 验证记录（本机实测，Chrome + Canvas 2D 软渲染）

| 项 | 结果 |
| --- | --- |
| 战斗闭环 | 生成 18 个敌人后按住左键：1.6s 内 14 杀、XP 掉落被吸附、升级到 LV2（HP 100→108，阈值 100→145） |
| 敌人 AI | 追击 → 0.45s 前摇 → 接触伤害；玩家 HP 100→88 掉血，受击数字弹出 |
| 闪避 | 右键后位移 207px（配置 210），期间无敌 |
| 死亡/复活 | HP 归零：死亡数 +1、XP 扣 20%（48→38）、回出生点满血、1.5s 无敌 |
| 凤凰之羽 | 装备后复活：HP 回到 40%（40/100）、羽毛进 59s 冷却、死亡数不变 |
| 大招 | 焚天生成跟随火雨；法棍审判 12 根柱子；超载进入 8s zero-cd（火球冷却 0.017s）；涅槃 12→100 满血 |
| 商店 | Tab 打开暂停；购买 100XP 技能后 XP 1900、解锁集合 +1；装配槽 2 后 HUD 与 `player.slots` 同步 |
| 滚轮换槽 | 滚轮一格 `activeSlot 0→1`，槽位高亮与技能名同步 |
| 冷却 | 火球释放后遮罩扇形覆盖，剩余时间显示 0.3s → 消失 |
| 触屏 | `?touch=1`：摇杆推动 1.4s 位移 336px；右侧拖动生成火球并进入冷却；槽位按钮切换生效；大招按钮显示 `大招 62%` |
| 基地回血 | HP 40 → 53（2.5s，实测 5.2/s）；体力 20 → 96（基地 30/s） |
| 仇恨清零 | 玩家在基地时，基地外与基地内生成的敌人全部 `idle`；基地内生成的敌人被推到 `x=517`（基地右沿 + 半径） |
| 基地安全 | 出基地被 2 只敌人围攻：HP 100→76；传送回基地后 1s 内 HP 76→81 且敌人 `state=idle`、速度 0 |
| 冲刺 | Shift+W 按住 1.2s：位移 302px（348 速度，撞世界边界），体力 100→83（14/s），松手 1s 回到 98 |
| 闪避体力 | 体力 100 → 右键 0.35s：位移 207px、体力 75；体力 0 时右键：toast「体力不足，无法闪避」、无位移 |
| 技能体力 | 陨石（10 体力）：40→32；体力 5 时释放：toast「体力不足，陨石术释放失败」且冷却不变 |
| 升级台 | XP 500 → 购买体质强化：MaxHP 124→136、XP -120；疾行 240→249.6、烈焰伤害 ×1.06；XP 不足时按钮禁用并提示「XP 不足」 |
| 暂停 | 升级台打开时 `world.elapsed` 冻结（89.5 保持不动），Esc / F 关闭恢复 |
| 交互 | 摊位旁 F 打开 Tab 商店、铁砧旁 F 打开升级台；提示条按位置切换文案 |
| 帧率 | 63 个敌人 + 基地场景：60fps（16.6ms/帧，逻辑步 1，CANVAS 2D） |
| 音频总线 | 首次点击后 AudioContext `running`（44.1kHz）；连播 80 次大招音，活动音源稳定在 32（上限）；Music 滑块 55%→30% 即时生效 |
| 等级/受伤表现 | `player:levelup` 触发「LEVEL n」横幅；出基地受击 HP 100→88 且暗角闪烁，class 自动回落 |
| 音频覆盖 | 火球/法棍/喷火/火箭/法术/陨石/大招/闪避/受伤/击杀/升级/购买/升级台均有独立双分层音色 |
| 存档恢复 | 买技能/升级/击杀/传送到 (820,760) 后刷新：LV4、XP 60/305、HP 92/136、位置、槽位（陨石+火球）、大招焚天、三项升级、KILL 21 全部恢复 |
| 存档迁移 | 写入 v1 档（seed 99 / LV2 / XP10 / KILL3）后刷新：自动升到 v3，等级/XP/击杀/位置保留，升级与设置补默认值，未丢档 |
| 设置持久化 | Music 70% → 刷新后滑块与 `audio.settings` 均为 70%，四轨音量与静音随存档保存 |
| 自动保存 | `save.update(61s)` 触发写盘，playtime 124→125、`savedAt` 更新；购买升级后立即落盘并显示 SAVED |
| LAN 双端 | 房主 + 客机（BroadcastChannel）：主机 `playerIds=2`，客机预测位置与主机远端实体同坐标；客机 HUD 等级/HP/槽位来自快照 |
| LAN 输入→快照 | WebSocket 中继 + 无头客机：远端玩家 240.5→712.5（2.6s，30Hz 输入），2.9s 收到 59 帧快照（≈20Hz） |
| LAN 伤害/技能 | 客机出基地后被焦炭行者攻击 HP 100→88；客机火球命中敌人，快照敌人 HP 46→0.2、投射物峰值 3；伤害只在主机结算 |
| Boss 阶段 | 灰烬领主 900 HP：降至 560 触发一阶段（召唤 4，场上 5）、降至 250 触发二阶段（再召唤 5，场上 12）；血条 62.2%→27.8% |
| Boss 击败 | 伤害管线击杀后 `enemies` 移除、`progress.defeatedBosses=['ashlord']`、Boss 血条隐藏、`boss:defeated` 事件触发 |
| 四大招 | 依次释放 `ult_firesky / ult_baguette / ult_overload / ult_rebirth`：区域数 1 / 6 / 6 / 5，均无控制台报错 |
| 性能上限 | 120 敌 + 400 投射物：tick 2.75ms、render 3.70ms、内存 30MB；120 敌 + 25 投射物：tick 0.42ms、render 2.42ms、60fps |
| 首包 | `dist` JS+CSS 合计 659KB（gzip 208KB），远低于 8MB |
| 兼容 | WebGPU 初始化失败仅告警并降级 Canvas 2D；`pnpm build`（tsc strict + vite）通过 |

调试句柄：`window.__PF__`（world / camera / loop / backend / renderer / layers / shop / camp / audio / save / net）与 `__PF__.debug`（spawnEnemy / spawnBoss / stress / addXp / giveUltimate / teleport / upgrade / setStamina）。

## 已知边界（下一里程碑）

- 技能协同的「易燃×火球系引燃爆炸」「同系 3 个专精」尚未接入（状态与标签字段已就绪）。
- 只有 1 种敌人（焦炭行者）；地图仍为单群系，区块加载与 5 群系顺延。
- 小地图只有玩家点与基地区块，没有敌人/群系信息。
- 联机仅房间码 + 中继地址手动加入，未做 mDNS 自动发现；断线 30s 内保留输入槽，重连需重新加入房间。
- 平衡数值为初版，等待手感调优。

## 目录

```
src/
  core/    loop ecs rng timer eventbus math pool
  data/    config(.json/.ts) skills(.json/.ts) enemies(.json/.ts) palette
  input/   keyboard mouse aim-resolver
  app/     hud-bridge debug pf-global.d.ts mounts audio-setup save-setup
  audio/   audiobus synth sfx-map audio-hooks heat
  save/    schema idb manager
  net/     protocol transport host client snapshot
  sim/     components runtime world spawn tick base upgrades
           systems/ aim input movement player casting enemies damage projectiles areas status spawner pickups notice
  skills/  registry helpers behaviors/(baguette heatgun projectile sorcery ultimate)
  render/  pixi-app viewport camera layers ground base-view player-view enemy-view projectile-view area-view orb-view combat-views crosshair aim-preview renderer
  ui/      hud shop camp touch audio-panel net-panel floating-text styles/acrylic.css
server/    index.mjs  # WebSocket 房间中继（主机权威）
```
