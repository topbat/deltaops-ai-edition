// src/core/pool.js —— 定长对象池（零 GC 抖动目标，§12）。

export class Pool {
  constructor(factory, capacity) {
    this.factory = factory;
    this.capacity = capacity;
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) this.items[i] = factory();
    this.active = 0; // 活跃对象前缀 [0, active)
  }
  // 取一个活跃对象（紧凑数组前部）；满了返回 null
  spawn() {
    if (this.active >= this.capacity) return null;
    const obj = this.items[this.active];
    obj._alive = true;
    this.active++;
    return obj;
  }
  // 原地紧凑回收：遍历后调用，将 _alive=false 的移出活跃区
  compact() {
    let i = 0;
    while (i < this.active) {
      const obj = this.items[i];
      if (obj._alive) { i++; continue; }
      // 与活跃区末位交换
      this.active--;
      this.items[i] = this.items[this.active];
      this.items[this.active] = obj;
    }
  }
  forEach(fn) {
    for (let i = 0; i < this.active; i++) fn(this.items[i], i);
  }
  clear() { this.active = 0; }
  get count() { return this.active; }
}
