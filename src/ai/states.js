// src/ai/states.js —— FSM 状态常量（独立模块，避免 enemy↔fsm 循环依赖）。§7.1

export const AI = {
  IDLE: 'IDLE',
  PATROL: 'PATROL',
  SUSPICIOUS: 'SUSPICIOUS',
  SEARCH: 'SEARCH',
  COMBAT: 'COMBAT',
  TAKECOVER: 'TAKECOVER',
  FLANK: 'FLANK',
  SUPPRESS: 'SUPPRESS',
  REGROUP: 'REGROUP',
  FLEE: 'FLEE',
};

export const STATE_LABEL = {
  IDLE: '待命', PATROL: '巡逻', SUSPICIOUS: '警觉', SEARCH: '搜索',
  COMBAT: '交战', TAKECOVER: '寻掩体', FLANK: '包抄', SUPPRESS: '压制',
  REGROUP: '集结', FLEE: '撤退',
};
