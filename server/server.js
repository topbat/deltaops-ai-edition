// server/server.js —— 零依赖 Node 服务端：静态托管 + LLM 代理 /api/llm + 排行榜 /api/leaderboard。
// 仅用 Node 内置模块（http/fs/path）。Node ≥ 18（需全局 fetch）。
// 安全：API Key 仅服务端环境变量；输入限长；按 IP 限流；超时；错误不外泄堆栈；安全响应头（§13）。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// —— 极简 .env 加载（无第三方依赖）——
(function loadEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch { /* ignore */ }
})();

const PORT = parseInt(process.env.PORT || '8787', 10);
const MODEL = process.env.LLM_MODEL || 'claude-haiku-4-5';
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const RATE_LIMIT = parseInt(process.env.RATE_LIMIT || '30', 10); // 每分钟/IP
const MAX_BODY = 8 * 1024;        // 请求体上限 8KB
const LLM_TIMEOUT = 8000;

// 过滤控制字符（0x00-0x1F、0x7F）与尖括号（防注入/XSS）
const STRIP = new RegExp('[\\u0000-\\u001F\\u007F<>]', 'g');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json',
};

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; object-src 'none'";
function secHeaders(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': CSP,
    ...extra,
  };
}

// —— 限流 ——
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > RATE_LIMIT;
}

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, secHeaders({ 'Content-Type': 'application/json; charset=utf-8' }));
  res.end(body);
}

// —— 静态文件 ——
function serveStatic(req, res) {
  let urlPath = decodeURIComponent((req.url.split('?')[0]));
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT)) { // 防目录穿越
    res.writeHead(403, secHeaders()); res.end('Forbidden'); return;
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, secHeaders()); res.end('Not Found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = (ext === '.html') ? 'no-cache' : 'public, max-age=300';
    res.writeHead(200, secHeaders({ 'Content-Type': type, 'Cache-Control': cache }));
    fs.createReadStream(filePath).pipe(res);
  });
}

// —— LLM 代理 ——
async function handleLLM(req, res) {
  const ip = req.socket.remoteAddress || 'unknown';
  if (rateLimited(ip)) return sendJSON(res, 429, { text: '', error: 'rate_limited' });

  let body = '';
  let aborted = false;
  req.on('data', (c) => {
    body += c;
    if (body.length > MAX_BODY) { aborted = true; req.destroy(); }
  });
  req.on('end', async () => {
    if (aborted) return sendJSON(res, 413, { text: '', error: 'too_large' });
    let payload;
    try { payload = JSON.parse(body); } catch { return sendJSON(res, 400, { text: '', error: 'bad_json' }); }

    const prompt = payload && payload.prompt;
    if (!prompt || typeof prompt.system !== 'string' || !Array.isArray(prompt.messages)) {
      return sendJSON(res, 400, { text: '', error: 'bad_prompt' });
    }
    const userText = prompt.messages.map((m) => String(m.content || '')).join('').slice(0, 2000);
    const maxTokens = Math.min(Math.max(parseInt(prompt.maxTokens, 10) || 200, 16), 512);

    if (!API_KEY) {
      // 未配置密钥：返回空文本，前端自动降级到离线模板
      return sendJSON(res, 200, { text: '', source: 'no-key' });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT);
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: maxTokens,
          system: prompt.system.slice(0, 2000),
          messages: [{ role: 'user', content: userText }],
        }),
        signal: ctrl.signal,
      });
      if (!r.ok) { return sendJSON(res, 200, { text: '', source: 'upstream_error' }); }
      const data = await r.json();
      const text = (data.content && data.content[0] && data.content[0].text) || '';
      return sendJSON(res, 200, { text, source: 'llm' });
    } catch (e) {
      return sendJSON(res, 200, { text: '', source: 'timeout' }); // 不外泄堆栈
    } finally {
      clearTimeout(timer);
    }
  });
}

// —— 排行榜（文件存储，服务端再校验，客户端非权威，§13）——
const LB_DIR = path.join(__dirname, 'data');
const LB_FILE = path.join(LB_DIR, 'leaderboard.json');
const LB_KEEP = 200, LB_TOP = 10;
let board = [];
(function loadBoard() {
  try { if (fs.existsSync(LB_FILE)) board = JSON.parse(fs.readFileSync(LB_FILE, 'utf8')); } catch { board = []; }
  if (!Array.isArray(board)) board = [];
})();
function persistBoard() {
  try {
    if (!fs.existsSync(LB_DIR)) fs.mkdirSync(LB_DIR, { recursive: true });
    fs.writeFileSync(LB_FILE, JSON.stringify(board));
  } catch { /* ignore */ }
}
function sanitizeLB(e) {
  const name = String((e && e.name) || '匿名干员').replace(STRIP, '').slice(0, 16) || '匿名干员';
  const mode = (e && e.mode) === 'survival' ? 'survival' : 'operations';
  const ci = (v, max) => Math.max(0, Math.min(max, parseInt(v, 10) || 0));
  return { name, mode, score: ci(e && e.score, 1e7), wave: ci(e && e.wave, 9999), kills: ci(e && e.kills, 99999), ts: Date.now() };
}
function topFor(mode) {
  return board.filter((x) => x.mode === mode).sort((a, b) => b.score - a.score).slice(0, LB_TOP)
    .map((x) => ({ name: x.name, score: x.score, wave: x.wave, kills: x.kills }));
}

// —— 防刷：HMAC 一次性票据（防重放/裸刷；客户端权威性局限见 §13）——
const LB_SECRET = process.env.LB_SECRET || crypto.randomBytes(24).toString('hex');
const TICKET_TTL = 10 * 60 * 1000; // 10 分钟
const usedNonces = new Map(); // nonce -> exp
function sign(data) { return crypto.createHmac('sha256', LB_SECRET).update(data).digest('hex'); }
function ipHash(ip) { return crypto.createHmac('sha256', LB_SECRET).update('ip:' + (ip || '')).digest('hex').slice(0, 12); }
function issueTicket(ip) {
  const nonce = crypto.randomUUID();
  const exp = Date.now() + TICKET_TTL;
  const ih = ipHash(ip);
  return `${nonce}.${exp}.${ih}.${sign(nonce + '.' + exp + '.' + ih)}`;
}
function verifyTicket(ticket, ip) {
  if (typeof ticket !== 'string') return false;
  const parts = ticket.split('.');
  if (parts.length !== 4) return false;
  const [nonce, expStr, ih, sig] = parts;
  const exp = parseInt(expStr, 10);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  if (ih !== ipHash(ip)) return false;                // 票据绑定签发时的 IP
  const expected = sign(nonce + '.' + expStr + '.' + ih);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  if (usedNonces.has(nonce)) return false;            // 一次性，防重放
  const now = Date.now();
  for (const [n, e] of usedNonces) if (e < now) usedNonces.delete(n);
  usedNonces.set(nonce, exp);
  return true;
}

// 分数合理性上限（启发式反作弊；客户端权威性局限见 §13）
function plausibleScore(entry) {
  const cap = entry.kills * 600 + entry.wave * 500 + 1500;
  return entry.score <= cap;
}

function handleLeaderboardPost(req, res) {
  const ip = req.socket.remoteAddress || 'unknown';
  if (rateLimited(ip)) return sendJSON(res, 429, { error: 'rate_limited', top: [] });
  let body = '', aborted = false;
  req.on('data', (c) => { body += c; if (body.length > MAX_BODY) { aborted = true; req.destroy(); } });
  req.on('end', () => {
    if (aborted) return sendJSON(res, 413, { error: 'too_large', top: [] });
    let p; try { p = JSON.parse(body); } catch { return sendJSON(res, 400, { error: 'bad_json', top: [] }); }
    if (!verifyTicket(p && p.ticket, ip)) return sendJSON(res, 403, { error: 'bad_ticket', top: [] });
    const entry = sanitizeLB(p);
    if (!plausibleScore(entry)) return sendJSON(res, 422, { error: 'implausible', top: [] });
    board.push(entry);
    board.sort((a, b) => b.score - a.score);
    if (board.length > LB_KEEP) board = board.slice(0, LB_KEEP);
    persistBoard();
    sendJSON(res, 200, { ok: true, top: topFor(entry.mode) });
  });
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/health') return sendJSON(res, 200, { ok: true, model: MODEL, llm: !!API_KEY });
  if (url === '/api/llm') {
    if (req.method !== 'POST') return sendJSON(res, 405, { text: '', error: 'method' });
    return handleLLM(req, res);
  }
  if (url === '/api/lb-ticket') {
    return sendJSON(res, 200, { ticket: issueTicket(req.socket.remoteAddress || 'unknown') });
  }
  if (url === '/api/leaderboard') {
    if (req.method === 'GET') {
      const query = new URL(req.url, 'http://localhost').searchParams;
      const mode = query.get('mode') === 'survival' ? 'survival' : 'operations';
      return sendJSON(res, 200, { top: topFor(mode) });
    }
    if (req.method === 'POST') return handleLeaderboardPost(req, res);
    return sendJSON(res, 405, { error: 'method', top: [] });
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405, secHeaders()); res.end('Method Not Allowed');
});

server.listen(PORT, () => {
  console.log(`[DeltaOps] 服务已启动: http://localhost:${PORT}`);
  console.log(`[DeltaOps] 静态根目录: ${ROOT}`);
  console.log(`[DeltaOps] LLM: ${API_KEY ? '已启用 (' + MODEL + ')' : '未配置密钥 → 前端将使用离线模板'}`);
});
