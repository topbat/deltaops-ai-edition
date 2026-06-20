// src/world/spawn.js —— 由地图 POI 生成初始敌人/拾取布置（数据，不直接 new 实体）。

import { ENEMIES } from '../config/enemies.js';

// 按难度与模式给出敌人配置列表（位置 + 类型 + 小队 + 巡逻点）。
// mapData 来自 mapgen；rng 可重现；countMul 来自 DDA。
export function planEnemies(mapData, rng, countMul = 1, opts = {}) {
  const spawns = mapData.enemySpawns.slice();
  const target = Math.max(4, Math.round(spawns.length * countMul));
  const list = [];

  // 类型权重池
  const pool = ['grunt', 'grunt', 'grunt', 'rusher', 'rusher', 'marksman', 'heavy', 'drone'];

  // 每个目标若是 hvt，则在该点放置一个 HVT + 护卫
  const objectiveHVT = (mapData.objectives || []).filter((o) => o.type === 'hvt');
  for (const o of objectiveHVT) {
    list.push({ x: o.x, y: o.y, typeId: 'hvt', squadId: 'hvt-' + o.id, patrol: null, guard: o.id });
    // 两名护卫
    for (let g = 0; g < 2 && spawns.length; g++) {
      const sp = nearest(spawns, o);
      list.push({ x: sp.x, y: sp.y, typeId: 'grunt', squadId: 'hvt-' + o.id, patrol: pickPatrol(mapData, rng) });
    }
  }

  let squadIdx = 0, inSquad = 0, squadId = 'sq0';
  for (let i = 0; list.length < target && i < spawns.length; i++) {
    const sp = spawns[i];
    const typeId = rng.pick(pool);
    if (inSquad === 0) { squadId = 'sq' + (squadIdx++); }
    list.push({ x: sp.x, y: sp.y, typeId, squadId, patrol: pickPatrol(mapData, rng) });
    inSquad = (inSquad + 1) % rng.int(2, 4);
  }
  return list;
}

function pickPatrol(mapData, rng) {
  if (!mapData.patrol || !mapData.patrol.length) return null;
  const n = rng.int(2, 4);
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(rng.pick(mapData.patrol));
  return pts;
}

function nearest(points, to) {
  let best = points[0], bd = Infinity, bi = 0;
  for (let i = 0; i < points.length; i++) {
    const d = (points[i].x - to.x) ** 2 + (points[i].y - to.y) ** 2;
    if (d < bd) { bd = d; best = points[i]; bi = i; }
  }
  points.splice(bi, 1);
  return best;
}

// 拾取点：武器弹药/护甲/医疗/情报/现金
export function planPickups(mapData, rng) {
  const kinds = ['ammo', 'armor', 'medkit', 'cash', 'cash', 'ammo'];
  return (mapData.loot || []).map((p) => ({
    x: p.x, y: p.y, kind: rng.pick(kinds), value: rng.int(40, 120),
  }));
}

export const validEnemyType = (id) => !!ENEMIES[id];
