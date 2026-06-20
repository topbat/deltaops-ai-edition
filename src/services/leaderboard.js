// src/services/leaderboard.js —— 排行榜客户端。经服务端 /api/leaderboard 提交/拉取。
// 离线/无服务端时优雅降级（返回 null，UI 显示“未连接”）。客户端非权威：服务端会再校验。

const ENDPOINT = '/api/leaderboard';

// 客户端预净化（服务端仍会再次校验，§13）
export function sanitizeEntry(e = {}) {
  const name = String(e.name || '匿名干员').replace(/[\x00-\x1F\x7F<>]/g, '').slice(0, 16) || '匿名干员';
  const mode = e.mode === 'survival' ? 'survival' : 'operations';
  const clampInt = (v, max) => Math.max(0, Math.min(max, parseInt(v, 10) || 0));
  return {
    name, mode,
    score: clampInt(e.score, 10_000_000),
    wave: clampInt(e.wave, 9999),
    kills: clampInt(e.kills, 99999),
  };
}

async function call(method, url, body, timeout = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('status ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// 提交战绩：先取一次性票据再提交（防重放/裸刷），返回该模式 top 列表或 null
export async function submitScore(entry) {
  try {
    const ticketRes = await call('GET', '/api/lb-ticket');
    const ticket = ticketRes && ticketRes.ticket;
    if (!ticket) return null;
    const data = await call('POST', ENDPOINT, { ...sanitizeEntry(entry), ticket });
    return Array.isArray(data && data.top) ? data.top : null;
  } catch {
    return null;
  }
}

// 拉取某模式 top 列表，或 null
export async function fetchTop(mode = 'operations') {
  try {
    const data = await call('GET', `${ENDPOINT}?mode=${encodeURIComponent(mode)}`);
    return Array.isArray(data && data.top) ? data.top : null;
  } catch {
    return null;
  }
}
