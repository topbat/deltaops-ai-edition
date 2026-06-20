// tests/smoke.js —— 无头集成冒烟：桩出 DOM/Canvas，真正构造 App 并驱动完整流程，
// 验证模块图加载、跨模块装配、作战循环与状态机在运行时无异常。
// 运行：node tests/smoke.js

const noop = () => {};

function makeCtx() {
  const store = {};
  const grad = { addColorStop: noop };
  return new Proxy(store, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'measureText') return (s) => ({ width: (s ? String(s).length : 0) * 7 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => grad;
      if (p === 'getImageData') return () => ({ data: [] });
      return noop;
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}
function makeCanvas() {
  return {
    width: 960, height: 540, style: {},
    getContext: () => makeCtx(),
    addEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
  };
}

const handlers = {};
const canvas = makeCanvas();
globalThis.window = {
  addEventListener: (type, fn) => { handlers[type] = fn; },
  removeEventListener: noop,
  innerWidth: 1280, innerHeight: 720,
  __deltaops: null,
};
globalThis.document = {
  getElementById: () => canvas,
  createElement: () => makeCanvas(),
  addEventListener: (type, fn) => { handlers[type] = fn; },
};
class FakeAC {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  resume() {}
  createOscillator() { return { frequency: { setValueAtTime: noop, exponentialRampToValueAtTime: noop }, type: '', connect: noop, start: noop, stop: noop }; }
  createGain() { return { gain: { setValueAtTime: noop, exponentialRampToValueAtTime: noop, value: 0 }, connect: noop }; }
  createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
  createBufferSource() { return { buffer: null, connect: noop, start: noop }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect: noop }; }
}
globalThis.window.AudioContext = FakeAC;
globalThis.AudioContext = FakeAC;
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return makeCtx(); } };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = noop;
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let passed = 0, failed = 0; const fails = [];
function ok(name, cond) { if (cond) passed++; else { failed++; fails.push(name); console.log('  x ' + name); } }

await import('../src/main.js');

ok('注册 DOMContentLoaded', typeof handlers.DOMContentLoaded === 'function');
handlers.DOMContentLoaded();
const app = globalThis.window.__deltaops;
ok('App 构造成功', !!app);

// BOOT -> MENU
app.update(1 / 60);
ok('进入主菜单', app.state === 'MENU');
app.render(); // 菜单可绘制

// 渲染各 UI 屏不抛异常
for (const st of ['MENU', 'LOADOUT', 'RESULT']) {
  app.lastResult = app.lastResult || { mode: 'operations', extracted: false, kills: 0, score: 0, loot: 0, coin: 0, duration: 10, wave: 0 };
  app.state = st; app.render();
}
ok('UI 屏渲染无异常', true);

// —— 行动模式整局 ——
app.state = 'MENU';
app.beginOperation('operations');
ok('简报状态', app.state === 'BRIEFING');
ok('待部署会话已就绪', !!app.pendingMatch);
const enemyN = app.pendingMatch.enemies.count;
ok('行动模式预置敌人 > 0', enemyN > 0);
app.render(); // 简报屏

app.deploy();
ok('部署进入作战', app.state === 'PLAYING' && !!app.match);

ok('初始携带手雷', app.match.player.grenades.frag > 0 && app.match.player.grenades.smoke > 0);

const input = app.input;
let ticks = 0, threw = null, maxThrow = 0, maxSmoke = 0;
try {
  for (let i = 0; i < 1500; i++) {
    input.keys.add('KeyW');
    if (i % 120 < 60) input.keys.add('KeyD'); else input.keys.delete('KeyD');
    input.mouseDown = true;
    input.mouse.x = 480 + Math.sin(i * 0.1) * 200;
    input.mouse.y = 270 + Math.cos(i * 0.13) * 150;
    // 按住数帧后松开 → 触发投掷（同时驱动预瞄渲染路径）
    if (i % 90 < 4) input.keys.add('KeyQ'); else input.keys.delete('KeyQ');           // 破片
    if (i % 140 >= 70 && i % 140 < 74) input.keys.add('KeyG'); else input.keys.delete('KeyG'); // 烟雾
    app.update(1 / 60);
    app.render();
    if (app.match) {
      maxThrow = Math.max(maxThrow, app.match.throwables.count);
      maxSmoke = Math.max(maxSmoke, app.match.smokes.length);
    }
    ticks++;
    if (app.state === 'RESULT' || !app.match) break;
  }
} catch (e) { threw = e; }
if (threw) console.log('  运行时异常:', threw && threw.stack || threw);
ok('作战循环 1500 帧无异常', !threw && ticks >= 1 && ticks <= 1500);
ok('投掷物生成过(或手雷已消耗)', maxThrow > 0 || (app.match && app.match.player.grenades.frag < 3));
ok('烟雾云部署过', maxSmoke > 0);

// 强制结束以验证结算/经济/复盘路径
if (app.state === 'PLAYING' && app.match) {
  app.match.player.hp = 0; app.match.player.alive = false;
  app.update(1 / 60);
}
ok('结束进入结算', app.state === 'RESULT');
ok('产出结算结果', !!app.lastResult && typeof app.lastResult.coin === 'number');
ok('哈夫币入库非负', app.save.havcoin >= 0);
ok('局数已累计', app.save.stats.runs >= 1);
app.render(); // 结算屏

// —— 歼灭模式波次刷新 ——
app.state = 'MENU';
app.beginOperation('survival');
app.deploy();
let survThrew = null;
try {
  for (let i = 0; i < 1000; i++) {
    input.mouseDown = (i % 5 !== 0);
    input.mouse.x = 480; input.mouse.y = 200;
    app.update(1 / 60);
    if (app.state === 'RESULT') break;
  }
} catch (e) { survThrew = e; }
if (survThrew) console.log('  歼灭异常:', survThrew && survThrew.stack || survThrew);
ok('歼灭模式运行无异常', !survThrew);
ok('歼灭模式刷出过敌人', app.match ? app.match.director.wave >= 1 : true);

// 暂停渲染
if (app.match) { app.state = 'PAUSED'; app.render(); ok('暂停遮罩渲染无异常', true); }

// 排行榜离线降级（Node 中 fetch 相对路径必失败 → 返回 null）
{
  const { submitScore } = await import('../src/services/leaderboard.js');
  const top = await submitScore({ name: '测试', mode: 'operations', score: 100, wave: 0, kills: 1 });
  ok('排行榜离线提交安全降级', top === null);
}

console.log('\n========================================');
console.log(`冒烟通过 ${passed} / ${passed + failed}`);
if (failed) { console.log('失败: ' + fails.join(', ')); process.exit(1); }
else console.log('集成冒烟全部通过 ✓');
