// src/core/storage.js —— 元进度持久化（localStorage）。读入做校验/夹取，防篡改（§13）。

import { clamp } from './math.js';

const KEY = 'deltaops.save.v1';

const DEFAULT_SAVE = {
  version: 1,
  havcoin: 0,
  callsign: '',
  unlocked: { ar: true, pistol: true }, // 初始解锁
  upgrades: { magazine: 0, reload: 0, mobility: 0, armor: 0, vitality: 0 },
  bestScore: 0,
  bestWave: 0,
  stats: { runs: 0, extractions: 0, kills: 0 },
  settings: { sfxVol: 0.6, musicVol: 0.4, llmOnline: true, screenShake: true, hudScale: 1 },
};

function safeStorage() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch { return null; }
}

function sanitize(raw) {
  const s = JSON.parse(JSON.stringify(DEFAULT_SAVE));
  if (!raw || typeof raw !== 'object') return s;
  s.havcoin = clamp(Number(raw.havcoin) || 0, 0, 1e9) | 0;
  if (typeof raw.callsign === 'string') {
    s.callsign = raw.callsign.replace(/[\x00-\x1F\x7F<>]/g, '').slice(0, 16);
  }
  if (raw.unlocked && typeof raw.unlocked === 'object') {
    for (const k of Object.keys(raw.unlocked)) {
      if (raw.unlocked[k] === true) s.unlocked[k] = true;
    }
  }
  s.unlocked.ar = true; s.unlocked.pistol = true; // 初始武器永远可用
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const k of Object.keys(s.upgrades)) {
      s.upgrades[k] = clamp(Number(raw.upgrades[k]) || 0, 0, 3) | 0;
    }
  }
  s.bestScore = clamp(Number(raw.bestScore) || 0, 0, 1e9) | 0;
  s.bestWave = clamp(Number(raw.bestWave) || 0, 0, 9999) | 0;
  if (raw.stats && typeof raw.stats === 'object') {
    s.stats.runs = clamp(Number(raw.stats.runs) || 0, 0, 1e9) | 0;
    s.stats.extractions = clamp(Number(raw.stats.extractions) || 0, 0, 1e9) | 0;
    s.stats.kills = clamp(Number(raw.stats.kills) || 0, 0, 1e9) | 0;
  }
  if (raw.settings && typeof raw.settings === 'object') {
    s.settings.sfxVol = clamp(Number(raw.settings.sfxVol ?? 0.6), 0, 1);
    s.settings.musicVol = clamp(Number(raw.settings.musicVol ?? 0.4), 0, 1);
    s.settings.llmOnline = raw.settings.llmOnline !== false;
    s.settings.screenShake = raw.settings.screenShake !== false;
    s.settings.hudScale = clamp(Number(raw.settings.hudScale ?? 1), 0.75, 1.5);
  }
  return s;
}

export function loadSave() {
  const ls = safeStorage();
  if (!ls) return sanitize(null);
  try {
    return sanitize(JSON.parse(ls.getItem(KEY)));
  } catch {
    return sanitize(null);
  }
}

export function writeSave(save) {
  const ls = safeStorage();
  if (!ls) return false;
  try {
    ls.setItem(KEY, JSON.stringify(sanitize(save)));
    return true;
  } catch { return false; }
}

export function resetSave() {
  const ls = safeStorage();
  if (ls) { try { ls.removeItem(KEY); } catch { /* ignore */ } }
  return sanitize(null);
}

export { DEFAULT_SAVE, sanitize };
