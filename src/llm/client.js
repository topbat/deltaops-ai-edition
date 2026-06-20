// src/llm/client.js —— LLM 内容客户端。优先经服务端代理 /api/llm；任何失败→离线模板兜底。
// 绝不在前端持有 API Key（§10/§13）。

import { fallbackFor } from './fallback.js';
import { buildPrompt } from './prompts.js';

const DEFAULTS = { endpoint: '/api/llm', timeout: 4000, online: true };

// 文本净化：限长 + 去除尖括号/控制字符（UI 仍用 textContent 渲染，双保险）
export function sanitizeText(text, max = 1200) {
  if (typeof text !== 'string') return '';
  // 去除控制字符（保留 \n=0x0A 与 \t=0x09）
  let t = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  t = t.replace(/[<>]/g, '');           // 防御性去标签符
  t = t.replace(/\r\n/g, '\n').trim();
  if (t.length > max) t = t.slice(0, max) + '…';
  return t;
}

async function callProxy(kind, context, opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeout);
  try {
    const prompt = buildPrompt(kind, context);
    const res = await fetch(opts.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, prompt }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('proxy ' + res.status);
    const data = await res.json();
    if (data && typeof data.text === 'string' && data.text.trim()) return data.text;
    throw new Error('empty');
  } finally {
    clearTimeout(timer);
  }
}

// 返回 { text, source:'llm'|'fallback' }
export async function requestContent(kind, context = {}, settings = {}) {
  const opts = { ...DEFAULTS, ...settings };
  if (opts.online) {
    try {
      const raw = await callProxy(kind, context, opts);
      const text = sanitizeText(raw);
      if (text) return { text, source: 'llm' };
    } catch (_) {
      // 静默降级
    }
  }
  return { text: sanitizeText(fallbackFor(kind, context)), source: 'fallback' };
}
