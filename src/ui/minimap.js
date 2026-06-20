// src/ui/minimap.js —— 小地图（右上角）+ 大地图（M 键全屏）。

import { COLORS, TILE, CONFIG } from '../config/game.js';
import { T } from '../world/tilemap.js';
import { AI } from '../ai/states.js';

export function drawMinimap(g, match, x, y, size, full = false) {
  const map = match.map;
  const scale = size / (Math.max(map.w, map.h) * TILE);
  g.save();
  g.translate(x, y);
  // 背景
  g.fillStyle = full ? 'rgba(10,13,11,0.96)' : 'rgba(10,13,11,0.8)';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = COLORS.hud; g.lineWidth = 2; g.strokeRect(1, 1, size - 2, size - 2);

  // 墙/掩体
  const step = full ? 1 : 2; // 小图降采样
  for (let ty = 0; ty < map.h; ty += step) {
    for (let tx = 0; tx < map.w; tx += step) {
      const v = map.get(tx, ty);
      if (v === T.FLOOR) continue;
      g.fillStyle = v === T.WALL ? '#3a463b' : '#5d553f';
      g.fillRect(tx * TILE * scale, ty * TILE * scale, Math.max(1, TILE * scale * step), Math.max(1, TILE * scale * step));
    }
  }
  const px = (wx) => wx * scale, py = (wy) => wy * scale;

  // 目标
  for (const o of match.objectives) {
    if (o.done) continue;
    g.fillStyle = COLORS.objective;
    g.beginPath(); g.arc(px(o.x), py(o.y), full ? 5 : 3, 0, Math.PI * 2); g.fill();
  }
  // 撤离
  g.fillStyle = match.extractActive ? COLORS.extract : COLORS.textDim;
  g.beginPath(); g.arc(px(match.extract.x), py(match.extract.y), full ? 6 : 4, 0, Math.PI * 2); g.fill();

  // 敌人（仅显示已被察觉/警戒的，保留战争迷雾感；大地图全显示）
  match.enemies.forEach((e) => {
    if (!e._alive) return;
    const alerted = e.state === AI.COMBAT || e.state === AI.SEARCH || e.state === AI.SUPPRESS || e.state === AI.FLANK || e.state === AI.TAKECOVER;
    if (!full && !alerted) return;
    g.fillStyle = e.carriesIntel ? COLORS.gold : COLORS.danger;
    g.fillRect(px(e.x) - 1.5, py(e.y) - 1.5, 3, 3);
  });

  // 玩家
  const p = match.player;
  g.fillStyle = COLORS.player;
  g.beginPath(); g.arc(px(p.x), py(p.y), full ? 5 : 3, 0, Math.PI * 2); g.fill();
  // 朝向
  g.strokeStyle = COLORS.playerAim; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(px(p.x), py(p.y));
  g.lineTo(px(p.x) + Math.cos(p.angle) * 8, py(p.y) + Math.sin(p.angle) * 8); g.stroke();

  g.restore();

  if (full) {
    g.fillStyle = COLORS.textDim; g.font = '12px monospace'; g.textAlign = 'center';
    g.fillText('按 M 关闭地图', x + size / 2, y + size + 18);
  }
}
