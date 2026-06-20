// src/ai/perception.js —— 敌人感知：视觉(FOV+LOS) + 听觉(衰减) + 记忆。DOM 无关，可单测。

import { angleDiff, deg2rad, dist2, segCircle } from '../core/math.js';

// 视觉：在 viewRange 内、FOV 锥内、LOS 通畅（且不被烟雾云遮挡）
export function canSee(e, tx, ty, map, smokes) {
  const def = e.def;
  const d2 = dist2(e.x, e.y, tx, ty);
  if (d2 > def.viewRange * def.viewRange) return false;
  if (def.fov < 360) {
    const ang = Math.atan2(ty - e.y, tx - e.x);
    if (Math.abs(angleDiff(e.angle, ang)) > deg2rad(def.fov / 2)) return false;
  }
  // 烟雾遮挡（对所有单位生效，含无人机）
  if (smokes && smokeBlocks(e.x, e.y, tx, ty, smokes)) return false;
  // 无人机飞行：忽略掩体（仅墙挡），其余被墙/掩体挡
  if (def.flying) return wallLOS(map, e.x, e.y, tx, ty);
  return map.lineOfSight(e.x, e.y, tx, ty);
}

// 视线是否穿过任一活动烟雾云
export function smokeBlocks(x1, y1, x2, y2, smokes) {
  for (const s of smokes) {
    if (s.life <= 0) continue;
    const r = s.radius * 0.9;
    if (r <= 4) continue;
    if (segCircle(x1, y1, x2, y2, s.x, s.y, r)) return true;
  }
  return false;
}

// 仅墙阻挡的 LOS（无人机用）
function wallLOS(map, x1, y1, x2, y2) {
  const TILE = map.tileCenter(0, 0).x * 2;
  let tx = Math.floor(x1 / TILE), ty = Math.floor(y1 / TILE);
  const tx2 = Math.floor(x2 / TILE), ty2 = Math.floor(y2 / TILE);
  const dx = Math.abs(tx2 - tx), dy = Math.abs(ty2 - ty);
  const sx = tx < tx2 ? 1 : -1, sy = ty < ty2 ? 1 : -1;
  let err = dx - dy, guard = 0;
  while (guard++ < 4096) {
    if (map.isWall(tx, ty) && !(tx === Math.floor(x1 / TILE) && ty === Math.floor(y1 / TILE))) return false;
    if (tx === tx2 && ty === ty2) return true;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; tx += sx; }
    if (e2 < dx) { err += dx; ty += sy; }
  }
  return true;
}

// 听觉：从本帧噪声列表中取该敌可听到的最强源
export function hearNoise(e, noises) {
  const def = e.def;
  if (!def.hearRange) return null;
  let best = null, bestI = 0;
  for (const n of noises) {
    const reach = def.hearRange + (n.radius || 0);
    const d2 = dist2(e.x, e.y, n.x, n.y);
    if (d2 > reach * reach) continue;
    const intensity = (n.intensity || 1) * (1 - Math.sqrt(d2) / reach);
    if (intensity > bestI) { bestI = intensity; best = n; }
  }
  return best ? { x: best.x, y: best.y, intensity: bestI } : null;
}
