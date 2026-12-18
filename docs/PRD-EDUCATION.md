# PRD — Education Edition（物理教育支线）

版本：v1.0 ｜ 日期：2026-12-18 ｜ 分支：`education`（自 `server` 切出，含物理硬核层 M5）

## 1. 定位

不做题库、不做问答、不做弹窗考试。**初中物理（人教版八上 / 八下 / 九上）直接长在玩法里**：
游戏里的每个物理机制就是一份可亲手做出来的实验，做了就解锁知识卡与 XP。

- 入口：URL `?edu=1`（或 `?edu=on`）开启教育模式；HUD 右侧出现 `EDU G` 按钮，按 `G` 打开知识卡面板。
- 零侵入：不改任何数值与战斗平衡；教育模式只增加「实时读数 + 实验任务 + 知识卡」。
- 离线可玩：知识卡与任务全是纯数据/纯检查函数，挂在 `src/shared/education/`，单机、局域网、权威服务端共用。

## 2. 核心循环（做中学）

1. 玩家在基地东侧**试验场**（`createProps()` 摆放的机关区）自由玩。
2. 触发某个物理机制时，模拟层写 `world.physicsSeen.add(key)`（已有设施），教育面板每 0.5s 跑 `evaluateEducation()` 检查任务。
3. 任务完成 → 发 XP + HUD 提示「实验完成：xxx，按 G 查看知识卡」→ 知识卡从未发现变为已解锁。
4. 知识卡内容 = 学段 · 公式 · 游戏里发生的现象 · 复现步骤，没有任何选择题。

## 3. 知识卡清单（19 条，与 physicsSeen key 一一对应）

| key | 知识点 | 学段 | 公式 | 游戏现象 |
| --- | --- | --- | --- | --- |
| kinetic | 动能与速度 | 八下 机械能 | Eₖ = ½mv² | 冲刺撞击伤害随 v² 增长 |
| crate | 功与功率 | 八下 功和机械能 | W = Fs，P = W/t | 推箱体力 ∝ 距离，体力见底完全推不动 |
| steam | 汽化与烫伤 | 八上 物态变化 | 水 → 水蒸气（吸热） | 火遇水出蒸汽，每秒 2 点烫伤 |
| pressure | 压强与接触面积 | 八下 压强 | p = F/S | 重甲踩碎薄冰成水 |
| melt | 熔化与摩擦 | 八上 物态变化 | 冰 → 水，μ 0.08 → 0.45 | 冰面受热融化，滑步变短 |
| radiation | 热辐射 | 九上 内能 | 距离越近辐射越强 | 熔岩 300px 内线性衰减掉血 |
| lever | 串联与并联电路 | 九上 电流和电路 | 串联全通才通，并联任一即通 | 闸刀 S1/S2 与 P1/P2 |
| overload | 电功率与过载 | 九上 电功率 | P = UI | 支路超预算全场跳闸 3 秒 |
| magnet | 电流的磁效应 | 九下 电与磁 | 通电导体周围有磁场 | 电磁铁吸 200px 内铁箱 |
| arc | 焦耳热 | 九上 内能 | Q = I²Rt | 电弧伤害随时间爬升，湿地面半径翻倍 |
| collapse | 结构坍塌 | 八下 力与运动 | 受力超过结构强度即失稳 | 岩柱被打断 → 0.6s 预警 → 塌落 |
| barrel | 燃烧与内能 | 九上 内能 | 燃料燃烧放出内能 | 爆桶推 200px 点燃引信 2.2s 后爆炸 |
| plate | 压力与支撑面 | 八下 压强 | p = F/S | 压力板只被重物/箱子/玩家压动 |
| pendulum | 单摆 | 八下 机械运动 | T = 2π√(L/g) | 摆锤阻尼摆动，撞击伤害与击退 |
| spring | 弹性势能 | 八下 机械能 | Eₚ = ½kx² | 站 0.5s 蓄力，弹起约 300px |
| crowbar | 杠杆平衡 | 八下 简单机械 | F₁L₁ = F₂L₂ | 靠重物侧撬棍省 ≈78% 体力 |
| pulley | 动滑轮 | 八下 简单机械 | F = G/n，s = nh | 省力但拉绳 1.5s，吊灯砸落 |
| buoyancy | 浮力 | 八下 浮力 | F浮 = ρ液gV排 | 熔岩中半浮，移速 -35% |
| static | 静电 | 九上 两种电荷 | 摩擦起电、电荷积累 | 移动 6s 蓄满，下次开火 +40% 伤害 |

另有两条综合任务：`circuit-series`（让串联电路通电）、`circuit-parallel`（让并联电路通电），计入任务总数。

## 4. 实时物理量读数（HUD 左上）

教育模式下左上角显示：
- `v = … m/s`（40px = 1m）与 `Eₖ = ½mv² = … J`（玩家按 60kg 计，取当前速度向量）
- 静电荷百分比（0–6s 蓄满）
- 脚下地面材质、温度百分比（0–100%）、是否燃烧
- 串联 / 并联电路通断与跳闸状态

## 5. 模块与接入

- `src/shared/education/knowledge.ts`：19 条 `KnowledgeEntry`（id/title/grade/formula/phenomenon/experiment/xp）。
- `src/shared/education/quests.ts`：`QUESTS`（知识卡任务 + 综合任务）、`evaluateEducation(world, progress)` 纯函数。
- `src/ui/education-panel.ts`：读数条、图鉴按钮、知识卡面板（按 G 开关，Esc 关闭；完成提示 + XP 发放）。
- `src/main.ts`：`?edu=1` 时创建面板，接入 tick（G/Esc 开关）与 renderFrame（0.2s 读数 / 0.5s 任务评估）。
- `src/shared/index.ts`：导出 `KNOWLEDGE / QUESTS / evaluateEducation / createDefaultQuests` 供测试与未来服务端使用。
- 测试：`server/test/education.test.mjs` 3 例（覆盖全部 physicsSeen key、任务与知识卡一一对应且无问答字段、触发即完成且不重复）。

## 6. 与服务器线的关系

- 权威服务端（协议 v3）下，`physicsSeen`、位置、速度都在服务端世界，客户端投影后读数与任务检查仍可工作（客户端本地 `world.physicsSeen` 由本地模拟填充；v3 模式下知识卡以本地游玩触发为主，后续可把 `physicsSeen` 增量放进快照/event 通道）。
- 局域网/单机房间完全可用。

## 7. 后续 Backlog

- 教师/家长视角：知识卡解锁进度导出（JSON）、班级模式（固定种子 + 禁用战斗）。
- v3 联机把 `physicsSeen` 同步进快照。
- 移动端 EDU 按钮与面板手势适配。
- 分关卡式「物理关卡」：每个群系绑定 2–3 个知识点，通关条件即实验条件。
