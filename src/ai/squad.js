// src/ai/squad.js —— 小队情报共享：LKP（最后已知位置）+ 警戒等级 + 报点防抖。DOM 无关。

export class Squads {
  constructor() {
    this.map = new Map(); // squadId -> { x,y,time,alert,lastReport }
  }
  ensure(id) {
    if (!this.map.has(id)) this.map.set(id, { x: 0, y: 0, time: -999, alert: 0, lastReport: -999 });
    return this.map.get(id);
  }
  // 一名成员报点：更新共享 LKP（带冷却防抖）
  report(id, x, y, now, intensity = 1) {
    const s = this.ensure(id);
    if (now - s.lastReport < 0.4 && intensity < 1.0) return; // 防抖（强情报例外）
    s.x = x; s.y = y; s.time = now; s.lastReport = now;
    s.alert = Math.min(1, s.alert + 0.5 * intensity);
  }
  get(id) { return this.map.get(id); }
  // 警戒随时间衰减
  update(dt) {
    for (const s of this.map.values()) {
      s.alert = Math.max(0, s.alert - 0.05 * dt);
    }
  }
  // LKP 是否仍“新鲜”
  fresh(id, now, ttl = 6) {
    const s = this.map.get(id);
    return s && now - s.time < ttl;
  }
  clear() { this.map.clear(); }
}
