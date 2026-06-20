// src/config/balance.js —— 经济、解锁、升级、DDA 参数（对齐 §8/§14）
// DOM 无关，可单测。

export const ECONOMY = {
  // 战利品价值 → HavCoin（撤离成功 100%，阵亡仅保底）
  killScoreToCoin: 0.5,     // 击杀分 × 系数
  lootToCoin: 1.0,
  extractBonus: 200,        // 撤离成功固定奖励
  deathKeepRatio: 0.1,      // 阵亡保留比例
  survivalWaveCoin: 60,     // 歼灭模式每波奖励
};

// 升级项（线性偏指数递增）。level 0 表示未购买。
export const UPGRADES = {
  magazine:  { name: '弹匣扩容', desc: '弹匣 +20% / 级', max: 3, baseCost: 400, growth: 1.8, perLevel: 0.20 },
  reload:    { name: '快速换弹', desc: '换弹 -12% / 级', max: 3, baseCost: 400, growth: 1.8, perLevel: 0.12 },
  mobility:  { name: '机动强化', desc: '移速 +8% / 级',  max: 3, baseCost: 500, growth: 1.8, perLevel: 0.08 },
  armor:     { name: '护甲强化', desc: '护甲 +25 / 级',  max: 3, baseCost: 600, growth: 1.9, perLevel: 25 },
  vitality:  { name: '体能强化', desc: '血量 +20 / 级',  max: 3, baseCost: 600, growth: 1.9, perLevel: 20 },
};

export function upgradeCost(key, currentLevel) {
  const u = UPGRADES[key];
  if (!u) return Infinity;
  if (currentLevel >= u.max) return Infinity;
  return Math.round(u.baseCost * Math.pow(u.growth, currentLevel));
}

// 自适应难度旋钮硬边界（§8）
export const DDA = {
  // PerfScore 指标权重
  weights: { accuracy: 0.30, killRate: 0.30, damageTaken: 0.25, survival: 0.15 },
  ema: 0.08,                // PerfScore 平滑系数
  stepLimit: 0.05,          // 每次调参限幅（防突变）
  newbieProtectSec: 60,     // 前 60s 下调保护
  newbieFactor: 0.85,
  knobs: {
    count:     { min: 0.7,  max: 1.5,  mid: 1.0 },
    hp:        { min: 0.85, max: 1.25, mid: 1.0 },
    aggression:{ min: 0.8,  max: 1.3,  mid: 1.0 },
    spawn:     { min: 0.7,  max: 1.4,  mid: 1.0 }, // 注意：spawn 与表现反向（越强→更快）
  },
  // 归一化基准
  norm: {
    killRatePerMin: 12,     // 达到该击杀/分钟视为 1.0
    damageTakenPerMin: 80,  // 受伤 ≥ 该值视为表现差(0)
  },
};

// 关卡规模（按模式/难度基线）
export const MISSION = {
  operations: {
    baseEnemies: 22,
    objectives: { min: 1, max: 3 },
    lootPoints: 8,
  },
  survival: {
    arenaTiles: 32,
    baseWaveSize: 6,
    waveGrowth: 2,
    waveInterval: 14, // s
  },
};
