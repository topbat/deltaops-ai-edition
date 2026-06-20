// src/ui/loadout.js —— 装备库：解锁/装备武器 + 升级强化（消耗哈夫币）。

import { COLORS, CONFIG } from '../config/game.js';
import { WEAPONS, weaponList } from '../config/weapons.js';
import { UPGRADES, upgradeCost } from '../config/balance.js';
import { drawText, button, panel } from './widgets.js';

const SLOT_LABEL = { primary: '主武器', secondary: '副武器', special: '特殊' };

export class LoadoutScreen {
  render(app) {
    const g = app.g, input = app.input, W = CONFIG.VIEW_W, H = CONFIG.VIEW_H;
    g.fillStyle = '#0a0d0b'; g.fillRect(0, 0, W, H);
    drawText(g, '装备库', 30, 40, { size: 26, color: COLORS.white, weight: 'bold' });
    drawText(g, `哈夫币  ${app.save.havcoin}`, W - 30, 38, { size: 18, align: 'right', color: COLORS.gold, weight: 'bold' });

    // —— 武器列表（左）——
    drawText(g, '武器', 30, 74, { size: 14, color: COLORS.hud });
    let y = 86;
    for (const w of weaponList()) {
      const unlocked = !!app.save.unlocked[w.id];
      const equipped = app.loadout[w.slot] === w.id;
      panel(g, 30, y, 480, 50, { fill: equipped ? 'rgba(47,230,200,0.08)' : 'rgba(20,24,19,0.9)' });
      drawText(g, w.name, 42, y + 20, { size: 14, color: COLORS.white, weight: 'bold' });
      drawText(g, `${SLOT_LABEL[w.slot]} · 伤害${w.damage}${w.pellets > 1 ? '×' + w.pellets : ''} · 射速${w.fireRate} · 弹匣${w.magSize}`, 42, y + 38, { size: 10, color: COLORS.textDim });

      if (!unlocked) {
        const afford = app.save.havcoin >= w.unlockCost;
        if (button(g, input, 392, y + 10, 106, 30, `解锁 ${w.unlockCost}`, { disabled: !afford })) {
          if (afford) { app.audio.play('ui'); app.save.havcoin -= w.unlockCost; app.save.unlocked[w.id] = true; app.saveProgress(); }
        }
      } else if (equipped) {
        if (button(g, input, 392, y + 10, 106, 30, '已装备', { active: true })) { /* noop */ }
      } else {
        if (button(g, input, 392, y + 10, 106, 30, '装备')) { app.audio.play('switch'); app.loadout[w.slot] = w.id; }
      }
      y += 56;
    }

    // —— 升级（右）——
    drawText(g, '强化', 540, 74, { size: 14, color: COLORS.hud });
    let uy = 86;
    for (const key of Object.keys(UPGRADES)) {
      const u = UPGRADES[key];
      const lvl = app.save.upgrades[key] || 0;
      const cost = upgradeCost(key, lvl);
      const maxed = lvl >= u.max;
      panel(g, 540, uy, 390, 50);
      drawText(g, `${u.name}  Lv.${lvl}/${u.max}`, 552, uy + 20, { size: 13, color: COLORS.white, weight: 'bold' });
      drawText(g, u.desc, 552, uy + 38, { size: 10, color: COLORS.textDim });
      if (maxed) {
        drawText(g, '满级', 900, uy + 28, { size: 12, align: 'right', color: COLORS.ok });
      } else {
        const afford = app.save.havcoin >= cost;
        if (button(g, input, 812, uy + 10, 106, 30, `${cost}`, { disabled: !afford })) {
          if (afford) { app.audio.play('pickup'); app.save.havcoin -= cost; app.save.upgrades[key] = lvl + 1; app.saveProgress(); }
        }
      }
      uy += 56;
    }

    // 当前配装
    drawText(g, `配装：主[${labelOf(app.loadout.primary)}] 副[${labelOf(app.loadout.secondary)}] 特[${labelOf(app.loadout.special)}]`, 30, H - 56, { size: 12, color: COLORS.text });

    if (button(g, input, 30, H - 44, 160, 32, '← 返回基地')) { app.audio.play('ui'); app.saveProgress(); app.setState('MENU'); }
    if (button(g, input, W - 200, H - 44, 170, 32, '出发 ▶', { active: true })) { app.audio.play('ui'); app.saveProgress(); app.beginOperation(app.lastMode || 'operations'); }
  }
}

function labelOf(id) { return id && WEAPONS[id] ? WEAPONS[id].name.split(' ')[0] : '无'; }
