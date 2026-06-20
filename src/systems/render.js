// src/systems/render.js —— 世界渲染（分层 + 离屏地面缓存 + 视锥裁剪）。HUD 见 ui/hud.js。

import { CONFIG, COLORS, TILE } from '../config/game.js';
import { T } from '../world/tilemap.js';
import { AI } from '../ai/states.js';
import { PICKUP_META } from '../entities/pickup.js';
import { predictThrow } from '../entities/throwable.js';

export class Renderer {
  constructor(g) {
    this.g = g;
    this.ground = null; // 离屏 canvas
    this.gw = 0; this.gh = 0;
    this.debug = false;
  }

  // 预渲染地面/墙/掩体到离屏缓存（静态层）
  setGround(map) {
    this.gw = map.w * TILE; this.gh = map.h * TILE;
    const c = (typeof OffscreenCanvas !== 'undefined')
      ? new OffscreenCanvas(this.gw, this.gh)
      : Object.assign(document.createElement('canvas'), { width: this.gw, height: this.gh });
    const x = c.getContext('2d');
    x.fillStyle = COLORS.bg;
    x.fillRect(0, 0, this.gw, this.gh);
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const v = map.get(tx, ty);
        const px = tx * TILE, py = ty * TILE;
        if (v === T.FLOOR) {
          x.fillStyle = ((tx + ty) & 1) ? COLORS.ground : COLORS.groundAlt;
          x.fillRect(px, py, TILE, TILE);
          x.strokeStyle = 'rgba(0,0,0,0.15)';
          x.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
        } else if (v === T.WALL) {
          x.fillStyle = COLORS.wall;
          x.fillRect(px, py, TILE, TILE);
          x.fillStyle = COLORS.wallEdge;
          x.fillRect(px, py, TILE, 4);
        } else if (v === T.COVER) {
          x.fillStyle = COLORS.ground;
          x.fillRect(px, py, TILE, TILE);
          x.fillStyle = COLORS.cover;
          x.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
          x.strokeStyle = COLORS.coverEdge;
          x.strokeRect(px + 4.5, py + 4.5, TILE - 9, TILE - 9);
        }
      }
    }
    this.ground = c;
  }

  render(match) {
    const g = this.g;
    const cam = match.camera;
    g.fillStyle = COLORS.bg;
    g.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);

    // 地面缓存切片
    if (this.ground) {
      const sx = Math.max(0, cam.ox), sy = Math.max(0, cam.oy);
      const sw = Math.min(CONFIG.VIEW_W, this.gw - sx);
      const sh = Math.min(CONFIG.VIEW_H, this.gh - sy);
      const dx = sx - cam.ox, dy = sy - cam.oy;
      if (sw > 0 && sh > 0) g.drawImage(this.ground, sx, sy, sw, sh, dx, dy, sw, sh);
    }

    g.save();
    g.translate(-cam.ox, -cam.oy);

    this._drawObjectives(g, match);
    this._drawExtract(g, match);
    this._drawHostages(g, match, cam);
    this._drawPickups(g, match, cam);
    this._drawEnemies(g, match, cam);
    this._drawPlayer(g, match);
    this._drawThrowPreview(g, match);
    this._drawBullets(g, match, cam);
    this._drawThrowables(g, match, cam);
    this._drawParticles(g, match, cam);
    this._drawSmokes(g, match, cam);
    if (this.debug) this._drawDebug(g, match, cam);

    g.restore();
  }

  _drawObjectives(g, match) {
    const t = match.time;
    const ICON = { hvt: '◎', intel: '✦', capture: '⚑', hack: '⌘', destroy: '✖', rescue: '✚' };
    for (const o of match.objectives) {
      if (o.done) continue;
      // 摧毁类：实体结构 + 血条
      if (o.type === 'destroy') {
        const r = o.radius || 18;
        g.fillStyle = '#5a4632';
        g.fillRect(o.x - r, o.y - r, r * 2, r * 2);
        g.strokeStyle = COLORS.objective; g.lineWidth = 2;
        g.strokeRect(o.x - r, o.y - r, r * 2, r * 2);
        g.fillStyle = COLORS.objective; g.font = 'bold 14px monospace'; g.textAlign = 'center';
        g.fillText('✖', o.x, o.y + 5);
        if (o.hp < o.maxHp) {
          const w = r * 2, ratio = Math.max(0, o.hp / o.maxHp);
          g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(o.x - r, o.y - r - 8, w, 4);
          g.fillStyle = COLORS.danger; g.fillRect(o.x - r, o.y - r - 8, w * ratio, 4);
        }
        continue;
      }
      const pulse = 6 + Math.sin(t * 4) * 3;
      g.strokeStyle = COLORS.objective; g.lineWidth = 2;
      g.beginPath(); g.arc(o.x, o.y, 16 + pulse, 0, Math.PI * 2); g.stroke();
      // hack/capture 占领进度
      if ((o.type === 'hack' || o.type === 'capture') && o.hold > 0) {
        const need = o.type === 'hack' ? 3.5 : 2.0;
        g.strokeStyle = COLORS.hud; g.lineWidth = 3;
        g.beginPath(); g.arc(o.x, o.y, 20, -Math.PI / 2, -Math.PI / 2 + Math.min(1, o.hold / need) * Math.PI * 2); g.stroke();
      }
      g.fillStyle = COLORS.objective; g.font = 'bold 14px monospace'; g.textAlign = 'center';
      g.fillText(ICON[o.type] || '⚑', o.x, o.y + 5);
    }
  }

  _drawThrowPreview(g, match) {
    const p = match.player;
    if (!p.alive || !p._aiming) return;
    const pred = predictThrow(match.map, p.x, p.y, p.angle, p._aiming);
    const col = p._aiming === 'smoke' ? COLORS.smoke : COLORS.warn;
    // 轨迹虚线
    g.save();
    g.strokeStyle = col; g.lineWidth = 2; g.globalAlpha = 0.7;
    g.setLineDash([6, 6]);
    g.beginPath();
    g.moveTo(pred.points[0].x, pred.points[0].y);
    for (let i = 1; i < pred.points.length; i++) g.lineTo(pred.points[i].x, pred.points[i].y);
    g.stroke();
    g.setLineDash([]);
    // 落点 + 影响半径
    g.globalAlpha = 0.25;
    g.fillStyle = col;
    g.beginPath(); g.arc(pred.x, pred.y, pred.radius, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.9;
    g.strokeStyle = col; g.lineWidth = 1.5;
    g.beginPath(); g.arc(pred.x, pred.y, pred.radius, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(pred.x, pred.y, 4, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  _drawHostages(g, match, cam) {
    if (!match.hostages) return;
    for (const h of match.hostages) {
      if (h.dead || !cam.visible(h.x, h.y, 30)) continue;
      g.save();
      g.translate(h.x, h.y);
      g.fillStyle = h.freed ? COLORS.ok : COLORS.hud;
      g.beginPath(); g.arc(0, 0, h.radius, 0, Math.PI * 2); g.fill();
      g.fillStyle = COLORS.ink; g.font = '9px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(h.freed ? '友' : '俘', 0, 0);
      g.restore();
      if (!h.freed) {
        const pulse = 6 + Math.sin(match.time * 4) * 3;
        g.strokeStyle = COLORS.hud; g.lineWidth = 1.5;
        g.beginPath(); g.arc(h.x, h.y, h.radius + pulse, 0, Math.PI * 2); g.stroke();
      } else if (h.hp < h.maxHp) {
        const w = 26, ratio = Math.max(0, h.hp / h.maxHp);
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(h.x - w / 2, h.y - h.radius - 10, w, 4);
        g.fillStyle = ratio < 0.35 ? COLORS.danger : COLORS.ok;
        g.fillRect(h.x - w / 2, h.y - h.radius - 10, w * ratio, 4);
      }
    }
  }

  _drawThrowables(g, match, cam) {
    match.throwables.forEach((t) => {
      if (!t._alive || !cam.visible(t.x, t.y, 24)) return;
      g.save();
      g.translate(t.x, t.y);
      if (t.type === 'smoke') {
        g.fillStyle = COLORS.smoke;
        g.fillRect(-4, -4, 8, 8);
      } else {
        // 破片：引信将尽时闪烁
        const blink = t.fuse < 0.5 && (Math.floor(t.fuse * 12) % 2 === 0);
        g.fillStyle = blink ? COLORS.danger : '#3d4a2f';
        g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = COLORS.warn; g.lineWidth = 1.5; g.stroke();
      }
      g.restore();
    });
  }

  _drawSmokes(g, match, cam) {
    for (const s of match.smokes) {
      if (s.life <= 0) return;
      const fade = Math.min(1, s.life / 1.2);
      g.save();
      g.globalAlpha = 0.6 * fade;
      const grad = g.createRadialGradient(s.x, s.y, s.radius * 0.2, s.x, s.y, s.radius);
      grad.addColorStop(0, '#cfd6d2');
      grad.addColorStop(1, 'rgba(150,160,156,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(s.x, s.y, s.radius, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }

  _drawExtract(g, match) {
    const e = match.extract;
    const active = match.extractActive;
    const t = match.time;
    const pulse = Math.sin(t * 3) * 4;
    g.save();
    g.globalAlpha = active ? 0.8 : 0.3;
    g.strokeStyle = active ? COLORS.extract : COLORS.textDim;
    g.lineWidth = 3;
    g.beginPath(); g.arc(e.x, e.y, 28 + pulse, 0, Math.PI * 2); g.stroke();
    g.setLineDash([6, 6]);
    g.beginPath(); g.arc(e.x, e.y, 44, 0, Math.PI * 2); g.stroke();
    g.restore();
    g.fillStyle = active ? COLORS.extract : COLORS.textDim;
    g.font = 'bold 11px monospace'; g.textAlign = 'center';
    g.fillText(active ? '撤离区' : '撤离(锁)', e.x, e.y - 50);
  }

  _drawPickups(g, match, cam) {
    match.pickups.forEach((p) => {
      if (!cam.visible(p.x, p.y, 24)) return;
      const meta = PICKUP_META[p.kind] || PICKUP_META.cash;
      const yo = Math.sin(p.bob) * 2;
      g.save();
      g.translate(p.x, p.y + yo);
      g.fillStyle = meta.color;
      g.globalAlpha = 0.9;
      g.beginPath();
      g.moveTo(0, -7); g.lineTo(7, 0); g.lineTo(0, 7); g.lineTo(-7, 0); g.closePath();
      g.fill();
      g.restore();
    });
  }

  _drawEnemies(g, match, cam) {
    match.enemies.forEach((e) => {
      if (!e._alive || !cam.visible(e.x, e.y, 40)) return;
      // 视野锥（非战斗时显示，氛围）
      if (e.state === AI.PATROL || e.state === AI.IDLE || e.state === AI.SUSPICIOUS) {
        this._drawCone(g, e);
      }
      // 身体
      g.save();
      g.translate(e.x, e.y);
      g.rotate(e.angle);
      g.fillStyle = e.def.color;
      g.beginPath(); g.arc(0, 0, e.radius, 0, Math.PI * 2); g.fill();
      // 朝向枪管
      g.fillStyle = '#1a1a1a';
      g.fillRect(0, -2, e.radius + 8, 4);
      // 无人机十字
      if (e.def.flying) {
        g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(-e.radius, 0); g.lineTo(e.radius, 0);
        g.moveTo(0, -e.radius); g.lineTo(0, e.radius); g.stroke();
      }
      g.restore();
      // 枪口闪光
      if (e.muzzle > 0) {
        g.fillStyle = COLORS.enemyBullet;
        const mx = e.x + Math.cos(e.angle) * (e.radius + 8);
        const my = e.y + Math.sin(e.angle) * (e.radius + 8);
        g.beginPath(); g.arc(mx, my, 4, 0, Math.PI * 2); g.fill();
      }
      // 血条
      if (e.hp < e.maxHp) {
        const w = 26, ratio = Math.max(0, e.hp / e.maxHp);
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(e.x - w / 2, e.y - e.radius - 10, w, 4);
        g.fillStyle = e.carriesIntel ? COLORS.gold : COLORS.danger;
        g.fillRect(e.x - w / 2, e.y - e.radius - 10, w * ratio, 4);
      }
      if (e.carriesIntel) {
        g.fillStyle = COLORS.gold; g.font = '10px monospace'; g.textAlign = 'center';
        g.fillText('HVT', e.x, e.y - e.radius - 14);
      }
    });
  }

  _drawCone(g, e) {
    const fov = (e.def.fov || 90) * Math.PI / 180;
    if (fov >= Math.PI * 2) return;
    const r = e.def.viewRange * 0.5;
    g.save();
    g.translate(e.x, e.y);
    g.rotate(e.angle);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, 'rgba(242,160,38,0.10)');
    grad.addColorStop(1, 'rgba(242,160,38,0)');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, -fov / 2, fov / 2); g.closePath(); g.fill();
    g.restore();
  }

  _drawPlayer(g, match) {
    const p = match.player;
    if (!p.alive) return;
    g.save();
    g.translate(p.x, p.y);
    if (p.dodging) { g.globalAlpha = 0.6; }
    g.rotate(p.angle);
    // 身体
    g.fillStyle = p.iframe > 0 ? COLORS.hud : COLORS.player;
    g.beginPath(); g.arc(0, 0, p.radius, 0, Math.PI * 2); g.fill();
    // 枪管
    g.fillStyle = '#0d2a33';
    g.fillRect(0, -3, p.radius + 12, 6);
    g.restore();
    // 体力/换弹环
    if (p.reloading) {
      const def = p.weaponDef();
      const prog = def ? 1 - p.reloadTimer / (def.reloadTime * p.mods.reloadMul) : 1;
      g.strokeStyle = COLORS.hud; g.lineWidth = 3;
      g.beginPath(); g.arc(p.x, p.y, p.radius + 8, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); g.stroke();
    }
  }

  _drawBullets(g, match, cam) {
    g.lineWidth = 2;
    match.bullets.forEach((b) => {
      if (!b._alive || !cam.visible(b.x, b.y, 20)) return;
      g.strokeStyle = b.color;
      g.beginPath();
      g.moveTo(b.px, b.py);
      g.lineTo(b.x, b.y);
      g.stroke();
    });
  }

  _drawParticles(g, match, cam) {
    match.particles.forEach((p) => {
      if (!p._alive) return;
      g.globalAlpha = p.alpha;
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    });
    g.globalAlpha = 1;
  }

  _drawDebug(g, match, cam) {
    g.strokeStyle = 'rgba(0,255,255,0.5)'; g.lineWidth = 1;
    match.enemies.forEach((e) => {
      if (!e._alive || !e.path) return;
      g.beginPath(); g.moveTo(e.x, e.y);
      for (let i = e.pathIndex; i < e.path.length; i++) g.lineTo(e.path[i].x, e.path[i].y);
      g.stroke();
    });
  }
}
