// src/world/tilemap.js —— 瓦片地图 + 视线(LOS)。DOM 无关，可单测。

import { TILE } from '../config/game.js';

export const T = { FLOOR: 0, WALL: 1, COVER: 2 };

export class TileMap {
  constructor(w, h, tiles) {
    this.w = w;
    this.h = h;
    this.tiles = tiles || new Uint8Array(w * h).fill(T.WALL);
  }
  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  get(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[this.idx(tx, ty)] : T.WALL; }
  set(tx, ty, v) { if (this.inBounds(tx, ty)) this.tiles[this.idx(tx, ty)] = v; }

  isWall(tx, ty) { return this.get(tx, ty) === T.WALL; }
  isCover(tx, ty) { return this.get(tx, ty) === T.COVER; }
  isFloor(tx, ty) { return this.get(tx, ty) === T.FLOOR; }
  // 阻挡移动/子弹/视线
  isBlocked(tx, ty) { const v = this.get(tx, ty); return v === T.WALL || v === T.COVER; }
  isWalkable(tx, ty) { return this.get(tx, ty) === T.FLOOR; }

  // 世界像素 → 瓦片
  worldToTile(x, y) { return { tx: Math.floor(x / TILE), ty: Math.floor(y / TILE) }; }
  tileCenter(tx, ty) { return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 }; }

  // 世界坐标点是否在墙/掩体内
  solidAt(x, y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    return this.isBlocked(tx, ty);
  }

  // 两个世界坐标之间是否有视线（不被墙/掩体阻挡）。超覆盖 Bresenham。
  lineOfSight(x1, y1, x2, y2) {
    let tx = Math.floor(x1 / TILE), ty = Math.floor(y1 / TILE);
    const tx2 = Math.floor(x2 / TILE), ty2 = Math.floor(y2 / TILE);
    const dx = Math.abs(tx2 - tx), dy = Math.abs(ty2 - ty);
    const sx = tx < tx2 ? 1 : -1, sy = ty < ty2 ? 1 : -1;
    let err = dx - dy;
    let guard = 0;
    while (guard++ < 4096) {
      if (this.isBlocked(tx, ty)) {
        // 起点/终点本格允许（实体可贴墙），中途阻挡才算挡视线
        if (!(tx === Math.floor(x1 / TILE) && ty === Math.floor(y1 / TILE))) return false;
      }
      if (tx === tx2 && ty === ty2) return true;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; tx += sx; }
      if (e2 < dx) { err += dx; ty += sy; }
    }
    return true;
  }
}
