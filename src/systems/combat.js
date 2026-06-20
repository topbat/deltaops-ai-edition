// src/systems/combat.js —— 开火与子弹结算（命中/伤害/穿透）。

import { deg2rad, segCircle } from '../core/math.js';
import { spawnMuzzle, spawnImpact, spawnBlood } from './particles.js';

// 通用开火：player 与 enemy 共用。spec: {damage,bulletSpeed,range,pellets,spread,pierce}
export function fireWeapon(ctx, shooter, spec, x, y, angle, owner) {
  const pellets = spec.pellets || 1;
  const spread = deg2rad(spec.spread || 0);
  const mx = x + Math.cos(angle) * (shooter.radius + 4);
  const my = y + Math.sin(angle) * (shooter.radius + 4);
  for (let i = 0; i < pellets; i++) {
    const b = ctx.spawnBullet();
    if (!b) break;
    const a = angle + (ctx.rng.next() * 2 - 1) * spread;
    b.reset(mx, my, a, spec.bulletSpeed, spec.damage, owner, spec.range, spec.pierce || 0);
    b._hit = null;
  }
  spawnMuzzle(ctx, mx, my, angle, owner);
  ctx.audio?.play(owner === 'player' ? 'shoot' : 'eshoot');
}

// 推进所有子弹并结算碰撞。
export function updateBullets(ctx, dt) {
  const player = ctx.player;
  ctx.bullets.forEach((b) => {
    if (!b._alive) return;
    b.update(dt);

    // 墙/掩体
    if (ctx.map.solidAt(b.x, b.y) || ctx.map.solidAt((b.x + b.px) / 2, (b.y + b.py) / 2)) {
      spawnImpact(ctx, b.x, b.y);
      b._alive = false;
      return;
    }

    if (b.owner === 'player') {
      // 命中敌人
      ctx.enemies.forEach((e) => {
        if (!b._alive || !e._alive) return;
        if (b._hit && b._hit.has(e)) return;
        if (segCircle(b.px, b.py, b.x, b.y, e.x, e.y, e.radius)) {
          const dead = e.takeDamage(b.damage, b.px, b.py, ctx);
          ctx.dda.onHit();
          spawnBlood(ctx, e.x, e.y, Math.atan2(b.vy, b.vx), '#8a1f24');
          ctx.events.emit('hit', { x: e.x, y: e.y, dmg: b.damage });
          if (dead) ctx.onEnemyKilled(e);
          if (b.pierce > 0) {
            b.pierce--;
            if (!b._hit) b._hit = new Set();
            b._hit.add(e);
          } else {
            b._alive = false;
          }
        }
      });
      // 命中“摧毁类”目标结构
      if (b._alive && ctx.objectives) {
        for (const o of ctx.objectives) {
          if (o.done || o.type !== 'destroy' || (o.hp ?? 0) <= 0) continue;
          if (segCircle(b.px, b.py, b.x, b.y, o.x, o.y, o.radius || 16)) {
            o.hp -= b.damage;
            ctx.dda.onHit();
            spawnImpact(ctx, b.x, b.y);
            if (o.hp <= 0) ctx.onObjectiveDestroyed(o);
            b._alive = false;
            break;
          }
        }
      }
    } else {
      // 敌方子弹命中玩家
      if (player.alive && segCircle(b.px, b.py, b.x, b.y, player.x, player.y, player.radius)) {
        const applied = player.takeDamage(b.damage, b.px, b.py, ctx);
        if (applied) {
          ctx.dda.onDamage(b.damage);
          spawnBlood(ctx, player.x, player.y, Math.atan2(b.vy, b.vx), '#b33');
          ctx.events.emit('playerHit', { dmg: b.damage });
        }
        b._alive = false;
      }
      // 流弹误伤已解救的人质（护送张力）
      if (b._alive && ctx.hostages) {
        for (const h of ctx.hostages) {
          if (!h.freed || h.dead) continue;
          if (segCircle(b.px, b.py, b.x, b.y, h.x, h.y, h.radius)) {
            h.hp -= b.damage;
            spawnBlood(ctx, h.x, h.y, Math.atan2(b.vy, b.vx), '#3aa');
            if (h.hp <= 0) { h.dead = true; ctx.onHostageLost && ctx.onHostageLost(h); }
            b._alive = false;
            break;
          }
        }
      }
    }
  });
}
