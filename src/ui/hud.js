// src/ui/hud.js —— 作战 HUD。布局对齐 docs/03-ui-design.md。

import { COLORS, CONFIG } from '../config/game.js';
import { drawText, bar } from './widgets.js';
import { drawMinimap } from './minimap.js';
import { STATE_LABEL } from '../ai/states.js';

const OBJ_LABEL = {
  hvt: '清除高价值目标', intel: '拾取情报', capture: '占领标记点',
  hack: '入侵终端', destroy: '摧毁目标', rescue: '解救人质',
};

export function drawHUD(g, match, app) {
  const W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
  const p = match.player;

  // —— 准星 ——
  drawCrosshair(g, app.input.mouse, p);

  // —— 受击/低血反馈 ——
  if (p.hitFlash > 0) {
    g.fillStyle = `rgba(226,59,59,${0.28 * (p.hitFlash / 0.25)})`;
    g.fillRect(0, 0, W, H);
  }
  const hpRatio = p.hp / p.maxHp;
  if (hpRatio < 0.3 && p.alive) {
    const a = 0.35 + Math.sin(match.time * 6) * 0.1;
    const grad = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
    grad.addColorStop(0, 'rgba(226,59,59,0)');
    grad.addColorStop(1, `rgba(226,59,59,${a})`);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
  }
  // 受击方向
  if (p.hitFlash > 0 && p.damageDir != null) {
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(p.damageDir);
    g.fillStyle = `rgba(226,59,59,${0.7 * (p.hitFlash / 0.25)})`;
    g.beginPath(); g.arc(0, 0, 120, -0.4, 0.4); g.arc(0, 0, 95, 0.4, -0.4, true); g.fill();
    g.restore();
  }

  // —— 左下：生命/护甲/体力 ——
  const bx = 18, bw = 220;
  let by = H - 92;
  drawText(g, '生命', bx, by - 4, { size: 11, color: COLORS.textDim });
  bar(g, bx, by, bw, 14, hpRatio, hpRatio < 0.3 ? COLORS.danger : COLORS.ok);
  drawText(g, `${Math.ceil(p.hp)}/${p.maxHp}`, bx + bw - 4, by + 11, { size: 11, align: 'right', color: COLORS.white, weight: 'bold' });
  by += 24;
  bar(g, bx, by, bw, 8, p.armor / p.maxArmor, COLORS.player);
  drawText(g, '护甲', bx, by + 7, { size: 9, color: COLORS.ink });
  by += 16;
  bar(g, bx, by, bw, 6, p.stamina / p.maxStamina, COLORS.warn);

  // —— 右下：武器与弹药 ——
  const def = p.weaponDef(); const ws = p.weaponState();
  const wx = W - 18;
  if (def && ws) {
    drawText(g, def.name, wx, H - 70, { size: 14, align: 'right', color: COLORS.white, weight: 'bold' });
    const ammoColor = ws.mag === 0 ? COLORS.danger : COLORS.hud;
    drawText(g, `${ws.mag}`, wx - 56, H - 30, { size: 34, align: 'right', color: ammoColor, weight: 'bold' });
    drawText(g, `/ ${ws.reserve}`, wx, H - 34, { size: 16, align: 'right', color: COLORS.textDim });
    if (p.reloading) drawText(g, '换弹中…', wx, H - 14, { size: 12, align: 'right', color: COLORS.warn });
  }
  // 武器槽指示
  const slots = ['primary', 'secondary', 'special'];
  slots.forEach((s, i) => {
    const has = !!p.weapons[s];
    const sx = W - 250 + i * 52;
    g.fillStyle = p.slot === s ? COLORS.hud : (has ? '#222a23' : '#161b16');
    g.fillRect(sx, H - 44, 46, 26);
    g.strokeStyle = '#3a463b'; g.strokeRect(sx + 0.5, H - 43.5, 45, 25);
    drawText(g, `${i + 1}`, sx + 6, H - 26, { size: 11, color: p.slot === s ? COLORS.ink : COLORS.textDim });
    if (has) drawText(g, p.weapons[s].id.toUpperCase(), sx + 24, H - 26, { size: 10, align: 'center', color: p.slot === s ? COLORS.ink : COLORS.text });
  });
  // 投掷物计数（Q 破片 / G 烟雾）
  drawText(g, `Q 手雷 x${p.grenades.frag}`, W - 250, H - 56, { size: 11, color: p.grenades.frag > 0 ? COLORS.warn : COLORS.textDim });
  drawText(g, `G 烟雾 x${p.grenades.smoke}`, W - 150, H - 56, { size: 11, color: p.grenades.smoke > 0 ? COLORS.smoke : COLORS.textDim });

  // —— 左上：目标 / 计时 / 分数 ——
  let oy = 24;
  drawText(g, match.mode === 'survival' ? '歼灭模式' : '行动模式', 18, oy, { size: 13, color: COLORS.hud, weight: 'bold' });
  oy += 20;
  if (match.mode === 'operations') {
    const remain = match.objectives.filter((o) => !o.done).length;
    if (remain > 0) {
      drawText(g, `目标剩余：${remain}`, 18, oy, { size: 12, color: COLORS.objective }); oy += 16;
      for (const o of match.objectives) {
        if (o.done) continue;
        drawText(g, '• ' + OBJ_LABEL[o.type], 24, oy, { size: 11, color: COLORS.text }); oy += 14;
      }
    } else {
      drawText(g, match.extractActive ? '★ 前往撤离区！' : '目标完成', 18, oy, { size: 12, color: COLORS.extract, weight: 'bold' });
      oy += 16;
    }
    // 计时
    const tl = Math.max(0, match.timeLeft);
    const mm = Math.floor(tl / 60), ss = Math.floor(tl % 60);
    drawText(g, `剩余时间 ${mm}:${ss.toString().padStart(2, '0')}`, 18, oy, { size: 12, color: tl < 30 ? COLORS.danger : COLORS.textDim });
  } else {
    drawText(g, `第 ${match.director.wave} 波`, 18, oy, { size: 12, color: COLORS.objective }); oy += 16;
    if (match.director.betweenWaves) drawText(g, `下一波 ${Math.ceil(Math.max(0, match.director.timer))}s`, 18, oy, { size: 11, color: COLORS.textDim });
  }

  // —— 顶部中：分数/击杀 ——
  drawText(g, `得分 ${match.score}`, W / 2, 22, { size: 16, align: 'center', color: COLORS.gold, weight: 'bold' });
  drawText(g, `击杀 ${match.kills}   哈夫币 +${match.coinEarned}`, W / 2, 40, { size: 11, align: 'center', color: COLORS.textDim });

  // —— 击杀提示 feed（右上，小地图下方）——
  let fy = 156;
  for (const k of match.killFeed) {
    const age = match.time - k.t;
    if (age > 3.5) continue;
    g.globalAlpha = Math.max(0, 1 - age / 3.5);
    drawText(g, k.text, W - 18, fy, { size: 12, align: 'right', color: COLORS.danger });
    g.globalAlpha = 1;
    fy += 16;
  }

  // —— 电台提示 toast（底部中）——
  if (match.toast && match.time - match.toast.t < 3) {
    const age = match.time - match.toast.t;
    g.globalAlpha = Math.max(0, 1 - age / 3);
    drawText(g, match.toast.text, W / 2, H - 110, { size: 13, align: 'center', color: COLORS.hud });
    g.globalAlpha = 1;
  }

  // —— 撤离驻留进度 ——
  if (match.extractActive && match.extractHold > 0) {
    const prog = match.extractHold / CONFIG.EXTRACT_HOLD;
    drawText(g, '撤离中…', W / 2, H / 2 - 40, { size: 18, align: 'center', color: COLORS.extract, weight: 'bold' });
    bar(g, W / 2 - 100, H / 2 - 28, 200, 10, prog, COLORS.extract);
  }

  // —— 右上小地图 ——
  drawMinimap(g, match, W - 138, 18, 120, false);

  // —— 调试性能面板 ——
  if (app.showStats) drawStats(g, match, app);
}

function drawCrosshair(g, m, p) {
  const spread = p.dodging ? 14 : (p.reloading ? 12 : 6);
  g.strokeStyle = COLORS.playerAim; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(m.x - spread - 5, m.y); g.lineTo(m.x - spread, m.y);
  g.moveTo(m.x + spread, m.y); g.lineTo(m.x + spread + 5, m.y);
  g.moveTo(m.x, m.y - spread - 5); g.lineTo(m.x, m.y - spread);
  g.moveTo(m.x, m.y + spread); g.lineTo(m.x, m.y + spread + 5);
  g.stroke();
  g.fillStyle = COLORS.playerAim;
  g.fillRect(m.x - 1, m.y - 1, 2, 2);
}

function drawStats(g, match, app) {
  const lines = [
    `FPS ${app.loop.fps}`,
    `logic ${app.loop.logicMs.toFixed(2)}ms  render ${app.loop.renderMs.toFixed(2)}ms`,
    `敌 ${match.enemies.count}  弹 ${match.bullets.count}  粒 ${match.particles.count}`,
    `perf ${match.dda.perf.toFixed(2)}  knobs c${match.dda.knobs.count.toFixed(2)} hp${match.dda.knobs.hp.toFixed(2)} a${match.dda.knobs.aggression.toFixed(2)}`,
  ];
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(8, 56, 250, 16 * lines.length + 8);
  lines.forEach((l, i) => drawText(g, l, 14, 74 + i * 16, { size: 11, color: COLORS.hud }));
}

export { STATE_LABEL };
