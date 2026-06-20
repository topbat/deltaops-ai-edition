// src/ai/pathfinding.js —— 网格 A*（octile 启发 + 防穿角 + 二叉堆）。DOM 无关，可单测。

import { TILE } from '../config/game.js';

// 最小二叉堆
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(node) {
    const a = this.a; a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; this._down(0); }
    return top;
  }
  _down(i) {
    const a = this.a, n = a.length;
    while (true) {
      let s = i, l = 2 * i + 1, r = 2 * i + 2;
      if (l < n && a[l].f < a[s].f) s = l;
      if (r < n && a[r].f < a[s].f) s = r;
      if (s === i) break;
      [a[s], a[i]] = [a[i], a[s]]; i = s;
    }
  }
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

function octile(ax, ay, bx, by) {
  const dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
}

function nearestWalkable(map, tx, ty) {
  if (map.isWalkable(tx, ty)) return { x: tx, y: ty };
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (map.isWalkable(tx + dx, ty + dy)) return { x: tx + dx, y: ty + dy };
  }
  return null;
}

// 返回世界坐标路径点数组（不含起点格中心，含目标格中心），或 null。
export function findPath(map, sx, sy, gx, gy, maxNodes = 1500) {
  const s0 = map.worldToTile(sx, sy);
  const g0 = map.worldToTile(gx, gy);
  const start = nearestWalkable(map, s0.tx, s0.ty);
  const goal = nearestWalkable(map, g0.tx, g0.ty);
  if (!start || !goal) return null;
  if (start.x === goal.x && start.y === goal.y) {
    return [{ x: gx, y: gy }];
  }

  const W = map.w;
  const open = new MinHeap();
  const gScore = new Map();
  const came = new Map();
  const closed = new Set();
  const key = (x, y) => y * W + x;

  const startK = key(start.x, start.y);
  gScore.set(startK, 0);
  open.push({ x: start.x, y: start.y, f: octile(start.x, start.y, goal.x, goal.y) });

  let expanded = 0;
  while (open.size && expanded < maxNodes) {
    const cur = open.pop();
    const ck = key(cur.x, cur.y);
    if (closed.has(ck)) continue;
    closed.add(ck);
    expanded++;

    if (cur.x === goal.x && cur.y === goal.y) {
      return reconstruct(came, ck, map, gx, gy, W);
    }

    const cg = gScore.get(ck);
    for (const [dx, dy, cost] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!map.isWalkable(nx, ny)) continue;
      // 防穿角：对角移动要求两正交格都可走
      if (dx !== 0 && dy !== 0) {
        if (!map.isWalkable(cur.x + dx, cur.y) || !map.isWalkable(cur.x, cur.y + dy)) continue;
      }
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const tentative = cg + cost;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, tentative);
        came.set(nk, ck);
        open.push({ x: nx, y: ny, f: tentative + octile(nx, ny, goal.x, goal.y) });
      }
    }
  }
  return null; // 无路径或超预算
}

function reconstruct(came, endK, map, gx, gy, W) {
  const path = [];
  let k = endK;
  while (k !== undefined) {
    const x = k % W, y = (k / W) | 0;
    const c = map.tileCenter(x, y);
    path.push({ x: c.x, y: c.y });
    k = came.get(k);
  }
  path.reverse();
  path.shift();              // 去掉起点格
  if (path.length) { const last = path[path.length - 1]; last.x = gx; last.y = gy; } // 末点用精确目标
  return path.length ? path : [{ x: gx, y: gy }];
}

// 路径长度（瓦片估算，用于决策）
export function pathCostEstimate(map, sx, sy, gx, gy) {
  const a = map.worldToTile(sx, sy), b = map.worldToTile(gx, gy);
  return octile(a.tx, a.ty, b.tx, b.ty) * TILE;
}
