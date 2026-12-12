# Powerful Fire v2.0.0 — 物理内核

发布日期：2026-12-12

v2.0.0 是引擎层的大版本：战斗里第一次有真正的碰撞。所有实体（玩家、敌人、投射物）第一次进入同一套物理规则，怪物不再叠成一坨，高速弹不再穿透，爆炸会掀飞周围目标。这是一次行为层面的破坏性变更，所以按大版本发布，而非补丁。

## 破坏性变更

- 敌人在拥挤时会互相挤开，走位与包围手感和 v1.x 不同；刷怪点附近的怪物会主动“散开”而不堆叠。
- 高速投射物命中判定从逐帧点检测改为扫掠，原先会穿过去的情形现在能打中，等效输出提升。
- 爆炸附带径向位移，被炸中的敌人会离爆点更远，连段与聚怪策略需要重新适应。
- 单文件产物改名为 `PowerfulFire.html`，不再带 `-iframe` / `-single` 后缀。

## 新增

- `src/physics/bodies.ts`：96px 空间哈希邻域分离，位置修正按质量反比分配，单步最大推移 7px，出界回夹，敌人额外禁止进入基地安全区。
- `src/physics/sweep.ts`：线段与圆的首触时间求解，起点在圆内返回 0，修掉高速弹整帧穿透。
- `src/sim/systems/physics.ts`：物理系统接入 `tick`，位于移动之后、投射物之前，与主机权威 60Hz 逻辑步完全对齐。
- `projectiles.ts`：命中改为对每个敌人扫掠、按首次接触时间排序结算，保留穿透、回旋、连锁语义；爆炸追加径向冲量。
- 配置新增 `physics` 段：`enabled`、`separationIterations`、`maxPushPerStep`、`playerMass`、`enemyMassBase`、`explosionImpulse`、`impulseFalloff`、`impulseMax`。`enabled:false` 即回到 v1.x 行为。

## 验证

- `npx tsc --noEmit` 通过，`pnpm build` 通过，服务端测试 6/6 通过。
- 无头物理校验：24 个敌人刷在同一点，240 步后最大重叠 0px、重叠对数 0。
- 扫掠校验：单帧 40px 与 80px 位移均正确命中；偏移 6px 正确判为未命中。
- 桌面实机（xvfb，1440×900）：8 只敌人呈环形散开、彼此有可见缝隙；玩家被人群推挤约 50px 后穿过，无卡死；持续战斗 2 分钟无异常，实体 23、wave 6 时帧预算正常。

## 应用包

| 平台 | 文件 |
| --- | --- |
| Windows x64 | `PowerfulFire-2.0.0-windows-x64-setup.exe` / `.msi` |
| Linux x64 | `PowerfulFire-2.0.0-linux-x64.AppImage` / `.deb` |
| macOS universal | `PowerfulFire-2.0.0-macos-universal.dmg` |
| Android | `PowerfulFire-2.0.0-android-debug.apk` |
| 单文件浏览器版 | `PowerfulFire-2.0.0.html` |
