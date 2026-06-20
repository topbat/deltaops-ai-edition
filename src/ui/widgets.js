// src/ui/widgets.js —— 即时模式 Canvas UI 控件（按钮/面板/文本/段落）。

import { COLORS } from '../config/game.js';

export function drawText(g, text, x, y, opts = {}) {
  const { size = 14, color = COLORS.text, align = 'left', baseline = 'alphabetic', weight = '', font = 'ui-monospace, monospace' } = opts;
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${font}`.trim();
  g.textAlign = align;
  g.textBaseline = baseline;
  g.fillText(text, x, y);
}

export function panel(g, x, y, w, h, opts = {}) {
  g.fillStyle = opts.fill || 'rgba(13,16,14,0.92)';
  g.fillRect(x, y, w, h);
  g.strokeStyle = opts.stroke || '#3a463b';
  g.lineWidth = opts.lineWidth || 2;
  g.strokeRect(x + 1, y + 1, w - 2, h - 2);
}

// 返回是否被点击（本帧）
export function button(g, input, x, y, w, h, label, opts = {}) {
  const m = input.mouse;
  const hover = !opts.disabled && m.x >= x && m.x <= x + w && m.y >= y && m.y <= y + h;
  const clicked = hover && input.mouseJustDown;
  let bg;
  if (opts.disabled) bg = '#191d18';
  else if (opts.active) bg = hover ? '#235049' : '#1c3a36';
  else bg = hover ? '#28332a' : '#161b16';
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  g.strokeStyle = opts.disabled ? '#2a2f29' : (opts.active || hover ? COLORS.hud : '#3a463b');
  g.lineWidth = 2;
  g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  drawText(g, label, x + w / 2, y + h / 2, {
    align: 'center', baseline: 'middle',
    color: opts.disabled ? '#5a625a' : (hover ? COLORS.white : COLORS.text),
    size: opts.size || 15, weight: 'bold',
  });
  if (opts.sub) {
    drawText(g, opts.sub, x + w / 2, y + h - 10, { align: 'center', baseline: 'middle', color: COLORS.textDim, size: 11 });
  }
  return clicked;
}

// 段落（支持 \n 与按宽度自动换行，含 CJK）
export function paragraph(g, text, x, y, maxWidth, opts = {}) {
  const { size = 14, color = COLORS.text, lineHeight = size * 1.5, weight = '', align = 'left' } = opts;
  g.fillStyle = color;
  g.font = `${weight} ${size}px ui-monospace, monospace`.trim();
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  let cy = y;
  const paras = String(text).split('\n');
  for (const para of paras) {
    if (para === '') { cy += lineHeight; continue; }
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (g.measureText(test).width > maxWidth && line) {
        g.fillText(line, x, cy);
        cy += lineHeight;
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) { g.fillText(line, x, cy); cy += lineHeight; }
  }
  return cy;
}

export function bar(g, x, y, w, h, ratio, color, bgColor = 'rgba(0,0,0,0.55)') {
  g.fillStyle = bgColor; g.fillRect(x, y, w, h);
  g.fillStyle = color; g.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
