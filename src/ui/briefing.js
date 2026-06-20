// src/ui/briefing.js —— 任务简报（展示 LLM/兜底文本 + 部署）。

import { COLORS, CONFIG } from '../config/game.js';
import { drawText, button, panel, paragraph } from './widgets.js';

export class BriefingScreen {
  render(app) {
    const g = app.g, input = app.input, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
    g.fillStyle = '#0a0d0b'; g.fillRect(0, 0, W, H);
    // 顶栏
    drawText(g, '任务简报', W / 2, 54, { size: 26, align: 'center', color: COLORS.white, weight: 'bold' });
    const srcLabel = app.briefingSource === 'llm' ? 'AI 实时生成' : (app.briefingSource === 'loading' ? '生成中…' : '离线模板');
    drawText(g, `内容来源：${srcLabel}`, W / 2, 76, { size: 11, align: 'center', color: app.briefingSource === 'llm' ? COLORS.hud : COLORS.textDim });

    panel(g, W / 2 - 320, 100, 640, 320);
    if (app.briefingSource === 'loading') {
      const dots = '.'.repeat(1 + (Math.floor(app.time * 2) % 3));
      drawText(g, `指挥部接入中${dots}`, W / 2, 250, { size: 16, align: 'center', color: COLORS.textDim });
    } else {
      paragraph(g, app.briefingText || '', W / 2 - 296, 138, 592, { size: 14, lineHeight: 22, color: COLORS.text });
    }

    if (button(g, input, W / 2 - 240, 446, 220, 48, '← 返回')) { app.audio.play('ui'); app.setState('MENU'); }
    const ready = app.briefingSource !== 'loading' && app.pendingMatch;
    if (button(g, input, W / 2 + 20, 446, 220, 48, '部署 ▶', { active: ready, disabled: !ready })) {
      if (ready) { app.audio.play('extract'); app.deploy(); }
    }
  }
}
