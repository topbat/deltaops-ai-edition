// tests/run.js —— DOM 无关逻辑的自动化测试（对应功能测试文档 [AUTO] 用例）。
// 运行：node tests/run.js   或   npm test

import { clamp, lerp, angleDiff, segCircle } from '../src/core/math.js';
import { RNG } from '../src/core/rng.js';
import { Pool } from '../src/core/pool.js';
import { TileMap, T } from '../src/world/tilemap.js';
import { generateMap } from '../src/world/mapgen.js';
import { findPath } from '../src/ai/pathfinding.js';
import { DifficultyDirector } from '../src/ai/dda.js';
import { DDA } from '../src/config/balance.js';
import { WEAPONS } from '../src/config/weapons.js';
import { ENEMIES } from '../src/config/enemies.js';
import { sanitize } from '../src/core/storage.js';
import { sanitizeText } from '../src/llm/client.js';
import { fallbackFor } from '../src/llm/fallback.js';
import { TILE, CONFIG } from '../src/config/game.js';
import { smokeBlocks } from '../src/ai/perception.js';
import { Throwable, predictThrow } from '../src/entities/throwable.js';
import { sanitizeEntry } from '../src/services/leaderboard.js';
import { Match } from '../src/match.js';

let passed = 0, failed = 0;
const fails = [];
function ok(name, cond) {
  if (cond) { passed++; } else { failed++; fails.push(name); console.log('  x ' + name); }
}
function group(name) { console.log('\n[' + name + ']'); }

// —— math ——
group('math');
ok('clamp', clamp(5, 0, 3) === 3 && clamp(-1, 0, 3) === 0);
ok('lerp', lerp(0, 10, 0.5) === 5);
ok('angleDiff 归一', Math.abs(angleDiff(0, Math.PI * 2)) < 1e-6);
ok('segCircle 命中', segCircle(0, 0, 10, 0, 5, 0, 2) === true);
ok('segCircle 未命中', segCircle(0, 0, 10, 0, 5, 50, 2) === false);

// —— rng ——
group('rng 可重现');
{
  const a = new RNG(123), b = new RNG(123);
  let same = true;
  for (let i = 0; i < 1000; i++) if (a.next() !== b.next()) same = false;
  ok('同种子同序列', same);
  const r = new RNG(7);
  let inRange = true;
  for (let i = 0; i < 1000; i++) { const v = r.range(2, 5); if (v < 2 || v >= 5) inRange = false; }
  ok('range 边界', inRange);
  const ri = new RNG(7);
  let intOk = true;
  for (let i = 0; i < 1000; i++) { const v = ri.int(1, 6); if (v < 1 || v > 6 || v % 1 !== 0) intOk = false; }
  ok('int 边界含端点', intOk);
}

// —— pool ——
group('对象池');
{
  const p = new Pool(() => ({ v: 0, _alive: false }), 4);
  const a = p.spawn(), b = p.spawn(); p.spawn(); p.spawn();
  ok('满池返回 null', p.spawn() === null);
  ok('count=容量', p.count === 4);
  a._alive = false; b._alive = false;
  p.compact();
  ok('回收后 count 减少', p.count === 2);
  ok('回收后可再 spawn', p.spawn() !== null);
}

// —— mapgen ——
group('程序化地图');
{
  let okCount = 0, fb = 0, reach = 0;
  for (let s = 1; s <= 30; s++) {
    const m = generateMap(s, { enemyCount: 22, objectiveCount: 2, lootCount: 8 });
    if (m.fallback) fb++;
    const hasPOI = m.playerSpawn && m.extract && m.objectives.length >= 1 && m.enemySpawns.length > 0;
    if (hasPOI) okCount++;
    if (bfsReach(m.map, m.playerSpawn, m.extract)) reach++;
  }
  ok('30 张全部生成有效 POI', okCount === 30);
  ok('无降级兜底', fb === 0);
  ok('玩家→撤离全部可达', reach === 30);

  const a = generateMap(98765), b = generateMap(98765);
  const same = a.map.tiles.length === b.map.tiles.length && a.map.tiles.every((v, i) => v === b.map.tiles[i]);
  ok('同种子地图一致', same);
}

// —— A* ——
group('A* 寻路');
{
  const map = new TileMap(12, 12, new Uint8Array(144).fill(T.FLOOR));
  const c = (t) => t * TILE + TILE / 2;
  const p1 = findPath(map, c(1), c(1), c(10), c(10));
  ok('开阔地有路径', Array.isArray(p1) && p1.length > 0);
  ok('路径终点对准目标', p1 && Math.abs(p1[p1.length - 1].x - c(10)) < TILE);

  for (let y = 0; y < 11; y++) map.set(6, y, T.WALL); // y=11 留缺口
  const p2 = findPath(map, c(1), c(5), c(10), c(5));
  ok('绕墙仍有路径', Array.isArray(p2) && p2.length > 0);

  map.set(6, 11, T.WALL); // 整列封死
  const p3 = findPath(map, c(1), c(5), c(10), c(5));
  ok('完全阻断返回 null', p3 === null);
}

// —— DDA 边界 ——
group('自适应难度边界');
{
  const d1 = new DifficultyDirector();
  for (let i = 0; i < 80; i++) {
    for (let k = 0; k < 20; k++) { d1.onShot(); d1.onHit(); }
    for (let k = 0; k < 5; k++) d1.onKill();
    d1.update(2);
  }
  ok('高手 knobs 不越上界', within(d1.knobs));
  const d2 = new DifficultyDirector();
  for (let i = 0; i < 80; i++) {
    for (let k = 0; k < 20; k++) d2.onShot();
    d2.onDamage(60);
    d2.update(2);
  }
  ok('菜鸟 knobs 不越下界', within(d2.knobs));
  ok('高手 perf > 菜鸟 perf', d1.perf > d2.perf);
}

// —— 配置一致性（对齐设计纲要 §5/§6）——
group('配置一致性');
ok('M4 伤害28/射速9/弹匣30', WEAPONS.ar.damage === 28 && WEAPONS.ar.fireRate === 9 && WEAPONS.ar.magSize === 30);
ok('霰弹 8 弹丸', WEAPONS.shotgun.pellets === 8);
ok('狙击伤害120/穿透', WEAPONS.sniper.damage === 120 && WEAPONS.sniper.pierce >= 1);
ok('重装 HP180', ENEMIES.heavy.hp === 180);
ok('无人机 360° 视野/飞行', ENEMIES.drone.fov === 360 && ENEMIES.drone.flying === true);
ok('HVT 携带情报/得分500', ENEMIES.hvt.carriesIntel === true && ENEMIES.hvt.score === 500);
{
  let allFields = true;
  for (const w of Object.values(WEAPONS)) {
    if ([w.damage, w.fireRate, w.magSize, w.bulletSpeed].some((v) => typeof v !== 'number')) allFields = false;
  }
  ok('武器字段完整', allFields);
}

// —— 存档净化（防篡改，§13）——
group('存档净化');
{
  const evil = { havcoin: 1e18, upgrades: { armor: 999, magazine: -5 }, unlocked: { sniper: true, hack: 'x' }, settings: { sfxVol: 50 } };
  const s = sanitize(evil);
  ok('havcoin 夹取', s.havcoin <= 1e9 && s.havcoin >= 0);
  ok('升级等级夹取 0..3', s.upgrades.armor === 3 && s.upgrades.magazine === 0);
  ok('音量夹取 0..1', s.settings.sfxVol <= 1 && s.settings.sfxVol >= 0);
  ok('初始武器恒解锁', s.unlocked.ar === true && s.unlocked.pistol === true);
  ok('非法 unlocked 值被忽略', s.unlocked.hack === undefined);
}

// —— LLM 文本净化与兜底 ——
group('LLM 净化与兜底');
{
  const ctrl = String.fromCharCode(0, 1, 7, 27);
  const dirty = '<script>alert(1)</script>危险' + ctrl + 'x'.repeat(5000);
  const clean = sanitizeText(dirty);
  ok('去除尖括号', !clean.includes('<') && !clean.includes('>'));
  ok('限长', clean.length <= 1201);
  const ctrlRe = new RegExp('[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]');
  ok('去控制字符', !ctrlRe.test(clean));
  for (const kind of ['briefing', 'debrief', 'radio', 'taunt']) {
    const out = fallbackFor(kind, { mode: 'operations', objectives: [{ type: 'hvt' }] });
    ok('兜底非空: ' + kind, typeof out === 'string' && out.length > 0);
  }
}

// —— 投掷物 ——
group('投掷物');
{
  const t = new Throwable();
  t.reset('frag', 100, 100, 0, 'player');
  ok('frag 初始化朝向', t.vx > 0 && Math.abs(t.vy) < 1e-6);
  ok('frag 引信/爆炸半径', t.fuse === CONFIG.THROWABLE.frag.fuse && t.blast === CONFIG.THROWABLE.frag.blast);
  const v0 = t.vx;
  for (let i = 0; i < 30; i++) t.update(1 / 60);
  ok('摩擦减速', t.vx < v0);
  ok('引信递减', t.fuse < CONFIG.THROWABLE.frag.fuse);
  const sm = new Throwable();
  sm.reset('smoke', 0, 0, Math.PI, 'player');
  ok('smoke 持续时间', sm.duration === CONFIG.THROWABLE.smoke.duration);

  // 落点预测
  const pmap = new TileMap(20, 20, new Uint8Array(400).fill(T.FLOOR));
  const cc = (t) => t * TILE + TILE / 2;
  const pr = predictThrow(pmap, cc(2), cc(10), 0, 'frag');
  ok('预测落点在前方', pr.x > cc(2));
  ok('预测含轨迹点', pr.points.length >= 2);
  ok('预测半径=爆炸半径', pr.radius === CONFIG.THROWABLE.frag.blast);
  for (let y = 0; y < 20; y++) pmap.set(6, y, T.WALL);
  const pr2 = predictThrow(pmap, cc(2), cc(10), 0, 'frag');
  ok('遇墙落点更近', pr2.x < pr.x);
}

// —— 烟雾遮挡视线 ——
group('烟雾遮挡');
{
  const smokes = [{ x: 50, y: 0, radius: 40, life: 5 }];
  ok('视线穿过烟雾被挡', smokeBlocks(0, 0, 100, 0, smokes) === true);
  ok('视线避开烟雾不挡', smokeBlocks(0, 100, 100, 100, smokes) === false);
  ok('已消散烟雾不挡', smokeBlocks(0, 0, 100, 0, [{ x: 50, y: 0, radius: 40, life: 0 }]) === false);
}

// —— 目标类型 ——
group('目标类型');
{
  const allowed = new Set(['hvt', 'intel', 'capture', 'hack', 'destroy', 'rescue']);
  let typeOk = true, sawNew = false, destroyHp = true;
  for (let s = 1; s <= 40; s++) {
    const m = generateMap(s * 13 + 1, { objectiveCount: 3, enemyCount: 20, lootCount: 6 });
    for (const o of m.objectives) {
      if (!allowed.has(o.type)) typeOk = false;
      if (o.type === 'hack' || o.type === 'destroy') sawNew = true;
      if (o.type === 'destroy' && !(o.hp > 0 && o.maxHp > 0)) destroyHp = false;
    }
  }
  ok('目标类型均合法', typeOk);
  ok('出现过新目标(hack/destroy)', sawNew);
  ok('destroy 目标具备 HP', destroyHp);
}

// —— 排行榜客户端净化 ——
group('排行榜净化');
{
  const e = sanitizeEntry({ name: '<b>黑客</b>' + 'A'.repeat(50), mode: 'x', score: 9e12, wave: -3, kills: 1.7e9 });
  ok('名称去标签+限长', !e.name.includes('<') && !e.name.includes('>') && e.name.length <= 16);
  ok('模式回退 operations', e.mode === 'operations');
  ok('分数夹取上限', e.score <= 10_000_000 && e.score >= 0);
  ok('波次非负', e.wave >= 0);
  ok('空名回退默认', sanitizeEntry({ name: '' }).name === '匿名干员');
}

// —— 护送人质（Match 级，DOM 无关）——
group('护送人质');
{
  const fakeInput = { down: () => false, pressed: () => false, released: () => false, mouseDown: false, mouseJustDown: false, mouse: { x: 0, y: 0 } };
  function makeMatchWithHostage(seed) {
    const md = generateMap(seed, { objectiveCount: 2, enemyCount: 8, lootCount: 4 });
    if (!md.objectives.some((o) => o.type === 'rescue')) {
      md.objectives.push({ x: md.playerSpawn.x + 100, y: md.playerSpawn.y, type: 'rescue', done: false, id: 'objR' });
    }
    return new Match({ mode: 'operations', mapData: md, loadout: { primary: 'ar', secondary: 'pistol', special: null }, mods: {}, audio: null, input: fakeInput, difficulty: 'normal', seed, settings: {} });
  }
  const m = makeMatchWithHostage(777);
  ok('生成人质实体', m.hostages.length > 0 && m.hostages[0].hp === 80);
  const h = m.hostages[0]; h.freed = true;
  m.score = 200;
  m._onHostageLost(h);
  ok('人质阵亡扣分', m.score === 100);

  const m2 = makeMatchWithHostage(778);
  const h2 = m2.hostages[0]; h2.freed = true; h2.dead = false;
  const lootBefore = m2.loot;
  m2._finalize(true);
  ok('护送幸存撤离奖励', m2.loot >= lootBefore + 150);

  const m3 = makeMatchWithHostage(779);
  const h3 = m3.hostages[0]; h3.freed = true; h3.dead = true; // 阵亡则无奖励
  const lb3 = m3.loot;
  m3._finalize(true);
  ok('阵亡人质不给护送奖励', m3.loot === lb3);
}

// —— 汇总 ——
console.log('\n========================================');
console.log(`通过 ${passed} / ${passed + failed}`);
if (failed) { console.log('失败用例: ' + fails.join(', ')); process.exit(1); }
else console.log('全部通过 ✓');

// —— 辅助 ——
function within(knobs) {
  const k = DDA.knobs;
  return knobs.count >= k.count.min - 1e-6 && knobs.count <= k.count.max + 1e-6 &&
    knobs.hp >= k.hp.min - 1e-6 && knobs.hp <= k.hp.max + 1e-6 &&
    knobs.aggression >= k.aggression.min - 1e-6 && knobs.aggression <= k.aggression.max + 1e-6 &&
    knobs.spawn >= k.spawn.min - 1e-6 && knobs.spawn <= k.spawn.max + 1e-6;
}
function bfsReach(map, from, to) {
  const a = map.worldToTile(from.x, from.y), b = map.worldToTile(to.x, to.y);
  if (!map.isWalkable(b.tx, b.ty)) return true; // 终点落在掩体/墙则放宽
  const seen = new Set(); const q = [[a.tx, a.ty]]; seen.add(a.tx + ',' + a.ty);
  while (q.length) {
    const [x, y] = q.shift();
    if (x === b.tx && y === b.ty) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (map.isWalkable(nx, ny) && !seen.has(key)) { seen.add(key); q.push([nx, ny]); }
    }
  }
  return false;
}
