// src/world/mapgen.js —— 程序化地图生成（BSP 房间 + 走廊 + 掩体散布 + 连通校验）。
// 同种子同结果（§9）。DOM 无关，可单测。

import { TileMap, T } from './tilemap.js';
import { RNG } from '../core/rng.js';
import { TILE } from '../config/game.js';

// 生成一张地图。opts: { w,h, mode, enemyCount, objectiveCount, lootCount }
export function generateMap(seed, opts = {}) {
  const w = opts.w || 48;
  const h = opts.h || 48;
  const objectiveCount = opts.objectiveCount ?? 2;
  const lootCount = opts.lootCount ?? 8;
  const enemyCount = opts.enemyCount ?? 22;

  const maxRetries = 12;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const rng = new RNG((seed >>> 0) + attempt * 7919);
    const result = tryGenerate(rng, w, h, { objectiveCount, lootCount, enemyCount, mode: opts.mode });
    if (result) {
      result.seed = seed >>> 0;
      result.attempt = attempt;
      return result;
    }
  }
  // 兜底：开放竞技场（永不失败）
  return arena(seed >>> 0, w, h, { objectiveCount, lootCount, enemyCount });
}

function tryGenerate(rng, w, h, opts) {
  const map = new TileMap(w, h);
  map.tiles.fill(T.WALL);

  // —— BSP 切分 ——
  const leaves = [];
  const root = { x: 1, y: 1, w: w - 2, h: h - 2 };
  splitBSP(root, rng, leaves, 0);

  // —— 每个叶子开房间 ——
  const rooms = [];
  for (const leaf of leaves) {
    const rw = Math.max(4, rng.int(Math.floor(leaf.w * 0.5), leaf.w - 1));
    const rh = Math.max(4, rng.int(Math.floor(leaf.h * 0.5), leaf.h - 1));
    const rx = leaf.x + rng.int(0, leaf.w - rw);
    const ry = leaf.y + rng.int(0, leaf.h - rh);
    carveRect(map, rx, ry, rw, rh);
    rooms.push({ x: rx, y: ry, w: rw, h: rh, cx: (rx + rw / 2) | 0, cy: (ry + rh / 2) | 0 });
  }
  if (rooms.length < 3) return null;

  // —— 连接房间（链式保证连通 + 少量回环）——
  for (let i = 1; i < rooms.length; i++) {
    carveCorridor(map, rooms[i - 1], rooms[i], rng);
  }
  const extraLinks = Math.min(3, rooms.length - 2);
  for (let i = 0; i < extraLinks; i++) {
    const a = rng.pick(rooms), b = rng.pick(rooms);
    if (a !== b) carveCorridor(map, a, b, rng);
  }

  // —— 连通性校验（floor flood fill 必须覆盖全部 floor）——
  if (!fullyConnected(map)) return null;

  // —— 掩体散布（单格，放置后仍连通才保留）——
  scatterCover(map, rng, rooms);

  // —— POI 布点 ——
  rng.shuffle(rooms);
  const playerRoom = rooms[0];
  const playerSpawn = map.tileCenter(playerRoom.cx, playerRoom.cy);

  // 撤离点：离玩家最远的房间
  let extractRoom = rooms[1];
  let far = -1;
  for (const r of rooms) {
    const d = (r.cx - playerRoom.cx) ** 2 + (r.cy - playerRoom.cy) ** 2;
    if (d > far) { far = d; extractRoom = r; }
  }
  const extract = map.tileCenter(extractRoom.cx, extractRoom.cy);

  // 目标点：除玩家/撤离房间外挑选
  const candidateRooms = rooms.filter((r) => r !== playerRoom && r !== extractRoom);
  const objTypes = ['intel', 'capture', 'hack', 'destroy', 'rescue'];
  const objectives = [];
  const nObj = Math.min(opts.objectiveCount, Math.max(1, candidateRooms.length));
  for (let i = 0; i < nObj; i++) {
    const r = candidateRooms[i % candidateRooms.length];
    const p = map.tileCenter(r.cx, r.cy);
    const type = (i === 0 && rng.chance(0.55)) ? 'hvt' : rng.pick(objTypes);
    const o = { x: p.x, y: p.y, type, done: false, id: 'obj' + i };
    if (type === 'destroy') { o.hp = 220; o.maxHp = 220; o.radius = 18; }
    objectives.push(o);
  }

  // 战利品点：随机 floor
  const floors = collectFloors(map);
  const loot = sampleFloorsFar(floors, rng, opts.lootCount, playerSpawn, 5 * TILE);

  // 敌人出生点：远离玩家出生
  const enemySpawns = sampleFloorsFar(floors, rng, opts.enemyCount, playerSpawn, 7 * TILE);

  // 巡逻路点
  const patrol = sampleFloorsFar(floors, rng, Math.min(24, floors.length), playerSpawn, 3 * TILE);

  // 校验：玩家→各目标→撤离 可达
  if (!reachable(map, playerSpawn, extract)) return null;
  for (const o of objectives) {
    if (!reachable(map, playerSpawn, o)) return null;
  }

  return {
    map, w, h,
    playerSpawn, extract, objectives, loot, enemySpawns, patrol,
    rooms,
  };
}

// —— BSP ——
function splitBSP(node, rng, out, depth) {
  const MIN = 8;
  const maxDepth = 5;
  const canSplitW = node.w > MIN * 2;
  const canSplitH = node.h > MIN * 2;
  if (depth >= maxDepth || (!canSplitW && !canSplitH) || (depth >= 2 && rng.chance(0.25))) {
    out.push(node);
    return;
  }
  let horizontal;
  if (canSplitW && canSplitH) horizontal = rng.chance(0.5);
  else horizontal = !canSplitW; // 只能纵切则横切
  if (horizontal) {
    const split = rng.int(MIN, node.h - MIN);
    splitBSP({ x: node.x, y: node.y, w: node.w, h: split }, rng, out, depth + 1);
    splitBSP({ x: node.x, y: node.y + split, w: node.w, h: node.h - split }, rng, out, depth + 1);
  } else {
    const split = rng.int(MIN, node.w - MIN);
    splitBSP({ x: node.x, y: node.y, w: split, h: node.h }, rng, out, depth + 1);
    splitBSP({ x: node.x + split, y: node.y, w: node.w - split, h: node.h }, rng, out, depth + 1);
  }
}

function carveRect(map, x, y, w, h) {
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      if (map.inBounds(i, j)) map.set(i, j, T.FLOOR);
    }
  }
}

// 2 格宽 L 形走廊
function carveCorridor(map, a, b, rng) {
  const horizFirst = rng.chance(0.5);
  const ax = a.cx, ay = a.cy, bx = b.cx, by = b.cy;
  if (horizFirst) {
    carveH(map, ax, bx, ay);
    carveV(map, ay, by, bx);
  } else {
    carveV(map, ay, by, ax);
    carveH(map, ax, bx, by);
  }
}
function carveH(map, x1, x2, y) {
  const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
  for (let x = lo; x <= hi; x++) {
    map.set(x, y, T.FLOOR);
    map.set(x, y + 1, T.FLOOR);
  }
}
function carveV(map, y1, y2, x) {
  const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
  for (let y = lo; y <= hi; y++) {
    map.set(x, y, T.FLOOR);
    map.set(x + 1, y, T.FLOOR);
  }
}

// 掩体：在房间内部随机放单格，确保不堵连通
function scatterCover(map, rng, rooms) {
  for (const r of rooms) {
    const n = rng.int(1, 4);
    for (let k = 0; k < n; k++) {
      const cx = rng.int(r.x + 1, r.x + r.w - 2);
      const cy = rng.int(r.y + 1, r.y + r.h - 2);
      if (!map.isFloor(cx, cy)) continue;
      // 不在出入口处（四邻 floor 数 >=3 才放，避免堵门）
      let open = 0;
      if (map.isFloor(cx - 1, cy)) open++;
      if (map.isFloor(cx + 1, cy)) open++;
      if (map.isFloor(cx, cy - 1)) open++;
      if (map.isFloor(cx, cy + 1)) open++;
      if (open < 3) continue;
      map.set(cx, cy, T.COVER);
      if (!fullyConnected(map)) map.set(cx, cy, T.FLOOR); // 回滚
    }
  }
}

// —— 连通性 ——
function collectFloors(map) {
  const out = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++)
      if (map.isFloor(x, y)) out.push({ x, y });
  return out;
}

function fullyConnected(map) {
  // 从任一 floor flood fill，覆盖数应等于 floor 总数
  let start = null, total = 0;
  for (let y = 0; y < map.h && !start; y++)
    for (let x = 0; x < map.w; x++)
      if (map.isFloor(x, y)) { start = { x, y }; break; }
  if (!start) return false;
  for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === T.FLOOR) total++;
  const seen = new Uint8Array(map.tiles.length);
  const stack = [start];
  seen[map.idx(start.x, start.y)] = 1;
  let count = 0;
  while (stack.length) {
    const c = stack.pop();
    count++;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of nb) {
      const nx = c.x + dx, ny = c.y + dy;
      if (map.isFloor(nx, ny) && !seen[map.idx(nx, ny)]) {
        seen[map.idx(nx, ny)] = 1;
        stack.push({ x: nx, y: ny });
      }
    }
  }
  return count === total;
}

function reachable(map, from, to) {
  const a = map.worldToTile(from.x, from.y);
  const b = map.worldToTile(to.x, to.y);
  const seen = new Uint8Array(map.tiles.length);
  const start = nearestFloor(map, a.tx, a.ty);
  const goal = nearestFloor(map, b.tx, b.ty);
  if (!start || !goal) return false;
  const stack = [start];
  seen[map.idx(start.x, start.y)] = 1;
  while (stack.length) {
    const c = stack.pop();
    if (c.x === goal.x && c.y === goal.y) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx, ny = c.y + dy;
      if (map.isFloor(nx, ny) && !seen[map.idx(nx, ny)]) {
        seen[map.idx(nx, ny)] = 1;
        stack.push({ x: nx, y: ny });
      }
    }
  }
  return false;
}

function nearestFloor(map, tx, ty) {
  if (map.isFloor(tx, ty)) return { x: tx, y: ty };
  for (let r = 1; r < 6; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (map.isFloor(tx + dx, ty + dy)) return { x: tx + dx, y: ty + dy };
      }
  }
  return null;
}

function sampleFloorsFar(floors, rng, count, fromWorld, minDistPx) {
  const pool = floors.slice();
  rng.shuffle(pool);
  const out = [];
  const minD2 = minDistPx * minDistPx;
  for (const f of pool) {
    if (out.length >= count) break;
    const wx = f.x * TILE + TILE / 2, wy = f.y * TILE + TILE / 2;
    if ((wx - fromWorld.x) ** 2 + (wy - fromWorld.y) ** 2 < minD2) continue;
    out.push({ x: wx, y: wy });
  }
  // 不足则放宽距离填满
  for (const f of pool) {
    if (out.length >= count) break;
    const wx = f.x * TILE + TILE / 2, wy = f.y * TILE + TILE / 2;
    if (out.find((o) => o.x === wx && o.y === wy)) continue;
    out.push({ x: wx, y: wy });
  }
  return out;
}

// 兜底竞技场（带边墙 + 散点掩体），保证永不失败
function arena(seed, w, h, opts) {
  const rng = new RNG(seed ^ 0x9e3779b9);
  const map = new TileMap(w, h);
  map.tiles.fill(T.WALL);
  carveRect(map, 2, 2, w - 4, h - 4);
  for (let k = 0; k < 40; k++) {
    const x = rng.int(4, w - 5), y = rng.int(4, h - 5);
    map.set(x, y, T.COVER);
  }
  const center = map.tileCenter((w / 2) | 0, (h / 2) | 0);
  const floors = collectFloors(map);
  return {
    map, w, h,
    playerSpawn: center,
    extract: map.tileCenter(4, 4),
    objectives: [{ x: map.tileCenter(w - 5, h - 5).x, y: map.tileCenter(w - 5, h - 5).y, type: 'capture', done: false, id: 'obj0' }],
    loot: sampleFloorsFar(floors, rng, opts.lootCount, center, 4 * TILE),
    enemySpawns: sampleFloorsFar(floors, rng, opts.enemyCount, center, 6 * TILE),
    patrol: sampleFloorsFar(floors, rng, 16, center, 3 * TILE),
    rooms: [{ x: 2, y: 2, w: w - 4, h: h - 4, cx: (w / 2) | 0, cy: (h / 2) | 0 }],
    fallback: true,
  };
}
