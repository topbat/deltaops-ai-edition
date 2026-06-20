// src/config/game.js —— 全局参数与主题（权威基线见 docs/00-game-concept.md §11/§12）
// DOM 无关：可在 Node 中导入用于测试。

export const TILE = 32; // 像素/瓦片

export const CONFIG = {
  // 逻辑分辨率（渲染时按容器等比缩放）
  VIEW_W: 960,
  VIEW_H: 540,

  // 固定时间步（逻辑 60Hz）
  FIXED_DT: 1 / 60,
  MAX_FRAME_DT: 0.25, // 防“螺旋死亡”：单帧累计上限

  TILE,

  // 地图默认尺寸（瓦片）
  MAP_W: 48,
  MAP_H: 48,

  // 实体硬上限（对象池容量，见性能预算 §12）
  LIMITS: {
    enemies: 64,
    bullets: 512,
    particles: 1024,
    pickups: 64,
  },

  // 玩家基线
  PLAYER: {
    radius: 12,
    maxHp: 100,
    maxArmor: 50,
    speed: 190,        // px/s
    sprintMul: 1.55,
    maxStamina: 100,
    staminaDrain: 32,  // 冲刺时 /s
    staminaRegen: 18,  // 非冲刺 /s
    dodgeStamina: 25,
    dodgeSpeed: 560,
    dodgeTime: 0.22,
    dodgeIframes: 0.18,
    dodgeCooldown: 0.6,
    interactRange: 40,
  },

  // 相机
  CAMERA: {
    lerp: 0.12,
    lookAhead: 0.18,   // 朝准星方向前瞻比例
    shakeDecay: 8,
  },

  // 时间限制（行动模式默认目标时长，秒）
  OP_TIME_LIMIT: 360,
  EXTRACT_HOLD: 3.0,   // 撤离点驻留秒数

  // 投掷物（§4：Q 破片 / G 烟雾）
  THROWABLE: {
    cooldown: 0.7,
    bodyRadius: 6,
    frag:  { speed: 520, friction: 2.6, fuse: 1.25, blast: 120, damage: 95, selfMul: 0.55 },
    smoke: { speed: 460, friction: 3.0, fuse: 0.6, blast: 115, duration: 7.0 },
    start: { frag: 3, smoke: 2 },
    max:   { frag: 6, smoke: 5 },
    refill: { frag: 2, smoke: 1 },   // 拾取补给量
  },

  // 调试
  DEBUG: false,
};

// 主题色板（对齐 UI 设计文档 §视觉规范）
export const COLORS = {
  bg: '#0d100e',
  ground: '#1b211c',
  groundAlt: '#202722',
  wall: '#2c352d',
  wallEdge: '#3a463b',
  cover: '#46402f',
  coverEdge: '#5d553f',

  hud: '#2FE6C8',     // HUD 青绿
  warn: '#F2A026',    // 警示橙
  danger: '#E23B3B',  // 危险红
  ok: '#7BC950',      // 橄榄绿
  gold: '#E9C46A',    // HavCoin 金
  ink: '#0b0d0c',
  text: '#d8e0d6',
  textDim: '#8a948a',
  white: '#f4f7f2',

  player: '#5BD1FF',
  playerAim: '#2FE6C8',
  bullet: '#FFE08A',
  enemyBullet: '#FF8A6B',
  loot: '#E9C46A',
  objective: '#F2A026',
  extract: '#7BC950',
  blood: '#8a1f24',
  nade: '#F2A026',
  smoke: '#aeb6b0',
};

// 敌人颜色映射在 enemies.js 内，避免重复来源。
