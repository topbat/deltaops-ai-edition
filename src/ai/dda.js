// src/ai/dda.js —— 自适应难度（§8）。采集表现→PerfScore(EMA)→映射难度旋钮(限幅+硬边界)。
// DOM 无关，可单测。

import { DDA } from '../config/balance.js';
import { clamp, lerp } from '../core/math.js';

export class DifficultyDirector {
  constructor() {
    this.perf = 0.5;            // 平滑后的表现分 [0,1]
    this.knobs = { count: 1, hp: 1, aggression: 1, spawn: 1 };
    // 实时指标累积
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.kills = 0;
    this.damageTaken = 0;
    this.elapsed = 0;
    this._accum = 0;
  }

  onShot() { this.shotsFired++; }
  onHit() { this.shotsHit++; }
  onKill() { this.kills++; }
  onDamage(amount) { this.damageTaken += amount; }

  // 每逻辑帧调用；每 2 秒重算一次
  update(dt) {
    this.elapsed += dt;
    this._accum += dt;
    if (this._accum < 2) return;
    const window = this._accum;
    this._accum = 0;
    this._recompute(window);
  }

  _recompute(window) {
    const w = DDA.weights;
    const norm = DDA.norm;
    const accuracy = this.shotsFired > 0 ? this.shotsHit / this.shotsFired : 0.5;
    const killRate = (this.kills / window) * 60; // 击杀/分钟
    const dmgRate = (this.damageTaken / window) * 60;

    const sAcc = clamp(accuracy, 0, 1);
    const sKill = clamp(killRate / norm.killRatePerMin, 0, 1);
    const sDmg = clamp(1 - dmgRate / norm.damageTakenPerMin, 0, 1); // 受伤越多分越低
    const sSurv = clamp(1 - this.damageTaken / 200, 0, 1);

    let target = w.accuracy * sAcc + w.killRate * sKill + w.damageTaken * sDmg + w.survival * sSurv;
    target = clamp(target, 0, 1);

    // EMA 平滑
    this.perf = lerp(this.perf, target, DDA.ema * (window / 2));

    // 衰减窗口指标（保留一部分历史）
    this.shotsFired *= 0.3; this.shotsHit *= 0.3;
    this.kills = 0; this.damageTaken *= 0.4;

    this._applyKnobs();
  }

  _applyKnobs() {
    const k = DDA.knobs;
    // perf 0→弱玩家→旋钮趋 min（spawn 反向：弱玩家刷得慢→趋 max 间隔→spawn 旋钮趋 min 表示慢）
    const map01 = (knob, val) => clamp(lerp(knob.min, knob.max, val), knob.min, knob.max);

    let tCount = map01(k.count, this.perf);
    let tHp = map01(k.hp, this.perf);
    let tAgg = map01(k.aggression, this.perf);
    // spawn 旋钮：值越大刷新越快。强玩家→更快。
    let tSpawn = map01(k.spawn, this.perf);

    // 新手保护：前 N 秒下调
    if (this.elapsed < DDA.newbieProtectSec) {
      tCount *= DDA.newbieFactor; tAgg *= DDA.newbieFactor; tSpawn *= DDA.newbieFactor;
    }

    // 限幅渐进
    const step = DDA.stepLimit;
    this.knobs.count = approachClamp(this.knobs.count, tCount, step, k.count);
    this.knobs.hp = approachClamp(this.knobs.hp, tHp, step, k.hp);
    this.knobs.aggression = approachClamp(this.knobs.aggression, tAgg, step, k.aggression);
    this.knobs.spawn = approachClamp(this.knobs.spawn, tSpawn, step, k.spawn);
  }

  // 给刷怪导演用：刷新间隔倍率（spawn 旋钮大→间隔小）
  spawnIntervalMul() {
    const k = DDA.knobs.spawn;
    // 旋钮在 [min,max]，间隔倍率取反：max→0.7，min→1.4
    const tNorm = (this.knobs.spawn - k.min) / (k.max - k.min);
    return lerp(1.4, 0.7, tNorm);
  }
}

function approachClamp(cur, target, step, knob) {
  let v = cur;
  if (cur < target) v = Math.min(cur + step, target);
  else if (cur > target) v = Math.max(cur - step, target);
  return clamp(v, knob.min, knob.max);
}
