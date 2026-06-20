// src/ui/result.js —— 结算（胜利撤离/失败 + 战利品/得分 + LLM 复盘 + 排行榜）。

import { COLORS, CONFIG } from '../config/game.js';
import { drawText, button, panel, paragraph } from './widgets.js';

export class ResultScreen {
  render(app) {
    const g = app.g, input = app.input, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
    const r = app.lastResult || {};
    g.fillStyle = '#0a0d0b'; g.fillRect(0, 0, W, H);

    const win = r.extracted;
    const title = win ? '撤离成功' : (r.mode === 'survival' ? '阵亡 · 歼灭结束' : '行动失败');
    drawText(g, title, W / 2, 50, { size: 30, align: 'center', color: win ? COLORS.extract : COLORS.danger, weight: 'bold' });

    // 统计
    panel(g, W / 2 - 320, 76, 300, 196);
    const rows = [
      ['击杀', `${r.kills || 0}`],
      ['得分', `${r.score || 0}`],
      ['战利品', `${r.loot || 0}`],
      ['用时', `${Math.floor((r.duration || 0) / 60)}:${String(Math.floor((r.duration || 0) % 60)).padStart(2, '0')}`],
    ];
    if (r.mode === 'survival') rows.push(['存活波次', `${r.wave || 0}`]);
    rows.push(['获得哈夫币', `+${r.coin || 0}`]);
    let yy = 106;
    for (const [k, v] of rows) {
      drawText(g, k, W / 2 - 300, yy, { size: 13, color: COLORS.textDim });
      drawText(g, v, W / 2 - 40, yy, { size: 15, align: 'right', color: k.includes('哈夫币') ? COLORS.gold : COLORS.white, weight: 'bold' });
      yy += 27;
    }

    // 复盘文本
    panel(g, W / 2 - 4, 76, 324, 196);
    drawText(g, '战后复盘', W / 2 + 12, 100, { size: 13, color: COLORS.hud });
    if (app.debriefSource === 'loading') {
      drawText(g, '接收战报中…', W / 2 + 158, 180, { size: 14, align: 'center', color: COLORS.textDim });
    } else {
      paragraph(g, app.debriefText || '', W / 2 + 12, 124, 296, { size: 12, lineHeight: 18, color: COLORS.text });
    }

    // 按钮
    if (button(g, input, W / 2 - 320, 286, 200, 40, '← 返回基地')) { app.audio.play('ui'); app.setState('MENU'); }
    if (button(g, input, W / 2 - 100, 286, 200, 40, '装备库')) { app.audio.play('ui'); app.setState('LOADOUT'); }
    if (button(g, input, W / 2 + 120, 286, 200, 40, '再来一局 ▶', { active: true })) { app.audio.play('ui'); app.beginOperation(r.mode || 'operations'); }

    // 排行榜
    panel(g, W / 2 - 320, 338, 640, 188);
    drawText(g, `排行榜 · ${r.mode === 'survival' ? '歼灭模式' : '行动模式'}`, W / 2 - 300, 362, { size: 13, color: COLORS.hud });
    const status = app.lbSource === 'loading' ? '提交中…'
      : app.lbSource === 'online' ? `呼号 ${app.save.callsign}`
        : app.lbSource === 'offline' ? '未连接服务器（离线）' : '';
    drawText(g, status, W / 2 + 300, 362, { size: 11, align: 'right', color: COLORS.textDim });

    const list = Array.isArray(app.leaderboard) ? app.leaderboard : null;
    if (list && list.length) {
      let ly = 388;
      list.slice(0, 6).forEach((e, i) => {
        const mine = e.name === app.save.callsign;
        drawText(g, `${i + 1}.`, W / 2 - 300, ly, { size: 12, color: COLORS.gold });
        drawText(g, e.name, W / 2 - 272, ly, { size: 12, color: mine ? COLORS.hud : COLORS.text, weight: mine ? 'bold' : '' });
        const detail = r.mode === 'survival' ? `波 ${e.wave}` : `击杀 ${e.kills}`;
        drawText(g, detail, W / 2 + 120, ly, { size: 11, align: 'right', color: COLORS.textDim });
        drawText(g, `${e.score}`, W / 2 + 300, ly, { size: 13, align: 'right', color: COLORS.white, weight: 'bold' });
        ly += 22;
      });
    } else {
      drawText(g, app.lbSource === 'loading' ? '正在获取排行榜…' : '暂无排行榜（启动后端服务器以启用 /api/leaderboard）',
        W / 2, 440, { size: 12, align: 'center', color: COLORS.textDim });
    }
  }
}
