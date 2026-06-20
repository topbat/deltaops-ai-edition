// src/entities/player.js —— 干员（玩家）。处理输入→移动/瞄准/射击/换弹/冲刺/翻滚/交互。

import { CONFIG, COLORS } from '../config/game.js';
import { WEAPONS } from '../config/weapons.js';
import { clamp, rotateToward, len } from '../core/math.js';
import { moveCircle } from '../systems/collision.js';

export class Player {
  constructor() {
    const P = CONFIG.PLAYER;
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.radius = P.radius;
    this.angle = 0;
    this.maxHp = P.maxHp; this.hp = P.maxHp;
    this.maxArmor = P.maxArmor; this.armor = P.maxArmor;
    this.maxStamina = P.maxStamina; this.stamina = P.maxStamina;
    this.baseSpeed = P.speed;
    this.alive = true;

    this.slot = 'primary';
    this.weapons = {}; // slot -> {id, mag, reserve}
    this.reloading = false; this.reloadTimer = 0;
    this.fireCooldown = 0;

    this.dodging = false; this.dodgeTimer = 0; this.iframe = 0; this.dodgeCd = 0;
    this.ddx = 0; this.ddy = 0;

    this.mods = { magMul: 1, reloadMul: 1, moveMul: 1 };
    this.hitFlash = 0;     // 受击屏幕反馈计时
    this.damageDir = null; // 最近受击方向（弧度）
    this.footstep = 0;

    this.grenades = { frag: 0, smoke: 0 }; // 投掷物库存
    this.throwCd = 0;
    this._aiming = null;   // 当前预瞄的投掷物类型（render 用）
    this._qHeld = false; this._gHeld = false;
  }

  init(loadout, mods) {
    this.mods = Object.assign({ magMul: 1, reloadMul: 1, moveMul: 1, bonusHp: 0, bonusArmor: 0 }, mods || {});
    this.maxHp = CONFIG.PLAYER.maxHp + (this.mods.bonusHp || 0);
    this.hp = this.maxHp;
    this.maxArmor = CONFIG.PLAYER.maxArmor + (this.mods.bonusArmor || 0);
    this.armor = this.maxArmor;
    this.weapons = {};
    for (const slot of ['primary', 'secondary', 'special']) {
      const id = loadout[slot];
      if (id && WEAPONS[id]) {
        const def = WEAPONS[id];
        const mag = Math.round(def.magSize * this.mods.magMul);
        this.weapons[slot] = { id, mag, reserve: mag * 4 };
      }
    }
    this.slot = this.weapons.primary ? 'primary' : (this.weapons.secondary ? 'secondary' : 'special');
    this.grenades = { frag: CONFIG.THROWABLE.start.frag, smoke: CONFIG.THROWABLE.start.smoke };
    this.throwCd = 0;
  }

  addGrenade(type, n) {
    const max = CONFIG.THROWABLE.max[type] || 0;
    this.grenades[type] = Math.min(max, (this.grenades[type] || 0) + n);
  }

  weaponDef() {
    const w = this.weapons[this.slot];
    return w ? WEAPONS[w.id] : null;
  }
  weaponState() { return this.weapons[this.slot]; }

  update(dt, ctx) {
    if (!this.alive) return;
    const input = ctx.input;
    this._aiming = null;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.iframe = Math.max(0, this.iframe - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.throwCd = Math.max(0, this.throwCd - dt);

    // —— 瞄准 ——
    const aim = ctx.aimWorld;
    const targetAng = Math.atan2(aim.y - this.y, aim.x - this.x);
    this.angle = rotateToward(this.angle, targetAng, 18 * dt); // 平滑转向

    // —— 翻滚 ——
    if (this.dodging) {
      this.dodgeTimer -= dt;
      moveCircle(ctx.map, this, this.ddx * CONFIG.PLAYER.dodgeSpeed * dt, this.ddy * CONFIG.PLAYER.dodgeSpeed * dt);
      if (this.dodgeTimer <= 0) this.dodging = false;
      return; // 翻滚期间不响应其它
    }

    // —— 移动输入 ——
    let mx = 0, my = 0;
    if (input.down('KeyW')) my -= 1;
    if (input.down('KeyS')) my += 1;
    if (input.down('KeyA')) mx -= 1;
    if (input.down('KeyD')) mx += 1;
    const moving = mx !== 0 || my !== 0;
    if (moving) { const l = Math.hypot(mx, my); mx /= l; my /= l; }

    // 冲刺
    const wantSprint = input.down('ShiftLeft') && moving && this.stamina > 1;
    let speed = this.baseSpeed * this.mods.moveMul;
    if (wantSprint) {
      speed *= CONFIG.PLAYER.sprintMul;
      this.stamina = clamp(this.stamina - CONFIG.PLAYER.staminaDrain * dt, 0, this.maxStamina);
    } else {
      this.stamina = clamp(this.stamina + CONFIG.PLAYER.staminaRegen * dt, 0, this.maxStamina);
    }

    // 翻滚触发
    if (input.pressed('Space') && this.dodgeCd <= 0 && this.stamina >= CONFIG.PLAYER.dodgeStamina) {
      this.dodging = true;
      this.dodgeTimer = CONFIG.PLAYER.dodgeTime;
      this.iframe = CONFIG.PLAYER.dodgeIframes;
      this.dodgeCd = CONFIG.PLAYER.dodgeCooldown;
      this.stamina -= CONFIG.PLAYER.dodgeStamina;
      const dl = moving ? 1 : 0;
      this.ddx = moving ? mx : Math.cos(this.angle) * dl;
      this.ddy = moving ? my : Math.sin(this.angle) * dl;
      if (!moving) { this.ddx = Math.cos(this.angle); this.ddy = Math.sin(this.angle); }
      ctx.audio?.play('dodge');
      return;
    }

    moveCircle(ctx.map, this, mx * speed * dt, my * speed * dt);

    // 移动噪声（冲刺更响）
    if (moving) {
      this.footstep -= dt;
      if (this.footstep <= 0) {
        this.footstep = wantSprint ? 0.28 : 0.5;
        ctx.noise(this.x, this.y, wantSprint ? 110 : 50, wantSprint ? 0.5 : 0.25);
      }
    }

    // —— 切枪 ——
    if (input.pressed('Digit1') && this.weapons.primary) this._switch('primary', ctx);
    if (input.pressed('Digit2') && this.weapons.secondary) this._switch('secondary', ctx);
    if (input.pressed('Digit3') && this.weapons.special) this._switch('special', ctx);

    // —— 投掷物（按住 Q 破片 / G 烟雾 预瞄，松开投掷）——
    const qDown = input.down('KeyQ'), gDown = input.down('KeyG');
    if (qDown && this.grenades.frag > 0) this._aiming = 'frag';
    else if (gDown && this.grenades.smoke > 0) this._aiming = 'smoke';
    if (this._qHeld && !qDown && this.throwCd <= 0 && this.grenades.frag > 0) this._throw('frag', ctx);
    else if (this._gHeld && !gDown && this.throwCd <= 0 && this.grenades.smoke > 0) this._throw('smoke', ctx);
    this._qHeld = qDown; this._gHeld = gDown;

    // —— 换弹 ——
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this._finishReload();
    } else if (input.pressed('KeyR')) {
      this._startReload(ctx);
    }

    // —— 射击 ——
    const def = this.weaponDef();
    const ws = this.weaponState();
    if (def && ws && !this.reloading) {
      const wantFire = def.auto ? input.mouseDown : input.mouseJustDown;
      if (wantFire && this.fireCooldown <= 0) {
        if (ws.mag > 0) {
          ctx.fireWeapon(this, def, this.x, this.y, this.angle, 'player');
          ws.mag--;
          this.fireCooldown = 1 / def.fireRate;
          ctx.dda.onShot();
          ctx.noise(this.x, this.y, 220, 1.0); // 枪声大噪声
          ctx.camera.addShake(def.recoil * 0.4);
        } else {
          this._startReload(ctx); // 空仓自动换弹
        }
      }
    }
  }

  _throw(type, ctx) {
    this.grenades[type]--;
    this.throwCd = CONFIG.THROWABLE.cooldown;
    const ox = this.x + Math.cos(this.angle) * (this.radius + 6);
    const oy = this.y + Math.sin(this.angle) * (this.radius + 6);
    ctx.spawnThrowable(type, ox, oy, this.angle, 'player');
    ctx.audio?.play('throw');
  }

  _switch(slot, ctx) {
    if (this.slot === slot) return;
    this.slot = slot;
    this.reloading = false;
    this.fireCooldown = Math.max(this.fireCooldown, 0.2);
    ctx.audio?.play('switch');
  }

  _startReload(ctx) {
    const ws = this.weaponState();
    const def = this.weaponDef();
    if (!ws || !def) return;
    const cap = Math.round(def.magSize * this.mods.magMul);
    if (ws.mag >= cap || ws.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = def.reloadTime * this.mods.reloadMul;
    ctx.audio?.play('reload');
  }

  _finishReload() {
    this.reloading = false;
    const ws = this.weaponState();
    const def = this.weaponDef();
    if (!ws || !def) return;
    const cap = Math.round(def.magSize * this.mods.magMul);
    const need = cap - ws.mag;
    const take = Math.min(need, ws.reserve);
    ws.mag += take; ws.reserve -= take;
  }

  takeDamage(amount, fromX, fromY, ctx) {
    if (!this.alive || this.iframe > 0) return false;
    this.damageDir = (fromX !== undefined) ? Math.atan2(fromY - this.y, fromX - this.x) : null;
    this.hitFlash = 0.25;
    let dmg = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, dmg * 0.6);
      this.armor -= absorbed; dmg -= absorbed;
    }
    this.hp = clamp(this.hp - dmg, 0, this.maxHp);
    ctx.camera.addShake(4);
    ctx.audio?.play('hurt');
    if (this.hp <= 0) { this.alive = false; }
    return true;
  }

  heal(v) { this.hp = clamp(this.hp + v, 0, this.maxHp); }
  addArmor(v) { this.armor = clamp(this.armor + v, 0, this.maxArmor); }
  addAmmo(v) {
    const ws = this.weaponState();
    if (ws) ws.reserve += v;
  }
  get color() { return COLORS.player; }
}
