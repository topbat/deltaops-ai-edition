// src/systems/collision.js —— 圆形实体 vs 瓦片墙体（轴分离滑动），圆 vs 圆分离。DOM 无关。

import { TILE } from '../config/game.js';

// 圆是否与任何阻挡瓦片重叠
export function circleBlocked(map, x, y, r) {
  const minTx = Math.floor((x - r) / TILE), maxTx = Math.floor((x + r) / TILE);
  const minTy = Math.floor((y - r) / TILE), maxTy = Math.floor((y + r) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!map.isBlocked(tx, ty)) continue;
      // 矩形最近点
      const rx = tx * TILE, ry = ty * TILE;
      const cx = Math.max(rx, Math.min(x, rx + TILE));
      const cy = Math.max(ry, Math.min(y, ry + TILE));
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

// 轴分离移动（墙体滑动）。修改 ent.x/ent.y。返回是否发生碰撞。
export function moveCircle(map, ent, dx, dy) {
  let hit = false;
  if (dx !== 0) {
    const nx = ent.x + dx;
    if (!circleBlocked(map, nx, ent.y, ent.radius)) ent.x = nx;
    else { hit = true; ent.x = resolveAxis(map, ent.x, ent.y, ent.radius, dx, true); }
  }
  if (dy !== 0) {
    const ny = ent.y + dy;
    if (!circleBlocked(map, ent.x, ny, ent.radius)) ent.y = ny;
    else { hit = true; ent.y = resolveAxis(map, ent.x, ent.y, ent.radius, dy, false); }
  }
  return hit;
}

// 二分逼近贴墙位置
function resolveAxis(map, x, y, r, delta, isX) {
  let lo = 0, hi = delta;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    const tx = isX ? x + mid : x;
    const ty = isX ? y : y + mid;
    if (circleBlocked(map, tx, ty, r)) hi = mid; else lo = mid;
  }
  return (isX ? x : y) + lo;
}

// 圆 vs 圆软分离（防实体堆叠）；a,b 含 x,y,radius
export function separate(a, b, strength = 0.5) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const rr = a.radius + b.radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr || d2 === 0) return;
  const d = Math.sqrt(d2);
  const overlap = (rr - d) * strength;
  const nx = dx / d, ny = dy / d;
  a.x -= nx * overlap * 0.5; a.y -= ny * overlap * 0.5;
  b.x += nx * overlap * 0.5; b.y += ny * overlap * 0.5;
}
