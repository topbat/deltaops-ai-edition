// src/entities/enemy.js —— 敌方单位（池化）。状态由 ai/fsm.js 驱动。

import { ENEMIES } from '../config/enemies.js';
import { updateEnemyAI } from '../ai/fsm.js';
import { AI } from '../ai/states.js';

export { AI };

export class Enemy {
  constructor() { this._alive = false; this._init(); }
  _init() {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.angle = 0; this.radius = 12;
    this.typeId = 'grunt'; this.def = ENEMIES.grunt;
    this.hp = 60; this.maxHp = 60;
    this.state = AI.IDLE; this.stateTime = 0;
    this.path = null; this.pathIndex = 0; this.repathTimer = 0;
    this.fireCooldown = 0; this.reactTimer = 0;
    this.squadId = 'sq0';
    this.patrol = null; this.patrolIndex = 0; this.idleTimer = 0;
    this.searchTimer = 0; this.suppressTimer = 0;
    this.lastSeen = null;      // {x,y,t}
    this.canSeePlayer = false;
    this.flankSide = 1;
    this.guard = null; this.carriesIntel = false;
    this.muzzle = 0;           // 开火闪光计时（渲染用）
  }

  reset(typeId, x, y, squadId, patrol, hpMul = 1) {
    this._init();
    this.typeId = typeId;
    this.def = ENEMIES[typeId] || ENEMIES.grunt;
    this.x = x; this.y = y;
    this.radius = this.def.radius;
    this.maxHp = Math.round(this.def.hp * hpMul);
    this.hp = this.maxHp;
    this.squadId = squadId || 'sq0';
    this.patrol = patrol;
    this.state = patrol ? AI.PATROL : AI.IDLE;
    this.carriesIntel = !!this.def.carriesIntel;
    this.guard = null;
    this._alive = true;
    return this;
  }

  update(dt, ctx) {
    if (!this._alive) return;
    this.stateTime += dt;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.reactTimer = Math.max(0, this.reactTimer - dt);
    this.muzzle = Math.max(0, this.muzzle - dt);
    updateEnemyAI(this, ctx, dt);
  }

  takeDamage(amount, fromX, fromY, ctx) {
    if (!this._alive) return false;
    this.hp -= amount;
    // 受击立即警觉并记忆来源
    this.lastSeen = { x: fromX, y: fromY, t: ctx.time };
    ctx.squads.report(this.squadId, fromX, fromY, ctx.time, 1.0);
    if (this.state === AI.IDLE || this.state === AI.PATROL || this.state === AI.SUSPICIOUS) {
      this.state = AI.SEARCH; this.stateTime = 0; this.searchTimer = 5;
    }
    if (this.hp <= 0) { this._alive = false; return true; } // 死亡
    return false;
  }
}
