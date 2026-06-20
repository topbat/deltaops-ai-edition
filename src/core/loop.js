// src/core/loop.js —— 固定时间步主循环（逻辑 60Hz + 渲染插值）。§11 主循环设计。

import { CONFIG } from '../config/game.js';

export class GameLoop {
  constructor(update, render) {
    this.update = update;     // update(dt) 逻辑步，dt 固定
    this.render = render;     // render(alpha) 插值渲染
    this.running = false;
    this._acc = 0;
    this._last = 0;
    this._raf = 0;
    this.fps = 0;
    this.logicMs = 0;
    this.renderMs = 0;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._bound = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    this._acc = 0;
    this._raf = requestAnimationFrame(this._bound);
  }
  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
  }

  _tick(now) {
    if (!this.running) return;
    let frame = (now - this._last) / 1000;
    this._last = now;
    if (frame > CONFIG.MAX_FRAME_DT) frame = CONFIG.MAX_FRAME_DT; // 防螺旋死亡
    this._acc += frame;

    const dt = CONFIG.FIXED_DT;
    const t0 = performance.now();
    let steps = 0;
    while (this._acc >= dt && steps < 5) {
      this.update(dt);
      this._acc -= dt;
      steps++;
    }
    this.logicMs = performance.now() - t0;

    const alpha = this._acc / dt;
    const r0 = performance.now();
    this.render(alpha);
    this.renderMs = performance.now() - r0;

    // FPS 统计
    this._fpsAcc += frame;
    this._fpsFrames++;
    if (this._fpsAcc >= 0.5) {
      this.fps = Math.round(this._fpsFrames / this._fpsAcc);
      this._fpsAcc = 0;
      this._fpsFrames = 0;
    }

    this._raf = requestAnimationFrame(this._bound);
  }
}
