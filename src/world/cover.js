// src/world/cover.js —— 掩体查找：为 AI 找一个能挡住威胁的可走瓦片。DOM 无关，可单测。

import { TILE } from '../config/game.js';

// 在 from 附近搜索 floor 瓦片，使得 cover/wall 大致位于该格与威胁之间。
// 返回世界坐标 {x,y} 或 null。
export function findCoverTile(map, fromX, fromY, threatX, threatY, radiusTiles = 7) {
  const ft = map.worldToTile(fromX, fromY);
  let best = null, bestScore = Infinity;
  for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      const tx = ft.tx + dx, ty = ft.ty + dy;
      if (!map.isFloor(tx, ty)) continue;
      const c = map.tileCenter(tx, ty);
      // 该格朝向威胁方向相邻是否有遮挡
      const ang = Math.atan2(threatY - c.y, threatX - c.x);
      const bx = tx + Math.round(Math.cos(ang));
      const by = ty + Math.round(Math.sin(ang));
      if (!map.isBlocked(bx, by)) continue;            // 威胁侧必须有掩体
      if (map.lineOfSight(c.x, c.y, threatX, threatY)) continue; // 仍被看到则无效
      // 评分：离自身近 + 离威胁不要太近
      const dSelf = (c.x - fromX) ** 2 + (c.y - fromY) ** 2;
      const dThreat = (c.x - threatX) ** 2 + (c.y - threatY) ** 2;
      const score = dSelf + Math.max(0, (4 * TILE) ** 2 - dThreat) * 0.5;
      if (score < bestScore) { bestScore = score; best = c; }
    }
  }
  return best;
}

// 侧翼点：在威胁两侧寻找可走格，绕过其正面
export function findFlankTile(map, fromX, fromY, threatX, threatY, side = 1, radiusTiles = 8) {
  const tt = map.worldToTile(threatX, threatY);
  const baseAng = Math.atan2(fromY - threatY, fromX - threatX);
  const ang = baseAng + side * Math.PI / 2;
  for (let r = radiusTiles; r >= 3; r--) {
    const tx = tt.tx + Math.round(Math.cos(ang) * r);
    const ty = tt.ty + Math.round(Math.sin(ang) * r);
    if (map.isFloor(tx, ty)) return map.tileCenter(tx, ty);
  }
  return null;
}
