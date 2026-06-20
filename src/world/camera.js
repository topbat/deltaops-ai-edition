// src/world/camera.js —— 跟随相机：插值、边界夹取、前瞻、震屏。

import { CONFIG, TILE } from '../config/game.js';
import { clamp, lerp } from '../core/math.js';

export class Camera {
  constructor(viewW = CONFIG.VIEW_W, viewH = CONFIG.VIEW_H) {
    this.x = 0; this.y = 0;          // 左上角世界坐标
    this.viewW = viewW; this.viewH = viewH;
    this.worldW = 0; this.worldH = 0;
    this.shake = 0;
    this._sx = 0; this._sy = 0;
    this.enableShake = true;
  }
  setWorld(wTiles, hTiles) {
    this.worldW = wTiles * TILE;
    this.worldH = hTiles * TILE;
  }
  addShake(amount) {
    if (this.enableShake) this.shake = Math.min(this.shake + amount, 24);
  }
  // target: {x,y}, aim: {x,y} 准星世界坐标（前瞻）
  update(dt, target, aim) {
    let tx = target.x - this.viewW / 2;
    let ty = target.y - this.viewH / 2;
    if (aim) {
      tx += (aim.x - target.x) * CONFIG.CAMERA.lookAhead;
      ty += (aim.y - target.y) * CONFIG.CAMERA.lookAhead;
    }
    this.x = lerp(this.x, tx, CONFIG.CAMERA.lerp);
    this.y = lerp(this.y, ty, CONFIG.CAMERA.lerp);
    // 夹取
    if (this.worldW > this.viewW) this.x = clamp(this.x, 0, this.worldW - this.viewW);
    else this.x = (this.worldW - this.viewW) / 2;
    if (this.worldH > this.viewH) this.y = clamp(this.y, 0, this.worldH - this.viewH);
    else this.y = (this.worldH - this.viewH) / 2;

    // 震屏衰减
    if (this.shake > 0.05) {
      const a = this.shake;
      this._sx = (Math.random() * 2 - 1) * a;
      this._sy = (Math.random() * 2 - 1) * a;
      this.shake -= CONFIG.CAMERA.shakeDecay * dt * Math.max(1, this.shake);
    } else { this._sx = 0; this._sy = 0; this.shake = 0; }
  }
  get ox() { return this.x + this._sx; }
  get oy() { return this.y + this._sy; }
  worldToScreen(x, y) { return { x: x - this.ox, y: y - this.oy }; }
  // 视锥裁剪测试（带边距）
  visible(x, y, margin = 48) {
    return x >= this.ox - margin && x <= this.ox + this.viewW + margin &&
           y >= this.oy - margin && y <= this.oy + this.viewH + margin;
  }
}
