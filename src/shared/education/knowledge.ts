/**
 * Education Edition 知识卡：全部条目都对应游戏里一个可亲手做出来的物理现象
 * （`world.physicsSeen` 里的 key），不做问答，只有"现象 → 公式 → 课本出处 → 实验步骤"。
 */
export interface KnowledgeEntry {
  /** 与 world.physicsSeen 的 key 一致 */
  id: string;
  title: string;
  /** 人教版学段：八上 / 八下 / 九上 */
  grade: string;
  formula: string;
  /** 游戏里发生了什么 */
  phenomenon: string;
  /** 怎么在试验场复现 */
  experiment: string;
  xp: number;
}

export const KNOWLEDGE: KnowledgeEntry[] = [
  {
    id: 'kinetic',
    title: '动能与速度',
    grade: '八下 · 机械能',
    formula: 'Eₖ = ½ m v²',
    phenomenon: '冲刺/高速撞上敌人时伤害随速度平方增长，慢走撞上去几乎没有伤害。',
    experiment: '在基地东侧对着岩柱冲刺撞击，对比「慢走撞」和「冲刺撞」的伤害数字。',
    xp: 30,
  },
  {
    id: 'crate',
    title: '功与功率',
    grade: '八下 · 功和机械能',
    formula: 'W = F·s，P = W / t',
    phenomenon: '推动铁箱时体力按推动距离消耗，体力见底就完全推不动。',
    experiment: '按住方向键顶住铁箱走一段距离，观察体力条下降与箱子移动距离成正比。',
    xp: 30,
  },
  {
    id: 'steam',
    title: '汽化与烫伤',
    grade: '八上 · 物态变化',
    formula: '水 → 水蒸气（吸热）',
    phenomenon: '火遇到水面会冒出蒸汽云，站在蒸汽里每秒掉血并被遮挡视线。',
    experiment: '在湿地旁点燃油渍或对着水面放火焰技能，等蒸汽云出现后走进去。',
    xp: 30,
  },
  {
    id: 'pressure',
    title: '压强与接触面积',
    grade: '八下 · 压强',
    formula: 'p = F / S',
    phenomenon: '重甲敌人踩在冰面上会把薄冰踩碎成水；同样重量分散到面积大处就没事。',
    experiment: '把重甲敌人引到冰面上停 1 秒，观察冰面出现裂纹后变成水。',
    xp: 30,
  },
  {
    id: 'melt',
    title: '熔化与摩擦',
    grade: '八上 · 物态变化',
    formula: '冰 → 水，摩擦系数 0.08 → 0.45',
    phenomenon: '冰面受热会融化，融化后滑步明显变短。',
    experiment: '对着冰面放火焰技能或让它靠近火源，看冰面一点点变成水。',
    xp: 30,
  },
  {
    id: 'radiation',
    title: '热辐射',
    grade: '九上 · 内能',
    formula: '距离越近，接收的热辐射越强',
    phenomenon: '靠近熔岩边缘 300px 内就会持续掉血，越近掉得越快。',
    experiment: '绕着熔岩边缘走一圈，对比离边缘远近不同时的掉血速度。',
    xp: 30,
  },
  {
    id: 'lever',
    title: '串联与并联电路',
    grade: '九上 · 电流和电路',
    formula: '串联：全通才通；并联：任一即通',
    phenomenon: '闸刀开关控制电路：串联断一路全断，并联互不影响。',
    experiment: '分别扳动 S1/S2 与 P1/P2，看电极什么时候通电起弧。',
    xp: 40,
  },
  {
    id: 'overload',
    title: '电功率与过载',
    grade: '九上 · 电功率',
    formula: 'P = U I',
    phenomenon: '同时通电的支路超过预算会全场跳闸 3 秒，需要重新合闸。',
    experiment: '把串联和并联电路同时合上，观察跳闸。',
    xp: 40,
  },
  {
    id: 'magnet',
    title: '电流的磁效应',
    grade: '九下 · 电与磁',
    formula: '通电导体周围存在磁场',
    phenomenon: '电磁铁通电后会把 200px 内的铁箱吸过去。',
    experiment: '合上并联闸刀让电磁铁通电，把铁箱推到它附近看被吸走。',
    xp: 40,
  },
  {
    id: 'arc',
    title: '焦耳热',
    grade: '九上 · 内能',
    formula: 'Q = I² R t',
    phenomenon: '电极通电后电弧伤害随时间爬升，在湿地面导电范围翻倍。',
    experiment: '合闸后站在电极附近，注意伤害数字逐渐变大；再站到水里对比范围。',
    xp: 40,
  },
  {
    id: 'collapse',
    title: '结构坍塌',
    grade: '八下 · 力与运动',
    formula: '受力超过结构强度 → 失稳',
    phenomenon: '岩柱被打断后会先出现 0.6 秒预警，然后塌落造成范围伤害。',
    experiment: '用高穿透力技能持续打同一根岩柱，预警时赶紧跑开。',
    xp: 40,
  },
  {
    id: 'barrel',
    title: '燃烧与内能',
    grade: '九上 · 内能',
    formula: '燃料燃烧释放内能',
    phenomenon: '爆桶被推动 200px 以上会点燃引信，2.2 秒后爆炸波及 160px。',
    experiment: '推着爆桶走够 200px，然后远离它。',
    xp: 50,
  },
  {
    id: 'plate',
    title: '压力与支撑面',
    grade: '八下 · 压强',
    formula: 'p = F / S，压力足够大才压得动',
    phenomenon: '压力板只有被重物、箱子或玩家压住才会通电，轻的敌人压不动。',
    experiment: '把铁箱推到压力板上，看它亮起；再移开箱子看它复位。',
    xp: 40,
  },
  {
    id: 'pendulum',
    title: '单摆',
    grade: '八下 · 机械运动',
    formula: '周期 T = 2π√(L/g)',
    phenomenon: '摆锤被推动后来回摆动，摆幅逐渐减小，撞到会造成伤害与击退。',
    experiment: '走到摆锤旁按 F 推它一下，看它摆动并注意别站在摆动路径上。',
    xp: 40,
  },
  {
    id: 'spring',
    title: '弹性势能',
    grade: '八下 · 机械能',
    formula: 'Eₚ = ½ k x²',
    phenomenon: '站上弹簧板蓄力 0.5 秒后会被弹起，最高约 300px。',
    experiment: '走上弹簧板别动，等它蓄满后弹起，落地后再试一次。',
    xp: 40,
  },
  {
    id: 'crowbar',
    title: '杠杆平衡',
    grade: '八下 · 简单机械',
    formula: 'F₁L₁ = F₂L₂',
    phenomenon: '撬棍机关：站在靠近重物一侧（右侧）更省体力，消耗差约 78%。',
    experiment: '分别从左右两侧按 F 撬同一根撬棍，对比体力条下降量。',
    xp: 50,
  },
  {
    id: 'pulley',
    title: '动滑轮',
    grade: '八下 · 简单机械',
    formula: 'F = G / n，s = n h',
    phenomenon: '动滑轮省力但拉绳时间增加 50%，拉到位后吊灯砸落造成范围伤害。',
    experiment: '靠近吊灯按 F，等 1.5 秒看吊灯砸下。',
    xp: 40,
  },
  {
    id: 'buoyancy',
    title: '浮力',
    grade: '八下 · 浮力',
    formula: 'F浮 = ρ液 g V排',
    phenomenon: '进入熔岩时身体半浮，移速下降 35%，离开后恢复。',
    experiment: '踩进熔岩边缘感受移速变化，马上退出来。',
    xp: 40,
  },
  {
    id: 'static',
    title: '静电',
    grade: '九上 · 两种电荷',
    formula: '摩擦起电，电荷积累',
    phenomenon: '持续移动 6 秒会蓄满静电，下一次开火附带 40% 放电伤害。',
    experiment: '不停移动 6 秒直到屏幕提示「静电蓄满」，然后立即开火。',
    xp: 40,
  },
];

export const KNOWLEDGE_BY_ID: Record<string, KnowledgeEntry> = Object.fromEntries(
  KNOWLEDGE.map((entry) => [entry.id, entry]),
);