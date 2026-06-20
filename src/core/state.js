// src/core/state.js —— 游戏层状态机常量与合法转移（§11 状态机）。

export const GS = {
  BOOT: 'BOOT',
  MENU: 'MENU',
  LOADOUT: 'LOADOUT',
  BRIEFING: 'BRIEFING',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  RESULT: 'RESULT',
};

// 合法转移表
const TRANSITIONS = {
  BOOT: ['MENU'],
  MENU: ['LOADOUT', 'BRIEFING'],
  LOADOUT: ['MENU', 'BRIEFING'],
  BRIEFING: ['PLAYING', 'MENU'],
  PLAYING: ['PAUSED', 'RESULT'],
  PAUSED: ['PLAYING', 'MENU', 'RESULT'],
  RESULT: ['MENU', 'LOADOUT', 'BRIEFING'],
};

export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}
