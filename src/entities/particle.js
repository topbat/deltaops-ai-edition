// src/entities/particle.js —— 粒子（池化）：枪口火光、命中火花、血液、爆炸、撤离烟雾。

export class Particle {
  constructor() {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.life = 0; this.maxLife = 0.4;
    this.size = 2; this.color = '#fff';
    this.drag = 0.9; this.gravity = 0;
    this._alive = false;
  }
  reset(x, y, vx, vy, life, size, color, drag = 0.86) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.life = life; this.maxLife = life;
    this.size = size; this.color = color; this.drag = drag;
    this._alive = true;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this._alive = false; return; }
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.vx *= this.drag; this.vy *= this.drag;
  }
  get alpha() { return Math.max(0, this.life / this.maxLife); }
}
