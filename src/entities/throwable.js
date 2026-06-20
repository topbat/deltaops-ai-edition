// src/entities/throwable.js —— 投掷物（池化）：破片手雷 frag / 烟雾弹 smoke。
// 引信结束后由 match 处理爆炸/部署烟雾。

import { CONFIG } from '../config/game.js';

export class Throwable {
  constructor() {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.radius = CONFIG.THROWABLE.bodyRadius; // 用于墙体碰撞
    this.type = 'frag';
    this.owner = 'player';
    this.fuse = 1; this.blast = 100; this.damage = 0; this.selfMul = 0;
    this.duration = 0; this.friction = 3;
    this.spin = 0;
    this._alive = false;
  }
  reset(type, x, y, angle, owner) {
    const cfg = CONFIG.THROWABLE[type] || CONFIG.THROWABLE.frag;
    this.type = type; this.owner = owner;
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * cfg.speed;
    this.vy = Math.sin(angle) * cfg.speed;
    this.friction = cfg.friction;
    this.fuse = cfg.fuse;
    this.blast = cfg.blast;
    this.damage = cfg.damage || 0;
    this.selfMul = cfg.selfMul || 0;
    this.duration = cfg.duration || 0;
    this.radius = CONFIG.THROWABLE.bodyRadius;
    this.spin = 0;
    this._alive = true;
  }
  // 仅推进运动与引信；爆炸由 match 检测 fuse<=0 处理。
  update(dt) {
    this.fuse -= dt;
    const decay = Math.max(0, 1 - this.friction * dt);
    this.vx *= decay; this.vy *= decay;
    this.spin += (Math.abs(this.vx) + Math.abs(this.vy)) * dt * 0.02;
  }
}

// 预测投掷落点与轨迹（纯函数，用于预瞄线）。模型与 update 一致：匀减速 + 墙体阻挡。
export function predictThrow(map, x, y, angle, type) {
  const cfg = CONFIG.THROWABLE[type] || CONFIG.THROWABLE.frag;
  const dt = 1 / 60;
  let px = x, py = y;
  let vx = Math.cos(angle) * cfg.speed, vy = Math.sin(angle) * cfg.speed;
  let fuse = cfg.fuse;
  const points = [{ x: px, y: py }];
  for (let i = 0; i < 150 && fuse > 0; i++) {
    fuse -= dt;
    const decay = Math.max(0, 1 - cfg.friction * dt);
    vx *= decay; vy *= decay;
    let nx = px + vx * dt, ny = py + vy * dt;
    if (map.solidAt(nx, py)) { vx = 0; nx = px; }
    if (map.solidAt(px, ny)) { vy = 0; ny = py; }
    px = nx; py = ny;
    if (i % 5 === 0) points.push({ x: px, y: py });
    if (Math.hypot(vx, vy) < 8) break;
  }
  points.push({ x: px, y: py });
  return { x: px, y: py, points, radius: cfg.blast };
}
