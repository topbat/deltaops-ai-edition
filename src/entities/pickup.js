// src/entities/pickup.js —— 拾取物（池化）：弹药/护甲/医疗/现金/情报。

export class Pickup {
  constructor() {
    this.x = 0; this.y = 0; this.radius = 11;
    this.kind = 'cash'; this.value = 0;
    this.bob = 0;
    this._alive = false;
  }
  reset(x, y, kind, value) {
    this.x = x; this.y = y; this.kind = kind; this.value = value;
    this.bob = Math.random() * Math.PI * 2;
    this._alive = true;
  }
  update(dt) { this.bob += dt * 3; }
}

export const PICKUP_META = {
  ammo:   { label: '弹药', color: '#FFE08A' },
  armor:  { label: '护甲', color: '#5BD1FF' },
  medkit: { label: '医疗', color: '#7BC950' },
  cash:   { label: '战利品', color: '#E9C46A' },
  intel:  { label: '情报', color: '#F2A026' },
  grenade:{ label: '投掷物', color: '#C0563B' },
};
