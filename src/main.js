// src/main.js —— 应用入口 / 顶层状态机。装配系统、驱动游戏层流程（菜单→简报→作战→结算）。

import { CONFIG, COLORS } from './config/game.js';
import { GS } from './core/state.js';
import { Input } from './core/input.js';
import { GameLoop } from './core/loop.js';
import { loadSave, writeSave, resetSave } from './core/storage.js';
import { generateMap } from './world/mapgen.js';
import { Audio } from './systems/audio.js';
import { Renderer } from './systems/render.js';
import { Match } from './match.js';
import { MISSION, UPGRADES } from './config/balance.js';
import { WEAPONS, DEFAULT_LOADOUT } from './config/weapons.js';
import { requestContent } from './llm/client.js';
import { submitScore } from './services/leaderboard.js';
import { MenuScreen } from './ui/menu.js';
import { LoadoutScreen } from './ui/loadout.js';
import { BriefingScreen } from './ui/briefing.js';
import { ResultScreen } from './ui/result.js';
import { drawHUD } from './ui/hud.js';
import { drawMinimap } from './ui/minimap.js';
import { drawText, button, panel } from './ui/widgets.js';

class App {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = CONFIG.VIEW_W;
    canvas.height = CONFIG.VIEW_H;
    this.g = canvas.getContext('2d');
    this.input = new Input(canvas);
    this.save = loadSave();
    if (!this.save.callsign) {
      this.save.callsign = '干员-' + (1000 + Math.floor(Math.random() * 9000));
      writeSave(this.save);
    }
    this.audio = new Audio(this.save.settings);
    this.renderer = new Renderer(this.g);

    this.state = GS.BOOT;
    this.time = 0;
    this.difficulty = 'normal';
    this.lastMode = 'operations';
    this.loadout = this._sanitizeLoadout({ ...DEFAULT_LOADOUT });
    this.showMap = false;
    this.showStats = false;

    // 游戏会话
    this.match = null;
    this.pendingMatch = null;
    this.pendingSeed = 0;
    this.pendingMode = 'operations';

    // LLM 文本
    this.briefingText = ''; this.briefingSource = 'fallback';
    this.debriefText = ''; this.debriefSource = 'fallback';
    this.lastResult = null;
    this.leaderboard = null; this.lbSource = 'idle';

    // 屏幕
    this.screens = {
      menu: new MenuScreen(),
      loadout: new LoadoutScreen(),
      briefing: new BriefingScreen(),
      result: new ResultScreen(),
    };

    this.loop = new GameLoop((dt) => this.update(dt), () => this.render());
    this._bindResize();
    this.loop.start();
  }

  // —— 顶层状态机 ——
  setState(s) { this.state = s; }

  update(dt) {
    this.time += dt;
    this._globalKeys();
    switch (this.state) {
      case GS.BOOT:
        this.setState(GS.MENU);
        break;
      case GS.PLAYING:
        if (this.match) {
          this.match.update(dt);
          if (this.match.finished) this._onMatchFinished();
        }
        break;
      case GS.PAUSED:
      case GS.MENU:
      case GS.LOADOUT:
      case GS.BRIEFING:
      case GS.RESULT:
      default:
        break; // 交互在 render（即时模式）中处理
    }
  }

  render() {
    const g = this.g;
    switch (this.state) {
      case GS.MENU: this.screens.menu.render(this); break;
      case GS.LOADOUT: this.screens.loadout.render(this); break;
      case GS.BRIEFING: this.screens.briefing.render(this); break;
      case GS.RESULT: this.screens.result.render(this); break;
      case GS.PLAYING:
      case GS.PAUSED:
        if (this.match) {
          this.renderer.render(this.match);
          drawHUD(g, this.match, this);
          if (this.showMap) {
            const s = Math.min(CONFIG.VIEW_H - 80, 420);
            drawMinimap(g, this.match, (CONFIG.VIEW_W - s) / 2, 30, s, true);
          }
          if (this.state === GS.PAUSED) this._pauseOverlay();
        }
        break;
      default:
        g.fillStyle = COLORS.bg; g.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
    }
    this.input.postUpdate();
  }

  _globalKeys() {
    const input = this.input;
    if (input.mouseJustDown || input.justPressed.size > 0) this.audio.unlock();
    if (input.pressed('F3')) this.showStats = !this.showStats;
    if (input.pressed('F4')) this.renderer.debug = !this.renderer.debug;

    if (this.state === GS.PLAYING && input.pressed('Escape')) this.setState(GS.PAUSED);
    else if (this.state === GS.PAUSED && input.pressed('Escape')) this.setState(GS.PLAYING);
    if ((this.state === GS.PLAYING || this.state === GS.PAUSED) && input.pressed('KeyM')) this.showMap = !this.showMap;
  }

  // —— 游戏会话生命周期 ——
  beginOperation(mode) {
    this.lastMode = mode;
    this.pendingMode = mode;
    const seed = ((this.time * 1e6) ^ (performance.now() * 1000) ^ (this.save.stats.runs * 2654435761)) >>> 0;
    this.pendingSeed = seed;

    const isSurvival = mode === 'survival';
    const diffCount = { easy: 0.8, normal: 1, hard: 1.25 }[this.difficulty] || 1;
    const mapData = generateMap(seed, {
      w: isSurvival ? MISSION.survival.arenaTiles : CONFIG.MAP_W,
      h: isSurvival ? MISSION.survival.arenaTiles : CONFIG.MAP_H,
      enemyCount: isSurvival ? 16 : Math.round(MISSION.operations.baseEnemies * diffCount),
      objectiveCount: isSurvival ? 0 : 1 + (seed % 3),
      lootCount: MISSION.operations.lootPoints,
      mode,
    });

    this.loadout = this._sanitizeLoadout(this.loadout);
    this.pendingMatch = new Match({
      mode, mapData,
      loadout: this.loadout,
      mods: this._computeMods(),
      audio: this.audio,
      input: this.input,
      difficulty: this.difficulty,
      seed,
      settings: this.save.settings,
    });
    this.renderer.setGround(mapData.map);

    // 简报（LLM 优先，失败兜底）
    this.briefingSource = 'loading';
    this.briefingText = '';
    requestContent('briefing', { mode, objectives: mapData.objectives }, this._llmSettings())
      .then((res) => { this.briefingText = res.text; this.briefingSource = res.source; })
      .catch(() => { this.briefingSource = 'fallback'; });

    this.setState(GS.BRIEFING);
  }

  deploy() {
    if (!this.pendingMatch) return;
    this.match = this.pendingMatch;
    this.pendingMatch = null;
    this.showMap = false;
    this.audio.unlock();
    this.setState(GS.PLAYING);
  }

  _onMatchFinished() {
    const r = this.match.result;
    this.lastResult = r;
    // 结算入库
    this.save.havcoin += r.coin;
    this.save.stats.runs++;
    this.save.stats.kills += r.kills;
    if (r.extracted) this.save.stats.extractions++;
    if (r.score > this.save.bestScore) this.save.bestScore = r.score;
    if (r.mode === 'survival' && r.wave > this.save.bestWave) this.save.bestWave = r.wave;
    this.saveProgress();

    // 排行榜提交（最佳努力，离线降级）
    this.leaderboard = null; this.lbSource = 'loading';
    submitScore({ name: this.save.callsign, mode: r.mode, score: r.score, wave: r.wave, kills: r.kills })
      .then((top) => { this.leaderboard = top; this.lbSource = top ? 'online' : 'offline'; })
      .catch(() => { this.lbSource = 'offline'; });

    // 复盘（LLM 优先）
    this.debriefSource = 'loading';
    this.debriefText = '';
    requestContent('debrief', { extracted: r.extracted, kills: r.kills, coin: r.coin }, this._llmSettings())
      .then((res) => { this.debriefText = res.text; this.debriefSource = res.source; })
      .catch(() => { this.debriefSource = 'fallback'; });

    this.match = null;
    this.setState(GS.RESULT);
  }

  _pauseOverlay() {
    const g = this.g, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H, input = this.input;
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, W, H);
    panel(g, W / 2 - 160, H / 2 - 120, 320, 240);
    drawText(g, '已暂停', W / 2, H / 2 - 80, { size: 28, align: 'center', color: COLORS.white, weight: 'bold' });
    if (button(g, input, W / 2 - 120, H / 2 - 36, 240, 44, '继续 (Esc)', { active: true })) { this.audio.play('ui'); this.setState(GS.PLAYING); }
    if (button(g, input, W / 2 - 120, H / 2 + 16, 240, 40, '放弃行动 → 基地')) { this.audio.play('ui'); this.match = null; this.setState(GS.MENU); }
    drawText(g, 'WASD 移动 · 左键射击 · R 换弹 · M 地图 · F3 性能', W / 2, H / 2 + 90, { size: 10, align: 'center', color: COLORS.textDim });
  }

  // —— 工具 ——
  _llmSettings() {
    return { online: this.save.settings.llmOnline !== false, timeout: 4000 };
  }
  _computeMods() {
    const u = this.save.upgrades;
    return {
      magMul: 1 + UPGRADES.magazine.perLevel * (u.magazine || 0),
      reloadMul: 1 - UPGRADES.reload.perLevel * (u.reload || 0),
      moveMul: 1 + UPGRADES.mobility.perLevel * (u.mobility || 0),
      bonusArmor: UPGRADES.armor.perLevel * (u.armor || 0),
      bonusHp: UPGRADES.vitality.perLevel * (u.vitality || 0),
    };
  }
  _sanitizeLoadout(lo) {
    const out = { primary: null, secondary: null, special: null };
    for (const slot of ['primary', 'secondary', 'special']) {
      const id = lo[slot];
      if (id && WEAPONS[id] && WEAPONS[id].slot === slot && this.save.unlocked[id]) out[slot] = id;
    }
    if (!out.primary) out.primary = 'ar';
    if (!out.secondary) out.secondary = 'pistol';
    return out;
  }
  saveProgress() { writeSave(this.save); }
  resetProgress() { this.save = resetSave(); }

  _bindResize() {
    const fit = () => {
      const scale = Math.min(window.innerWidth / CONFIG.VIEW_W, window.innerHeight / CONFIG.VIEW_H);
      this.canvas.style.width = Math.floor(CONFIG.VIEW_W * scale) + 'px';
      this.canvas.style.height = Math.floor(CONFIG.VIEW_H * scale) + 'px';
    };
    window.addEventListener('resize', fit);
    fit();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('game');
  window.__deltaops = new App(canvas);
});
