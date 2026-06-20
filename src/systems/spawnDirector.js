// src/systems/spawnDirector.js —— 刷怪导演。歼灭模式按波次刷新（受 DDA 数量/节奏影响）。

import { MISSION } from '../config/balance.js';

export class SpawnDirector {
  constructor(mode) {
    this.mode = mode;
    this.wave = 0;
    this.timer = 3;
    this.betweenWaves = true;
    this.pool = ['grunt', 'grunt', 'rusher', 'marksman', 'heavy', 'drone'];
  }

  update(dt, ctx) {
    if (this.mode !== 'survival') return;
    this.timer -= dt;
    if (this.betweenWaves && this.timer <= 0) {
      this.wave++;
      this._spawnWave(ctx);
      this.betweenWaves = false;
      ctx.events.emit('waveStart', { wave: this.wave });
    } else if (!this.betweenWaves && ctx.enemies.count === 0) {
      this.betweenWaves = true;
      const base = MISSION.survival.waveInterval;
      this.timer = base * (ctx.dda.spawnIntervalMul ? ctx.dda.spawnIntervalMul() : 1);
      ctx.events.emit('waveCleared', { wave: this.wave });
    }
  }

  _spawnWave(ctx) {
    const s = MISSION.survival;
    const size = Math.max(3, Math.round((s.baseWaveSize + this.wave * s.waveGrowth) * ctx.dda.knobs.count));
    const spawns = ctx.mapData.enemySpawns;
    const hpMul = ctx.dda.knobs.hp;
    for (let i = 0; i < size; i++) {
      const sp = spawns[ctx.rng.int(0, spawns.length - 1)];
      let type = ctx.rng.pick(this.pool);
      // 高波次提升精英比例
      if (this.wave >= 4 && ctx.rng.chance(0.2)) type = ctx.rng.pick(['heavy', 'marksman']);
      ctx.spawnEnemy(type, sp.x, sp.y, 'wave' + this.wave, null, hpMul);
    }
  }
}
