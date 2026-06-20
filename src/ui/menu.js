// src/ui/menu.js —— 主菜单 + 模式/难度选择 + 设置。

import { COLORS, CONFIG } from '../config/game.js';
import { drawText, button, panel } from './widgets.js';

export class MenuScreen {
  constructor() { this.sub = 'main'; }

  render(app) {
    const g = app.g, input = app.input, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
    // 背景
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#10140f'); grad.addColorStop(1, '#070907');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    // 装饰网格
    g.strokeStyle = 'rgba(47,230,200,0.05)'; g.lineWidth = 1;
    for (let x = 0; x < W; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

    // 标题
    drawText(g, '三角洲行动', W / 2, 96, { size: 52, align: 'center', color: COLORS.white, weight: 'bold' });
    drawText(g, 'AI 版  ·  DELTAOPS: AI EDITION', W / 2, 128, { size: 15, align: 'center', color: COLORS.hud });

    if (this.sub === 'settings') return this._settings(app);

    // 模式
    const cx = W / 2;
    if (button(g, input, cx - 220, 190, 210, 70, '行动模式', { sub: '目标撤离 · 程序化战场' })) { app.audio.play('ui'); app.beginOperation('operations'); }
    if (button(g, input, cx + 10, 190, 210, 70, '歼灭模式', { sub: '波次生存 · 冲击高分' })) { app.audio.play('ui'); app.beginOperation('survival'); }

    // 难度
    drawText(g, '基线难度', cx, 296, { size: 12, align: 'center', color: COLORS.textDim });
    const diffs = [['easy', '简单'], ['normal', '普通'], ['hard', '硬核']];
    diffs.forEach(([id, label], i) => {
      const x = cx - 165 + i * 112;
      if (button(g, input, x, 306, 104, 36, label, { active: app.difficulty === id })) { app.audio.play('ui'); app.difficulty = id; }
    });

    // 其它
    if (button(g, input, cx - 165, 358, 158, 44, '装备库')) { app.audio.play('ui'); app.setState('LOADOUT'); }
    if (button(g, input, cx + 7, 358, 158, 44, '设置')) { app.audio.play('ui'); this.sub = 'settings'; }

    // 进度信息
    panel(g, cx - 220, 420, 440, 76);
    drawText(g, `哈夫币  ${app.save.havcoin}`, cx - 200, 448, { size: 15, color: COLORS.gold, weight: 'bold' });
    drawText(g, `最高分 ${app.save.bestScore}   最高波 ${app.save.bestWave}`, cx - 200, 470, { size: 12, color: COLORS.textDim });
    drawText(g, `撤离 ${app.save.stats.extractions} / ${app.save.stats.runs} 局   总击杀 ${app.save.stats.kills}`, cx - 200, 488, { size: 11, color: COLORS.textDim });
    drawText(g, 'WASD 移动 · 鼠标瞄准 · 左键射击 · R 换弹 · Shift 冲刺 · Space 翻滚', W / 2, H - 16, { size: 11, align: 'center', color: COLORS.textDim });
  }

  _settings(app) {
    const g = app.g, input = app.input, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
    const cx = W / 2;
    panel(g, cx - 220, 176, 440, 300);
    drawText(g, '设置', cx, 204, { size: 22, align: 'center', color: COLORS.white, weight: 'bold' });
    const s = app.save.settings;

    // 呼号（排行榜显示名）
    drawText(g, `呼号  ${app.save.callsign}`, cx - 180, 234, { size: 13, color: COLORS.hud });
    if (button(g, input, cx + 70, 220, 110, 26, '随机改名')) {
      app.audio.play('ui');
      app.save.callsign = '干员-' + (1000 + Math.floor(Math.random() * 9000));
      app.saveProgress();
    }

    this._slider(app, '音效音量', cx - 180, 268, s.sfxVol, (v) => { s.sfxVol = v; app.audio.setVolumes(v, null); });
    this._slider(app, '音乐音量', cx - 180, 310, s.musicVol, (v) => { s.musicVol = v; app.audio.setVolumes(null, v); });

    if (button(g, input, cx - 180, 344, 360, 32, `在线 AI 文本（LLM）：${s.llmOnline ? '开' : '关'}`, { active: s.llmOnline })) {
      app.audio.play('ui'); s.llmOnline = !s.llmOnline;
    }
    if (button(g, input, cx - 180, 382, 175, 32, `震屏：${s.screenShake ? '开' : '关'}`, { active: s.screenShake })) {
      app.audio.play('ui'); s.screenShake = !s.screenShake;
    }
    if (button(g, input, cx + 5, 382, 175, 32, '清空存档', {})) {
      app.audio.play('ui'); app.resetProgress();
    }
    if (button(g, input, cx - 180, 420, 360, 32, '返回')) {
      app.audio.play('ui'); app.saveProgress(); this.sub = 'main';
    }
  }

  _slider(app, label, x, y, value, onChange) {
    const g = app.g, input = app.input, w = 360;
    drawText(g, `${label}  ${Math.round(value * 100)}%`, x, y - 6, { size: 12, color: COLORS.text });
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x, y, w, 12);
    g.fillStyle = COLORS.hud; g.fillRect(x, y, w * value, 12);
    g.strokeStyle = '#3a463b'; g.strokeRect(x + 0.5, y + 0.5, w - 1, 11);
    const m = input.mouse;
    if (input.mouseDown && m.x >= x - 4 && m.x <= x + w + 4 && m.y >= y - 6 && m.y <= y + 18) {
      onChange(Math.max(0, Math.min(1, (m.x - x) / w)));
    }
  }
}
