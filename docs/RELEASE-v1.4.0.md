# Powerful Fire v1.4.0 — 物理硬核层（M2）

发布日期：2026-12-12

M1 解决"不重叠、不穿透"，M2 解决"撞上去之后怎样"。全部规则在 `config.json` 的 `physics` 段可调，没有新增依赖。

## 新增

- **动量滑步**：玩家速度改为有限加速度 2600px/s² + 有限减速度；arcade 松键滑 39px / 350ms 停下，hardcore 滑 76px。旧的"无输入立即清零"已删除。
- **质量分级**：`enemies.json` 新增 `mass`，余烬虫 0.6、焦炭行者 1.0、熔岩巨口 3.0、火山口巨兽 7.0、灰烬领主 12。分离与冲量都按质量反比分配。
- **护甲硬度 × 穿透力**：新增 `hardness`，伤害倍率 `pen / (pen + hardness)`，下限 35%。同一发 40 伤害的弹：祭司 40、黑曜卫士 18.2。
- **贯穿衰减**：单发最多 3 个目标，逐个 ×0.62 伤害、×0.86 速度；三目标实测 46 / 46 / 38.4。
- **跳弹**：入射偏离法线 > 60° 时按反射定律弹开，伤害 ×0.6，不消耗穿透次数；法线用接触点计算（整帧位移会算错入射角）。
- **环境致死**：被冲量以 >320px/s 推进熔岩，额外 15% 最大生命伤害，2s 冷却。
- **自伤档位**：`selfDamage: off | half | full`，爆炸伤害与推力对玩家按距离衰减；默认 off。
- **手感档位**：菜单可切 ARCADE / HARDCORE，也支持 `?feel=hardcore&self=half`。hardcore 滑步更长、重击与大招后坐力推动角色、辅助瞄准锥 20° → 10°。
- **击退合成**：同帧多次击退先合成再取上限 1300，避免双倍击飞。

## 验证

- `npx tsc --noEmit`、`pnpm build`、`node --test server/test/*.test.mjs`（6/6）通过。
- 无头：动量 39.2px/350ms；护甲 40 → 18.2；贯穿 46/46/38.4；跳弹 0 → −0.473rad、伤害 60；轻甲/巨兽位移 17:1；`physics.enabled=false` 时不分离。
- Chromium 无头实机：`?autostart=1&feel=hardcore` 进入基地，60 FPS、CANVAS 2D 后端、无控制台异常。

## 未纳入本期

FR-16 结构坍塌、FR-17 物理机关、FR-18 布娃娃按 PRD 留到环境层/Backlog；掩体硬度尚未有实体载体，本期以敌人护甲承接硬度和跳弹。

## 应用包

| 平台 | 文件 |
| --- | --- |
| Windows x64 | `PowerfulFire-1.4.0-windows-x64-setup.exe` / `.msi` |
| Linux x64 | `PowerfulFire-1.4.0-linux-x64.deb` / `.AppImage` |
| macOS universal | `PowerfulFire-1.4.0-macos-universal.dmg` |
| Android | `PowerfulFire-1.4.0-android-debug.apk` |
| 单文件浏览器版 | `PowerfulFire-1.4.0.html` |
