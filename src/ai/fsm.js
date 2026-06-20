// src/ai/fsm.js —— 敌人行为有限状态机（§7）。被 entities/enemy.js 调用。
// ctx 约定见 src/match.js：{ map, player, time, squads, dda, rng, noises,
//   pathBudget:{remaining}, fireWeapon(shooter,spec,x,y,ang,owner), noise(x,y,r,i), camera }

import { AI } from './states.js';
import { canSee, hearNoise } from './perception.js';
import { findPath } from './pathfinding.js';
import { findCoverTile, findFlankTile } from '../world/cover.js';
import { moveCircle } from '../systems/collision.js';
import { rotateToward, dist } from '../core/math.js';
import { TILE } from '../config/game.js';

export function updateEnemyAI(e, ctx, dt) {
  e.repathTimer = Math.max(0, e.repathTimer - dt);
  const player = ctx.player;

  // —— 躲避破片手雷（高优先级，打断当前行为）——
  if (ctx.throwables) {
    const nade = dangerNade(ctx, e);
    if (nade) {
      const ang = Math.atan2(e.y - nade.y, e.x - nade.x);
      const sp = e.def.speed * 1.15;
      moveCircle(ctx.map, e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
      e.angle = ang;
      return;
    }
  }

  // —— 感知 ——
  const sees = player.alive && canSee(e, player.x, player.y, ctx.map, ctx.smokes);
  e.canSeePlayer = sees;
  if (sees) {
    e.lastSeen = { x: player.x, y: player.y, t: ctx.time };
    ctx.squads.report(e.squadId, player.x, player.y, ctx.time, e.def.flying ? 1.0 : 0.7);
    if (e.state === AI.IDLE || e.state === AI.PATROL || e.state === AI.SUSPICIOUS || e.state === AI.SEARCH) {
      enterCombat(e, ctx);
    }
  } else {
    // 听觉
    const heard = hearNoise(e, ctx.noises);
    if (heard && (e.state === AI.IDLE || e.state === AI.PATROL)) {
      e.lastSeen = { x: heard.x, y: heard.y, t: ctx.time };
      e.state = AI.SUSPICIOUS; e.stateTime = 0;
    }
    // 小队共享 LKP：队友看到也会过来
    if ((e.state === AI.IDLE || e.state === AI.PATROL) && ctx.squads.fresh(e.squadId, ctx.time, 5)) {
      const s = ctx.squads.get(e.squadId);
      e.lastSeen = { x: s.x, y: s.y, t: s.time };
      e.state = AI.SEARCH; e.stateTime = 0; e.searchTimer = 5;
    }
  }

  // 玩家已死：脱战
  if (!player.alive && (e.state === AI.COMBAT || e.state === AI.SUPPRESS || e.state === AI.FLANK || e.state === AI.TAKECOVER)) {
    e.state = AI.PATROL; e.stateTime = 0; e.path = null;
  }

  // —— 状态执行 ——
  switch (e.state) {
    case AI.IDLE: stIdle(e, ctx, dt); break;
    case AI.PATROL: stPatrol(e, ctx, dt); break;
    case AI.SUSPICIOUS: stSuspicious(e, ctx, dt); break;
    case AI.SEARCH: stSearch(e, ctx, dt); break;
    case AI.COMBAT: stCombat(e, ctx, dt); break;
    case AI.TAKECOVER: stTakeCover(e, ctx, dt); break;
    case AI.FLANK: stFlank(e, ctx, dt); break;
    case AI.SUPPRESS: stSuppress(e, ctx, dt); break;
    case AI.REGROUP:
    case AI.FLEE: stFlee(e, ctx, dt); break;
    default: e.state = AI.IDLE;
  }
}

function enterCombat(e, ctx) {
  e.state = AI.COMBAT; e.stateTime = 0; e.path = null;
  e.reactTimer = (0.35 + ctx.rng.next() * 0.25) / Math.max(0.6, ctx.dda.knobs.aggression);
  e.flankSide = ctx.rng.chance(0.5) ? 1 : -1;
}

// —— 各状态 ——
function stIdle(e, ctx, dt) {
  e.idleTimer -= dt;
  if (e.idleTimer <= 0) {
    e.idleTimer = 1 + ctx.rng.next() * 2;
    e.angle += (ctx.rng.next() - 0.5) * 1.2; // 环顾
  }
  if (e.patrol && e.patrol.length) { e.state = AI.PATROL; e.stateTime = 0; }
}

function stPatrol(e, ctx, dt) {
  if (!e.patrol || !e.patrol.length) { e.state = AI.IDLE; return; }
  const wp = e.patrol[e.patrolIndex % e.patrol.length];
  const d = moveTo(e, ctx, dt, wp.x, wp.y, 0.55);
  faceMove(e, dt, wp.x, wp.y);
  if (d < 18) { e.patrolIndex++; e.idleTimer = 0.5 + ctx.rng.next(); e.state = AI.IDLE; e.stateTime = 0; }
}

function stSuspicious(e, ctx, dt) {
  // 朝可疑点转身，短暂确认后前往调查
  if (e.lastSeen) faceTo(e, dt, e.lastSeen.x, e.lastSeen.y, 4);
  if (e.stateTime > 0.8) { e.state = AI.SEARCH; e.stateTime = 0; e.searchTimer = 5; }
}

function stSearch(e, ctx, dt) {
  e.searchTimer -= dt;
  if (e.lastSeen) {
    const d = moveTo(e, ctx, dt, e.lastSeen.x, e.lastSeen.y, 0.8);
    faceMove(e, dt, e.lastSeen.x, e.lastSeen.y);
    if (d < 24) {
      // 到达后环顾
      e.angle += (ctx.rng.next() - 0.5) * 2 * dt * 6;
    }
  }
  if (e.searchTimer <= 0) {
    e.state = e.patrol ? AI.PATROL : AI.IDLE; e.stateTime = 0; e.path = null;
  }
}

function stCombat(e, ctx, dt) {
  const player = ctx.player;
  const d = dist(e.x, e.y, player.x, player.y);
  faceTo(e, dt, player.x, player.y, 10);

  // 失去视野超过 1.5s → 搜索
  if (!e.canSeePlayer) {
    if (ctx.time - (e.lastSeen?.t ?? -99) > 1.5) { e.state = AI.SEARCH; e.stateTime = 0; e.searchTimer = 5; return; }
  }

  const hpRatio = e.hp / e.maxHp;
  // 低血逃跑
  if (hpRatio < 0.2) { e.state = AI.FLEE; e.stateTime = 0; e.path = null; return; }

  switch (e.def.behavior) {
    case 'keepdist': { // 射手：保持距离
      const want = e.def.viewRange * 0.65;
      if (d < want * 0.7) backpedal(e, ctx, dt, player, 0.9);
      else if (d > want * 1.15) moveTo(e, ctx, dt, player.x, player.y, 0.5);
      break;
    }
    case 'suppress': { // 重装：压制推进
      if (hpRatio < 0.5 && ctx.rng.chance(0.3 * dt * 60 / 60)) { /* 不退 */ }
      if (d > e.def.viewRange * 0.6) moveTo(e, ctx, dt, player.x, player.y, 0.6);
      if (e.stateTime > 1.2 && ctx.rng.chance(0.01)) { e.state = AI.SUPPRESS; e.suppressTimer = 2; }
      break;
    }
    case 'flank': { // 突击兵：贴脸 + 绕侧
      const mates = countSquadMates(ctx, e);
      if (mates >= 1 && d > 120 && ctx.rng.chance(0.008)) { e.state = AI.FLANK; e.stateTime = 0; e.path = null; break; }
      if (d > 90) moveTo(e, ctx, dt, player.x, player.y, 1.0); // 冲锋
      else strafe(e, ctx, dt, player);
      break;
    }
    case 'recon': { // 无人机：环绕保持视野
      orbit(e, ctx, dt, player, e.def.viewRange * 0.7);
      break;
    }
    default: { // standard / hvt
      if (hpRatio < 0.5 && e.stateTime > 0.6) { e.state = AI.TAKECOVER; e.stateTime = 0; e.path = null; break; }
      const want = e.def.viewRange * 0.5;
      if (d > want) moveTo(e, ctx, dt, player.x, player.y, 0.55);
      else if (d < want * 0.55) backpedal(e, ctx, dt, player, 0.5);
      else if (ctx.rng.chance(0.01)) strafe(e, ctx, dt, player);
    }
  }

  if (e.canSeePlayer) fireAt(e, ctx, player.x, player.y, d);
}

function stTakeCover(e, ctx, dt) {
  const player = ctx.player;
  if (!e._coverPt || e.stateTime < 0.001) {
    e._coverPt = findCoverTile(ctx.map, e.x, e.y, player.x, player.y, 7);
  }
  if (e._coverPt) {
    const d = moveTo(e, ctx, dt, e._coverPt.x, e._coverPt.y, 0.9);
    faceTo(e, dt, player.x, player.y, 8);
    if (d < 18) {
      // 已到掩体：探头射击
      if (e.canSeePlayer) fireAt(e, ctx, player.x, player.y, dist(e.x, e.y, player.x, player.y));
      if (e.stateTime > 2.5) { e.state = AI.COMBAT; e.stateTime = 0; e._coverPt = null; }
    }
  } else {
    e.state = AI.COMBAT; e.stateTime = 0; // 找不到掩体则正面战斗
  }
}

function stFlank(e, ctx, dt) {
  const player = ctx.player;
  if (!e._flankPt || e.stateTime < 0.001) {
    e._flankPt = findFlankTile(ctx.map, e.x, e.y, player.x, player.y, e.flankSide, 8)
      || { x: player.x, y: player.y };
  }
  const d = moveTo(e, ctx, dt, e._flankPt.x, e._flankPt.y, 1.0);
  faceMove(e, dt, e._flankPt.x, e._flankPt.y);
  if (e.canSeePlayer && dist(e.x, e.y, player.x, player.y) < e.def.viewRange * 0.6) {
    fireAt(e, ctx, player.x, player.y, dist(e.x, e.y, player.x, player.y));
  }
  if (d < 20 || e.stateTime > 3.5) { e.state = AI.COMBAT; e.stateTime = 0; e._flankPt = null; }
}

function stSuppress(e, ctx, dt) {
  const player = ctx.player;
  e.suppressTimer -= dt;
  faceTo(e, dt, e.lastSeen?.x ?? player.x, e.lastSeen?.y ?? player.y, 6);
  // 即便无完美视野也朝 LKP 压制
  const tx = e.lastSeen?.x ?? player.x, ty = e.lastSeen?.y ?? player.y;
  fireAt(e, ctx, tx, ty, dist(e.x, e.y, tx, ty), true);
  if (e.suppressTimer <= 0) { e.state = AI.COMBAT; e.stateTime = 0; }
}

function stFlee(e, ctx, dt) {
  const player = ctx.player;
  // 远离玩家，朝最近友军或地图反方向
  const ang = Math.atan2(e.y - player.y, e.x - player.x);
  const tx = e.x + Math.cos(ang) * 6 * TILE;
  const ty = e.y + Math.sin(ang) * 6 * TILE;
  moveTo(e, ctx, dt, tx, ty, 1.0);
  faceMove(e, dt, tx, ty);
  // 拉开距离且回血窗口（无回血，靠时间）后重整
  if (dist(e.x, e.y, player.x, player.y) > e.def.viewRange * 1.1 && e.stateTime > 2.5) {
    e.state = AI.SEARCH; e.stateTime = 0; e.searchTimer = 4;
  }
}

// —— 行动原语 ——
function moveTo(e, ctx, dt, tx, ty, speedMul = 1) {
  const straight = ctx.map.lineOfSight(e.x, e.y, tx, ty);
  const sp = e.def.speed * speedMul;
  if (straight) {
    e.path = null;
    const ang = Math.atan2(ty - e.y, tx - e.x);
    moveCircle(ctx.map, e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
  } else {
    requestPath(e, ctx, tx, ty);
    followPath(e, ctx, dt, speedMul);
  }
  return dist(e.x, e.y, tx, ty);
}

function requestPath(e, ctx, gx, gy) {
  if (e.repathTimer > 0 && e.path) return;
  if (ctx.pathBudget.remaining <= 0 && e.path) return;
  const p = findPath(ctx.map, e.x, e.y, gx, gy, 1200);
  ctx.pathBudget.remaining = Math.max(0, ctx.pathBudget.remaining - 1);
  e.repathTimer = 0.35 + ctx.rng.next() * 0.3;
  if (p && p.length) { e.path = p; e.pathIndex = 0; }
}

function followPath(e, ctx, dt, speedMul) {
  if (!e.path || e.pathIndex >= e.path.length) return;
  let wp = e.path[e.pathIndex];
  let guard = 0;
  while (dist(e.x, e.y, wp.x, wp.y) < 14 && e.pathIndex < e.path.length - 1 && guard++ < 8) {
    e.pathIndex++; wp = e.path[e.pathIndex];
  }
  const sp = e.def.speed * speedMul;
  const ang = Math.atan2(wp.y - e.y, wp.x - e.x);
  moveCircle(ctx.map, e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
}

function backpedal(e, ctx, dt, player, speedMul) {
  const ang = Math.atan2(e.y - player.y, e.x - player.x);
  const sp = e.def.speed * speedMul;
  moveCircle(ctx.map, e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
}

function strafe(e, ctx, dt, player) {
  const ang = Math.atan2(player.y - e.y, player.x - e.x) + Math.PI / 2 * e.flankSide;
  const sp = e.def.speed * 0.6;
  const hit = moveCircle(ctx.map, e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
  if (hit) e.flankSide *= -1;
}

function orbit(e, ctx, dt, player, radius) {
  const d = dist(e.x, e.y, player.x, player.y);
  const toAng = Math.atan2(e.y - player.y, e.x - player.x);
  const tangent = toAng + Math.PI / 2 * e.flankSide;
  let mx = Math.cos(tangent), my = Math.sin(tangent);
  // 维持半径
  if (d > radius * 1.2) { mx += Math.cos(toAng + Math.PI) * 0.8; my += Math.sin(toAng + Math.PI) * 0.8; }
  else if (d < radius * 0.8) { mx += Math.cos(toAng) * 0.8; my += Math.sin(toAng) * 0.8; }
  const l = Math.hypot(mx, my) || 1;
  const sp = e.def.speed * 0.9;
  moveCircle(ctx.map, e, (mx / l) * sp * dt, (my / l) * sp * dt);
}

function fireAt(e, ctx, tx, ty, d, suppressive = false) {
  if (e.fireCooldown > 0 || e.reactTimer > 0) return;
  const range = e.def.viewRange * 1.25;
  if (!suppressive && d > range) return;
  const agg = Math.max(0.6, ctx.dda.knobs.aggression);
  const ang = Math.atan2(ty - e.y, tx - e.x);
  const spec = enemySpec(e, suppressive);
  ctx.fireWeapon(e, spec, e.x, e.y, ang, 'enemy');
  e.fireCooldown = (1 / e.def.fireRate) / agg;
  e.muzzle = 0.06;
  ctx.noise(e.x, e.y, 150, 0.7);
}

function enemySpec(e, suppressive) {
  const acc = suppressive ? e.def.accuracy * 0.6 : e.def.accuracy;
  return {
    damage: e.def.damage,
    bulletSpeed: e.def.bulletSpeed,
    range: e.def.viewRange * 1.3,
    pellets: 1,
    spread: (1 - acc) * 22 + 1,
    pierce: 0,
    recoil: 0,
  };
}

function dangerNade(ctx, e) {
  let best = null, bd = Infinity;
  ctx.throwables.forEach((t) => {
    if (!t._alive || t.type !== 'frag') return;
    const r = t.blast * 1.4;
    const dx = t.x - e.x, dy = t.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < r * r && d2 < bd) { bd = d2; best = t; }
  });
  return best;
}

function countSquadMates(ctx, e) {
  let n = 0;
  ctx.forEachEnemy?.((o) => { if (o !== e && o._alive && o.squadId === e.squadId) n++; });
  return n;
}

function faceTo(e, dt, tx, ty, speed = 8) {
  const ang = Math.atan2(ty - e.y, tx - e.x);
  e.angle = rotateToward(e.angle, ang, speed * dt);
}
function faceMove(e, dt, tx, ty) { faceTo(e, dt, tx, ty, 6); }
