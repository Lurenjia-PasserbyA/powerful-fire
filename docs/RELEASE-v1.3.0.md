# Powerful Fire v1.3.0 — 物理内核

发布日期：2026-12-12

v1.3.0 把物理支线并回主线：战斗第一次有真实碰撞，怪物不再重叠，高速弹不再穿透，爆炸会把敌人掀飞。按功能更新发版，大版本留到全部里程碑收口。

## 新增物理内核

- **圆体分离**（`src/physics/bodies.ts`）：96px 空间哈希取邻居，按质量反比分配位置修正，单步最大推移 7px，出界回夹，敌人另夹在基地外。只改位置不改速度，击退曲线不变。
- **扫掠命中**（`src/physics/sweep.ts`）：线段与圆求首触时间，命中按 t 排序结算，穿透、回旋、连锁语义保持。
- **径向冲量**：爆炸按 `pow(1-d/r, 1.55)` 衰减施力，除以质量、上限 780，走既有击退通道。
- **物理系统接入**：`tick` 中 `movementSystem → physicsSystem → projectileSystem`，主机权威 60Hz 步内完成，客机走同一套预测与快照。
- **配置开关**：`config.json` 的 `physics` 段可整体关闭，回到 v1.2.4 手感。

## 验证

- `npx tsc --noEmit`、`pnpm build`、`node --test server/test/*.test.mjs`（6/6）通过。
- 无头：24 敌同点 240 步后 maxOverlap=0、重叠对数 0；玩家被人群推开约 50px。
- 扫掠：40px/80px 单帧位移均命中，偏移 6px 判未命中。
- 桌面 xvfb 实测：敌人环形散开、彼此留缝；玩家穿越人群未卡死；爆炸冲量可见。
- 单文件版 `PowerfulFire.html`（去 `-iframe`/`-single` 后缀）。

## 应用包

| 平台 | 文件 |
| --- | --- |
| Windows x64 | `PowerfulFire-1.3.0-windows-x64-setup.exe` / `.msi` |
| Linux x64 | `PowerfulFire-1.3.0-linux-x64.deb` / `.AppImage` |
| macOS universal | `PowerfulFire-1.3.0-macos-universal.dmg` |
| Android | `PowerfulFire-1.3.0-android-debug.apk` |
| 单文件浏览器版 | `PowerfulFire-1.3.0.html` |
