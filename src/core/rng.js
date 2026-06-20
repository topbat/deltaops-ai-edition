// src/core/rng.js —— 可重现伪随机数（mulberry32）。同种子同序列（§9 可重现地图）。
// DOM 无关，可单测。

export class RNG {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this._s = this.seed || 1;
  }
  // [0,1)
  next() {
    let t = (this._s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // [min,max)
  range(min, max) {
    return min + this.next() * (max - min);
  }
  // 整数 [min,max]
  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }
  // 概率 p 命中
  chance(p) {
    return this.next() < p;
  }
  pick(arr) {
    return arr[this.int(0, arr.length - 1)];
  }
  // 原地洗牌（Fisher–Yates）
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }
  // 派生子种子（用于重试地图等）
  fork() {
    return new RNG((this.int(1, 0x7fffffff) ^ (this._s >>> 3)) >>> 0);
  }
}

// 从字符串生成稳定种子
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
