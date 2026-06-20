// src/core/events.js —— 极简事件总线（用于击杀、目标完成、受击等解耦）。DOM 无关。

export class EventBus {
  constructor() {
    this._map = new Map();
  }
  on(type, fn) {
    if (!this._map.has(type)) this._map.set(type, new Set());
    this._map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    const s = this._map.get(type);
    if (s) s.delete(fn);
  }
  emit(type, payload) {
    const s = this._map.get(type);
    if (!s) return;
    for (const fn of s) {
      try { fn(payload); } catch (e) { console.error('[EventBus]', type, e); }
    }
  }
  clear() {
    this._map.clear();
  }
}
