// src/entities/bullet.js —— 子弹（池化）。碰撞结算见 systems/combat.js。

import { COLORS } from '../config/game.js';

export class Bullet {
  constructor() {
    this.x = 0; this.y = 0; this.px = 0; this.py = 0;
    this.vx = 0; this.vy = 0;
    this.damage = 0; this.owner = 'player';
    this.range = 600; this.traveled = 0;
    this.pierce = 0; this.radius = 3;
    this.color = COLORS.bullet;
    this._alive = false;
  }
  reset(x, y, angle, speed, damage, owner, range, pierce) {
    this.x = x; this.y = y; this.px = x; this.py = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.damage = damage; this.owner = owner;
    this.range = range; this.traveled = 0;
    this.pierce = pierce || 0;
    this.color = owner === 'player' ? COLORS.bullet : COLORS.enemyBullet;
    this._alive = true;
  }
  update(dt) {
    this.px = this.x; this.py = this.y;
    const dx = this.vx * dt, dy = this.vy * dt;
    this.x += dx; this.y += dy;
    this.traveled += Math.hypot(dx, dy);
    if (this.traveled >= this.range) this._alive = false;
  }
}
