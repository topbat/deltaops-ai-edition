// src/match.js —— 一局游戏会话（gameplay session）。装配 ctx，驱动实体/系统，处理目标/撤离/经济/胜负。

import { CONFIG, COLORS, TILE } from './config/game.js';
import { ECONOMY, MISSION } from './config/balance.js';
import { ENEMIES } from './config/enemies.js';
import { RNG } from './core/rng.js';
import { EventBus } from './core/events.js';
import { Pool } from './core/pool.js';
import { dist } from './core/math.js';
import { Camera } from './world/camera.js';
import { planEnemies, planPickups } from './world/spawn.js';
import { Player } from './entities/player.js';
import { Enemy } from './entities/enemy.js';
import { Bullet } from './entities/bullet.js';
import { Particle } from './entities/particle.js';
import { Pickup, PICKUP_META } from './entities/pickup.js';
import { Throwable } from './entities/throwable.js';
import { Squads } from './ai/squad.js';
import { DifficultyDirector } from './ai/dda.js';
import { AI } from './ai/states.js';
import { fireWeapon, updateBullets } from './systems/combat.js';
import { moveCircle, separate } from './systems/collision.js';
import { spawnExplosion, spawnPickupBurst } from './systems/particles.js';
import { SpawnDirector } from './systems/spawnDirector.js';
import { radio } from './llm/fallback.js';

const DIFF = {
  easy:   { count: 0.8,  hp: 0.9,  perf: 0.4 },
  normal: { count: 1.0,  hp: 1.0,  perf: 0.5 },
  hard:   { count: 1.25, hp: 1.15, perf: 0.65 },
};
const PATH_BUDGET = 8; // 每帧寻路调用预算（§12）

export class Match {
  constructor({ mode, mapData, loadout, mods, audio, input, difficulty, seed, settings }) {
    this.mode = mode;
    this.mapData = mapData;
    this.map = mapData.map;
    this.audio = audio;
    this.input = input;
    this.diff = DIFF[difficulty] || DIFF.normal;
    this.rng = new RNG((seed ^ 0x51ed270b) >>> 0);

    this.events = new EventBus();
    this.squads = new Squads();
    this.dda = new DifficultyDirector();
    this.dda.perf = this.diff.perf;
    this.director = new SpawnDirector(mode);

    this.camera = new Camera();
    this.camera.setWorld(this.map.w, this.map.h);
    this.camera.enableShake = settings?.screenShake !== false;
    this.camera.x = mapData.playerSpawn.x - CONFIG.VIEW_W / 2;
    this.camera.y = mapData.playerSpawn.y - CONFIG.VIEW_H / 2;

    this.player = new Player();
    this.player.init(loadout, mods);
    this.player.x = mapData.playerSpawn.x;
    this.player.y = mapData.playerSpawn.y;

    // 对象池
    this.enemies = new Pool(() => new Enemy(), CONFIG.LIMITS.enemies);
    this.bullets = new Pool(() => new Bullet(), CONFIG.LIMITS.bullets);
    this.particles = new Pool(() => new Particle(), CONFIG.LIMITS.particles);
    this.pickups = new Pool(() => new Pickup(), CONFIG.LIMITS.pickups);
    this.throwables = new Pool(() => new Throwable(), 32);
    this.smokes = []; // 活动烟雾云（原地维护，勿重新赋值——ctx 持引用）

    // 目标/撤离
    this.objectives = (mapData.objectives || []).map((o) => ({ ...o, hold: 0 }));
    this.hostages = [];
    for (const o of this.objectives) {
      if (o.type === 'rescue') this.hostages.push({ x: o.x, y: o.y, radius: 11, freed: false, dead: false, hp: 80, maxHp: 80, objId: o.id });
    }
    this.extract = mapData.extract;
    this.extractActive = mode === 'survival' ? false : this.objectives.length === 0;
    this.extractHold = 0;

    // 计分/经济/状态
    this.time = 0;
    this.timeLeft = CONFIG.OP_TIME_LIMIT;
    this.score = 0; this.kills = 0; this.loot = 0; this.coinEarned = 0;
    this.killFeed = []; this.toast = null;
    this.state = 'running'; // running | won | lost
    this.finished = false; this.result = null;
    this._engaged = false;

    this._buildCtx();
    this._spawnInitial();

    this.events.on('waveStart', ({ wave }) => { this._toast(`第 ${wave} 波来袭`); this.audio?.play('wave'); });
    this.events.on('waveCleared', ({ wave }) => { this.loot += ECONOMY.survivalWaveCoin; this._toast(`第 ${wave} 波肃清`); });
  }

  _buildCtx() {
    const self = this;
    this.ctx = {
      map: this.map,
      player: this.player,
      camera: this.camera,
      rng: this.rng,
      dda: this.dda,
      squads: this.squads,
      events: this.events,
      audio: this.audio,
      input: this.input,
      time: 0,
      noises: [],
      pathBudget: { remaining: PATH_BUDGET },
      aimWorld: { x: 0, y: 0 },
      enemies: this.enemies,
      bullets: this.bullets,
      particles: this.particles,
      throwables: this.throwables,
      smokes: this.smokes,
      objectives: this.objectives,
      mapData: this.mapData,
      spawnBullet: () => self.bullets.spawn(),
      spawnParticle: () => self.particles.spawn(),
      spawnThrowable: (type, x, y, a, owner) => { const t = self.throwables.spawn(); if (t) t.reset(type, x, y, a, owner); return t; },
      noise: (x, y, r, i) => self.ctx.noises.push({ x, y, radius: r, intensity: i }),
      fireWeapon: (shooter, spec, x, y, a, owner) => fireWeapon(self.ctx, shooter, spec, x, y, a, owner),
      spawnEnemy: (typeId, x, y, squadId, patrol, hpMul) => self.spawnEnemy(typeId, x, y, squadId, patrol, hpMul),
      hostages: this.hostages,
      onEnemyKilled: (e) => self._onEnemyKilled(e),
      onObjectiveDestroyed: (o) => self._onObjectiveDestroyed(o),
      onHostageLost: (h) => self._onHostageLost(h),
      forEachEnemy: (fn) => self.enemies.forEach(fn),
    };
  }

  _spawnInitial() {
    // 拾取
    for (const p of planPickups(this.mapData, this.rng)) {
      const obj = this.pickups.spawn();
      if (obj) obj.reset(p.x, p.y, p.kind, p.value);
    }
    if (this.mode === 'operations') {
      const plan = planEnemies(this.mapData, this.rng, this.dda.knobs.count);
      for (const spec of plan) {
        const e = this.spawnEnemy(spec.typeId, spec.x, spec.y, spec.squadId, spec.patrol, this.diff.hp);
        if (e && spec.guard) e.guard = spec.guard;
      }
    }
    // survival 由 director 刷新
  }

  spawnEnemy(typeId, x, y, squadId, patrol, hpMul) {
    const e = this.enemies.spawn();
    if (!e) return null;
    e.reset(typeId, x, y, squadId, patrol, hpMul ?? this.diff.hp * this.dda.knobs.hp);
    return e;
  }

  update(dt) {
    if (this.state !== 'running') return;
    this.time += dt;
    const ctx = this.ctx;
    ctx.time = this.time;
    ctx.noises.length = 0;
    ctx.pathBudget.remaining = PATH_BUDGET;
    ctx.aimWorld.x = this.camera.ox + this.input.mouse.x;
    ctx.aimWorld.y = this.camera.oy + this.input.mouse.y;

    // 玩家
    this.player.update(dt, ctx);

    // 敌人
    this.enemies.forEach((e) => e.update(dt, ctx));
    this._separateEnemies();
    this._detectEngagement();

    // 子弹结算
    updateBullets(ctx, dt);

    // 投掷物（运动 + 墙体阻挡 + 引信引爆）
    this.throwables.forEach((t) => {
      if (!t._alive) return;
      t.update(dt);
      moveCircle(this.map, t, t.vx * dt, t.vy * dt);
      if (t.fuse <= 0) this._detonate(t);
    });
    // 烟雾云（原地维护，膨胀后随寿命消散）
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      s.radius = Math.min(s.maxRadius, s.radius + s.maxRadius * dt * 2.2);
      if (s.life <= 0) this.smokes.splice(i, 1);
    }

    // 粒子
    this.particles.forEach((p) => p.update(dt));

    // 拾取
    this._updatePickups();

    // 人质跟随
    this._updateHostages(dt);

    // 系统
    this.director.update(dt, ctx);
    this.dda.update(dt);
    this.squads.update(dt);

    // 目标/撤离/计时
    this._updateObjectives(dt);
    if (this.mode === 'operations') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) this._finalize(false);
    }

    // 实时经济预估
    this.coinEarned = Math.round(this.loot * ECONOMY.lootToCoin + this.score * ECONOMY.killScoreToCoin);

    // 死亡判定
    if (!this.player.alive && this.state === 'running') this._finalize(false);

    // 相机
    this.camera.update(dt, this.player, ctx.aimWorld);

    // 池紧凑回收
    this.enemies.compact();
    this.bullets.compact();
    this.particles.compact();
    this.pickups.compact();
    this.throwables.compact();

    // 击杀 feed 修剪
    if (this.killFeed.length > 6) this.killFeed.splice(0, this.killFeed.length - 6);
  }

  _separateEnemies() {
    const arr = this.enemies.items;
    const n = this.enemies.active;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        separate(arr[i], arr[j], 0.4);
      }
    }
  }

  _detectEngagement() {
    if (this._engaged) return;
    let combat = false;
    this.enemies.forEach((e) => { if (e._alive && e.state === AI.COMBAT) combat = true; });
    if (combat) {
      this._engaged = true;
      this._toast(radio());
      this.audio?.play('alarm');
    }
  }

  _updatePickups() {
    const p = this.player;
    this.pickups.forEach((pk) => {
      if (!pk._alive) return;
      if (dist(p.x, p.y, pk.x, pk.y) < p.radius + pk.radius) {
        this._applyPickup(pk);
        pk._alive = false;
        const meta = PICKUP_META[pk.kind] || PICKUP_META.cash;
        spawnPickupBurst(this.ctx, pk.x, pk.y, meta.color);
        this.audio?.play('pickup');
      }
    });
  }

  _applyPickup(pk) {
    switch (pk.kind) {
      case 'ammo': this.player.addAmmo(Math.round(pk.value * 0.6)); break;
      case 'armor': this.player.addArmor(pk.value * 0.5); break;
      case 'medkit': this.player.heal(pk.value * 0.5); break;
      case 'cash': this.loot += pk.value; break;
      case 'intel': this.loot += pk.value * 1.5; break;
      case 'grenade':
        this.player.addGrenade('frag', CONFIG.THROWABLE.refill.frag);
        this.player.addGrenade('smoke', CONFIG.THROWABLE.refill.smoke);
        break;
      default: this.loot += pk.value;
    }
  }

  // 投掷物引爆/部署
  _detonate(t) {
    t._alive = false;
    if (t.type === 'smoke') {
      this.smokes.push({ x: t.x, y: t.y, radius: 10, maxRadius: t.blast, life: t.duration, maxLife: t.duration });
      this.audio?.play('throw');
      return;
    }
    // 破片：AoE
    this.audio?.play('explode');
    this.camera.addShake(14);
    this.ctx.noise(t.x, t.y, 320, 1.0);
    spawnExplosion(this.ctx, t.x, t.y, 26);
    this.enemies.forEach((e) => {
      if (!e._alive) return;
      const d = dist(t.x, t.y, e.x, e.y);
      if (d <= t.blast) {
        const dmg = t.damage * (1 - d / t.blast);
        const dead = e.takeDamage(dmg, t.x, t.y, this.ctx);
        if (dead) this._onEnemyKilled(e);
      }
    });
    // 摧毁类目标
    this.objectives.forEach((o) => {
      if (o.done || o.type !== 'destroy' || (o.hp ?? 0) <= 0) return;
      if (dist(t.x, t.y, o.x, o.y) <= t.blast + (o.radius || 16)) {
        o.hp -= t.damage;
        if (o.hp <= 0) this._onObjectiveDestroyed(o);
      }
    });
    // 友方误伤：人质（手雷别炸到人质！）
    for (const h of this.hostages) {
      if (!h.freed || h.dead) continue;
      const d = dist(t.x, t.y, h.x, h.y);
      if (d <= t.blast) {
        h.hp -= t.damage * (1 - d / t.blast);
        if (h.hp <= 0) { h.dead = true; this._onHostageLost(h); }
      }
    }
    // 玩家自伤（鼓励拉开距离）
    if (this.player.alive && t.owner === 'player') {
      const d = dist(t.x, t.y, this.player.x, this.player.y);
      if (d <= t.blast) this.player.takeDamage(t.damage * t.selfMul * (1 - d / t.blast), t.x, t.y, this.ctx);
    }
  }

  _onHostageLost(h) {
    this.score = Math.max(0, this.score - 100); // 护送失败惩罚
    this.audio?.play('lose');
    this.camera.addShake(8);
    this._toast('护送失败：人质阵亡');
  }

  _onObjectiveDestroyed(o) {
    if (o.done) return;
    o.done = true; o.hp = 0;
    spawnExplosion(this.ctx, o.x, o.y, 22);
    this.camera.addShake(10);
    this.score += 150;
    this._toast('目标已摧毁');
  }

  _onEnemyKilled(e) {
    this.kills++;
    this.score += e.def.score;
    this.dda.onKill();
    this.audio?.play('kill');
    this.killFeed.push({ text: `+${e.def.score} 击杀 ${e.def.name}`, t: this.time });
    spawnExplosion(this.ctx, e.x, e.y, e.def.flying ? 12 : 8);
    // 掉落
    if (this.rng.chance(0.35)) {
      const obj = this.pickups.spawn();
      if (obj) {
        const kind = e.carriesIntel ? 'intel' : this.rng.pick(['cash', 'ammo', 'armor', 'medkit', 'grenade']);
        obj.reset(e.x, e.y, kind, this.rng.int(40, 100));
      }
    }
    // HVT 目标
    if (e.guard) {
      const o = this.objectives.find((ob) => ob.id === e.guard && !ob.done);
      if (o) { o.done = true; this._toast('高价值目标已清除'); }
    } else if (e.carriesIntel) {
      const o = this.objectives.find((ob) => ob.type === 'hvt' && !ob.done);
      if (o) o.done = true;
    }
  }

  _updateObjectives(dt) {
    if (this.mode === 'survival') return;
    const p = this.player;
    for (const o of this.objectives) {
      // hvt 靠击杀、destroy 靠子弹/爆炸完成，均跳过近身判定
      if (o.done || o.type === 'hvt' || o.type === 'destroy') continue;
      const near = dist(p.x, p.y, o.x, o.y) < 38;
      const need = o.type === 'capture' ? 2.0 : o.type === 'hack' ? 3.5 : o.type === 'rescue' ? 1.8 : 0.3;
      if (near) {
        o.hold += dt;
        if (o.hold >= need) {
          o.done = true;
          if (o.type === 'rescue') this._freeHostage(o);
          else this._toast(o.type === 'intel' ? '情报已获取' : o.type === 'hack' ? '终端已入侵' : '标记点已占领');
        }
      } else {
        // hack/capture/rescue 离开会回退进度（可被打断）
        const decay = (o.type === 'hack' || o.type === 'capture' || o.type === 'rescue') ? 1.5 : 1.0;
        o.hold = Math.max(0, o.hold - dt * decay);
      }
    }
    // 全部完成 → 撤离激活
    if (!this.extractActive && this.objectives.every((o) => o.done)) {
      this.extractActive = true;
      this._toast('所有目标完成，前往撤离区！');
      this.audio?.play('extract');
    }
    // 撤离驻留
    if (this.extractActive) {
      if (dist(p.x, p.y, this.extract.x, this.extract.y) < 40) {
        this.extractHold += dt;
        if (this.extractHold >= CONFIG.EXTRACT_HOLD) this._finalize(true);
      } else {
        this.extractHold = Math.max(0, this.extractHold - dt * 0.5);
      }
    }
  }

  _updateHostages(dt) {
    const p = this.player;
    for (const h of this.hostages) {
      if (!h.freed || h.dead) continue;
      if (dist(h.x, h.y, p.x, p.y) > 48) {
        const ang = Math.atan2(p.y - h.y, p.x - h.x);
        moveCircle(this.map, h, Math.cos(ang) * 150 * dt, Math.sin(ang) * 150 * dt);
      }
    }
  }

  _freeHostage(o) {
    const h = this.hostages.find((x) => x.objId === o.id);
    if (h) h.freed = true;
    this.loot += 120; // 解救奖励
    this.audio?.play('pickup');
    this._toast('人质已解救，护送至撤离点');
  }

  _toast(text) { this.toast = { text, t: this.time }; }

  _finalize(extracted) {
    if (this.state !== 'running') return;
    this.state = extracted ? 'won' : 'lost';
    // 护送奖励：撤离时仍存活的已解救人质
    if (extracted) {
      const survivors = this.hostages.filter((h) => h.freed && !h.dead).length;
      this.loot += survivors * 150;
    }
    const base = this.loot * ECONOMY.lootToCoin + this.score * ECONOMY.killScoreToCoin;
    let coin;
    if (this.mode === 'survival') {
      coin = Math.round(base); // 歼灭模式按战绩全额结算
    } else if (extracted) {
      coin = Math.round(base) + ECONOMY.extractBonus;
    } else {
      coin = Math.round(base * ECONOMY.deathKeepRatio);
    }
    this.audio?.play(extracted ? 'win' : 'lose');
    this.result = {
      mode: this.mode,
      extracted,
      kills: this.kills,
      score: this.score,
      loot: Math.round(this.loot),
      coin,
      duration: this.time,
      wave: this.director.wave,
    };
    this.finished = true;
  }

  // 切换调试寻路可视化所需访问
  get enemyCount() { return this.enemies.count; }
}
