// src/core/ecs.ts
var Store = class {
  items = /* @__PURE__ */ new Map();
  set(id, value) {
    this.items.set(id, value);
    return value;
  }
  get(id) {
    return this.items.get(id);
  }
  has(id) {
    return this.items.has(id);
  }
  delete(id) {
    return this.items.delete(id);
  }
  get size() {
    return this.items.size;
  }
  entries() {
    return this.items.entries();
  }
  keys() {
    return this.items.keys();
  }
  clear() {
    this.items.clear();
  }
};
var Ecs = class {
  nextId = 1;
  alive = /* @__PURE__ */ new Set();
  stores = /* @__PURE__ */ new Map();
  create() {
    const id = this.nextId;
    this.nextId += 1;
    this.alive.add(id);
    return id;
  }
  destroy(id) {
    if (!this.alive.delete(id)) return;
    for (const store of this.stores.values()) store.delete(id);
  }
  isAlive(id) {
    return this.alive.has(id);
  }
  get count() {
    return this.alive.size;
  }
  ids() {
    return this.alive.values();
  }
  /** 按名字取组件表，首次访问时惰性创建（表类型由调用方声明）。 */
  store(name) {
    const existing = this.stores.get(name);
    if (existing) return existing;
    const created = new Store();
    this.stores.set(name, created);
    return created;
  }
  clear() {
    this.alive.clear();
    for (const store of this.stores.values()) store.clear();
  }
};

// src/core/eventbus.ts
var EventBus = class {
  listeners = /* @__PURE__ */ new Map();
  on(type, listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.listeners.set(type, set);
    }
    const wrapped = listener;
    set.add(wrapped);
    return () => this.off(type, listener);
  }
  off(type, listener) {
    const set = this.listeners.get(type);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) this.listeners.delete(type);
  }
  emit(type, payload) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of set) listener(payload);
  }
  clear() {
    this.listeners.clear();
  }
};

// src/core/pool.ts
var Pool = class {
  constructor(create, prewarm = 0, capacity = 512) {
    this.capacity = capacity;
    this.create = create;
    for (let i = 0; i < prewarm; i += 1) {
      const item = create();
      item.active = false;
      this.free.push(item);
    }
  }
  capacity;
  free = [];
  create;
  live = 0;
  nextSerial = 0;
  acquire() {
    const item = this.free.pop();
    if (item) {
      item.active = true;
      item.serial = this.nextSerial++;
      this.live += 1;
      return item;
    }
    if (this.live >= this.capacity) return null;
    const created = this.create();
    created.active = true;
    created.serial = this.nextSerial++;
    this.live += 1;
    return created;
  }
  release(item) {
    if (!item.active) return;
    item.active = false;
    this.live -= 1;
    this.free.push(item);
  }
  get activeCount() {
    return this.live;
  }
};

// src/core/rng.ts
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = state + 1831565813 >>> 0;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function createRng(seed) {
  const next = mulberry32(seed);
  return {
    seed: seed >>> 0,
    next,
    float: (min, max) => min + next() * (max - min),
    int: (min, max) => Math.floor(min + next() * (max - min))
  };
}

// src/core/timer.ts
var FrameTimers = class {
  nextId = 1;
  entries = [];
  after(seconds, onFire) {
    const id = this.nextId++;
    this.entries.push({ id, remaining: seconds, interval: seconds, repeats: 0, onFire });
    return { id };
  }
  /** repeats = -1 表示无限重复。 */
  every(seconds, onFire, repeats = -1) {
    const id = this.nextId++;
    this.entries.push({ id, remaining: seconds, interval: seconds, repeats, onFire });
    return { id };
  }
  cancel(handle) {
    const index = this.entries.findIndex((entry) => entry.id === handle.id);
    if (index >= 0) this.entries.splice(index, 1);
  }
  update(dt2) {
    if (this.entries.length === 0) return;
    const firing = [];
    for (const entry of this.entries) {
      entry.remaining -= dt2;
      if (entry.remaining <= 0) firing.push(entry);
    }
    for (const entry of firing) {
      const stillActive = entry.repeats < 0 || entry.repeats > 1;
      if (stillActive) {
        entry.remaining += entry.interval;
        if (entry.remaining < 0) entry.remaining = entry.interval;
        entry.repeats -= 1;
      } else {
        const index = this.entries.indexOf(entry);
        if (index >= 0) this.entries.splice(index, 1);
      }
      entry.onFire();
    }
  }
  clear() {
    this.entries.length = 0;
  }
  get count() {
    return this.entries.length;
  }
};

// src/data/config.json
var config_default = {
  physics: {
    enabled: true,
    separationIterations: 2,
    maxPushPerStep: 7,
    playerMass: 6,
    enemyMassBase: 1,
    explosionImpulse: 520,
    impulseFalloff: 0.55,
    impulseMax: 780,
    feel: "arcade",
    selfDamage: "off",
    accel: 2600,
    brakeArcade: 700,
    brakeHardcore: 380,
    recoilPush: 70,
    penetrationBase: 10,
    pierceDamageFalloff: 0.62,
    pierceSpeedFalloff: 0.86,
    maxPierceTargets: 3,
    bounceDamage: 0.6,
    bounceMaxPerShot: 1,
    grazeAngle: 0.52,
    knockbackCap: 1300,
    aimAssistArcade: 0.34,
    aimAssistHardcore: 0.175,
    lavaImpactSpeed: 320,
    lavaImpactDamage: 0.15,
    circuitBudget: 1,
    kineticThreshold: 280,
    radiationRange: 300,
    radiationDps: 6
  },
  viewport: {
    logicalWidth: 1280,
    logicalHeight: 720,
    background: "#0B0A0E"
  },
  loop: {
    stepHz: 60,
    maxSubSteps: 5,
    maxFrameSeconds: 0.25
  },
  world: {
    width: 13500,
    height: 10500,
    chunkSize: 512,
    preloadChunks: 2,
    gridSpacing: 128
  },
  player: {
    speed: 240,
    radius: 18,
    maxHp: 100,
    startingLevel: 1,
    xpToNextLevel: 100,
    xpGrowth: 1.45,
    facingLerp: 0.45,
    dodge: {
      cooldown: 1.6,
      distance: 210,
      duration: 0.22,
      invulnerable: 0.3
    },
    ultimateChargePerDamage: 7e-4,
    ultimateChargePerKill: 0.02
  },
  camera: {
    followLerp: 0.14,
    zoom: 1
  },
  aim: {
    lerp: 0.35,
    delayMs: 60
  },
  spawn: {
    x: 250,
    y: 320
  },
  base: {
    x: 0,
    y: 0,
    width: 500,
    height: 500,
    spawn: {
      x: 250,
      y: 320
    },
    healPerSecond: 5,
    shop: {
      x: 250,
      y: 140,
      radius: 78
    },
    upgrade: {
      x: 395,
      y: 355,
      radius: 78
    }
  },
  rng: {
    seed: 20261113
  },
  bindings: {
    moveUp: [
      "KeyW",
      "ArrowUp"
    ],
    moveDown: [
      "KeyS",
      "ArrowDown"
    ],
    moveLeft: [
      "KeyA",
      "ArrowLeft"
    ],
    moveRight: [
      "KeyD",
      "ArrowRight"
    ],
    interact: [
      "KeyF",
      "KeyE"
    ],
    shop: [
      "Tab"
    ],
    menu: [
      "Escape"
    ]
  },
  hud: {
    refreshHz: 12
  },
  debug: {
    decorCount: 340,
    showGrid: true,
    showAimPreview: true
  },
  spawner: {
    interval: 3.4,
    waveBase: 2,
    wavePerLevel: 0.8,
    maxAlive: 34,
    spawnMinDistance: 380,
    spawnMaxDistance: 820,
    despawnDistance: 1500,
    aggroDistance: 900
  },
  economy: {
    levelXpBase: 100,
    levelXpGrowth: 1.45,
    deathXpPenalty: 0.2
  },
  combat: {
    statusTick: 0.5,
    maxProjectiles: 400,
    maxOrbs: 160,
    maxDamageNumbers: 40,
    knockbackDecay: 8,
    overdriveDamageMult: 2,
    overheatDecay: 18,
    burnDps: 6,
    burnDuration: 2.5,
    flammableDecay: 0.5,
    corrodingDecay: 0.4
  },
  stamina: {
    max: 100,
    regenPerSecond: 16,
    baseRegenPerSecond: 30,
    regenDelay: 0.5,
    dodgeCost: 25,
    sprintDrainPerSecond: 14,
    sprintMultiplier: 1.45,
    lowThreshold: 25,
    powerSkillCost: 12,
    ultimateCost: 18
  },
  upgrades: {
    hp: {
      step: 12,
      costBase: 120,
      costGrowth: 1.35,
      maxLevel: 8
    },
    speed: {
      stepPercent: 0.04,
      costBase: 150,
      costGrowth: 1.4,
      maxLevel: 6
    },
    damage: {
      stepPercent: 0.06,
      costBase: 180,
      costGrowth: 1.45,
      maxLevel: 6
    },
    stamina: {
      step: 10,
      costBase: 140,
      costGrowth: 1.38,
      maxLevel: 6
    },
    cooldown: {
      stepPercent: 0.04,
      costBase: 220,
      costGrowth: 1.5,
      maxLevel: 6
    },
    dodge: {
      stepPercent: 0.06,
      costBase: 200,
      costGrowth: 1.45,
      maxLevel: 5
    }
  },
  startLoadout: {
    unlocked: [
      "proj_fireball",
      "ult_firesky"
    ],
    slots: [
      "proj_fireball",
      null,
      null
    ],
    ultimate: "ult_firesky"
  }
};

// src/data/config.ts
var config = config_default;

// src/data/biomes.ts
var BIOMES = {
  ember: {
    id: "ember",
    name: "\u7070\u70EC\u8352\u539F",
    subtitle: "\u4F59\u70EC\u4E0E\u7126\u70AD\u7684\u8352\u539F",
    accent: 16747069,
    ground: 1512218,
    groundAlt: 2169374,
    grid: 5914676,
    fog: 2760742,
    enemyPool: ["ashwalker", "emberling", "cinderhound", "ash_priest"],
    hazardLabel: "\u7070\u70EC\u70ED\u6D6A",
    hazardHint: "\u65E0\u73AF\u5883\u5371\u5BB3"
  },
  grove: {
    id: "grove",
    name: "\u7126\u6728\u6797",
    subtitle: "\u88AB\u70E7\u7A7F\u7684\u6811\u6D77\u4E0E\u6162\u96FE",
    accent: 10211706,
    ground: 1251861,
    groundAlt: 1778715,
    grid: 3953720,
    fog: 2372646,
    enemyPool: ["thornhusk", "cinderling", "ashwalker", "sporeling", "cinderhound"],
    hazardLabel: "\u7070\u96FE",
    hazardHint: "\u96FE\u533A\u51CF\u901F 38%"
  },
  rift: {
    id: "rift",
    name: "\u7194\u5CA9\u88C2\u8C37",
    subtitle: "\u5730\u58F3\u88C2\u5F00\uFF0C\u5CA9\u6D46\u5728\u547C\u5438",
    accent: 16734762,
    ground: 1839120,
    groundAlt: 2626579,
    grid: 7023646,
    fog: 3478799,
    enemyPool: ["magmaw", "lavaback", "cinderling", "magma_wisp"],
    hazardLabel: "\u5CA9\u6D46",
    hazardHint: "\u5CA9\u6D46\u6BCF\u79D2\u707C\u70E7"
  },
  crystal: {
    id: "crystal",
    name: "\u84DD\u6676\u56DE\u5ECA",
    subtitle: "\u51B7\u5374\u7684\u6676\u7C07\u5728\u7070\u70EC\u4E0B\u547C\u5438",
    accent: 8058367,
    ground: 1054752,
    groundAlt: 1582384,
    grid: 3104619,
    fog: 1913920,
    enemyPool: ["shard_beetle", "vinecaster", "obsidian_knight"],
    hazardLabel: "\u6676\u5C18",
    hazardHint: "\u6676\u5C18\u5272\u4F24\u5E76\u51CF\u901F"
  },
  caldera: {
    id: "caldera",
    name: "\u5927\u706B\u5C71\u53E3",
    subtitle: "\u6574\u7247\u5730\u56FE\u90FD\u5728\u4E3A\u706B\u5C71\u53E3\u4F9B\u80FD",
    accent: 16742973,
    ground: 1970704,
    groundAlt: 2823955,
    grid: 7024672,
    fog: 3479311,
    enemyPool: ["magma_wisp", "caldera_hulk", "obsidian_knight", "magmaw"],
    hazardLabel: "\u7194\u6D41",
    hazardHint: "\u7194\u6D41\u6BCF\u79D2\u91CD\u707C"
  }
};
var RAW_ZONES = [
  { id: "ember", x: 0, y: 0, width: 9e3, height: 7e3 },
  { id: "grove", x: 900, y: 2400, width: 2600, height: 2800 },
  { id: "crystal", x: 2600, y: 500, width: 2e3, height: 1800 },
  { id: "rift", x: 6e3, y: 1100, width: 2500, height: 3e3 },
  { id: "caldera", x: 5e3, y: 4400, width: 2600, height: 2e3 }
];
var RAW_HAZARDS = [
  { kind: "fog", biome: "grove", x: 1800, y: 2900, radius: 180, slow: 0.62 },
  { kind: "fog", biome: "grove", x: 2500, y: 3350, radius: 210, slow: 0.62 },
  { kind: "fog", biome: "grove", x: 3100, y: 3900, radius: 190, slow: 0.62 },
  { kind: "fog", biome: "grove", x: 1400, y: 4e3, radius: 165, slow: 0.62 },
  { kind: "fog", biome: "grove", x: 3250, y: 2800, radius: 170, slow: 0.62 },
  { kind: "crystal", biome: "crystal", x: 3e3, y: 900, radius: 150, dps: 7, slow: 0.86 },
  { kind: "crystal", biome: "crystal", x: 3600, y: 1400, radius: 180, dps: 7, slow: 0.86 },
  { kind: "crystal", biome: "crystal", x: 4200, y: 1e3, radius: 160, dps: 7, slow: 0.86 },
  { kind: "crystal", biome: "crystal", x: 3200, y: 1900, radius: 140, dps: 7, slow: 0.86 },
  { kind: "lava", biome: "rift", x: 6600, y: 1900, radius: 140, dps: 9 },
  { kind: "lava", biome: "rift", x: 7200, y: 2500, radius: 160, dps: 9 },
  { kind: "lava", biome: "rift", x: 7800, y: 3200, radius: 130, dps: 9 },
  { kind: "lava", biome: "rift", x: 6800, y: 3400, radius: 150, dps: 9 },
  { kind: "lava", biome: "rift", x: 8200, y: 1700, radius: 120, dps: 9 },
  { kind: "lava", biome: "caldera", x: 5600, y: 5100, radius: 190, dps: 12 },
  { kind: "lava", biome: "caldera", x: 6300, y: 5600, radius: 220, dps: 12 },
  { kind: "lava", biome: "caldera", x: 7e3, y: 5200, radius: 180, dps: 12 },
  { kind: "lava", biome: "caldera", x: 6100, y: 6e3, radius: 160, dps: 12 }
];
function biomeAt(point) {
  for (let i = ZONES.length - 1; i >= 1; i -= 1) {
    const zone = ZONES[i];
    if (!zone) continue;
    if (point.x >= zone.x && point.x <= zone.x + zone.width && point.y >= zone.y && point.y <= zone.y + zone.height) {
      return zone.id;
    }
  }
  return "ember";
}
function biomeDef(id) {
  return BIOMES[id];
}
function hazardsOf(biome) {
  return HAZARDS.filter((hazard) => hazard.biome === biome);
}
var RAW_LANDMARKS = [
  { id: "crater-impact", kind: "crater", name: "\u5760\u661F\u5751", x: 760, y: 1550, radius: 230 },
  { id: "tower-old", kind: "tower", name: "\u65E7\u54E8\u5854", x: 520, y: 760, radius: 90, rotation: 0.2 },
  { id: "ruin-grove", kind: "ruin", name: "\u711A\u6797\u796D\u575B", x: 2300, y: 3900, radius: 170, rotation: -0.35 },
  { id: "spire-blue", kind: "spire", name: "\u6676\u7C07\u5854", x: 3550, y: 1250, radius: 190, rotation: 0.1 },
  { id: "altar-ash", kind: "altar", name: "\u7070\u70EC\u796D\u575B", x: 3350, y: 3100, radius: 150 },
  { id: "bridge-magma", kind: "bridge", name: "\u7194\u6D41\u6865", x: 7350, y: 2650, radius: 200, rotation: 0.3 },
  { id: "vent-rift", kind: "vent", name: "\u70ED\u6D41\u55B7\u53E3", x: 7950, y: 3400, radius: 140 },
  { id: "crater-caldera", kind: "crater", name: "\u706B\u5C71\u53E3\u8FB9\u7F18", x: 6350, y: 5400, radius: 330 }
];
var WORLD_SCALE = 1.5;
var ZONES = RAW_ZONES.map((zone) => ({
  ...zone,
  x: Math.round(zone.x * WORLD_SCALE),
  y: Math.round(zone.y * WORLD_SCALE),
  width: Math.round(zone.width * WORLD_SCALE),
  height: Math.round(zone.height * WORLD_SCALE)
}));
var HAZARDS = RAW_HAZARDS.map((hazard) => ({
  ...hazard,
  x: Math.round(hazard.x * WORLD_SCALE),
  y: Math.round(hazard.y * WORLD_SCALE),
  radius: Math.round(hazard.radius * 1.2)
}));
var LANDMARKS = RAW_LANDMARKS.map((mark) => ({
  ...mark,
  x: Math.round(mark.x * WORLD_SCALE),
  y: Math.round(mark.y * WORLD_SCALE),
  radius: Math.round(mark.radius * 1.15)
}));

// src/data/enemies.json
var enemies_default = {
  ashwalker: {
    name: "\u7126\u70AD\u884C\u8005",
    hp: 46,
    speed: 115,
    radius: 17,
    damage: 12,
    attackRange: 48,
    windup: 0.45,
    attackCooldown: 1.2,
    xp: 12,
    knockbackResist: 0.3,
    mass: 1
  },
  emberling: {
    name: "\u4F59\u70EC\u866B",
    hp: 28,
    speed: 152,
    radius: 13,
    damage: 8,
    attackRange: 40,
    windup: 0.32,
    attackCooldown: 0.9,
    xp: 8,
    knockbackResist: 0.15,
    mass: 0.6
  },
  thornhusk: {
    name: "\u7126\u68D8\u58F3",
    hp: 120,
    speed: 72,
    radius: 24,
    damage: 18,
    attackRange: 58,
    windup: 0.7,
    attackCooldown: 1.5,
    xp: 24,
    knockbackResist: 0.55,
    mass: 2.2,
    hardness: 4
  },
  cinderling: {
    name: "\u70EC\u706B\u5E7C\u4F53",
    hp: 38,
    speed: 164,
    radius: 14,
    damage: 10,
    attackRange: 44,
    windup: 0.35,
    attackCooldown: 0.95,
    xp: 14,
    knockbackResist: 0.2,
    mass: 0.7
  },
  magmaw: {
    name: "\u7194\u5CA9\u5DE8\u53E3",
    hp: 150,
    speed: 84,
    radius: 26,
    damage: 24,
    attackRange: 64,
    windup: 0.8,
    attackCooldown: 1.8,
    xp: 30,
    knockbackResist: 0.6,
    mass: 3,
    hardness: 6
  },
  lavaback: {
    name: "\u5CA9\u6D46\u80CC\u517D",
    hp: 220,
    speed: 58,
    radius: 31,
    damage: 30,
    attackRange: 72,
    windup: 0.95,
    attackCooldown: 2.1,
    xp: 42,
    knockbackResist: 0.78,
    mass: 4.5,
    hardness: 8
  },
  ashlord: {
    name: "\u7070\u70EC\u9886\u4E3B",
    hp: 900,
    speed: 78,
    radius: 40,
    damage: 36,
    attackRange: 86,
    windup: 0.85,
    attackCooldown: 2.6,
    xp: 220,
    knockbackResist: 0.95,
    boss: true,
    summonType: "ashwalker",
    mass: 12,
    hardness: 11
  },
  cinderhound: {
    name: "\u70EC\u730E\u72AC",
    hp: 58,
    speed: 148,
    radius: 15,
    damage: 14,
    attackRange: 48,
    windup: 0.3,
    attackCooldown: 1,
    xp: 16,
    knockbackResist: 0.2,
    role: "charger",
    dashSpeed: 520,
    dashDuration: 0.28,
    mass: 0.8
  },
  sporeling: {
    name: "\u5B62\u56CA\u517D",
    hp: 76,
    speed: 96,
    radius: 20,
    damage: 10,
    attackRange: 54,
    windup: 0.55,
    attackCooldown: 1.5,
    xp: 18,
    knockbackResist: 0.35,
    role: "bomber",
    explodeRadius: 96,
    explodeDamage: 32,
    mass: 1.2
  },
  vinecaster: {
    name: "\u85E4\u7130\u672F\u58EB",
    hp: 64,
    speed: 86,
    radius: 16,
    damage: 16,
    attackRange: 300,
    windup: 0.5,
    attackCooldown: 2.1,
    xp: 22,
    knockbackResist: 0.25,
    role: "caster",
    preferredRange: 235,
    projectileDelay: 0.55,
    projectileRadius: 62,
    mass: 0.9
  },
  obsidian_knight: {
    name: "\u9ED1\u66DC\u536B\u58EB",
    hp: 260,
    speed: 70,
    radius: 28,
    damage: 28,
    attackRange: 66,
    windup: 0.65,
    attackCooldown: 1.5,
    xp: 34,
    knockbackResist: 0.7,
    role: "melee",
    armor: 0.18,
    mass: 3.6,
    hardness: 12
  },
  magma_wisp: {
    name: "\u7194\u5CA9\u6D6E\u7075",
    hp: 55,
    speed: 108,
    radius: 13,
    damage: 18,
    attackRange: 285,
    windup: 0.45,
    attackCooldown: 1.9,
    xp: 20,
    knockbackResist: 0.15,
    role: "caster",
    preferredRange: 215,
    projectileDelay: 0.45,
    projectileRadius: 70,
    mass: 0.5
  },
  shard_beetle: {
    name: "\u6676\u7C07\u7532\u866B",
    hp: 132,
    speed: 126,
    radius: 18,
    damage: 16,
    attackRange: 52,
    windup: 0.4,
    attackCooldown: 1.2,
    xp: 24,
    knockbackResist: 0.45,
    role: "charger",
    dashSpeed: 430,
    dashDuration: 0.32,
    mass: 1.8,
    hardness: 10
  },
  ash_priest: {
    name: "\u7070\u70EC\u796D\u53F8",
    hp: 92,
    speed: 78,
    radius: 17,
    damage: 12,
    attackRange: 290,
    windup: 0.6,
    attackCooldown: 3,
    xp: 28,
    knockbackResist: 0.3,
    role: "summoner",
    preferredRange: 260,
    summonType: "emberling",
    summonCount: 3,
    mass: 1
  },
  caldera_hulk: {
    name: "\u706B\u5C71\u53E3\u5DE8\u517D",
    hp: 430,
    speed: 62,
    radius: 34,
    damage: 38,
    attackRange: 78,
    windup: 0.8,
    attackCooldown: 1.7,
    xp: 55,
    knockbackResist: 0.82,
    role: "melee",
    armor: 0.25,
    mass: 7,
    hardness: 9
  },
  crystal_warden: {
    name: "\u6676\u6838\u5B88\u671B\u8005",
    hp: 1400,
    speed: 74,
    radius: 34,
    damage: 34,
    attackRange: 82,
    windup: 0.75,
    attackCooldown: 1.5,
    xp: 180,
    knockbackResist: 0.8,
    role: "melee",
    boss: true,
    summonType: "shard_beetle",
    mass: 10,
    hardness: 14
  }
};

// src/data/enemies.ts
var enemies = enemies_default;
function enemyData(key) {
  const data = enemies[key];
  if (!data) throw new Error(`\u672A\u77E5\u654C\u4EBA\u7C7B\u578B: ${key}`);
  return data;
}

// src/core/math.ts
var TAU = Math.PI * 2;
function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}
function normalize(v) {
  const len = Math.hypot(v.x, v.y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}
function angleBetween(from, to) {
  return Math.atan2(to.y - from.y, to.x - from.x);
}
function clampToBounds(point, radius, width, height) {
  return {
    x: clamp(point.x, radius, width - radius),
    y: clamp(point.y, radius, height - radius)
  };
}

// src/sim/base.ts
function baseRect(world) {
  const cfg = world.config.base;
  return { x: cfg.x, y: cfg.y, width: cfg.width, height: cfg.height };
}
function isInBase(world, point, padding = 0) {
  const rect = baseRect(world);
  return point.x >= rect.x - padding && point.x <= rect.x + rect.width + padding && point.y >= rect.y - padding && point.y <= rect.y + rect.height + padding;
}
function clampOutsideBase(world, point, radius) {
  const rect = baseRect(world);
  const inside = point.x > rect.x - radius && point.x < rect.x + rect.width + radius && point.y > rect.y - radius && point.y < rect.y + rect.height + radius;
  if (!inside) return point;
  const left = point.x - (rect.x - radius);
  const right = rect.x + rect.width + radius - point.x;
  const top = point.y - (rect.y - radius);
  const bottom = rect.y + rect.height + radius - point.y;
  const minimum = Math.min(left, right, top, bottom);
  if (minimum === left) return { x: rect.x - radius, y: point.y };
  if (minimum === right) return { x: rect.x + rect.width + radius, y: point.y };
  if (minimum === top) return { x: point.x, y: rect.y - radius };
  return { x: point.x, y: rect.y + rect.height + radius };
}

// src/sim/systems/damage.ts
function pushNumber(world, x, y, amount, kind) {
  const item = world.pools.number.acquire();
  if (!item) return;
  item.x = x + world.rng.float(-13, 13);
  item.y = y + world.rng.float(-9, 9);
  item.amount = Math.max(1, Math.round(amount));
  item.kind = kind;
  item.life = 0.65;
  item.maxLife = 0.65;
  world.numbers.push(item);
}
function applyKnockback(world, id, dir, force, resist = 0) {
  if (force <= 0) return;
  const kb = world.knockbacks.get(id);
  if (!kb) return;
  const unit = normalize(dir);
  const scale = force * (1 - Math.min(0.9, resist));
  kb.x += unit.x * scale;
  kb.y += unit.y * scale;
  const cap = world.config.physics.knockbackCap;
  const magnitude = Math.hypot(kb.x, kb.y);
  if (magnitude > cap) {
    const k = cap / magnitude;
    kb.x *= k;
    kb.y *= k;
  }
}
function applyDamage(world, targetId, amount, options = {}) {
  const health = world.healths.get(targetId);
  const statuses = world.statuses.get(targetId);
  const transform = world.transforms.get(targetId);
  if (!health || !statuses || !transform || health.hp <= 0) return 0;
  const corrodeBonus = options.kind === "burn" ? 0 : 1 + Math.min(3, statuses.corroding) * 0.15;
  const ownerId = options.ownerId ?? world.activeOwner ?? world.playerId;
  const player = ownerId !== null ? world.players.get(ownerId) : void 0;
  const overdriveBonus = options.fromPlayer && player && player.overdrive > 0 ? world.config.combat.overdriveDamageMult : 1;
  const upgradeBonus = options.fromPlayer && player ? player.damageMult : 1;
  const dealt = Math.max(1, amount * corrodeBonus * overdriveBonus * upgradeBonus);
  health.hp -= dealt;
  if (ownerId !== null) health.lastHitBy = ownerId;
  if (options.ignite && options.ignite > 0) {
    statuses.burning = Math.max(statuses.burning, options.ignite);
    if (options.fromPlayer && ownerId !== null) statuses.burnOwner = ownerId;
  }
  if (options.flammable && options.flammable > 0) {
    statuses.flammable = Math.min(5, statuses.flammable + options.flammable);
  }
  if (options.corroding && options.corroding > 0) {
    statuses.corroding = Math.min(5, statuses.corroding + options.corroding);
  }
  if (options.knockback && options.dir) {
    const resist = world.enemies.has(targetId) ? enemyData(world.enemies.get(targetId)?.type ?? "ashwalker").knockbackResist : 0;
    applyKnockback(world, targetId, options.dir, options.knockback, resist);
  }
  if (!options.silent) {
    pushNumber(world, transform.x, transform.y - 18, dealt, options.kind ?? "hit");
    if (world.enemies.has(targetId)) {
      world.bus.emit("enemy:hit", { x: transform.x, y: transform.y, amount: dealt, kind: options.kind ?? "hit" });
    }
  }
  if (options.fromPlayer) {
    if (player) {
      player.ultimateCharge = Math.min(1, player.ultimateCharge + dealt * world.config.player.ultimateChargePerDamage);
    }
  }
  if (health.hp <= 0) {
    health.hp = 0;
    if (world.enemies.has(targetId)) killEnemy(world, targetId, transform, ownerId);
  }
  return dealt;
}
function damagePlayer(world, amount, targetId) {
  const id = targetId ?? world.playerId;
  if (id === null) return;
  const player = world.players.get(id);
  if (!player || player.hp <= 0 || player.invulnerable > 0) return;
  const transform = world.transforms.get(id);
  if (transform && isInBase(world, transform)) return;
  const weakMultiplier = player.weakTimer > 0 ? 1.25 : 1;
  let incoming = amount * weakMultiplier;
  if (player.shield > 0) {
    const absorbed = Math.min(player.shield, incoming);
    player.shield -= absorbed;
    incoming -= absorbed;
    const shieldSkill = player.slots.map((slotId) => slotId ? world.registry.get(slotId)?.data : void 0).find((data) => data?.behavior === "shield");
    const transform2 = world.transforms.get(id);
    if (transform2 && shieldSkill?.sparks) {
      const radius = 130;
      for (const enemyId of world.enemies.keys()) {
        const enemyT = world.transforms.get(enemyId);
        if (!enemyT) continue;
        if (Math.hypot(enemyT.x - transform2.x, enemyT.y - transform2.y) <= radius) {
          applyDamage(world, enemyId, shieldSkill.sparks, { ignite: 1, fromPlayer: true, silent: true });
        }
      }
    }
  }
  if (incoming >= 1) {
    player.hp = Math.max(0, player.hp - incoming);
    const transform2 = world.transforms.get(id);
    if (transform2) pushNumber(world, transform2.x, transform2.y - 26, incoming, "crit");
    if (id === world.playerId) world.bus.emit("player:hurt", { amount: incoming, x: transform2?.x ?? 0, y: transform2?.y ?? 0 });
  }
}
function killEnemy(world, id, transform, ownerId = null) {
  const creditedId = ownerId ?? world.healths.get(id)?.lastHitBy ?? world.playerId;
  const enemy = world.enemies.get(id);
  const data = enemy ? enemyData(enemy.type) : null;
  const xp = data?.xp ?? 10;
  const count = xp >= 20 ? 3 : 2;
  for (let i = 0; i < count; i += 1) {
    spawnOrb(world, transform.x, transform.y, xp / count);
  }
  world.progress.kills += 1;
  const player = creditedId !== null ? world.players.get(creditedId) : void 0;
  if (player) {
    player.kills += 1;
    player.ultimateCharge = Math.min(1, player.ultimateCharge + world.config.player.ultimateChargePerKill);
  }
  if (data?.boss) {
    world.progress.defeatedBosses.add(enemy?.type ?? "ashlord");
    world.bus.emit("boss:defeated", { name: data.name, x: transform.x, y: transform.y });
  }
  world.bus.emit("enemy:kill", {
    id,
    x: transform.x,
    y: transform.y,
    type: enemy?.type ?? "ashwalker",
    boss: Boolean(data?.boss)
  });
  world.ecs.destroy(id);
}
function spawnOrb(world, x, y, value) {
  const orb = world.pools.orb.acquire();
  if (!orb) return;
  const angle = world.rng.float(0, Math.PI * 2);
  const speed = world.rng.float(60, 150);
  orb.x = x;
  orb.y = y;
  orb.prevX = x;
  orb.prevY = y;
  orb.vx = Math.cos(angle) * speed;
  orb.vy = Math.sin(angle) * speed;
  orb.value = value;
  orb.life = 26;
  orb.attracted = false;
  world.orbs.push(orb);
}

// src/sim/systems/notice.ts
function sendNotice(world, text, kind = "warn") {
  const id = world.playerId;
  const player = id !== null ? world.players.get(id) : void 0;
  if (player) {
    if (player.noticeCooldown > 0) return;
    player.noticeCooldown = 1.4;
  }
  world.bus.emit("ui:notice", { text, kind });
}

// src/sim/terrain.ts
var TERRAIN_CELL = 160;
function cellKey(cx, cy) {
  return cx + ":" + cy;
}
function hash2(x, y, seed) {
  const v = Math.sin(x * 127.1 + y * 311.7 + seed * 0.017) * 43758.5453;
  return v - Math.floor(v);
}
function createTerrain(seed, width, height) {
  const cells = /* @__PURE__ */ new Map();
  const cols = Math.ceil(width / TERRAIN_CELL);
  const rows = Math.ceil(height / TERRAIN_CELL);
  const paint = (cx, cy, material) => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
    const x = cx * TERRAIN_CELL + TERRAIN_CELL / 2;
    const y = cy * TERRAIN_CELL + TERRAIN_CELL / 2;
    if (x < 620 && y < 620) return;
    const key = cellKey(cx, cy);
    const existing = cells.get(key);
    if (existing && existing.material !== "mud") return;
    cells.set(key, { cx, cy, material, heat: 0, fire: 0, melt: 0 });
  };
  const patch = (cx, cy, radius, material, seedOffset) => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.hypot(dx, dy) > radius + 0.15) continue;
        if (hash2(cx + dx, cy + dy, seed + seedOffset) < 0.15) continue;
        paint(cx + dx, cy + dy, material);
      }
    }
  };
  for (const zone of ZONES) {
    const x0 = Math.floor(zone.x / TERRAIN_CELL);
    const y0 = Math.floor(zone.y / TERRAIN_CELL);
    const w = Math.floor(zone.width / TERRAIN_CELL);
    const h = Math.floor(zone.height / TERRAIN_CELL);
    const spot = (i, salt) => ({
      cx: x0 + Math.floor(hash2(i, salt, seed) * w),
      cy: y0 + Math.floor(hash2(i, salt + 1, seed) * h)
    });
    if (zone.id === "crystal") {
      for (let i = 0; i < 34; i += 1) {
        const p = spot(i, 11);
        patch(p.cx, p.cy, 2 + Math.floor(hash2(i, 13, seed) * 2), "ice", 17);
      }
    }
    if (zone.id === "grove" || zone.id === "ember" || zone.id === "rift") {
      for (let i = 0; i < 24; i += 1) {
        const p = spot(i, 21);
        patch(p.cx, p.cy, 1 + Math.floor(hash2(i, 23, seed) * 2), "oil", 27);
      }
    }
    if (zone.id === "grove" || zone.id === "ember") {
      for (let i = 0; i < 14; i += 1) {
        const p = spot(i, 31);
        patch(p.cx, p.cy, 1 + Math.floor(hash2(i, 33, seed) * 2), "mud", 37);
      }
    }
  }
  return { cells, steam: [], tick: 0, version: 1 };
}
function cellAt(state, x, y) {
  return state.cells.get(cellKey(Math.floor(x / TERRAIN_CELL), Math.floor(y / TERRAIN_CELL))) ?? null;
}
function materialAt(state, x, y) {
  return cellAt(state, x, y)?.material ?? "stone";
}
function frictionOf(material) {
  switch (material) {
    case "ice":
      return 0.08;
    case "water":
      return 0.45;
    case "oil":
      return 0.35;
    case "mud":
      return 0.6;
    default:
      return 1;
  }
}
function gripOf(material) {
  switch (material) {
    case "ice":
      return 1.05;
    case "water":
      return 0.8;
    case "mud":
      return 0.78;
    case "oil":
      return 0.9;
    default:
      return 1;
  }
}
function igniteAt(world, x, y, radius) {
  const state = world.terrain;
  const cellRadius = Math.max(1, Math.ceil(radius / TERRAIN_CELL));
  const ccx = Math.floor(x / TERRAIN_CELL);
  const ccy = Math.floor(y / TERRAIN_CELL);
  for (let cy = ccy - cellRadius; cy <= ccy + cellRadius; cy += 1) {
    for (let cx = ccx - cellRadius; cx <= ccx + cellRadius; cx += 1) {
      const cell = state.cells.get(cellKey(cx, cy));
      if (!cell) continue;
      const dx = cx * TERRAIN_CELL + TERRAIN_CELL / 2 - x;
      const dy = cy * TERRAIN_CELL + TERRAIN_CELL / 2 - y;
      if (Math.hypot(dx, dy) > radius + TERRAIN_CELL * 0.5) continue;
      if (cell.material === "oil" || cell.material === "mud") {
        cell.fire = Math.max(cell.fire, cell.material === "oil" ? 4.5 : 2.2);
        cell.heat = 1;
      } else if (cell.material === "ice") {
        cell.heat = Math.max(cell.heat, 0.8);
      }
    }
  }
}
function lavaDepthAt(hazard, distance) {
  return distance <= hazard.radius * 0.55 ? "deep" : "shallow";
}
function nearbySteam(state, x, y) {
  for (const cloud of state.steam) {
    if (cloud.life > 0.2 && Math.hypot(cloud.x - x, cloud.y - y) < TERRAIN_CELL * 1.4) return true;
  }
  return false;
}
function terrainSystem(world, dt2) {
  const state = world.terrain;
  const seen = world.physicsSeen;
  const heavyPoints = [];
  for (const id of world.enemies.keys()) {
    const enemy = world.enemies.get(id);
    if (!enemy) continue;
    if (enemy.type !== "caldera_hulk" && enemy.type !== "lavaback" && enemy.type !== "obsidian_knight") continue;
    const transform = world.transforms.get(id);
    if (transform) heavyPoints.push({ x: transform.x, y: transform.y });
  }
  let dirty = false;
  for (const cell of state.cells.values()) {
    if (cell.heat > 0) cell.heat = Math.max(0, cell.heat - dt2 * 0.25);
    if (cell.fire > 0) {
      cell.fire = Math.max(0, cell.fire - dt2);
      cell.heat = 1;
      if (cell.fire === 0 && cell.material === "oil") {
        cell.material = "stone";
        dirty = true;
      }
      const heated = [
        [cell.cx + 1, cell.cy],
        [cell.cx - 1, cell.cy],
        [cell.cx, cell.cy + 1],
        [cell.cx, cell.cy - 1]
      ];
      for (const [cx, cy] of heated) {
        const neighbor = state.cells.get(cellKey(cx, cy));
        if (!neighbor) continue;
        neighbor.heat = Math.min(1, neighbor.heat + dt2 * 1.4);
      }
      const neighbors = [
        [cell.cx + 1, cell.cy],
        [cell.cx - 1, cell.cy],
        [cell.cx, cell.cy + 1],
        [cell.cx, cell.cy - 1]
      ];
      for (const [cx, cy] of neighbors) {
        const next = state.cells.get(cellKey(cx, cy));
        if (!next) continue;
        if (next.material === "water") {
          if (!nearbySteam(state, cx * TERRAIN_CELL, cy * TERRAIN_CELL) && state.steam.length < 48) {
            state.steam.push({ x: cx * TERRAIN_CELL + TERRAIN_CELL / 2, y: cy * TERRAIN_CELL + TERRAIN_CELL / 2, life: 6, max: 6 });
            if (!seen.has("steam")) {
              seen.add("steam");
              sendNotice(world, "\u6C34\u88AB\u70E7\u5F00\uFF1A\u84B8\u6C7D\u4F1A\u906E\u6321\u89C6\u7EBF\u5E76\u9020\u6210\u70EB\u4F24", "info");
            }
          }
          continue;
        }
        if (next.material === "oil" && next.fire <= 0 && world.rng.float(0, 1) < dt2 * 0.8) {
          next.fire = 4.5;
          next.heat = 1;
        }
      }
    }
    if (cell.material === "ice") {
      const cellCenterX = cell.cx * TERRAIN_CELL + TERRAIN_CELL / 2;
      const cellCenterY = cell.cy * TERRAIN_CELL + TERRAIN_CELL / 2;
      const crushed = heavyPoints.some(
        (p) => Math.abs(p.x - cellCenterX) < TERRAIN_CELL / 2 && Math.abs(p.y - cellCenterY) < TERRAIN_CELL / 2
      );
      if (crushed) {
        cell.melt += dt2 * 1.6;
        if (cell.melt >= 1.4) {
          cell.material = "water";
          cell.melt = 0;
          dirty = true;
          if (!seen.has("pressure")) {
            seen.add("pressure");
            sendNotice(world, "\u538B\u5F3A\uFF1A\u91CD\u7532\u5355\u4F4D\u8E29\u788E\u4E86\u8584\u51B0\uFF0C\u51B0\u9762\u53D8\u6210\u6C34", "info");
          }
        }
      }
      if (cell.heat > 0.55) {
        cell.melt += dt2 * cell.heat;
        if (cell.melt >= 1.4) {
          cell.material = "water";
          cell.melt = 0;
          cell.heat = 0.4;
          dirty = true;
          if (!seen.has("melt")) {
            seen.add("melt");
            sendNotice(world, "\u51B0\u9762\u878D\u5316\uFF1A\u6469\u64E6\u7CFB\u6570\u4E0A\u5347\uFF0C\u6ED1\u6B65\u660E\u663E\u53D8\u77ED", "info");
          }
        }
      }
    }
  }
  if (dirty) state.version += 1;
  state.tick += dt2;
  if (state.tick < 0.25) return;
  const tickDt = state.tick;
  state.tick = 0;
  for (const id of [...world.players.keys(), ...world.enemies.keys()]) {
    const transform = world.transforms.get(id);
    if (!transform) continue;
    const cell = cellAt(state, transform.x, transform.y);
    if (!cell) continue;
    let dps = 0;
    if (cell.fire > 0) dps += 16;
    if (cell.material === "stone" && cell.heat > 0.15) dps += 3 * cell.heat;
    if (dps <= 0) continue;
    if (world.players.has(id)) damagePlayer(world, dps * tickDt, id);
    else applyDamage(world, id, Math.max(1, dps * tickDt), { kind: "burn", silent: true });
  }
  for (const cloud of state.steam) cloud.life -= tickDt;
  for (let i = state.steam.length - 1; i >= 0; i -= 1) {
    if ((state.steam[i]?.life ?? 0) <= 0) state.steam.splice(i, 1);
  }
  if (state.steam.length > 0) {
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      for (const cloud of state.steam) {
        if (Math.hypot(transform.x - cloud.x, transform.y - cloud.y) < 52) {
          damagePlayer(world, Math.max(1, 2 * tickDt), id);
          break;
        }
      }
    }
  }
  for (const id of world.players.keys()) {
    const transform = world.transforms.get(id);
    if (!transform) continue;
    const biome = biomeAt(transform);
    let radiation = 0;
    for (const hazard of hazardsOf(biome)) {
      if (hazard.kind !== "lava") continue;
      const distance = Math.hypot(transform.x - hazard.x, transform.y - hazard.y) - hazard.radius;
      if (distance > 0 && distance < 300) radiation = Math.max(radiation, 6 * (1 - distance / 300));
    }
    if (radiation > 0) {
      damagePlayer(world, Math.max(1, radiation * tickDt), id);
      if (!seen.has("radiation")) {
        seen.add("radiation");
        sendNotice(world, "\u9760\u8FD1\u7194\u5CA9\u4F1A\u53D7\u8F90\u5C04\u70ED\uFF0C\u8DDD\u79BB\u8D8A\u8FD1\u6389\u8840\u8D8A\u5FEB", "info");
      }
    }
  }
}

// src/sim/props.ts
function createProps() {
  const props = [];
  let id = 1;
  const add = (kind, label, x, y, r, extra = {}) => {
    props.push({
      id: id++,
      kind,
      label,
      x,
      y,
      r,
      mass: kind === "crate" ? 8 : 999,
      hardness: kind === "pillar" ? 14 : kind === "crate" ? 6 : 4,
      metal: kind === "crate",
      on: false,
      powered: false,
      ...extra
    });
  };
  add("pillar", "\u5CA9\u67F1", 720, 300, 36);
  add("pillar", "\u5CA9\u67F1", 1080, 180, 32);
  add("crate", "\u94C1\u7BB1", 820, 360, 26, { metal: true });
  add("crate", "\u6728\u7BB1", 1060, 360, 24, { metal: false, mass: 6 });
  add("magnet", "\u7535\u78C1\u94C1", 1e3, 300, 28, { circuit: "parallel" });
  add("lever", "\u95F8\u5200 S1", 600, 180, 16, { circuit: "series", mode: "series" });
  add("lever", "\u95F8\u5200 S2", 660, 180, 16, { circuit: "series", mode: "series" });
  add("electrode", "\u7535\u6781 A", 700, 120, 18, { circuit: "series" });
  add("electrode", "\u7535\u6781 B", 780, 120, 18, { circuit: "series" });
  add("lever", "\u95F8\u5200 P1", 920, 180, 16, { circuit: "parallel", mode: "parallel" });
  add("lever", "\u95F8\u5200 P2", 980, 180, 16, { circuit: "parallel", mode: "parallel" });
  return props;
}
function createCircuits() {
  return /* @__PURE__ */ new Map([
    ["series", { mode: "series", powered: false, liveFor: 0, tripped: 0 }],
    ["parallel", { mode: "parallel", powered: false, liveFor: 0, tripped: 0 }]
  ]);
}
function nearestLever(world, x, y, range = 90) {
  let best = null;
  let bestDist = range;
  for (const prop of world.props) {
    if (prop.kind !== "lever") continue;
    const dist = Math.hypot(prop.x - x, prop.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = prop;
    }
  }
  return best;
}
function toggleLever(world, playerId) {
  const transform = world.transforms.get(playerId);
  if (!transform) return;
  const lever = nearestLever(world, transform.x, transform.y);
  if (!lever) {
    sendNotice(world, "\u9644\u8FD1\u6CA1\u6709\u95F8\u5200\uFF08\u8BD5\u9A8C\u573A\u5728\u57FA\u5730\u4E1C\u4FA7\uFF09", "info");
    return;
  }
  lever.on = !lever.on;
  const circuit = lever.circuit ? world.circuits.get(lever.circuit) : void 0;
  sendNotice(
    world,
    `${lever.label} ${lever.on ? "\u5408\u95F8" : "\u65AD\u5F00"}${circuit?.mode === "parallel" ? "\uFF08\u5E76\u8054\uFF1A\u4EFB\u4E00\u95F8\u5200\u5373\u53EF\u901A\u7535\uFF09" : "\uFF08\u4E32\u8054\uFF1A\u9700\u5168\u90E8\u5408\u95F8\uFF09"}`,
    "info"
  );
  if (!world.physicsSeen.has("lever")) {
    world.physicsSeen.add("lever");
    sendNotice(world, "\u7269\u7406\u56FE\u9274\uFF1A\u95F8\u5200\u63A7\u5236\u7535\u8DEF\uFF0C\u4E32\u8054\u65AD\u4E00\u8DEF\u5168\u65AD\uFF0C\u5E76\u8054\u4E92\u4E0D\u5F71\u54CD", "info");
  }
}
function propSystem(world, dt2) {
  const props = world.props;
  const circuits = world.circuits;
  const phys = world.config.physics;
  for (const [name, circuit] of circuits) {
    if (circuit.tripped > 0) {
      circuit.tripped = Math.max(0, circuit.tripped - dt2);
      circuit.powered = false;
      circuit.liveFor = 0;
      continue;
    }
    const levers = props.filter((prop) => prop.kind === "lever" && prop.circuit === name);
    const onCount = levers.filter((lever) => lever.on).length;
    const powered = circuit.mode === "series" ? levers.length > 0 && onCount === levers.length : onCount > 0;
    if (powered && !circuit.powered) circuit.liveFor = 0;
    circuit.powered = powered;
    if (powered) circuit.liveFor += dt2;
  }
  const liveCircuits = [...circuits.values()].filter((circuit) => circuit.powered).length;
  if (liveCircuits > phys.circuitBudget) {
    for (const circuit of circuits.values()) {
      circuit.tripped = 3;
      circuit.powered = false;
    }
    for (const prop of props) if (prop.kind === "lever") prop.on = false;
    if (!world.physicsSeen.has("overload")) {
      world.physicsSeen.add("overload");
      sendNotice(world, "\u7535\u529F\u7387\u8FC7\u8F7D\uFF1A\u5168\u573A\u8DF3\u95F8 3 \u79D2\uFF0C\u5408\u95F8\u524D\u5148\u51CF\u8D1F\u8F7D", "warn");
    }
  }
  for (const prop of props) {
    if (prop.kind === "lever") continue;
    prop.powered = prop.circuit ? circuits.get(prop.circuit)?.powered ?? false : false;
  }
  for (const prop of props) {
    if (prop.kind !== "magnet" || !prop.powered) continue;
    for (const crate of props) {
      if (crate.kind !== "crate" || !crate.metal) continue;
      const dx = prop.x - crate.x;
      const dy = prop.y - crate.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 200 || dist < prop.r + crate.r) continue;
      const step = Math.min(220 * dt2, dist - prop.r - crate.r);
      crate.x += dx / dist * step;
      crate.y += dy / dist * step;
      if (!world.physicsSeen.has("magnet")) {
        world.physicsSeen.add("magnet");
        sendNotice(world, "\u7535\u78C1\u94C1\u901A\u7535\uFF1A200px \u5185\u7684\u94C1\u7BB1\u88AB\u5438\u8FC7\u53BB", "info");
      }
    }
  }
  for (const prop of props) {
    if (prop.kind !== "electrode" || !prop.powered) continue;
    const liveFor = prop.circuit ? circuits.get(prop.circuit)?.liveFor ?? 0 : 0;
    const dps = Math.min(12, 3 + liveFor * 3);
    for (const id of [...world.players.keys(), ...world.enemies.keys()]) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      const wet = materialAt(world.terrain, transform.x, transform.y) === "water";
      const radius = wet ? 240 : 120;
      if (Math.hypot(transform.x - prop.x, transform.y - prop.y) > radius) continue;
      if (world.players.has(id)) damagePlayer(world, dps * dt2, id);
      else {
        const health = world.healths.get(id);
        if (health) health.hp = Math.max(0, health.hp - dps * dt2);
      }
    }
    if (!world.physicsSeen.has("arc")) {
      world.physicsSeen.add("arc");
      sendNotice(world, "\u7126\u8033\u70ED\uFF1A\u7AD9\u5728\u7535\u5F27\u91CC\u8D8A\u4E45\u4F24\u5BB3\u8D8A\u9AD8\uFF0C\u6E7F\u5730\u9762\u5BFC\u7535\u8303\u56F4\u7FFB\u500D", "info");
    }
  }
}
function resolvePropContacts(world, dt2) {
  const props = world.props;
  const ecs = world.ecs;
  for (const prop of props) {
    if (prop.kind === "lever" || prop.kind === "electrode") continue;
    for (const id of ecs.ids()) {
      const transform = world.transforms.get(id);
      const movement = world.movements.get(id);
      if (!transform || !movement) continue;
      const dx = transform.x - prop.x;
      const dy = transform.y - prop.y;
      const minDist = movement.radius + prop.r;
      const dist = Math.hypot(dx, dy) || 1e-4;
      if (dist >= minDist) continue;
      const overlap = minDist - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      const player = world.players.get(id);
      if (prop.kind === "crate") {
        const canPush = player ? player.stamina > 0.5 : false;
        const share = canPush ? Math.min(overlap, 6) : 0;
        if (canPush) {
          prop.x -= nx * share;
          prop.y -= ny * share;
          if (player) {
            player.stamina = Math.max(0, player.stamina - share * 0.18);
            player.staminaDelay = world.config.stamina.regenDelay;
          }
        }
        transform.x += nx * (overlap - share);
        transform.y += ny * (overlap - share);
        const clamp2 = clampToBounds({ x: prop.x, y: prop.y }, prop.r, world.bounds.x, world.bounds.y);
        prop.x = clamp2.x;
        prop.y = clamp2.y;
        if (!world.physicsSeen.has("crate")) {
          world.physicsSeen.add("crate");
          sendNotice(world, "\u529F\u4E0E\u529F\u7387\uFF1A\u63A8\u7BB1\u5B50\u6309\u8DDD\u79BB\u6D88\u8017\u4F53\u529B\uFF0C\u4F53\u529B\u89C1\u5E95\u5C31\u63A8\u4E0D\u52A8", "info");
        }
      } else {
        transform.x += nx * overlap;
        transform.y += ny * overlap;
      }
    }
  }
  void dt2;
}
function kineticContacts(world, dt2) {
  for (const [key, value] of world.contactCooldowns) {
    const next = value - dt2;
    if (next <= 0) world.contactCooldowns.delete(key);
    else world.contactCooldowns.set(key, next);
  }
  for (const id of world.players.keys()) {
    const transform = world.transforms.get(id);
    const velocity = world.velocities.get(id);
    const movement = world.movements.get(id);
    if (!transform || !velocity || !movement) continue;
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed < world.config.physics.kineticThreshold) continue;
    for (const enemyId of world.enemies.keys()) {
      const enemyTransform = world.transforms.get(enemyId);
      const enemyMovement = world.movements.get(enemyId);
      if (!enemyTransform || !enemyMovement) continue;
      if (Math.hypot(enemyTransform.x - transform.x, enemyTransform.y - transform.y) > movement.radius + enemyMovement.radius) {
        continue;
      }
      const key = id + ">" + enemyId;
      if (world.contactCooldowns.has(key)) continue;
      world.contactCooldowns.set(key, 0.5);
      const damage = 12e-5 * speed * speed;
      if (damage < 6) continue;
      const health = world.healths.get(enemyId);
      if (!health) continue;
      health.hp = Math.max(0, health.hp - damage);
      world.bus.emit("enemy:hit", { x: enemyTransform.x, y: enemyTransform.y, amount: damage, kind: "hit" });
      if (!world.physicsSeen.has("kinetic")) {
        world.physicsSeen.add("kinetic");
        sendNotice(world, "\u52A8\u80FD\u4F24\u5BB3\uFF1A\u901F\u5EA6\u8D8A\u5FEB\u649E\u51FB\u8D8A\u75BC\uFF0C\u4F24\u5BB3\u968F\u901F\u5EA6\u5E73\u65B9\u589E\u957F", "info");
      }
    }
  }
}

// src/sim/world.ts
function makeProjectile() {
  return {
    active: false,
    kind: "fireball",
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    life: 0,
    radius: 6,
    damage: 0,
    pierce: 0,
    penetration: 10,
    hitCount: 0,
    bounceLeft: 0,
    hitIds: [],
    explodeRadius: 0,
    explodeDamage: 0,
    chain: 0,
    chainFalloff: 0.7,
    splitAfter: 0,
    splitCount: 0,
    splitTimer: 0,
    homing: 0,
    ignite: 0,
    flammable: 0,
    corroding: 0,
    knockback: 0,
    spin: 0,
    scale: 1,
    angle: 0,
    boomerang: false,
    boomerangOut: 0,
    originX: 0,
    originY: 0,
    maxTravel: 0
  };
}
function makeArea() {
  return {
    active: false,
    kind: "pool",
    x: 0,
    y: 0,
    angle: 0,
    length: 0,
    width: 0,
    radius: 0,
    life: 0,
    maxLife: 1,
    dps: 0,
    tickTimer: 0,
    ignite: 0,
    damage: 0,
    applied: false,
    delay: 0,
    hostile: false
  };
}
function makeOrb() {
  return {
    active: false,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    value: 0,
    life: 0,
    attracted: false
  };
}
function makeNumber() {
  return { active: false, x: 0, y: 0, amount: 0, kind: "hit", life: 0, maxLife: 0.6 };
}
function createGameWorld(options) {
  const cfg = options.configOverride ?? config;
  const ecs = new Ecs();
  const seed = options.seed ?? cfg.rng.seed;
  const loadout = cfg.startLoadout;
  return {
    ecs,
    transforms: ecs.store("transform"),
    velocities: ecs.store("velocity"),
    movements: ecs.store("movement"),
    knockbacks: ecs.store("knockback"),
    healths: ecs.store("health"),
    enemies: ecs.store("enemy"),
    statuses: ecs.store("status"),
    players: ecs.store("player"),
    aims: ecs.store("aim"),
    input: {
      move: { x: 0, y: 0 },
      pointerLogical: { x: cfg.viewport.logicalWidth / 2, y: cfg.viewport.logicalHeight / 2 },
      aimWorld: { x: cfg.spawn.x, y: cfg.spawn.y },
      fireHeld: false,
      dodgePressed: false,
      ultPressed: false,
      shopPressed: false,
      wheel: 0,
      slotRequest: null,
      pointerInside: false,
      touchMode: false,
      sprint: false
    },
    seed,
    rng: createRng(seed),
    timers: new FrameTimers(),
    bus: new EventBus(),
    config: cfg,
    bounds: { x: cfg.world.width, y: cfg.world.height },
    registry: options.registry,
    progress: {
      unlocked: new Set(loadout.unlocked),
      kills: 0,
      spent: 0,
      upgrades: { hp: 0, speed: 0, damage: 0, stamina: 0, cooldown: 0, dodge: 0 },
      exploredChunks: /* @__PURE__ */ new Set(),
      bonfires: /* @__PURE__ */ new Set(),
      defeatedBosses: /* @__PURE__ */ new Set()
    },
    projectiles: [],
    areas: [],
    orbs: [],
    numbers: [],
    pools: {
      projectile: new Pool(makeProjectile, 200, cfg.combat.maxProjectiles),
      area: new Pool(makeArea, 32, 96),
      orb: new Pool(makeOrb, 60, cfg.combat.maxOrbs),
      number: new Pool(makeNumber, cfg.combat.maxDamageNumbers, cfg.combat.maxDamageNumbers)
    },
    spawnTimer: cfg.spawner.interval,
    wave: 0,
    elapsed: 0,
    biomeId: "ember",
    biomeName: biomeDef("ember").name,
    hazardTimer: 0,
    playerId: null,
    playerIds: [],
    remoteInputs: /* @__PURE__ */ new Map(),
    activeOwner: null,
    terrain: createTerrain(seed, cfg.world.width, cfg.world.height),
    props: createProps(),
    circuits: createCircuits(),
    physicsSeen: /* @__PURE__ */ new Set(),
    contactCooldowns: /* @__PURE__ */ new Map()
  };
}

// src/data/skills.json
var skills_default = [
  {
    id: "baguette_grill",
    name: "\u7099\u70E4\u6CD5\u68CD",
    school: "baguette",
    tier: "basic",
    price: 100,
    cooldown: 0.55,
    castTime: 0.12,
    damage: 20,
    behavior: "melee_arc",
    isUltimate: false,
    description: "\u524D\u65B9 90\xB0 \u6247\u5F62\u6325\u51FB\uFF0C\u9644\u5E26\u70B9\u71C3",
    tags: [
      "melee",
      "fire"
    ],
    arc: 90,
    range: 100,
    knockback: 70,
    ignite: 2,
    hits: 1
  },
  {
    id: "baguette_dual",
    name: "\u53CC\u6301\u6CD5\u68CD",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 0.95,
    castTime: 0.18,
    damage: 13,
    behavior: "melee_arc",
    isUltimate: false,
    description: "\u6325\u51FB\u53D8\u4E3A\u4E24\u6BB5\u8FDE\u51FB\uFF0C\u7B2C\u4E8C\u6BB5\u51FB\u9000",
    tags: [
      "melee",
      "fire"
    ],
    arc: 100,
    range: 105,
    knockback: 130,
    ignite: 2,
    hits: 2
  },
  {
    id: "baguette_boomerang",
    name: "\u6CD5\u68CD\u56DE\u65CB",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 1.5,
    castTime: 0.15,
    damage: 26,
    behavior: "boomerang",
    isUltimate: false,
    description: "\u6295\u63B7\u6CD5\u68CD\uFF0C\u98DE\u51FA\u540E\u56DE\u65CB\u8FD4\u56DE\uFF0C\u7A7F\u900F\u654C\u4EBA",
    tags: [
      "melee",
      "fire",
      "pierce"
    ],
    range: 430,
    speed: 520,
    radius: 15,
    pierce: 99,
    ignite: 1
  },
  {
    id: "baguette_butter",
    name: "\u9EC4\u6CB9\u706B\u6F06",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 3.2,
    castTime: 0.2,
    damage: 6,
    behavior: "mark",
    isUltimate: false,
    description: "\u7ED9\u76EE\u6807\u9644\u52A0\u300C\u6613\u71C3\u300D\u5C42\u6570\uFF0C\u5C42\u6570\u8D8A\u9AD8\u70B9\u71C3\u4F24\u5BB3\u8D8A\u9AD8",
    tags: [
      "fire",
      "debuff"
    ],
    arc: 40,
    range: 240,
    stacks: 3
  },
  {
    id: "heatgun_flamer",
    name: "\u706B\u7130\u55B7\u5C04\u5668",
    school: "heatgun",
    tier: "advanced",
    price: 300,
    cooldown: 0.1,
    castTime: 0,
    damage: 9,
    behavior: "flamethrower",
    isUltimate: false,
    description: "\u6301\u7EED\u9525\u5F62\u4F24\u5BB3\uFF0C\u8D8A\u4E45\u4F24\u5BB3\u8D8A\u9AD8\uFF0C\u6709\u300C\u8FC7\u70ED\u300D\u8D1F\u9762",
    tags: [
      "cone",
      "fire",
      "sustain"
    ],
    arc: 34,
    range: 235,
    dps: 36,
    tickRate: 0.1,
    overheat: 24,
    ignite: 2,
    stamina: 0
  },
  {
    id: "heatgun_bomb",
    name: "\u71C3\u70E7\u5F39",
    school: "heatgun",
    tier: "advanced",
    price: 300,
    cooldown: 2.2,
    castTime: 0.15,
    damage: 30,
    behavior: "lob_pool",
    isUltimate: false,
    description: "\u629B\u5C04\uFF0C\u843D\u5730\u5F62\u6210 4 \u79D2\u706B\u6C60",
    tags: [
      "aoe",
      "fire"
    ],
    radius: 92,
    speed: 470,
    duration: 4,
    dps: 26,
    ignite: 2
  },
  {
    id: "heatgun_rocket",
    name: "\u706B\u7BAD\u7B52",
    school: "heatgun",
    tier: "power",
    price: 800,
    cooldown: 2.6,
    castTime: 0.22,
    damage: 70,
    behavior: "rocket",
    isUltimate: false,
    description: "\u76F4\u7EBF\u9AD8\u901F\u5F39\uFF0C\u547D\u4E2D\u4EA7\u751F\u7206\u70B8\u4E0E\u51FB\u9000",
    tags: [
      "explosive",
      "fire"
    ],
    speed: 780,
    radius: 9,
    explodeRadius: 120,
    knockback: 220,
    ignite: 2,
    stamina: 10
  },
  {
    id: "heatgun_nail",
    name: "\u7194\u878D\u9489\u67AA",
    school: "heatgun",
    tier: "advanced",
    price: 300,
    cooldown: 0.8,
    castTime: 0.08,
    damage: 7,
    behavior: "nailgun",
    isUltimate: false,
    description: "\u9AD8\u9891\u4F4E\u4F24\u7A7F\u900F\u5F39\uFF0C\u53E0\u52A0\u300C\u7194\u8680\u300D\u51CF\u9632",
    tags: [
      "pierce",
      "debuff"
    ],
    speed: 950,
    radius: 5,
    pierce: 3,
    burst: 3,
    spread: 7,
    stamina: 2.2
  },
  {
    id: "heatgun_minigun",
    name: "\u8FC7\u70ED\u673A\u67AA",
    school: "heatgun",
    tier: "power",
    price: 800,
    cooldown: 0.2,
    castTime: 0,
    damage: 6,
    behavior: "minigun",
    isUltimate: false,
    description: "\u957F\u6309\u52A0\u901F\u5C04\u901F\uFF0C\u677E\u624B\u51B7\u5374\uFF0C\u8FC7\u70ED\u65F6\u81EA\u8EAB\u77ED\u6682\u6613\u4F24",
    tags: [
      "sustain",
      "fire"
    ],
    speed: 820,
    radius: 5,
    damageMult: 0.08,
    overheat: 30,
    spread: 6,
    stamina: 1.2
  },
  {
    id: "proj_fireball",
    name: "\u706B\u7403",
    school: "projectile",
    tier: "basic",
    price: 100,
    cooldown: 0.6,
    castTime: 0.1,
    damage: 18,
    behavior: "fireball",
    isUltimate: false,
    description: "\u57FA\u7840\u76F4\u7EBF\u5F39\uFF0C\u547D\u4E2D\u7206\u5F00\u5C0F\u8303\u56F4\u706B",
    tags: [
      "projectile",
      "fire"
    ],
    speed: 560,
    radius: 8,
    explodeRadius: 56,
    ignite: 2
  },
  {
    id: "proj_chain",
    name: "\u8FDE\u9501\u706B\u7403",
    school: "projectile",
    tier: "advanced",
    price: 300,
    cooldown: 1.1,
    castTime: 0.12,
    damage: 16,
    behavior: "chain",
    isUltimate: false,
    description: "\u547D\u4E2D\u540E\u5411\u6700\u8FD1\u654C\u4EBA\u5F39\u5C04 2 \u6B21\uFF0C\u4F24\u5BB3\u9012\u51CF",
    tags: [
      "projectile",
      "chain"
    ],
    speed: 520,
    radius: 8,
    chain: 2,
    chainFalloff: 0.7,
    ignite: 1,
    stamina: 2
  },
  {
    id: "proj_split",
    name: "\u5206\u88C2\u706B\u7403",
    school: "projectile",
    tier: "advanced",
    price: 300,
    cooldown: 1.6,
    castTime: 0.14,
    damage: 22,
    behavior: "split",
    isUltimate: false,
    description: "\u98DE\u884C 0.4 \u79D2\u540E\u5206\u88C2\u4E3A 3 \u679A\u5C0F\u5F39",
    tags: [
      "projectile",
      "aoe"
    ],
    speed: 480,
    radius: 9,
    splitAfter: 0.4,
    splitCount: 3,
    ignite: 1
  },
  {
    id: "proj_ghost",
    name: "\u9B3C\u706B\u8FFD\u8E2A",
    school: "projectile",
    tier: "power",
    price: 800,
    cooldown: 2.2,
    castTime: 0.18,
    damage: 13,
    behavior: "ghost",
    isUltimate: false,
    description: "\u7F13\u6162\u8FFD\u8E2A\uFF0C\u6301\u7EED\u5B58\u5728\uFF0C\u53EF\u540C\u65F6\u5B58\u5728 3 \u679A",
    tags: [
      "projectile",
      "homing"
    ],
    speed: 260,
    radius: 10,
    homing: 2.8,
    duration: 4.5,
    ignite: 1,
    stamina: 2
  },
  {
    id: "sorc_wall",
    name: "\u706B\u5899",
    school: "sorcery",
    tier: "advanced",
    price: 300,
    cooldown: 3.2,
    castTime: 0.2,
    damage: 26,
    behavior: "wall",
    isUltimate: false,
    description: "\u5728\u9F20\u6807\u65B9\u5411\u751F\u6210\u4E00\u9053\u6A2A\u5411\u706B\u5899\uFF0C\u963B\u6321\u5E76\u707C\u70E7",
    tags: [
      "area",
      "fire"
    ],
    length: 230,
    width: 36,
    duration: 4,
    dps: 26,
    ignite: 2,
    stamina: 3
  },
  {
    id: "sorc_meteor",
    name: "\u9668\u77F3\u672F",
    school: "sorcery",
    tier: "power",
    price: 800,
    cooldown: 4.5,
    castTime: 0.3,
    damage: 120,
    behavior: "meteor",
    isUltimate: false,
    description: "\u9F20\u6807\u4F4D\u7F6E\u5EF6\u8FDF 1.2 \u79D2\u540E\u843D\u9668\u77F3\uFF0C\u5927\u8303\u56F4\u9AD8\u4F24",
    tags: [
      "area",
      "burst"
    ],
    radius: 150,
    delay: 1.2,
    ignite: 3,
    stamina: 10
  },
  {
    id: "sorc_nova",
    name: "\u708E\u7206",
    school: "sorcery",
    tier: "advanced",
    price: 300,
    cooldown: 2.6,
    castTime: 0.16,
    damage: 42,
    behavior: "nova",
    isUltimate: false,
    description: "\u4EE5\u81EA\u8EAB\u4E3A\u4E2D\u5FC3\u7684\u73AF\u5F62\u7206\u53D1\uFF0C\u51FB\u9000",
    tags: [
      "area",
      "burst"
    ],
    radius: 165,
    knockback: 280,
    ignite: 2,
    stamina: 4
  },
  {
    id: "sorc_dash",
    name: "\u70C8\u7130\u51B2\u523A",
    school: "sorcery",
    tier: "advanced",
    price: 300,
    cooldown: 2.2,
    castTime: 0.05,
    damage: 22,
    behavior: "dash",
    isUltimate: false,
    description: "\u5411\u9F20\u6807\u65B9\u5411\u51B2\u523A\uFF0C\u8DEF\u5F84\u7559\u706B",
    tags: [
      "mobility",
      "fire"
    ],
    distance: 230,
    duration: 2,
    radius: 40,
    speed: 900,
    stamina: 12
  },
  {
    id: "sorc_shield",
    name: "\u706B\u7130\u62A4\u76FE",
    school: "sorcery",
    tier: "power",
    price: 800,
    cooldown: 12,
    castTime: 0.1,
    damage: 0,
    behavior: "shield",
    isUltimate: false,
    description: "\u5438\u6536\u4F24\u5BB3\uFF0C\u53D7\u51FB\u65F6\u5411\u5468\u56F4\u6E85\u5C04\u706B\u661F",
    tags: [
      "defense"
    ],
    shield: 85,
    duration: 6,
    sparks: 20
  },
  {
    id: "sorc_spikes",
    name: "\u7194\u5CA9\u55B7\u53D1",
    school: "sorcery",
    tier: "power",
    price: 800,
    cooldown: 3.6,
    castTime: 0.2,
    damage: 45,
    behavior: "spikes",
    isUltimate: false,
    description: "\u5728\u9F20\u6807\u4F4D\u7F6E\u5347\u8D77 3 \u9053\u5730\u523A\u72B6\u706B\u67F1",
    tags: [
      "area",
      "burst"
    ],
    radius: 44,
    delay: 0.2,
    count: 3,
    spread: 60,
    ignite: 2,
    stamina: 3
  },
  {
    id: "sorc_feather",
    name: "\u51E4\u51F0\u4E4B\u7FBD",
    school: "sorcery",
    tier: "power",
    price: 800,
    cooldown: 60,
    castTime: 0,
    damage: 60,
    behavior: "passive_revive",
    isUltimate: false,
    description: "\u53D7\u81F4\u547D\u4F24\u65F6\u81EA\u52A8\u89E6\u53D1\u4E00\u6B21\u590D\u6D3B\u7206\u70B8\uFF08\u88AB\u52A8\uFF0C\u5360\u69FD\u4F4D\uFF09",
    tags: [
      "passive",
      "defense"
    ],
    radius: 220,
    heal: 40
  },
  {
    id: "ult_firesky",
    name: "\u711A\u5929",
    school: "sorcery",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.3,
    damage: 34,
    behavior: "ult_rain",
    isUltimate: true,
    description: "\u5168\u5C4F\u706B\u96E8\u6301\u7EED 6 \u79D2\uFF0C\u654C\u4EBA\u5728\u706B\u4E2D\u6301\u7EED\u53D7\u4F24",
    tags: [
      "ultimate",
      "area"
    ],
    duration: 6,
    dps: 34
  },
  {
    id: "ult_baguette",
    name: "\u6CD5\u68CD\u5BA1\u5224",
    school: "baguette",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.4,
    damage: 90,
    behavior: "ult_baguettes",
    isUltimate: true,
    description: "\u53EC\u5524 12 \u6839\u5DE8\u578B\u6CD5\u68CD\u4ECE\u5929\u800C\u964D\u4F9D\u6B21\u7838\u51FB",
    tags: [
      "ultimate",
      "aoe"
    ],
    count: 12,
    radius: 78,
    duration: 2.4
  },
  {
    id: "ult_overload",
    name: "\u7194\u6838\u8D85\u8F7D",
    school: "heatgun",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.2,
    damage: 0,
    behavior: "ult_overdrive",
    isUltimate: true,
    description: "8 \u79D2\u5185\u6240\u6709\u6280\u80FD\u96F6\u51B7\u5374\u4E14\u4F24\u5BB3\u7FFB\u500D\uFF0C\u7ED3\u675F\u540E\u865A\u5F31",
    tags: [
      "ultimate",
      "buff"
    ],
    duration: 8,
    damageMult: 2
  },
  {
    id: "ult_rebirth",
    name: "\u51E4\u51F0\u6D85\u69C3",
    school: "sorcery",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.35,
    damage: 300,
    behavior: "ult_phoenix",
    isUltimate: true,
    description: "\u590D\u6D3B\u81EA\u8EAB\u5E76\u51C0\u5316\u5168\u5C4F\u654C\u4EBA\u8EAB\u4E0A\u7684\u706B\uFF0C\u9020\u6210\u603B\u7206\u53D1\u4F24\u5BB3",
    tags: [
      "ultimate",
      "burst"
    ],
    radius: 460,
    heal: 100
  },
  {
    id: "baguette_skewer",
    name: "\u8D64\u7130\u957F\u7B7E",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 1.15,
    castTime: 0.14,
    damage: 32,
    behavior: "spear",
    isUltimate: false,
    description: "\u9AD8\u901F\u8D2F\u7A7F\u957F\u7B7E\uFF0C\u53EF\u7A7F\u900F 4 \u540D\u654C\u4EBA",
    tags: [
      "melee",
      "pierce",
      "fire"
    ],
    speed: 760,
    radius: 7,
    pierce: 4,
    ignite: 2,
    stamina: 3
  },
  {
    id: "baguette_crouton",
    name: "\u7126\u9999\u9762\u5305\u96F7",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 2.2,
    castTime: 0.18,
    damage: 26,
    behavior: "lob_pool",
    isUltimate: false,
    description: "\u63B7\u51FA\u9762\u5305\u96F7\uFF0C\u843D\u70B9\u7206\u70B8\u5E76\u7559\u4E0B\u706B\u6C60",
    tags: [
      "area",
      "fire"
    ],
    radius: 82,
    duration: 3.2,
    dps: 14,
    delay: 0.45,
    ignite: 2,
    stamina: 3
  },
  {
    id: "baguette_guard",
    name: "\u849C\u9999\u9762\u5305\u76FE",
    school: "baguette",
    tier: "advanced",
    price: 300,
    cooldown: 10,
    castTime: 0.1,
    damage: 0,
    behavior: "shield",
    isUltimate: false,
    description: "\u4EE5\u70E4\u9762\u5305\u7247\u683C\u6321\uFF0C\u5438\u6536\u4F24\u5BB3\u5E76\u6E85\u5C04\u706B\u661F",
    tags: [
      "defense"
    ],
    shield: 60,
    duration: 5.5,
    sparks: 12
  },
  {
    id: "heatgun_scatter",
    name: "\u70EC\u706B\u9730\u5F39",
    school: "heatgun",
    tier: "advanced",
    price: 300,
    cooldown: 1.05,
    castTime: 0.12,
    damage: 14,
    behavior: "shotgun",
    isUltimate: false,
    description: "\u4E00\u6B21\u55B7\u5C04 6 \u679A\u6247\u5F62\u5F39\u4E38\uFF0C\u8FD1\u8DDD\u79BB\u5168\u989D\u547D\u4E2D",
    tags: [
      "burst",
      "fire"
    ],
    count: 6,
    spread: 28,
    speed: 640,
    radius: 5,
    ignite: 1,
    stamina: 4
  },
  {
    id: "heatgun_mine",
    name: "\u71C3\u7D20\u5730\u96F7",
    school: "heatgun",
    tier: "advanced",
    price: 300,
    cooldown: 2.4,
    castTime: 0.16,
    damage: 55,
    behavior: "lob_pool",
    isUltimate: false,
    description: "\u90E8\u7F72\u5EF6\u8FDF\u5F15\u7206\u7684\u5730\u96F7\uFF0C\u7206\u70B8\u540E\u7559\u4E0B\u71C3\u70E7\u533A",
    tags: [
      "area",
      "explosive"
    ],
    radius: 92,
    duration: 3.5,
    dps: 10,
    delay: 0.7,
    ignite: 3,
    stamina: 4
  },
  {
    id: "heatgun_cutter",
    name: "\u7194\u5207\u5C04\u7EBF",
    school: "heatgun",
    tier: "power",
    price: 500,
    cooldown: 1.8,
    castTime: 0.2,
    damage: 42,
    behavior: "beam",
    isUltimate: false,
    description: "\u77AC\u53D1\u5207\u5272\u5C04\u7EBF\uFF0C\u8D2F\u7A7F\u76F4\u7EBF\u4E0A\u7684\u6240\u6709\u654C\u4EBA",
    tags: [
      "beam",
      "pierce"
    ],
    length: 430,
    width: 28,
    ignite: 2,
    stamina: 6
  },
  {
    id: "proj_lance",
    name: "\u70BD\u7130\u957F\u77DB",
    school: "projectile",
    tier: "advanced",
    price: 500,
    cooldown: 1.5,
    castTime: 0.14,
    damage: 55,
    behavior: "spear",
    isUltimate: false,
    description: "\u9AD8\u4F24\u4F4E\u901F\u957F\u77DB\uFF0C\u7A7F\u900F\u6574\u6761\u6218\u7EBF",
    tags: [
      "projectile",
      "pierce"
    ],
    speed: 900,
    radius: 8,
    pierce: 5,
    ignite: 2,
    stamina: 5
  },
  {
    id: "proj_comet",
    name: "\u5F57\u661F\u5F39",
    school: "projectile",
    tier: "power",
    price: 800,
    cooldown: 2.6,
    castTime: 0.2,
    damage: 66,
    behavior: "rocket",
    isUltimate: false,
    description: "\u62D6\u5C3E\u5F57\u661F\uFF0C\u547D\u4E2D\u540E\u7206\u70B8\u5E76\u51FB\u9000\u5468\u56F4\u654C\u4EBA",
    tags: [
      "explosive",
      "fire"
    ],
    speed: 680,
    radius: 10,
    explodeRadius: 135,
    knockback: 190,
    ignite: 2,
    stamina: 8
  },
  {
    id: "proj_swarm",
    name: "\u8424\u706B\u7FA4",
    school: "projectile",
    tier: "advanced",
    price: 300,
    cooldown: 1.6,
    castTime: 0.12,
    damage: 11,
    behavior: "split",
    isUltimate: false,
    description: "\u53D1\u5C04\u540E\u4F1A\u5206\u88C2\u6210 5 \u679A\u8FFD\u8E2A\u8424\u706B",
    tags: [
      "projectile",
      "split"
    ],
    speed: 460,
    radius: 6,
    splitAfter: 0.38,
    splitCount: 5,
    ignite: 1,
    stamina: 3
  },
  {
    id: "sorc_ray",
    name: "\u9633\u708E\u5C04\u7EBF",
    school: "sorcery",
    tier: "power",
    price: 500,
    cooldown: 2.2,
    castTime: 0.24,
    damage: 70,
    behavior: "beam",
    isUltimate: false,
    description: "\u51DD\u805A\u9633\u708E\uFF0C\u6CBF\u7784\u51C6\u65B9\u5411\u8D2F\u7A7F\u5E76\u70B9\u71C3\u654C\u4EBA",
    tags: [
      "beam",
      "burst"
    ],
    length: 540,
    width: 34,
    ignite: 3,
    stamina: 7
  },
  {
    id: "sorc_halo",
    name: "\u70BD\u73AF",
    school: "sorcery",
    tier: "advanced",
    price: 300,
    cooldown: 2.1,
    castTime: 0.16,
    damage: 40,
    behavior: "nova",
    isUltimate: false,
    description: "\u4EE5\u81EA\u8EAB\u4E3A\u4E2D\u5FC3\u7684\u73AF\u5F62\u51B2\u51FB\u5E76\u51FB\u9000\u654C\u4EBA",
    tags: [
      "area",
      "defense"
    ],
    radius: 195,
    knockback: 130,
    ignite: 2,
    stamina: 4
  },
  {
    id: "sorc_beam",
    name: "\u7070\u70EC\u8679\u5438",
    school: "sorcery",
    tier: "advanced",
    price: 300,
    cooldown: 2.8,
    castTime: 0.2,
    damage: 36,
    behavior: "beam",
    isUltimate: false,
    description: "\u707C\u70E7\u76F4\u7EBF\u4E0A\u7684\u654C\u4EBA\u5E76\u56DE\u590D\u751F\u547D",
    tags: [
      "beam",
      "sustain"
    ],
    length: 360,
    width: 24,
    ignite: 2,
    heal: 10,
    stamina: 4
  },
  {
    id: "ult_meteorstorm",
    name: "\u6D41\u661F\u98CE\u66B4",
    school: "sorcery",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.35,
    damage: 40,
    behavior: "ult_rain",
    isUltimate: true,
    description: "8 \u79D2\u6D41\u661F\u706B\u96E8\uFF0C\u8986\u76D6\u8303\u56F4\u66F4\u5E7F\u3001\u9891\u7387\u66F4\u9AD8",
    tags: [
      "ultimate",
      "area"
    ],
    duration: 8,
    dps: 40,
    radius: 660
  },
  {
    id: "ult_supernova",
    name: "\u8D85\u65B0\u661F",
    school: "sorcery",
    tier: "ultimate",
    price: 2e3,
    cooldown: 0,
    castTime: 0.5,
    damage: 380,
    behavior: "ult_supernova",
    isUltimate: true,
    description: "\u5F15\u7206\u81EA\u8EAB\u5468\u56F4\uFF0C\u9020\u6210\u5DE8\u989D\u4F24\u5BB3\u5E76\u77ED\u6682\u65E0\u654C",
    tags: [
      "ultimate",
      "burst"
    ],
    radius: 520,
    ignite: 4,
    shield: 60
  }
];

// src/data/skills.ts
var skills = skills_default;
var byId = /* @__PURE__ */ new Map();
for (const skill of skills) byId.set(skill.id, skill);
var skillDataById = byId;

// src/skills/helpers.ts
function spawnProjectile(world, opts) {
  const p = world.pools.projectile.acquire();
  if (!p) return null;
  p.kind = opts.kind;
  p.x = opts.x;
  p.y = opts.y;
  p.prevX = opts.x;
  p.prevY = opts.y;
  p.speed = opts.speed;
  p.vx = Math.cos(opts.angle) * opts.speed;
  p.vy = Math.sin(opts.angle) * opts.speed;
  p.angle = opts.angle;
  p.life = opts.life ?? 1.6;
  p.radius = opts.radius ?? 7;
  p.damage = opts.damage;
  p.pierce = opts.pierce ?? 0;
  p.penetration = opts.penetration ?? config.physics.penetrationBase;
  p.hitCount = 0;
  p.bounceLeft = opts.bounce ?? 0;
  p.hitIds.length = 0;
  p.explodeRadius = opts.explodeRadius ?? 0;
  p.explodeDamage = opts.explodeDamage ?? 0;
  p.chain = opts.chain ?? 0;
  p.chainFalloff = opts.chainFalloff ?? 0.7;
  p.splitAfter = opts.splitAfter ?? 0;
  p.splitCount = opts.splitCount ?? 0;
  p.splitTimer = 0;
  p.homing = opts.homing ?? 0;
  p.ignite = opts.ignite ?? 0;
  p.flammable = opts.flammable ?? 0;
  p.corroding = opts.corroding ?? 0;
  p.knockback = opts.knockback ?? 0;
  p.spin = opts.spin ?? 0;
  p.scale = opts.scale ?? 1;
  p.boomerang = opts.boomerang ?? false;
  p.boomerangOut = 0;
  p.originX = opts.x;
  p.originY = opts.y;
  p.maxTravel = opts.maxTravel ?? 0;
  p.ownerId = opts.ownerId ?? world.activeOwner ?? null;
  world.projectiles.push(p);
  return p;
}
function spawnArea(world, opts) {
  const a = world.pools.area.acquire();
  if (!a) return null;
  a.kind = opts.kind;
  a.x = opts.x;
  a.y = opts.y;
  a.angle = opts.angle ?? 0;
  a.length = opts.length ?? 0;
  a.width = opts.width ?? 0;
  a.radius = opts.radius ?? 0;
  a.life = opts.life;
  a.maxLife = opts.life;
  a.dps = opts.dps ?? 0;
  a.tickTimer = 0;
  a.ignite = opts.ignite ?? 0;
  a.damage = opts.damage ?? 0;
  a.applied = false;
  a.delay = opts.delay ?? 0;
  a.hostile = opts.hostile ?? false;
  a.ownerId = opts.ownerId ?? world.activeOwner ?? null;
  world.areas.push(a);
  return a;
}
function nearestEnemy(world, from, maxDistance, exclude) {
  let best = null;
  for (const id of world.enemies.keys()) {
    if (exclude?.has(id)) continue;
    const t = world.transforms.get(id);
    const health = world.healths.get(id);
    if (!t || !health || health.hp <= 0) continue;
    const distance = Math.hypot(t.x - from.x, t.y - from.y);
    if (distance > maxDistance) continue;
    if (!best || distance < best.distance) best = { id, x: t.x, y: t.y, distance };
  }
  return best;
}
function coneDamage(world, origin, aim, arcDeg, range, damage, options) {
  const halfArc = arcDeg * Math.PI / 360;
  let hits = 0;
  for (const id of world.enemies.keys()) {
    const t = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!t || !movement) continue;
    const distance = Math.hypot(t.x - origin.x, t.y - origin.y);
    if (distance > range + movement.radius) continue;
    const diff = Math.abs(angleBetween(origin, t) - angleBetween(origin, aim));
    const wrapped = Math.min(diff, Math.PI * 2 - diff);
    if (wrapped > halfArc) continue;
    applyDamage(world, id, damage, {
      ...options,
      ownerId: options.ownerId ?? world.activeOwner ?? null,
      dir: { x: t.x - origin.x, y: t.y - origin.y }
    });
    hits += 1;
  }
  return hits;
}
function circleDamage(world, center, radius, damage, options) {
  let hits = 0;
  for (const id of world.enemies.keys()) {
    const t = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!t || !movement) continue;
    const distance = Math.hypot(t.x - center.x, t.y - center.y);
    if (distance > radius + movement.radius) continue;
    applyDamage(world, id, damage, {
      ...options,
      ownerId: options.ownerId ?? world.activeOwner ?? null,
      dir: { x: t.x - center.x, y: t.y - center.y }
    });
    hits += 1;
  }
  return hits;
}
function applyStatus(world, id, options) {
  const statuses = world.statuses.get(id);
  if (!statuses) return;
  if (options.ignite) statuses.burning = Math.max(statuses.burning, options.ignite);
  if (options.flammable) statuses.flammable = Math.min(5, statuses.flammable + options.flammable);
  if (options.corroding) statuses.corroding = Math.min(5, statuses.corroding + options.corroding);
}
function playerSnapshot(world) {
  const id = world.playerId;
  if (id === null) return null;
  const t = world.transforms.get(id);
  if (!t) return null;
  return { id, x: t.x, y: t.y };
}

// src/skills/behaviors/baguette.ts
function castMeleeArc(ctx, data) {
  const { world, origin, aim } = ctx;
  const hits = data.hits ?? 1;
  const range = data.range ?? 100;
  const arc = data.arc ?? 90;
  const damage = data.damage;
  for (let i = 0; i < hits; i += 1) {
    const strike = () => {
      spawnArea(world, {
        kind: "slash",
        x: origin.x,
        y: origin.y,
        angle: Math.atan2(aim.y - origin.y, aim.x - origin.x),
        length: range,
        width: arc,
        life: 0.18
      });
      const knock = i === hits - 1 ? data.knockback ?? 0 : (data.knockback ?? 0) * 0.4;
      coneDamage(world, origin, aim, arc, range, damage, {
        ownerId: ctx.caster,
        ignite: data.ignite,
        knockback: knock,
        fromPlayer: true,
        kind: "hit"
      });
    };
    if (i === 0) strike();
    else world.timers.after(i * 0.16, strike);
  }
}
function castBoomerang(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const range = data.range ?? 430;
  spawnProjectile(world, {
    kind: "boomerang",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 520,
    damage: data.damage,
    radius: data.radius ?? 15,
    life: 3,
    pierce: data.pierce ?? 99,
    ignite: data.ignite,
    knockback: 60,
    boomerang: true,
    maxTravel: range,
    spin: 18,
    scale: 1.1
  });
}
function castMark(ctx, data) {
  const { world, origin, aim } = ctx;
  const arc = data.arc ?? 40;
  const range = data.range ?? 240;
  spawnArea(world, {
    kind: "slash",
    x: origin.x,
    y: origin.y,
    angle: Math.atan2(aim.y - origin.y, aim.x - origin.x),
    length: range,
    width: arc,
    life: 0.22
  });
  for (const id of world.enemies.keys()) {
    const t = world.transforms.get(id);
    if (!t) continue;
    const distance = Math.hypot(t.x - origin.x, t.y - origin.y);
    if (distance > range) continue;
    const spread = Math.abs(Math.atan2(t.y - origin.y, t.x - origin.x) - Math.atan2(aim.y - origin.y, aim.x - origin.x));
    if (Math.min(spread, Math.PI * 2 - spread) > arc * Math.PI / 360) continue;
    applyStatus(world, id, { flammable: data.stacks ?? 3, ignite: 1 });
  }
}

// src/skills/behaviors/heatgun.ts
function addOverheat(ctx, amount) {
  const id = ctx.caster;
  const player = ctx.world.players.get(id);
  if (!player) return;
  player.overheat = Math.min(100, player.overheat + amount);
  if (player.overheat >= 100) {
    player.overheatLock = true;
    player.weakTimer = Math.max(player.weakTimer, 3);
  }
}
function castFlamethrower(ctx, data) {
  const { world, origin, aim } = ctx;
  const arc = data.arc ?? 34;
  const range = data.range ?? 235;
  const tick = data.tickRate ?? 0.1;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnArea(world, {
    kind: "slash",
    x: origin.x,
    y: origin.y,
    angle,
    length: range,
    width: arc,
    life: 0.12
  });
  coneDamage(world, origin, aim, arc, range, (data.dps ?? 36) * tick, {
    ignite: data.ignite,
    fromPlayer: true,
    silent: true,
    kind: "burn"
  });
  addOverheat(ctx, (data.overheat ?? 24) * tick);
}
function castLobPool(ctx, data) {
  const { world, origin, aim } = ctx;
  const distance = clamp(Math.hypot(aim.x - origin.x, aim.y - origin.y), 80, 560);
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const landing = { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance };
  spawnArea(world, {
    kind: "pool",
    x: landing.x,
    y: landing.y,
    radius: data.radius ?? 92,
    life: data.duration ?? 4,
    dps: data.dps ?? 26,
    ignite: data.ignite,
    delay: 0.35
  });
}
function castRocket(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: "rocket",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 780,
    damage: data.damage,
    radius: data.radius ?? 9,
    life: 2.2,
    explodeRadius: data.explodeRadius ?? 120,
    explodeDamage: data.damage,
    ignite: data.ignite,
    knockback: data.knockback ?? 220,
    scale: 1
  });
}
function castNailgun(ctx, data) {
  const { world, origin, aim } = ctx;
  const baseAngle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const burst = data.burst ?? 3;
  const spread = (data.spread ?? 7) * Math.PI / 180;
  for (let i = 0; i < burst; i += 1) {
    const offset = burst === 1 ? 0 : (i / (burst - 1) - 0.5) * spread;
    spawnProjectile(world, {
      kind: "nail",
      x: origin.x,
      y: origin.y,
      angle: baseAngle + offset,
      speed: data.speed ?? 950,
      damage: data.damage,
      radius: data.radius ?? 5,
      life: 0.9,
      pierce: data.pierce ?? 3,
      corroding: 1
    });
  }
}
function castMinigun(ctx, data) {
  const { world, origin, aim } = ctx;
  const spread = (data.spread ?? 6) * Math.PI / 180;
  const jitter = world.rng.float(-spread / 2, spread / 2);
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x) + jitter;
  spawnProjectile(world, {
    kind: "nail",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 820,
    damage: data.damage,
    radius: data.radius ?? 5,
    life: 0.8,
    pierce: 1
  });
  addOverheat(ctx, (data.overheat ?? 30) * 0.05);
}

// src/skills/behaviors/projectile.ts
function castFireball(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: "fireball",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 560,
    damage: data.damage,
    radius: data.radius ?? 8,
    life: 1.4,
    explodeRadius: data.explodeRadius ?? 0,
    explodeDamage: data.explodeRadius ? data.damage * 0.6 : 0,
    ignite: data.ignite
  });
}
function castChain(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: "fireball",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 520,
    damage: data.damage,
    radius: data.radius ?? 8,
    life: 1.3,
    chain: data.chain ?? 2,
    chainFalloff: data.chainFalloff ?? 0.7,
    ignite: data.ignite
  });
}
function castSplit(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: "fireball",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 480,
    damage: data.damage,
    radius: data.radius ?? 9,
    life: 1.4,
    splitAfter: data.splitAfter ?? 0.4,
    splitCount: data.splitCount ?? 3,
    ignite: data.ignite,
    scale: 1.15
  });
}
function castGhost(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: "ghost",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 260,
    damage: data.damage,
    radius: data.radius ?? 10,
    life: data.duration ?? 4.5,
    homing: data.homing ?? 2.8,
    pierce: 2,
    ignite: data.ignite,
    scale: 1.05
  });
}
function castShotgun(ctx, data) {
  const { world, origin, aim } = ctx;
  const base = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const count = data.count ?? 6;
  const spread = (data.spread ?? 28) * Math.PI / 180;
  for (let i = 0; i < count; i += 1) {
    const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * spread;
    spawnProjectile(world, {
      kind: "fireball",
      x: origin.x,
      y: origin.y,
      angle: base + offset,
      speed: data.speed ?? 640,
      damage: data.damage,
      radius: data.radius ?? 5,
      life: 0.62,
      ignite: data.ignite,
      scale: 0.82
    });
  }
}
function castSpear(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  spawnProjectile(world, {
    kind: data.id.startsWith("baguette") ? "baguette" : "nail",
    x: origin.x,
    y: origin.y,
    angle,
    speed: data.speed ?? 820,
    damage: data.damage,
    radius: data.radius ?? 7,
    life: 1.1,
    pierce: data.pierce ?? 4,
    ignite: data.ignite,
    spin: 0.4,
    scale: 1.05
  });
}

// src/skills/behaviors/sorcery.ts
function castWall(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const distance = 120;
  const center = { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance };
  spawnArea(world, {
    kind: "wall",
    x: center.x,
    y: center.y,
    angle: angle + Math.PI / 2,
    length: data.length ?? 230,
    width: data.width ?? 36,
    life: data.duration ?? 4,
    dps: data.dps ?? 26,
    ignite: data.ignite
  });
}
function castMeteor(ctx, data) {
  const { world, aim } = ctx;
  spawnArea(world, {
    kind: "meteor",
    x: aim.x,
    y: aim.y,
    radius: data.radius ?? 150,
    life: 0.55,
    damage: data.damage,
    ignite: data.ignite,
    delay: data.delay ?? 1.2
  });
}
function castNova(ctx, data) {
  const { world, origin } = ctx;
  const radius = data.radius ?? 165;
  spawnArea(world, {
    kind: "slash",
    x: origin.x,
    y: origin.y,
    angle: 0,
    length: radius,
    width: 360,
    life: 0.28
  });
  circleDamage(world, origin, radius, data.damage, {
    ignite: data.ignite,
    knockback: data.knockback ?? 0,
    fromPlayer: true
  });
}
function castDash(ctx, data) {
  const { world, origin, aim } = ctx;
  const player = { id: ctx.caster, x: origin.x, y: origin.y };
  const distance = data.distance ?? 230;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const start = { x: player.x, y: player.y };
  const end = clampToBounds(
    { x: start.x + Math.cos(angle) * distance, y: start.y + Math.sin(angle) * distance },
    world.config.player.radius,
    world.bounds.x,
    world.bounds.y
  );
  const transform = world.transforms.get(player.id);
  if (transform) {
    transform.prevX = end.x;
    transform.prevY = end.y;
    transform.x = end.x;
    transform.y = end.y;
  }
  const dashAngle = angle;
  spawnArea(world, {
    kind: "dash",
    x: (start.x + end.x) / 2,
    y: (start.y + end.y) / 2,
    angle: dashAngle,
    length: distance,
    width: 26,
    life: 0.35
  });
  spawnArea(world, {
    kind: "pool",
    x: start.x,
    y: start.y,
    radius: data.radius ?? 40,
    life: data.duration ?? 2,
    dps: 18,
    ignite: 1
  });
  for (const id of world.enemies.keys()) {
    const enemyT = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!enemyT || !movement) continue;
    const distanceToSegment = pointSegmentDistance(enemyT, start, end);
    if (distanceToSegment > (data.radius ?? 40) + movement.radius) continue;
    applyDamage(world, id, data.damage, { ignite: 2, fromPlayer: true });
    applyKnockback(world, id, { x: enemyT.x - start.x, y: enemyT.y - start.y }, 80);
  }
}
function castShield(ctx, data) {
  const { world } = ctx;
  const id = ctx.caster;
  const player = world.players.get(id);
  if (!player) return;
  player.shield = Math.max(player.shield, data.shield ?? 80);
  player.shieldTimer = data.duration ?? 6;
  const t = world.transforms.get(id);
  if (t) spawnArea(world, { kind: "telegraph", x: t.x, y: t.y, radius: 62, life: 0.35 });
}
function castSpikes(ctx, data) {
  const { world, origin, aim } = ctx;
  const count = data.count ?? 3;
  const spread = (data.spread ?? 60) * Math.PI / 180;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const perpendicular = angle + Math.PI / 2;
  const radius = data.radius ?? 44;
  for (let i = 0; i < count; i += 1) {
    const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2 * 90;
    const x = aim.x + Math.cos(perpendicular) * offset;
    const y = aim.y + Math.sin(perpendicular) * offset;
    spawnArea(world, {
      kind: "pillar",
      x,
      y,
      radius,
      life: 0.5,
      damage: data.damage,
      ignite: data.ignite,
      delay: (data.delay ?? 0.2) + i * ((data.spread ?? 60) * 1e-3)
    });
  }
}
function castPassiveRevive(ctx, data) {
  const id = ctx.caster;
  const player = ctx.world.players.get(id);
  if (player) player.reviveReady = true;
  void data;
}
function pointSegmentDistance(point, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = point.x - a.x;
  const apy = point.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby) / lengthSq));
  const dx = a.x + abx * t - point.x;
  const dy = a.y + aby * t - point.y;
  return Math.hypot(dx, dy);
}
function castBeam(ctx, data) {
  const { world, origin, aim } = ctx;
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  const length = data.length ?? 420;
  const width = data.width ?? 26;
  spawnArea(world, {
    kind: "beam",
    x: origin.x + Math.cos(angle) * length / 2,
    y: origin.y + Math.sin(angle) * length / 2,
    angle,
    length,
    width,
    life: 0.24
  });
  const end = { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length };
  for (const id of world.enemies.keys()) {
    const t = world.transforms.get(id);
    const m = world.movements.get(id);
    if (!t || !m) continue;
    if (pointSegmentDistance(t, origin, end) > width / 2 + m.radius) continue;
    applyDamage(world, id, data.damage, {
      ignite: data.ignite,
      fromPlayer: true,
      kind: "burn",
      dir: { x: Math.cos(angle), y: Math.sin(angle) }
    });
  }
  if (data.heal && data.heal > 0) {
    const player = world.players.get(ctx.caster);
    if (player) player.hp = Math.min(player.maxHp, player.hp + data.heal);
  }
}

// src/skills/behaviors/ultimate.ts
function castUltRain(ctx, data) {
  const { world } = ctx;
  const center = ctx.origin;
  spawnArea(world, {
    kind: "rain",
    x: center.x,
    y: center.y,
    radius: data.radius ?? 720,
    life: data.duration ?? 6,
    dps: data.dps ?? 34,
    ignite: 2
  });
}
function castUltBaguettes(ctx, data) {
  const { world, aim } = ctx;
  const count = data.count ?? 12;
  const duration = data.duration ?? 2.4;
  for (let i = 0; i < count; i += 1) {
    const delay = i * duration / count;
    world.timers.after(delay, () => {
      const angle = world.rng.float(0, Math.PI * 2);
      const distance = world.rng.float(0, 320);
      spawnArea(world, {
        kind: "pillar",
        x: aim.x + Math.cos(angle) * distance,
        y: aim.y + Math.sin(angle) * distance,
        radius: data.radius ?? 78,
        life: 0.6,
        damage: data.damage,
        ignite: 2,
        delay: 0.25,
        ownerId: ctx.caster
      });
    });
  }
}
function castUltOverdrive(ctx, data) {
  const { world } = ctx;
  const id = ctx.caster;
  const player = world.players.get(id);
  if (!player) return;
  const duration = data.duration ?? 8;
  player.overdrive = duration;
  const transform = world.transforms.get(id);
  if (transform) {
    spawnArea(world, { kind: "telegraph", x: transform.x, y: transform.y, radius: 90, life: 0.5 });
  }
  world.timers.after(duration, () => {
    const current = world.players.get(id);
    if (current) current.weakTimer = Math.max(current.weakTimer, 3);
  });
}
function castUltPhoenix(ctx, data) {
  const { world } = ctx;
  const id = ctx.caster;
  const player = world.players.get(id);
  if (!player) return;
  const transform = world.transforms.get(id);
  if (!transform) return;
  player.hp = player.maxHp;
  player.invulnerable = Math.max(player.invulnerable, 0.6);
  spawnArea(world, {
    kind: "telegraph",
    x: transform.x,
    y: transform.y,
    radius: data.radius ?? 460,
    life: 0.6
  });
  for (const enemyId of world.enemies.keys()) {
    const statuses = world.statuses.get(enemyId);
    if (statuses) {
      statuses.burning = 0;
      statuses.flammable = 0;
    }
  }
  circleDamage(world, transform, data.radius ?? 460, data.damage, {
    fromPlayer: true,
    knockback: 320,
    kind: "explosion"
  });
}
function castUltSupernova(ctx, data) {
  const { world } = ctx;
  const id = ctx.caster;
  const player = world.players.get(id);
  const transform = world.transforms.get(id);
  if (!player || !transform) return;
  const radius = data.radius ?? 520;
  spawnArea(world, { kind: "telegraph", x: transform.x, y: transform.y, radius, life: 0.7 });
  circleDamage(world, transform, radius, data.damage, {
    fromPlayer: true,
    ignite: data.ignite,
    knockback: 420,
    kind: "explosion"
  });
  player.shield = Math.max(player.shield, data.shield ?? 60);
  player.shieldTimer = Math.max(player.shieldTimer, 5);
  player.invulnerable = Math.max(player.invulnerable, 0.8);
}

// src/skills/registry.ts
var behaviorTable = {
  melee_arc: castMeleeArc,
  boomerang: castBoomerang,
  mark: castMark,
  flamethrower: castFlamethrower,
  lob_pool: castLobPool,
  rocket: castRocket,
  nailgun: castNailgun,
  minigun: castMinigun,
  fireball: castFireball,
  chain: castChain,
  split: castSplit,
  ghost: castGhost,
  wall: castWall,
  meteor: castMeteor,
  nova: castNova,
  dash: castDash,
  shield: castShield,
  spikes: castSpikes,
  passive_revive: castPassiveRevive,
  ult_rain: castUltRain,
  ult_baguettes: castUltBaguettes,
  ult_overdrive: castUltOverdrive,
  ult_phoenix: castUltPhoenix,
  shotgun: castShotgun,
  spear: castSpear,
  beam: castBeam,
  ult_supernova: castUltSupernova
};
function buildRegistry() {
  const registry2 = /* @__PURE__ */ new Map();
  for (const data of skillDataById.values()) {
    const behavior = behaviorTable[data.behavior];
    if (!behavior) throw new Error(`\u6280\u80FD ${data.id} \u7F3A\u5C11\u884C\u4E3A\u5B9E\u73B0: ${data.behavior}`);
    registry2.set(data.id, { data, fire: (ctx) => behavior(ctx, data) });
  }
  return registry2;
}

// src/sim/upgrades.ts
function upgradeLevel(world, kind) {
  return world.progress.upgrades[kind];
}
function syncUpgrades(world) {
  const hpLevel = upgradeLevel(world, "hp");
  const speedLevel = upgradeLevel(world, "speed");
  const damageLevel = upgradeLevel(world, "damage");
  const staminaLevel = upgradeLevel(world, "stamina");
  const cooldownLevel = upgradeLevel(world, "cooldown");
  const dodgeLevel = upgradeLevel(world, "dodge");
  const baseMaxHp = world.config.player.maxHp;
  const baseMaxStamina = world.config.stamina.max;
  for (const id of world.playerIds) {
    const player = world.players.get(id);
    const movement = world.movements.get(id);
    if (!player || !movement) continue;
    player.maxHp = baseMaxHp + world.config.upgrades.hp.step * hpLevel;
    if (player.hp > 0) player.hp = Math.min(player.maxHp, player.hp);
    movement.speed = world.config.player.speed * (1 + world.config.upgrades.speed.stepPercent * speedLevel);
    player.damageMult = 1 + world.config.upgrades.damage.stepPercent * damageLevel;
    player.staminaMax = baseMaxStamina + world.config.upgrades.stamina.step * staminaLevel;
    player.stamina = Math.min(player.staminaMax, Math.max(0, player.stamina));
    player.cooldownMult = Math.max(0.4, 1 - world.config.upgrades.cooldown.stepPercent * cooldownLevel);
    player.dodgeCooldownMult = Math.max(0.35, 1 - world.config.upgrades.dodge.stepPercent * dodgeLevel);
  }
}

// src/sim/spawn.ts
function spawnPlayer(world, position) {
  const id = createPlayerEntity(world, position, false);
  world.playerId = id;
  return id;
}
function createPlayerEntity(world, position, remote) {
  const id = world.ecs.create();
  const spawnPos = position ?? { x: config.base.spawn.x, y: config.base.spawn.y };
  const loadout = config.startLoadout;
  const transform = {
    x: spawnPos.x,
    y: spawnPos.y,
    prevX: spawnPos.x,
    prevY: spawnPos.y,
    angle: 0,
    prevAngle: 0
  };
  const velocity = { x: 0, y: 0 };
  const knockback = { x: 0, y: 0 };
  const movement = { speed: config.player.speed, radius: config.player.radius };
  const player = {
    level: config.player.startingLevel,
    xp: 0,
    xpToNextLevel: config.player.xpToNextLevel,
    hp: config.player.maxHp,
    maxHp: config.player.maxHp,
    shield: 0,
    shieldTimer: 0,
    activeSlot: 0,
    slots: [loadout.slots[0] ?? null, loadout.slots[1] ?? null, loadout.slots[2] ?? null],
    ultimate: loadout.ultimate,
    ultimateCharge: 0,
    cooldowns: {},
    castTimer: 0,
    pendingSkill: null,
    invulnerable: 0,
    dodgeCooldown: 0,
    dodgeTimer: 0,
    dodgeDir: { x: 0, y: 0 },
    overheat: 0,
    overheatLock: false,
    overdrive: 0,
    weakTimer: 0,
    ultTimer: 0,
    kills: 0,
    deaths: 0,
    minigunSpin: 0,
    reviveReady: false,
    stamina: config.stamina.max,
    staminaMax: config.stamina.max,
    staminaDelay: 0,
    damageMult: 1,
    cooldownMult: 1,
    dodgeCooldownMult: 1,
    teleportCooldown: 0,
    noticeCooldown: 0,
    remote,
    biome: "ember",
    envSlow: 1
  };
  const aim = { x: spawnPos.x + 1, y: spawnPos.y };
  world.transforms.set(id, transform);
  world.velocities.set(id, velocity);
  world.knockbacks.set(id, knockback);
  world.movements.set(id, movement);
  world.players.set(id, player);
  world.aims.set(id, aim);
  world.playerIds.push(id);
  if (hasFeather(world, player)) player.reviveReady = true;
  syncUpgrades(world);
  world.bus.emit("player:spawn", { id });
  return id;
}
function spawnEnemy(world, type, x, y) {
  const data = enemyData(type);
  const id = world.ecs.create();
  const transform = {
    x,
    y,
    prevX: x,
    prevY: y,
    angle: world.rng.float(0, Math.PI * 2),
    prevAngle: 0
  };
  const velocity = { x: 0, y: 0 };
  const knockback = { x: 0, y: 0 };
  const movement = { speed: data.speed, radius: data.radius };
  const health = { hp: data.hp, maxHp: data.hp };
  const statuses = { burning: 0, flammable: 0, corroding: 0, burnOwner: null };
  const enemy = {
    type,
    state: "idle",
    timer: 0,
    attackCooldown: world.rng.float(0, 0.6),
    hurt: 0,
    phase: 0
  };
  world.transforms.set(id, transform);
  world.velocities.set(id, velocity);
  world.knockbacks.set(id, knockback);
  world.movements.set(id, movement);
  world.healths.set(id, health);
  world.statuses.set(id, statuses);
  world.enemies.set(id, enemy);
  return id;
}
function hasFeather(world, player) {
  return player.slots.some((slotId) => {
    if (!slotId) return false;
    return world.registry.get(slotId)?.data.behavior === "passive_revive";
  });
}

// src/sim/player-input.ts
function controlInput(world, id) {
  if (id === world.playerId) {
    return {
      move: world.input.move,
      aimWorld: world.input.aimWorld,
      fireHeld: world.input.fireHeld,
      dodgePressed: world.input.dodgePressed,
      ultPressed: world.input.ultPressed,
      sprint: world.input.sprint
    };
  }
  return world.remoteInputs.get(id) ?? {
    move: { x: 0, y: 0 },
    aimWorld: { x: 0, y: 0 },
    fireHeld: false,
    dodgePressed: false,
    ultPressed: false,
    sprint: false
  };
}
function consumeDodge(world, id) {
  if (id === world.playerId) {
    const pressed = world.input.dodgePressed;
    world.input.dodgePressed = false;
    return pressed;
  }
  const remote = world.remoteInputs.get(id);
  if (!remote || !remote.dodgePressed) return false;
  remote.dodgePressed = false;
  return true;
}

// src/sim/systems/player.ts
function approach(value, target, maxDelta) {
  if (value < target) return Math.min(target, value + maxDelta);
  return Math.max(target, value - maxDelta);
}
function playerSystem(world, dt2) {
  for (const id of world.playerIds) updatePlayer(world, id, dt2);
}
function updatePlayer(world, id, dt2) {
  const player = world.players.get(id);
  const transform = world.transforms.get(id);
  const velocity = world.velocities.get(id);
  const movement = world.movements.get(id);
  if (!player || !transform || !velocity || !movement) return;
  if (player.hp <= 0) {
    handleDeath(world, id, player, transform);
    return;
  }
  const cfg = world.config;
  const staminaCfg = cfg.stamina;
  const inBase = isInBase(world, transform);
  const input = controlInput(world, id);
  const aim = input.aimWorld;
  const dodgeCfg = cfg.player.dodge;
  if (inBase && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + cfg.base.healPerSecond * dt2);
  }
  if (consumeDodge(world, id)) {
    if (player.dodgeCooldown <= 0 && player.dodgeTimer <= 0) {
      if (player.stamina < staminaCfg.dodgeCost) {
        if (!player.remote) sendNotice(world, "\u4F53\u529B\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u95EA\u907F");
      } else {
        player.stamina -= staminaCfg.dodgeCost;
        player.staminaDelay = staminaCfg.regenDelay;
        const dir = normalize({ x: aim.x - transform.x, y: aim.y - transform.y });
        const fallback = input.move;
        player.dodgeDir = dir.x === 0 && dir.y === 0 ? { x: fallback.x, y: fallback.y } : dir;
        if (player.dodgeDir.x === 0 && player.dodgeDir.y === 0) player.dodgeDir = { x: 1, y: 0 };
        player.dodgeTimer = dodgeCfg.duration;
        player.dodgeCooldown = dodgeCfg.cooldown * player.dodgeCooldownMult;
        player.invulnerable = Math.max(player.invulnerable, dodgeCfg.invulnerable);
        world.bus.emit("player:dodge", { x: transform.x, y: transform.y });
      }
    }
  }
  const hasInput = input.move.x !== 0 || input.move.y !== 0;
  if (player.dodgeTimer > 0) {
    player.dodgeTimer = Math.max(0, player.dodgeTimer - dt2);
    const speed = dodgeCfg.distance / dodgeCfg.duration;
    velocity.x = player.dodgeDir.x * speed;
    velocity.y = player.dodgeDir.y * speed;
  } else {
    const sprinting = Boolean(input.sprint && hasInput && player.stamina > 0);
    if (sprinting) {
      player.stamina = Math.max(0, player.stamina - staminaCfg.sprintDrainPerSecond * dt2);
      player.staminaDelay = staminaCfg.regenDelay;
    }
    const material = materialAt(world.terrain, transform.x, transform.y);
    const speed = movement.speed * (sprinting ? staminaCfg.sprintMultiplier : 1) * gripOf(material);
    const friction = frictionOf(material);
    const phys = cfg.physics;
    if (hasInput) {
      const accel = phys.accel * Math.max(0.18, friction);
      velocity.x = approach(velocity.x, input.move.x * speed, accel * dt2);
      velocity.y = approach(velocity.y, input.move.y * speed, accel * dt2);
    } else {
      const base = phys.feel === "hardcore" ? phys.brakeHardcore : phys.brakeArcade;
      const brake = base * friction;
      velocity.x = approach(velocity.x, 0, brake * dt2);
      velocity.y = approach(velocity.y, 0, brake * dt2);
    }
  }
  if (player.staminaDelay > 0) {
    player.staminaDelay = Math.max(0, player.staminaDelay - dt2);
  } else if (player.stamina < player.staminaMax) {
    const rate = inBase ? staminaCfg.baseRegenPerSecond : staminaCfg.regenPerSecond;
    player.stamina = Math.min(player.staminaMax, player.stamina + rate * dt2);
  }
}
function handleDeath(world, id, player, transform) {
  const featherId = player.slots.find((slotId) => {
    if (!slotId) return false;
    return world.registry.get(slotId)?.data.behavior === "passive_revive";
  });
  if (player.reviveReady && featherId) {
    player.reviveReady = false;
    const feather = world.registry.get(featherId)?.data;
    const healPercent = feather?.heal ?? 40;
    const radius = feather?.radius ?? 220;
    const damage = feather?.damage ?? 60;
    player.hp = Math.max(1, Math.round(player.maxHp * healPercent / 100));
    player.invulnerable = 1.4;
    player.cooldowns[featherId] = feather?.cooldown ?? 60;
    circleDamage(world, transform, radius, damage, {
      fromPlayer: true,
      ignite: 2,
      knockback: 260,
      kind: "explosion"
    });
    pushNumber(world, transform.x, transform.y - 30, damage, "explosion");
    if (!player.remote) sendNotice(world, "\u51E4\u51F0\u4E4B\u7FBD\u751F\u6548\uFF1A\u590D\u6D3B", "info");
    return;
  }
  const penalty = world.config.economy.deathXpPenalty;
  player.deaths += 1;
  player.xp = Math.floor(player.xp * (1 - penalty));
  player.hp = player.maxHp;
  player.shield = 0;
  player.shieldTimer = 0;
  player.overheat = 0;
  player.overheatLock = false;
  player.overdrive = 0;
  player.weakTimer = 0;
  player.dodgeTimer = 0;
  player.stamina = player.staminaMax;
  player.staminaDelay = 0;
  player.invulnerable = 1.5;
  const index = Math.max(0, world.playerIds.indexOf(id));
  const angle = index * 1.2;
  const spawn = clampToBounds(
    {
      x: config.base.spawn.x + Math.cos(angle) * (index === 0 ? 0 : 36),
      y: config.base.spawn.y + Math.sin(angle) * (index === 0 ? 0 : 36)
    },
    world.config.player.radius,
    world.bounds.x,
    world.bounds.y
  );
  transform.x = spawn.x;
  transform.y = spawn.y;
  transform.prevX = spawn.x;
  transform.prevY = spawn.y;
  for (const enemyId of world.enemies.keys()) {
    const enemyTransform = world.transforms.get(enemyId);
    if (!enemyTransform) continue;
    if (Math.hypot(enemyTransform.x - spawn.x, enemyTransform.y - spawn.y) < 280) {
      world.ecs.destroy(enemyId);
    }
  }
  world.bus.emit("player:death", { id });
  if (!player.remote) sendNotice(world, "\u4F60\u5012\u4E0B\u4E86\uFF1A\u5728\u57FA\u5730\u590D\u6D3B", "warn");
}

// src/sim/systems/movement.ts
function movementSystem(world, dt2) {
  const { bounds } = world;
  const decay = Math.exp(-world.config.combat.knockbackDecay * dt2);
  for (const id of world.ecs.ids()) {
    const transform = world.transforms.get(id);
    const velocity = world.velocities.get(id);
    const movement = world.movements.get(id);
    if (!transform || !velocity || !movement) continue;
    const knockback = world.knockbacks.get(id);
    transform.prevX = transform.x;
    transform.prevY = transform.y;
    transform.prevAngle = transform.angle;
    const player = world.players.get(id);
    const slow = player ? player.envSlow : 1;
    let next = clampToBounds(
      {
        x: transform.x + (velocity.x * slow + (knockback?.x ?? 0)) * dt2,
        y: transform.y + (velocity.y * slow + (knockback?.y ?? 0)) * dt2
      },
      movement.radius,
      bounds.x,
      bounds.y
    );
    if (world.enemies.has(id)) next = clampOutsideBase(world, next, movement.radius);
    transform.x = next.x;
    transform.y = next.y;
    if (knockback) {
      knockback.x *= decay;
      knockback.y *= decay;
      if (Math.abs(knockback.x) < 1) knockback.x = 0;
      if (Math.abs(knockback.y) < 1) knockback.y = 0;
    }
  }
}

// src/physics/bodies.ts
function bodyMass(world, id, radius, isPlayer) {
  const cfg = world.config.physics;
  if (isPlayer) return cfg.playerMass;
  const type = world.enemies.get(id)?.type;
  if (type) {
    const data = enemyData(type);
    if (typeof data.mass === "number") return Math.max(0.2, data.mass * cfg.enemyMassBase);
  }
  const m = cfg.enemyMassBase * (radius / 14) * (radius / 14);
  return Math.max(0.35, m);
}
function applyRadialImpulse(world, x, y, radius) {
  const cfg = world.config.physics;
  if (!cfg.enabled || radius <= 0) return;
  if (cfg.selfDamage !== "off") {
    const playerScale = cfg.selfDamage === "full" ? 1 : 0.5;
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      const dx = transform.x - x;
      const dy = transform.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;
      const falloff = Math.pow(1 - dist / radius, 1 + cfg.impulseFalloff);
      const force = Math.min(cfg.impulseMax, cfg.explosionImpulse * falloff) / cfg.playerMass * playerScale;
      if (force < 1) continue;
      const dir = dist < 1e-3 ? { x: 1, y: 0 } : { x: dx / dist, y: dy / dist };
      applyImpulse(world, id, dir, force);
    }
  }
  for (const id of world.enemies.keys()) {
    const transform = world.transforms.get(id);
    const movement = world.movements.get(id);
    if (!transform || !movement) continue;
    const dx = transform.x - x;
    const dy = transform.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;
    const falloff = 1 - dist / radius;
    const mass = bodyMass(world, id, movement.radius, false);
    const shaped = Math.pow(falloff, 1 + cfg.impulseFalloff);
    const force = Math.min(cfg.impulseMax, cfg.explosionImpulse * shaped) / mass;
    if (force < 1) continue;
    const dir = dist < 1e-3 ? { x: 1, y: 0 } : { x: dx / dist, y: dy / dist };
    applyImpulse(world, id, dir, force);
  }
}
function applyImpulse(world, id, dir, force) {
  const kb = world.knockbacks.get(id);
  if (!kb) return;
  kb.x += dir.x * force;
  kb.y += dir.y * force;
}

// src/physics/sweep.ts
function segmentCircleHit(ax, ay, bx, by, cx, cy, radius) {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;
  if (fx * fx + fy * fy <= radius * radius) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrt = Math.sqrt(disc);
  const t = (-b - sqrt) / (2 * a);
  if (t < 0 || t > 1) return null;
  return t;
}

// src/sim/systems/projectiles.ts
function projectileSystem(world, dt2) {
  for (const p of world.projectiles) {
    if (!p.active) continue;
    p.prevX = p.x;
    p.prevY = p.y;
    steer(world, p, dt2, ownerPoint(world, p.ownerId));
    if (!p.active) continue;
    p.x += p.vx * dt2;
    p.y += p.vy * dt2;
    p.spin += 18 * dt2;
    p.life -= dt2;
    if (p.splitAfter > 0) {
      p.splitTimer += dt2;
      if (p.splitTimer >= p.splitAfter) {
        splitProjectile(world, p);
        releaseProjectile(world, p);
        continue;
      }
    }
    if (p.life <= 0) {
      if (p.explodeRadius > 0) explode(world, p.x, p.y, p.explodeRadius, p.explodeDamage, p.ignite, p.knockback, p.ownerId ?? null);
      releaseProjectile(world, p);
      continue;
    }
    if (p.x < 0 || p.y < 0 || p.x > world.bounds.x || p.y > world.bounds.y) {
      releaseProjectile(world, p);
      continue;
    }
    for (const prop of world.props) {
      if (prop.kind === "lever" || prop.kind === "electrode") continue;
      if (p.penetration >= prop.hardness) continue;
      const propHit = segmentCircleHit(p.prevX, p.prevY, p.x, p.y, prop.x, prop.y, prop.r + p.radius);
      if (propHit === null) continue;
      world.bus.emit("fx:spark", { x: p.x, y: p.y, angle: p.angle + Math.PI, power: 1 });
      releaseProjectile(world, p);
      break;
    }
    if (!p.active) continue;
    const hits = [];
    for (const id of world.enemies.keys()) {
      if (p.hitIds.includes(id)) continue;
      const t = world.transforms.get(id);
      const movement = world.movements.get(id);
      if (!t || !movement) continue;
      const hitT = segmentCircleHit(
        p.prevX,
        p.prevY,
        p.x,
        p.y,
        t.x,
        t.y,
        p.radius + movement.radius
      );
      if (hitT === null) continue;
      hits.push({ id, t: hitT });
    }
    hits.sort((a, b) => a.t - b.t);
    const phys = world.config.physics;
    let released = false;
    for (const hit of hits) {
      if (p.hitCount >= phys.maxPierceTargets) break;
      const id = hit.id;
      p.hitIds.push(id);
      const target = world.transforms.get(id);
      const enemy = world.enemies.get(id);
      const hardness = enemy ? enemyData(enemy.type).hardness ?? 0 : 0;
      const armorMult = hardness > 0 ? Math.max(0.35, p.penetration / (p.penetration + hardness)) : 1;
      const orderMult = Math.pow(phys.pierceDamageFalloff, p.hitCount);
      let dealtDamage = p.damage * armorMult * orderMult;
      let bounced = false;
      if (hardness > 0 && p.bounceLeft > 0 && target) {
        const contactX = p.prevX + (p.x - p.prevX) * hit.t;
        const contactY = p.prevY + (p.y - p.prevY) * hit.t;
        const nx = contactX - target.x;
        const ny = contactY - target.y;
        const len = Math.hypot(nx, ny) || 1;
        const ux = nx / len;
        const uy = ny / len;
        const vLen = Math.hypot(p.vx, p.vy) || 1;
        const vx = p.vx / vLen;
        const vy = p.vy / vLen;
        const cosIncidence = Math.abs(vx * ux + vy * uy);
        if (cosIncidence < Math.sin(phys.grazeAngle)) {
          const dot = vx * ux + vy * uy;
          const rx = vx - 2 * dot * ux;
          const ry = vy - 2 * dot * uy;
          p.angle = Math.atan2(ry, rx);
          p.vx = Math.cos(p.angle) * p.speed;
          p.vy = Math.sin(p.angle) * p.speed;
          p.damage *= phys.bounceDamage;
          p.bounceLeft -= 1;
          dealtDamage *= phys.bounceDamage;
          bounced = true;
          world.bus.emit("fx:spark", { x: p.x, y: p.y, angle: p.angle, power: 1.2 });
        }
      }
      const dealt = applyDamage(world, id, dealtDamage, {
        ownerId: p.ownerId ?? null,
        ignite: p.ignite,
        flammable: p.flammable,
        corroding: p.corroding,
        knockback: p.knockback,
        dir: { x: p.vx, y: p.vy },
        fromPlayer: true
      });
      p.hitCount += 1;
      if (bounced) {
        continue;
      }
      if (p.explodeRadius > 0) {
        explode(world, p.x, p.y, p.explodeRadius, p.explodeDamage, p.ignite, p.knockback, p.ownerId ?? null);
      }
      if (p.chain > 0) {
        chainProjectile(world, p, id, dealt);
      }
      if (p.boomerang) {
        p.speed *= phys.pierceSpeedFalloff;
        p.vx = Math.cos(p.angle) * p.speed;
        p.vy = Math.sin(p.angle) * p.speed;
        continue;
      }
      p.pierce -= 1;
      const spent = p.pierce < 0 || p.hitCount >= phys.maxPierceTargets;
      if (spent) {
        releaseProjectile(world, p);
        released = true;
        break;
      }
      p.speed *= phys.pierceSpeedFalloff;
      p.vx = Math.cos(p.angle) * p.speed;
      p.vy = Math.sin(p.angle) * p.speed;
    }
    void released;
  }
  for (let i = world.projectiles.length - 1; i >= 0; i -= 1) {
    const p = world.projectiles[i];
    if (p && !p.active) world.projectiles.splice(i, 1);
  }
}
function steer(world, p, dt2, player) {
  if (p.homing > 0) {
    const target = nearestEnemy(world, p, 340, new Set(p.hitIds));
    if (target) {
      const desired = Math.atan2(target.y - p.y, target.x - p.x);
      p.angle = rotateToward(p.angle, desired, p.homing * dt2);
    }
  }
  if (p.boomerang) {
    p.boomerangOut += Math.hypot(p.vx, p.vy) * dt2;
    if (p.boomerangOut > p.maxTravel) {
      if (player) {
        const desired = angleBetween(p, player);
        p.angle = rotateToward(p.angle, desired, 10 * dt2);
        if (Math.hypot(player.x - p.x, player.y - p.y) < 26) {
          releaseProjectile(world, p);
          return;
        }
      }
    }
  }
  p.vx = Math.cos(p.angle) * p.speed;
  p.vy = Math.sin(p.angle) * p.speed;
}
function rotateToward(current, target, maxStep) {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}
function explode(world, x, y, radius, damage, ignite, knockback, ownerId) {
  world.bus.emit("fx:explosion", { x, y, radius, power: Math.max(1, radius / 90) });
  circleDamage(world, { x, y }, radius, damage, {
    fromPlayer: true,
    ownerId,
    ignite,
    knockback,
    kind: "explosion"
  });
  applyRadialImpulse(world, x, y, radius);
  if (ignite > 0) igniteAt(world, x, y, radius);
  const mode = world.config.physics.selfDamage;
  if (mode !== "off") {
    const scale = mode === "full" ? 1 : 0.5;
    for (const id of world.players.keys()) {
      const transform = world.transforms.get(id);
      if (!transform) continue;
      const dist = Math.hypot(transform.x - x, transform.y - y);
      if (dist > radius) continue;
      const falloff = 1 - dist / radius;
      damagePlayer(world, damage * scale * falloff, id);
    }
  }
}
function ownerPoint(world, ownerId) {
  if (ownerId == null) return playerSnapshot(world);
  const transform = world.transforms.get(ownerId);
  return transform ? { x: transform.x, y: transform.y } : playerSnapshot(world);
}
function chainProjectile(world, source, hitId, dealt) {
  const from = world.transforms.get(hitId);
  if (!from) return;
  const next = nearestEnemy(world, from, 340, new Set(source.hitIds));
  if (!next) return;
  const angle = Math.atan2(next.y - from.y, next.x - from.x);
  const p = world.pools.projectile.acquire();
  if (!p) return;
  p.kind = "fireball";
  p.x = from.x;
  p.y = from.y;
  p.prevX = from.x;
  p.prevY = from.y;
  p.speed = source.speed;
  p.angle = angle;
  p.vx = Math.cos(angle) * p.speed;
  p.vy = Math.sin(angle) * p.speed;
  p.life = 1;
  p.radius = source.radius;
  p.damage = dealt * source.chainFalloff;
  p.pierce = 0;
  p.hitIds.length = 0;
  p.explodeRadius = 0;
  p.explodeDamage = 0;
  p.chain = source.chain - 1;
  p.chainFalloff = source.chainFalloff;
  p.splitAfter = 0;
  p.splitCount = 0;
  p.splitTimer = 0;
  p.homing = 0;
  p.ignite = source.ignite;
  p.flammable = 0;
  p.corroding = 0;
  p.knockback = 0;
  p.spin = 0;
  p.scale = 0.9;
  p.boomerang = false;
  p.boomerangOut = 0;
  p.originX = from.x;
  p.originY = from.y;
  p.maxTravel = 0;
  p.ownerId = source.ownerId ?? null;
  world.projectiles.push(p);
}
function splitProjectile(world, source) {
  const count = Math.max(1, source.splitCount);
  const baseAngle = Math.atan2(source.vy, source.vx);
  for (let i = 0; i < count; i += 1) {
    const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * (35 * Math.PI / 180);
    const angle = baseAngle + offset;
    const p = world.pools.projectile.acquire();
    if (!p) return;
    p.kind = "fireball";
    p.x = source.x;
    p.y = source.y;
    p.prevX = p.x;
    p.prevY = p.y;
    p.speed = source.speed;
    p.angle = angle;
    p.vx = Math.cos(angle) * p.speed;
    p.vy = Math.sin(angle) * p.speed;
    p.life = 0.9;
    p.radius = source.radius * 0.75;
    p.damage = source.damage * 0.6;
    p.pierce = 0;
    p.hitIds.length = 0;
    p.explodeRadius = 0;
    p.explodeDamage = 0;
    p.chain = 0;
    p.chainFalloff = 0.7;
    p.splitAfter = 0;
    p.splitCount = 0;
    p.splitTimer = 0;
    p.homing = 0;
    p.ignite = source.ignite;
    p.flammable = 0;
    p.corroding = 0;
    p.knockback = 0;
    p.spin = 0;
    p.scale = 0.7;
    p.boomerang = false;
    p.boomerangOut = 0;
    p.originX = p.x;
    p.originY = p.y;
    p.maxTravel = 0;
    p.ownerId = source.ownerId ?? null;
    world.projectiles.push(p);
  }
}
function releaseProjectile(world, p) {
  world.pools.projectile.release(p);
}

// .env-check.mts
var registry = buildRegistry();
var dt = 1 / 60;
function makeWorld() {
  const world = createGameWorld({ registry });
  spawnPlayer(world, { x: 1200, y: 1200 });
  return world;
}
function findCell(world, material, near) {
  let best = null;
  let bestDist = Infinity;
  for (const cell of world.terrain.cells.values()) {
    if (cell.material !== material) continue;
    if (material === "ice") {
      const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
      if (around.some(([dx, dy]) => world.terrain.cells.get(cellKey(cell.cx + dx, cell.cy + dy))?.material !== "ice")) continue;
    }
    const x = cell.cx * TERRAIN_CELL + TERRAIN_CELL / 2;
    const y = cell.cy * TERRAIN_CELL + TERRAIN_CELL / 2;
    const d = near ? Math.hypot(x - near.x, y - near.y) : 0;
    if (d < bestDist) {
      bestDist = d;
      best = { cx: cell.cx, cy: cell.cy };
    }
  }
  return best;
}
{
  for (const material of ["stone", "ice"]) {
    const world = makeWorld();
    const id = world.playerId;
    const t = world.transforms.get(id);
    const v = world.velocities.get(id);
    let x0 = 1200, y0 = 1200;
    if (material === "stone") {
      let found = false;
      for (let gy = 600; gy < 3e3 && !found; gy += 160) {
        for (let gx = 600; gx < 3e3 && !found; gx += 160) {
          if (materialAt(world.terrain, gx, gy) === "stone") {
            x0 = gx;
            y0 = gy;
            found = true;
          }
        }
      }
    }
    if (material === "ice") {
      const cell = findCell(world, "ice");
      if (cell) {
        x0 = cell.cx * TERRAIN_CELL + 80;
        y0 = cell.cy * TERRAIN_CELL + 80;
      }
    }
    t.x = x0;
    t.y = y0;
    v.x = 240;
    v.y = 0;
    console.log("friction start material=", materialAt(world.terrain, x0, y0));
    const startX = t.x;
    let frames = 0;
    while (Math.abs(v.x) > 1 && frames < 600) {
      playerSystem(world, dt);
      movementSystem(world, dt);
      frames += 1;
    }
    console.log("friction", material, "slide=", (t.x - startX).toFixed(1), "ms=", (frames * dt * 1e3).toFixed(0));
  }
}
{
  const world = makeWorld();
  const cell = findCell(world, "oil");
  if (cell) {
    const x = cell.cx * TERRAIN_CELL + 80;
    const y = cell.cy * TERRAIN_CELL + 80;
    igniteAt(world, x, y, 120);
    let maxFire = 0;
    for (let i = 0; i < 300; i += 1) {
      terrainSystem(world, dt);
      const fires = [...world.terrain.cells.values()].filter((c) => c.fire > 0).length;
      maxFire = Math.max(maxFire, fires);
    }
    const after = [...world.terrain.cells.values()].filter((c) => c.fire > 0).length;
    console.log("fire spread max=", maxFire, "after 5s=", after, "oil left=", [...world.terrain.cells.values()].filter((c) => c.material === "oil").length);
  }
}
{
  const world = makeWorld();
  const cell = findCell(world, "ice");
  if (cell) {
    const neighbor = world.terrain.cells.get(cellKey(cell.cx + 1, cell.cy));
    if (neighbor) {
      neighbor.material = "oil";
      neighbor.fire = 8;
    }
    const x = cell.cx * TERRAIN_CELL + 80;
    const y = cell.cy * TERRAIN_CELL + 80;
    for (let i = 0; i < 600; i += 1) terrainSystem(world, dt);
    console.log("ice material now=", materialAt(world.terrain, x, y));
  }
}
{
  const world = makeWorld();
  const cell = findCell(world, "ice");
  if (cell) {
    const key = cellKey(cell.cx, cell.cy);
    const target = world.terrain.cells.get(key);
    target.material = "water";
    const neighbor = world.terrain.cells.get(cellKey(cell.cx + 1, cell.cy));
    if (neighbor) {
      neighbor.material = "oil";
      neighbor.fire = 6;
      for (let i = 0; i < 300; i += 1) terrainSystem(world, dt);
      console.log("steam clouds=", world.terrain.steam.length, "water left=", world.terrain.cells.get(key)?.material);
    }
  }
}
{
  const hazard = hazardsOf("caldera").find((h) => h.kind === "lava");
  console.log("lava deep at 30%=", lavaDepthAt(hazard, hazard.radius * 0.3), "shallow at 90%=", lavaDepthAt(hazard, hazard.radius * 0.9));
}
{
  const world = makeWorld();
  const hazard = hazardsOf("rift").find((h) => h.kind === "lava");
  const id = world.playerId;
  const t = world.transforms.get(id);
  t.x = hazard.x + hazard.radius + 120;
  t.y = hazard.y;
  console.log("radiation biome/pos", biomeAt(t), t.x.toFixed(0));
  const hp0 = world.players.get(id).hp;
  for (let i = 0; i < 180; i += 1) terrainSystem(world, dt);
  console.log("radiation hp", hp0, "->", world.players.get(id).hp.toFixed(1));
}
{
  const world = makeWorld();
  const levers = world.props.filter((p) => p.kind === "lever");
  const s1 = levers.find((l) => l.label.includes("S1"));
  const s2 = levers.find((l) => l.label.includes("S2"));
  const p1 = levers.find((l) => l.label.includes("P1"));
  const id = world.playerId;
  const t = world.transforms.get(id);
  const press = (lever) => {
    t.x = lever.x;
    t.y = lever.y + 20;
    toggleLever(world, id);
    propSystem(world, dt);
  };
  press(s1);
  console.log("series one lever powered=", world.circuits.get("series").powered);
  press(s2);
  console.log("series both powered=", world.circuits.get("series").powered);
  press(s2);
  press(s1);
  press(p1);
  console.log("parallel one lever powered=", world.circuits.get("parallel").powered, "tripped=", world.circuits.get("series").tripped);
  console.log("overload levers on=", levers.filter((l) => l.on).length);
}
{
  const world = makeWorld();
  const p1 = world.props.find((p) => p.label === "\u95F8\u5200 P1");
  const crate = world.props.find((p) => p.label === "\u94C1\u7BB1");
  const magnet = world.props.find((p) => p.kind === "magnet");
  p1.on = true;
  world.circuits.get("parallel").powered = true;
  magnet.powered = true;
  const x0 = crate.x;
  for (let i = 0; i < 90; i += 1) propSystem(world, dt);
  console.log("magnet crate dx=", (crate.x - x0).toFixed(1), "dist=", Math.hypot(magnet.x - crate.x, magnet.y - crate.y).toFixed(1));
}
{
  const world = makeWorld();
  const pillar = world.props.find((p3) => p3.kind === "pillar");
  const enemy = spawnEnemy(world, "ashwalker", pillar.x + 120, pillar.y);
  const p = spawnProjectile(world, { kind: "fireball", x: pillar.x - 160, y: pillar.y, angle: 0, speed: 900, damage: 50, radius: 8, life: 2 });
  for (let i = 0; i < 40; i += 1) projectileSystem(world, dt);
  console.log("cover blocks=", !p.active, "enemy hp=", world.healths.get(enemy)?.hp);
  config.physics.penetrationBase = 20;
  const p2 = spawnProjectile(world, { kind: "fireball", x: pillar.x - 160, y: pillar.y, angle: 0, speed: 900, damage: 50, radius: 8, life: 2, penetration: 16 });
  for (let i = 0; i < 40; i += 1) projectileSystem(world, dt);
  console.log("high pen passes=", p2.active || (world.healths.get(enemy)?.hp ?? 0) < 46);
  config.physics.penetrationBase = 10;
}
{
  const world = makeWorld();
  const id = world.playerId;
  const t = world.transforms.get(id);
  const v = world.velocities.get(id);
  const enemy = spawnEnemy(world, "ashwalker", t.x + 20, t.y);
  v.x = 600;
  const hp0 = world.healths.get(enemy).hp;
  kineticContacts(world, dt);
  console.log("kinetic damage=", (hp0 - (world.healths.get(enemy)?.hp ?? 0)).toFixed(1));
}
{
  const world = makeWorld();
  const id = world.playerId;
  const t = world.transforms.get(id);
  const crate = world.props.find((p) => p.label === "\u6728\u7BB1");
  t.x = crate.x - crate.r - 10;
  t.y = crate.y;
  const stamina0 = world.players.get(id).stamina;
  for (let i = 0; i < 60; i += 1) resolvePropContacts(world, dt);
  console.log("crate moved=", (crate.x - (t.x + crate.r + 10)).toFixed(1), "stamina", stamina0, "->", world.players.get(id).stamina.toFixed(1));
}
