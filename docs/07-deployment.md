# 07 · 部署指南（Deployment Guide）

> 本文是《三角洲行动 AI 版》（DeltaOps: AI Edition）的**运维与部署权威文档**。一切命名、目录结构、技术架构、LLM 代理与安全基线均以 [`00-game-concept.md`](./00-game-concept.md) 为单一事实源（Source of Truth）。本文只展开「如何跑起来 / 如何上线」，不自创与纲要冲突的术语或参数。
>
> 关键事实（来自纲要 §10、§11、§13）：
> - **前端纯静态、零三方依赖**：原生 JavaScript（ES Modules）+ HTML5 Canvas 2D，**无打包器即可运行**，直接静态托管 `index.html`。
> - **LLM 调用经服务端代理**：`API Key 绝不进前端`，生产用 `server/`（Node/Express）做代理，前端只调用 `/api/llm`。
> - **离线兜底始终可玩**：无 key / 离线 / 超时 / 出错时自动降级到 `src/llm/fallback.js` 的模板库。
> - **安全基线**：密钥仅服务端环境变量；CSP；代理速率限制 + 输入长度限制 + 超时；LLM 文本转义防 XSS。

---

## 目录

1. [概述与部署架构](#1-概述与部署架构)
2. [环境要求与依赖](#2-环境要求与依赖)
3. [本地开发与运行](#3-本地开发与运行)
4. [配置管理](#4-配置管理)
5. [生产构建与优化](#5-生产构建与优化)
6. [部署方案](#6-部署方案)
7. [Nginx 配置示例](#7-nginx-配置示例)
8. [CI/CD 流水线](#8-cicd-流水线)
9. [监控、日志与健康检查](#9-监控日志与健康检查)
10. [回滚策略与版本管理](#10-回滚策略与版本管理)
11. [安全部署清单](#11-安全部署清单)
12. [常见问题排查 FAQ](#12-常见问题排查-faq)

---

## 1. 概述与部署架构

本游戏有**两种部署拓扑**，按是否需要在线 LLM 叙事内容来选择。无论选哪种，游戏都**始终可玩**——因为 LLM 仅用于叙事（简报/复盘/电台喊话），且存在离线兜底（纲要 §10）。

| 拓扑 | 适用场景 | LLM 来源 | 需要后端 | 密钥 |
|---|---|---|---|---|
| **A · 纯静态部署** | Demo、GitHub Pages、Itch.io、无预算 | 全程离线兜底模板（`fallback.js`） | 否 | 无 |
| **B · 带 Node 代理部署** | 需要真实 LLM 动态叙事的正式上线 | 在线 `claude-haiku-4-5`（经 `/api/llm` 代理）+ 离线兜底 | 是 | 仅服务端 |

> 选 A 时游戏的叙事文本来自本地模板；选 B 时优先调用真实模型，失败自动降级到模板。两者前端代码**完全相同**，区别只在 `src/llm/client.js` 能否触达 `/api/llm`。

### 1.1 拓扑 A — 纯静态部署（无后端）

```
┌─────────────┐        HTTPS         ┌──────────────────────────┐
│   浏览器     │ ───────────────────> │  静态托管 / CDN            │
│  (Canvas2D) │ <─────────────────── │  index.html               │
│             │   index.html         │  assets/styles.css        │
│  fallback.js│   src/**/*.js (ESM)  │  src/**/*.js              │
│  本地叙事    │   assets/*           │  (GitHub Pages / Netlify  │
└─────────────┘                      │   Vercel / Cloudflare /   │
   localStorage                      │   Nginx 静态)             │
   (元进度)                                                       │
                                     └──────────────────────────┘
   ※ LLM 全程走 src/llm/fallback.js 模板库，无网络外呼，无密钥。
```

### 1.2 拓扑 B — 带 Node 代理部署

```
┌─────────────┐                ┌─────────────────────────────┐                ┌────────────────┐
│   浏览器     │   静态资源      │  Node/Express (server.js)    │   POST /v1/...  │  Anthropic API │
│  (Canvas2D) │ ─────────────> │  ├─ 静态托管 index.html/src/ │ ─────────────> │ claude-haiku-  │
│             │ <───────────── │  ├─ POST /api/llm  (代理)    │ <───────────── │   4-5          │
│  client.js  │  POST /api/llm │  │   · 速率限制              │   叙事文本      │                │
│   ↓ 失败     │ ─────────────> │  │   · 输入长度限制         │  (ANTHROPIC_   │                │
│  fallback.js│ <───────────── │  │   · 超时 4s + 模板化提示  │   API_KEY 仅   └────────────────┘
│  (兜底)      │   叙事/降级     │  └─ GET  /api/health         │   存服务端env)
└─────────────┘                │     (可选 /api/leaderboard)  │
   localStorage                └─────────────────────────────┘
                                  密钥仅在服务端 .env，绝不下发前端
```

```mermaid
flowchart LR
    subgraph Client[浏览器 · Canvas2D]
        G[游戏主循环]
        C[src/llm/client.js]
        F[src/llm/fallback.js<br/>离线模板兜底]
        LS[(localStorage<br/>元进度)]
        G --> C
        C -. 超时/出错/无网 .-> F
        G --- LS
    end
    subgraph Server[Node/Express server.js]
        ST[静态托管]
        API[/POST /api/llm/<br/>速率限制·长度限制·超时4s·模板化/]
        HC[/GET /api/health/]
        LB[/可选 GET /api/leaderboard/]
    end
    Client -->|静态资源 HTTPS| ST
    C -->|POST /api/llm| API
    API -->|ANTHROPIC_API_KEY 仅服务端| LLM[Anthropic API<br/>claude-haiku-4-5]
    LLM --> API
    API --> C
```

---

## 2. 环境要求与依赖

### 2.1 运行端（玩家浏览器）

| 项 | 要求 | 说明 |
|---|---|---|
| 浏览器 | Chrome / Edge ≥ 90，Firefox ≥ 88，Safari ≥ 14 | 需支持 **ES Modules**（`<script type="module">`）、Canvas 2D、`localStorage`、`fetch` |
| 硬件 | 中端笔记本即可 | 性能目标 ≥ 60 FPS / 典型 40 敌人在场（纲要 §12） |
| 网络 | 拓扑 A 无需联网；拓扑 B 仅 LLM 叙事需要 | 断网时自动走离线兜底 |

### 2.2 前端依赖

> **零三方依赖。** 前端是原生 JS（ES Modules），**无 `node_modules`、无打包步骤、无构建产物**。源码即上线产物。这是纲要 §11 钉死的架构约束。

### 2.3 后端依赖（仅拓扑 B 需要）

| 项 | 要求 | 说明 |
|---|---|---|
| Node.js | **≥ 18 LTS**（推荐 20 LTS） | 需原生 `fetch`（Node 18+ 内置），无需 `node-fetch` |
| npm | ≥ 9（随 Node 安装） | 或 pnpm / yarn |
| 依赖范围 | 尽量零三方依赖（纲要 §13） | 仅 `express`（静态托管 + 路由）；可选 `express-rate-limit`、`helmet`。依赖固定版本、可 `npm audit` |

验证环境：

```bash
node -v      # 期望 v18.x 或更高（推荐 v20.x）
npm -v       # 期望 9.x 或更高
```

---

## 3. 本地开发与运行

### 3.1 最简方式：静态服务器（推荐入门，无需后端）

> **为什么不能直接双击 `index.html`（`file://`）打开？**
>
> 游戏用 **ES Modules**（`<script type="module">` + `import`/`export`）。浏览器对 `file://` 协议下的 ES Module **强制实施 CORS / 同源策略**，会抛出 `CORS request not http` / `Cross origin requests are only supported for HTTP.` 之类错误，模块 `import` 全部失败，**白屏**。此外 `file://` 下 MIME 类型不可靠，`fetch` 也会被拦截。**必须通过 HTTP(S) 服务器访问**（`http://localhost:...`）。

任选一种本地静态服务器，在项目根目录（含 `index.html` 处）运行：

```bash
# 方式 1 · Node 自带 npx（无需全局安装，推荐）
npx serve .
# 输出形如 http://localhost:3000 —— 浏览器打开即可

# 方式 1b · serve 指定端口
npx serve . -l 5173

# 方式 2 · Python 3 内置 HTTP 服务器（机器上有 Python 即可）
python -m http.server 8000
# Windows 若 python 不在 PATH，可用： py -m http.server 8000
# 打开 http://localhost:8000

# 方式 3 · http-server（功能更全，支持禁用缓存便于开发）
npx http-server . -p 8080 -c-1
# -c-1 关闭缓存，避免改了 JS 不刷新

# 方式 4 · VS Code Live Server 扩展
#   1) 安装扩展 "Live Server"（ritwickdey.LiveServer）
#   2) 在 index.html 右键 → "Open with Live Server"
#   3) 默认 http://127.0.0.1:5500，保存即热刷新
```

> 开发期建议**禁用缓存**（`http-server -c-1`，或 DevTools → Network → Disable cache），否则改了 `.js` 浏览器可能读旧缓存。

### 3.2 带后端方式：`server/` 安装与启动（拓扑 B）

仅当你需要**真实在线 LLM 叙事**时才需要后端。后端同时承担静态托管 + `/api/llm` 代理（纲要 §11.1）。

```bash
# 1) 进入后端目录
cd server

# 2) 安装依赖（固定版本，可审计）
npm install
npm audit            # 检查依赖漏洞（纲要 §13 要求）

# 3) 复制环境变量模板并填写真实密钥
cp .env.example .env
#   Windows PowerShell: Copy-Item .env.example .env
#   然后编辑 .env，填入 ANTHROPIC_API_KEY

# 4) 启动服务
npm start            # 生产启动（node server.js）
# 或开发热重载（若 package.json 配置了 nodemon）：
npm run dev

# 5) 访问
#   游戏：     http://localhost:8787/
#   健康检查： http://localhost:8787/api/health
```

> 后端启动后会**同时托管前端静态资源**和 `/api/llm` 代理，前端无需另起静态服务器。`PORT` 由 `.env` 控制（默认见下表）。

### 3.3 `server/.env.example` 字段说明

> `.env.example` **进仓库**（占位值，不含真密钥）；`.env` **绝不进仓库**（见 §11、`.gitignore`）。

```dotenv
# ─── 服务端口与基础 ───────────────────────────────
PORT=8787                       # HTTP 监听端口
NODE_ENV=production             # production / development

# ─── LLM 代理（密钥仅服务端，绝不下发前端）────────
ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxxxxxxxxxx   # 必填：真实密钥仅放此处
LLM_MODEL=claude-haiku-4-5      # 纲要 §10 默认模型，可配置
LLM_MAX_TOKENS=320              # 叙事文本字数上限（控制成本与延迟）
LLM_TIMEOUT_MS=4000             # 超时 4s，超时即降级到前端兜底（纲要 §10/§12）
LLM_TEMPERATURE=0.8             # 叙事多样性

# ─── 代理硬化 / 速率限制（纲要 §13）──────────────
RATE_LIMIT_WINDOW_MS=60000      # 限流窗口（毫秒）
RATE_LIMIT_MAX=30               # 单 IP 单窗口最大请求数
MAX_PROMPT_CHARS=2000           # 输入提示词长度上限（防滥用 / 注入放大）

# ─── CORS（生产收紧到自有域名）────────────────────
ALLOWED_ORIGIN=https://deltaops.example.com   # 生产填真实域名；本地可用 http://localhost:5173

# ─── 可选排行榜（纲要 §11/§13，启用才需要）────────
# LEADERBOARD_ENABLED=false
# LEADERBOARD_DB_URL=
```

| 变量 | 含义 | 默认 | 必填 |
|---|---|---|---|
| `PORT` | 服务监听端口 | `8787` | 否 |
| `NODE_ENV` | 运行环境 | `production` | 否 |
| `ANTHROPIC_API_KEY` | LLM 密钥，**仅服务端** | — | **是（拓扑 B）** |
| `LLM_MODEL` | 模型名（纲要默认 `claude-haiku-4-5`） | `claude-haiku-4-5` | 否 |
| `LLM_MAX_TOKENS` | 输出字数上限 | `320` | 否 |
| `LLM_TIMEOUT_MS` | 请求超时（超时即降级） | `4000` | 否 |
| `LLM_TEMPERATURE` | 采样温度 | `0.8` | 否 |
| `RATE_LIMIT_WINDOW_MS` | 限流窗口 | `60000` | 否 |
| `RATE_LIMIT_MAX` | 窗口内最大请求数 | `30` | 否 |
| `MAX_PROMPT_CHARS` | 输入长度上限 | `2000` | 否 |
| `ALLOWED_ORIGIN` | 允许的 CORS 来源 | — | 生产建议填 |

---

## 4. 配置管理

### 4.1 服务端环境变量

见 §3.3 表格。原则（纲要 §13）：

- **密钥仅服务端**：`ANTHROPIC_API_KEY` 只存服务端环境变量 / 平台 Secret，永不出现在前端代码、构建产物、仓库、日志中。
- **生产收紧**：`ALLOWED_ORIGIN` 指向真实域名，`RATE_LIMIT_MAX` / `MAX_PROMPT_CHARS` 按实际流量调小。

### 4.2 前端可配置项

前端无打包、无环境变量注入，配置集中在 `src/config/` 与 `src/llm/`（纲要 §11.1）：

| 配置 | 位置 | 说明 |
|---|---|---|
| 全局参数 | `src/config/game.js` | 主循环、相机、实体上限等（呼应性能预算 §12） |
| 武器数值 | `src/config/weapons.js` | 必须与纲要 §5 表一致 |
| 敌人数值 | `src/config/enemies.js` | 必须与纲要 §6 表一致 |
| 经济/平衡 | `src/config/balance.js` | HavCoin 折算、解锁价（纲要 §14） |
| LLM 端点 | `src/llm/client.js` | 调用 `/api/llm`；可配置启用/禁用在线模式 |
| 离线模板 | `src/llm/fallback.js` | 兜底文本库 |

### 4.3 切换在线 / 离线 LLM

游戏的叙事是**在线优先、离线兜底**（纲要 §10）。切换方式：

| 目标 | 操作 |
|---|---|
| **强制离线**（拓扑 A） | 部署时不提供 `/api/llm`（纯静态托管）。`client.js` `fetch('/api/llm')` 收到 404/网络错误 → 自动降级到 `fallback.js`。亦可在 `src/config/game.js` 设 `llm.enabled = false` 直接跳过网络调用。 |
| **在线**（拓扑 B） | 部署带 `server/` 代理，`/api/llm` 可用且 `ANTHROPIC_API_KEY` 已配置。在线调用成功用真实文本，失败仍降级。 |
| **运行时手动切换** | 在设置面板暴露开关（写入 `localStorage`），`client.js` 读取后决定是否发起网络请求。 |

> **核心保证**：无论在线/离线、有无密钥、超时与否，游戏永远可玩——叙事缺失时回落模板（纲要 §10「离线兜底」）。

---

## 5. 生产构建与优化

> **没有"构建"步骤**：前端零依赖、无打包器，源码即产物。本节是**可选的发布期优化**（压缩、缓存、CSP、HTTPS），不改变"源码可直接托管"的事实。

### 5.1 静态资源压缩

由 CDN / 服务器开启传输压缩即可（无需预先 minify），也可做发布期最小化：

```bash
# 可选：传输层压缩交给 Nginx/CDN（见 §7 gzip 配置），无需改动源码

# 可选：发布期最小化（不引入运行时依赖，仅打包工具）
npx terser src/main.js -c -m -o dist/main.min.js      # JS 压缩
npx csso assets/styles.css -o dist/styles.min.css     # CSS 压缩
# 预压缩为 .gz / .br，配合 Nginx gzip_static / brotli_static
gzip -9 -k dist/*.js dist/*.css
```

> 由于使用 ES Modules 的多文件 `import`，**最稳妥的优化是开启服务器/CDN 的 gzip/brotli + 长缓存 + HTTP/2**，而非强行打包（会破坏纲要"无打包器"约束）。

### 5.2 缓存策略

| 资源 | Cache-Control | 理由 |
|---|---|---|
| `index.html` | `no-cache`（或 `max-age=0, must-revalidate`） | 入口必须可快速更新，避免锁死旧版本 |
| `src/**/*.js`、`assets/*.css` | `public, max-age=31536000, immutable`（**配合带哈希/版本的文件名或查询串**） | 长缓存提升二次加载；改动用新文件名/版本号破缓存 |
| 字体/图片等静态资源 | `public, max-age=31536000, immutable` | 同上 |

> 若不便改文件名，可在 `index.html` 引用处加版本查询串（`src/main.js?v=1.2.0`），发版时改 `v` 破缓存。

### 5.3 HTTPS

- 生产**必须 HTTPS**：LLM 代理、CSP、`localStorage` 安全语义都依赖安全上下文。
- 托管平台（GitHub Pages / Netlify / Vercel / Cloudflare）默认自动签发证书。
- 自建 Nginx 用 **Let's Encrypt / Certbot** 签发并自动续期（见 §7）。
- 强制 `http → https` 跳转 + HSTS。

### 5.4 CSP（内容安全策略）头示例

> 纲要 §13：生产页面设 CSP，限制脚本来源、禁内联 eval。游戏用外部 ES Module 脚本，**无需 `unsafe-inline`/`unsafe-eval`**。

**拓扑 A（纯静态，无 `/api/llm`）：**

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self';
  img-src 'self' data:;
  font-src 'self';
  connect-src 'self';
  object-src 'none';
  base-uri 'self';
  frame-ancestors 'none';
  form-action 'self'
```

**拓扑 B（带代理，前端只连同源 `/api/llm`）：** `connect-src 'self'` 已覆盖同源代理，**无需把 Anthropic 域名放进前端 CSP**（真实外呼在服务端发生，浏览器只连自家 `/api/llm`）。其余指令同上。

> 若 CSS 中确有少量内联样式，优先抽到外部 `.css`；万不得已用 `style-src 'self' 'unsafe-inline'`，但**脚本侧坚决不放开** `unsafe-inline`/`unsafe-eval`。

---

## 6. 部署方案

### 6.A 纯静态托管（拓扑 A）

#### 6.A.1 GitHub Pages

```bash
# 方式一：直接用仓库根托管（项目本身即静态站）
# 1) 推送代码到 GitHub
git add . && git commit -m "deploy" && git push origin main
# 2) 仓库 Settings → Pages → Source 选 "Deploy from a branch"
#    Branch: main，Folder: / (root)
# 3) 等待发布，访问 https://<user>.github.io/<repo>/
```

> 注意：项目页路径是 `/<repo>/` 子目录。`index.html` 内**所有资源引用使用相对路径**（`./src/main.js`、`./assets/styles.css`），勿用绝对 `/src/...`，否则子目录下 404。
>
> 需自定义 CSP 时，GitHub Pages 不支持自定义响应头——可加 `<meta http-equiv="Content-Security-Policy" content="...">` 到 `index.html`（meta 形式 CSP，效果略弱于响应头但可用）。

#### 6.A.2 Netlify（静态）

```bash
npm i -g netlify-cli
netlify deploy --dir=. --prod      # --dir 指向含 index.html 的目录
```

在仓库根放 `netlify.toml`（声明发布目录、缓存、安全头）：

```toml
[build]
  publish = "."
  command = ""           # 无构建步骤

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "no-referrer"

[[headers]]
  for = "/src/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"

[[headers]]
  for = "/index.html"
  [headers.values]
    Cache-Control = "no-cache"
```

#### 6.A.3 Vercel（静态）

仓库根放 `vercel.json`：

```json
{
  "cleanUrls": true,
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Content-Security-Policy", "value": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'" },
        { "key": "X-Content-Type-Options", "value": "nosniff" }
      ]
    },
    {
      "source": "/src/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    },
    {
      "source": "/index.html",
      "headers": [{ "key": "Cache-Control", "value": "no-cache" }]
    }
  ]
}
```

```bash
npm i -g vercel
vercel --prod
```

#### 6.A.4 Cloudflare Pages

```bash
# 控制台方式：Pages → Create → 连接 Git 仓库
#   Build command: 留空        Build output directory: /（或 .）
# 或 CLI：
npm i -g wrangler
wrangler pages deploy . --project-name deltaops
```

安全头放仓库根 `_headers` 文件：

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
/src/*
  Cache-Control: public, max-age=31536000, immutable
/index.html
  Cache-Control: no-cache
```

#### 6.A.5 Nginx 静态

把项目目录放到 `/var/www/deltaops`，最简 server 块（完整版见 §7）：

```nginx
server {
    listen 80;
    server_name deltaops.example.com;
    root /var/www/deltaops;
    index index.html;

    # ES Module 的 MIME 必须正确（见 FAQ）
    include /etc/nginx/mime.types;
    types { application/javascript js mjs; }

    location / { try_files $uri $uri/ /index.html; }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

### 6.B 带 Node 代理（拓扑 B）

#### 6.B.1 Serverless Functions（Vercel / Netlify）

把 `/api/llm` 改成 Serverless 函数，静态资源照常托管。**密钥放平台环境变量**（绝不进仓库）。

**Vercel** — 新建 `api/llm.js`（Vercel 自动按 `/api/*` 路由）：

```js
// api/llm.js — Vercel Serverless Function（密钥仅服务端）
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { prompt = '' } = req.body || {};
  if (prompt.length > Number(process.env.MAX_PROMPT_CHARS || 2000)) {
    return res.status(413).json({ error: 'prompt too long' });
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), Number(process.env.LLM_TIMEOUT_MS || 4000));
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,          // 仅服务端
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'claude-haiku-4-5',
        max_tokens: Number(process.env.LLM_MAX_TOKENS || 320),
        messages: [{ role: 'user', content: prompt }]
      }),
      signal: ctrl.signal
    });
    const data = await r.json();
    // 不外泄上游堆栈/原始错误（纲要 §13）
    return res.status(200).json({ text: data?.content?.[0]?.text ?? '' });
  } catch (e) {
    return res.status(200).json({ text: '', fallback: true }); // 让前端降级
  } finally {
    clearTimeout(t);
  }
}
```

```bash
vercel env add ANTHROPIC_API_KEY production   # 安全录入密钥
vercel --prod
```

**Netlify** — 在 `netlify/functions/llm.js` 放等价函数，前端调用 `/.netlify/functions/llm`（或在 `netlify.toml` 用 `[[redirects]]` 把 `/api/llm` 重写过去）：

```toml
[[redirects]]
  from = "/api/llm"
  to = "/.netlify/functions/llm"
  status = 200
```

```bash
netlify env:set ANTHROPIC_API_KEY "sk-ant-..."
netlify deploy --prod
```

#### 6.B.2 Railway

```bash
npm i -g @railway/cli
railway login
railway init
# 在 Railway 控制台 → Variables 添加 ANTHROPIC_API_KEY / LLM_MODEL / PORT 等
railway up
```

- Start Command：`node server/server.js`（或在 `server/package.json` 设 `"start": "node server.js"` 后用 `npm start`）。
- Railway 注入的 `PORT` 需被 `server.js` 读取（`process.env.PORT`）。

#### 6.B.3 Render

控制台 New → **Web Service**，连接仓库：

| 字段 | 值 |
|---|---|
| Environment | Node |
| Root Directory | `server`（若后端在子目录） |
| Build Command | `npm install` |
| Start Command | `node server.js`（或 `npm start`） |
| Health Check Path | `/api/health` |
| Environment Variables | `ANTHROPIC_API_KEY`、`LLM_MODEL`、`NODE_ENV=production` 等（控制台录入） |

或用 `render.yaml`（Infrastructure as Code）：

```yaml
services:
  - type: web
    name: deltaops
    runtime: node
    rootDir: server
    buildCommand: npm install
    startCommand: node server.js
    healthCheckPath: /api/health
    envVars:
      - key: ANTHROPIC_API_KEY
        sync: false          # 在控制台手动填，绝不进仓库
      - key: LLM_MODEL
        value: claude-haiku-4-5
      - key: NODE_ENV
        value: production
```

#### 6.B.4 Docker 容器

`server/Dockerfile`：

```dockerfile
# server/Dockerfile
FROM node:20-alpine AS base
WORKDIR /app

# 先装依赖（利用层缓存）
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

# 拷贝后端源码 + 前端静态资源（server.js 负责托管它们）
COPY server/ ./server/
COPY index.html ./index.html
COPY assets/ ./assets/
COPY src/ ./src/

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

# 非 root 运行（最小权限）
USER node

# 健康检查（依赖 /api/health）
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1

CMD ["node", "server/server.js"]
```

`.dockerignore`：

```
**/node_modules
**/.env
**/.git
docs
tests
```

`docker-compose.yml`：

```yaml
services:
  deltaops:
    build:
      context: .
      dockerfile: server/Dockerfile
    image: deltaops:latest
    restart: unless-stopped
    ports:
      - "8787:8787"
    environment:
      NODE_ENV: production
      PORT: 8787
      LLM_MODEL: claude-haiku-4-5
      LLM_TIMEOUT_MS: 4000
      RATE_LIMIT_MAX: 30
      MAX_PROMPT_CHARS: 2000
    env_file:
      - server/.env          # ANTHROPIC_API_KEY 等密钥从此注入，文件不进仓库
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8787/api/health"]
      interval: 30s
      timeout: 3s
      retries: 3
```

```bash
# 构建并启动
docker compose up -d --build
# 查看日志
docker compose logs -f deltaops
# 健康检查
curl -fsS http://localhost:8787/api/health
# 停止
docker compose down
```

#### 6.B.5 Nginx 反向代理 + PM2 守护（自建服务器）

用 **PM2** 守护 Node 进程，**Nginx** 在前面做 TLS 终止、gzip、静态缓存、反代 `/api`。

```bash
# 1) 安装并用 PM2 守护后端
sudo npm i -g pm2
cd /var/www/deltaops/server
npm ci --omit=dev
pm2 start server.js --name deltaops --env production
pm2 save                       # 保存进程列表
pm2 startup                    # 生成开机自启脚本（按提示执行）
pm2 logs deltaops              # 查看日志
```

可选 `ecosystem.config.js`（集中管理环境与实例）：

```js
module.exports = {
  apps: [{
    name: 'deltaops',
    script: 'server.js',
    cwd: '/var/www/deltaops/server',
    instances: 1,              // CPU 多核可设 'max' 走 cluster
    exec_mode: 'fork',
    env: { NODE_ENV: 'production', PORT: 8787 }
    // 密钥从 server/.env 读取，不写进此文件
  }]
};
```

```bash
pm2 start ecosystem.config.js
```

Nginx 反代见 §7。

---

## 7. Nginx 配置示例

完整生产配置：HTTPS、gzip、静态长缓存、安全响应头/CSP、反代 `/api` 到本地 Node（PM2，端口 8787）。

```nginx
# /etc/nginx/sites-available/deltaops.conf

# HTTP → HTTPS 跳转
server {
    listen 80;
    server_name deltaops.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name deltaops.example.com;

    # ── TLS（Certbot/Let's Encrypt 自动签发与续期）──
    ssl_certificate     /etc/letsencrypt/live/deltaops.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/deltaops.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    root /var/www/deltaops;
    index index.html;

    # ── 正确的 MIME（ES Module 必须 application/javascript）──
    include /etc/nginx/mime.types;
    types { application/javascript js mjs; }

    # ── gzip 压缩（文本资源）──
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_comp_level 6;
    gzip_types
        text/plain text/css application/javascript
        application/json image/svg+xml application/manifest+json;
    # 若编译了 brotli 模块：brotli on; brotli_types ...;

    # ── 安全响应头（呼应纲要 §13 与 11-security）──
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header Content-Security-Policy
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" always;

    # ── 静态资源长缓存（源码与资源带版本/哈希时）──
    location ~* \.(?:js|mjs|css|svg|woff2?|png|jpg|jpeg|gif|webp)$ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        # 安全头在 location 内需重申（add_header 不继承）
        add_header X-Content-Type-Options "nosniff" always;
    }

    # ── 入口 HTML 不缓存，便于发版生效 ──
    location = /index.html {
        add_header Cache-Control "no-cache" always;
    }

    # ── 反向代理 /api → 本地 Node（PM2:8787）──
    location /api/ {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 10s;          # 略大于 LLM_TIMEOUT_MS(4s)
        proxy_connect_timeout 5s;
    }

    # ── 静态兜底 ──
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

启用与签证书：

```bash
sudo ln -s /etc/nginx/sites-available/deltaops.conf /etc/nginx/sites-enabled/
sudo nginx -t                                   # 语法校验
sudo systemctl reload nginx
# 申请并自动续期 TLS 证书
sudo certbot --nginx -d deltaops.example.com
```

> **注意**：Nginx `add_header` 在含 `add_header` 的 `location` 块内**不会继承** server 级的头，需要在该 `location` 内重新声明所需安全头（如上 `js|css` 块所示）。

---

## 8. CI/CD 流水线

### 8.1 纯静态 → GitHub Pages（拓扑 A）

`.github/workflows/deploy-pages.yml`：

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - name: Lint JS (syntax check, 零依赖)
        run: |
          node -v
          # 语法快速校验所有 ES Module（不执行）
          find src -name '*.js' -print0 | xargs -0 -n1 node --check
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: .                # 直接上传静态根目录（无构建）
      - id: deployment
        uses: actions/deploy-pages@v4
```

### 8.2 带后端 → Docker 镜像 + 部署（拓扑 B）

`.github/workflows/deploy-docker.yml`：

```yaml
name: Build & Deploy (Docker)
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - name: Install & audit server deps
        run: |
          cd server
          npm ci
          npm audit --audit-level=high      # 纲要 §13：可审计
      - name: Syntax check
        run: find src server -name '*.js' -print0 | xargs -0 -n1 node --check
      - name: Build image
        run: docker build -f server/Dockerfile -t deltaops:${{ github.sha }} .
      # 推送镜像（示例：GHCR）
      - name: Log in to GHCR
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Push
        run: |
          docker tag deltaops:${{ github.sha }} ghcr.io/${{ github.repository }}:latest
          docker push ghcr.io/${{ github.repository }}:latest
      # 部署示例：SSH 到服务器拉新镜像（ANTHROPIC_API_KEY 在服务器 .env，绝不进 CI）
      - name: Deploy via SSH
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.DEPLOY_HOST }}
          username: ${{ secrets.DEPLOY_USER }}
          key: ${{ secrets.DEPLOY_SSH_KEY }}
          script: |
            cd /opt/deltaops
            docker compose pull
            docker compose up -d
            docker image prune -f
```

> **CI 安全铁律**：`ANTHROPIC_API_KEY` 等密钥只存 GitHub **Secrets** 或目标服务器的 `.env`，**绝不**写进 workflow 文件、镜像层或日志（呼应 §11、纲要 §13）。

---

## 9. 监控、日志与健康检查

### 9.1 健康检查端点

后端（拓扑 B）须提供轻量健康检查，供平台/Nginx/容器探活：

```
GET /api/health   →  200  {"status":"ok","uptime":<秒>,"llm":"online|degraded"}
```

- `llm: degraded` 表示上游不可达或近期超时频繁（已自动降级到兜底），**游戏仍可玩**，但应告警人工关注。
- Render/Docker/PM2 均可指向 `/api/health`（见 §6、Dockerfile `HEALTHCHECK`）。
- 拓扑 A（纯静态）无健康端点，监控对 `index.html` 做 200 探活即可。

### 9.2 日志

| 维度 | 建议 |
|---|---|
| 访问日志 | Nginx `access_log` / 平台内置 |
| 应用日志 | `server.js` 用 `console.*` 输出结构化行（时间、路由、状态、耗时、是否降级）；PM2 写 `~/.pm2/logs`，Docker 走 `docker logs` |
| **不记录敏感信息** | 绝不打印 `ANTHROPIC_API_KEY`、完整提示词正文、用户可识别数据；错误**不外泄上游堆栈**（纲要 §13） |
| 关键事件 | LLM 超时/降级次数、限流命中（429）、上游 5xx 比例 |

### 9.3 告警建议

- **降级率告警**：5 分钟内 `/api/llm` 降级（fallback）比例 > 30% → 通知（可能是密钥失效/上游故障/超时阈值过紧）。
- **错误率告警**：`/api/*` 5xx > 1% 持续 5 分钟。
- **健康检查失败**：连续 3 次 `/api/health` 非 200 → 触发重启/告警。
- 接入 UptimeRobot / BetterStack / 平台原生告警，目标地址用 `/api/health`（拓扑 B）或 `/`（拓扑 A）。

---

## 10. 回滚策略与版本管理

### 10.1 版本管理

- 语义化版本 `MAJOR.MINOR.PATCH`，发版打 Git tag（`v1.2.0`）。
- 缓存破坏用版本化文件名或 `?v=1.2.0` 查询串（见 §5.2），避免玩家卡在旧资源。
- 在 `index.html` 或控制台输出当前版本号，便于现场定位。

### 10.2 回滚手段（按拓扑）

| 拓扑/平台 | 回滚操作 |
|---|---|
| GitHub Pages / 静态 Git | `git revert <bad>` 或 `git reset --hard <good> && git push -f`，CI 重新发布；或回滚到上一个 tag |
| Netlify / Vercel / Cloudflare Pages | 控制台「Deployments」→ 选上一个成功部署 → **Rollback / Promote to production**（秒级回滚，无需改代码） |
| Docker | 镜像按 `:<git-sha>` 打标；回滚即 `docker compose` 切回上一个 sha 镜像并 `up -d` |
| PM2 + Nginx | 切回上一个发布目录（蓝绿/符号链接），`pm2 reload deltaops`；或 `git checkout <good> && pm2 reload` |

### 10.3 回滚原则

- **入口不可变缓存**：`index.html` 用 `no-cache`，保证回滚后玩家刷新即拿到旧版入口。
- **数据兼容**：`localStorage` 元进度（HavCoin/解锁/最高分）应向后兼容；读入时校验/夹取（纲要 §13「存档完整性」），回滚不应破坏旧存档。
- 回滚后复跑健康检查与冒烟（开局→生成地图→撤离链路）。

---

## 11. 安全部署清单

> 逐条对照，全部满足方可上线。呼应纲要 §13 与安全测试文档（`docs/11-security`）。

- [ ] **密钥不入仓**：仓库、前端代码、构建产物、镜像层、CI 日志中**零** `ANTHROPIC_API_KEY`。`.env` 在 `.gitignore`，仅 `.env.example`（占位值）入仓。
- [ ] **密钥仅服务端**：LLM 调用全部经 `/api/llm`（或 Serverless），前端只连同源代理，密钥只存平台 Secret / 服务器环境变量。
- [ ] **强制 HTTPS + HSTS**：`http→https` 跳转，TLS 1.2/1.3，自动续期证书。
- [ ] **CSP 生效**：`script-src 'self'`，**无** `unsafe-inline`/`unsafe-eval`；`object-src 'none'`、`frame-ancestors 'none'`（见 §5.4 / §7）。
- [ ] **XSS 防护**：LLM/外部文本经转义后再入 DOM，优先 `textContent`，禁裸 `innerHTML`（纲要 §13）。
- [ ] **速率限制**：`/api/llm` 启用限流（`RATE_LIMIT_*`），返回 429 而非压垮上游。
- [ ] **输入长度限制**：`MAX_PROMPT_CHARS` 截断；提示词模板化/白名单，超时 4s。
- [ ] **CORS 收紧**：`ALLOWED_ORIGIN` 指向真实域名，不用 `*`。
- [ ] **错误不外泄**：`/api/*` 不返回上游堆栈/原始错误，统一降级响应让前端走兜底。
- [ ] **依赖可审计**：`npm ci` + `npm audit`，依赖固定版本，容器非 root 运行。
- [ ] **安全响应头**：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`。
- [ ] **存档完整性**：`localStorage` 读入校验/夹取，防篡改导致数值溢出或崩溃。
- [ ] **排行榜（若启用）**：服务端校验，不全信客户端分数（纲要 §13「客户端权威性」）。

---

## 12. 常见问题排查 FAQ

### Q1. 打开页面白屏，控制台报 `Cross origin requests are only supported for HTTP` 或模块加载失败

**原因**：直接用 `file://` 双击打开了 `index.html`，ES Modules 在 `file://` 下被同源策略拦截。
**解决**：用 HTTP 服务器访问（`npx serve .` / `python -m http.server` / Live Server），地址应是 `http://localhost:...`。见 §3.1。

### Q2. 报 `Failed to load module script: ... MIME type "text/plain"`（或 `text/html`）

**原因**：服务器把 `.js`/`.mjs` 当成了错误的 MIME 类型，浏览器拒绝按模块执行（严格 MIME 检查）。
**解决**：让服务器以 `application/javascript` 返回 JS。Nginx 加 `types { application/javascript js mjs; }`（见 §7）；多数平台已自动处理；`python -m http.server` 较旧版本可能 MIME 不全，建议改用 `npx serve`。

### Q3. 前端调用 `/api/llm` 报 **CORS** 错误

**原因**：前端域名与代理不同源，或代理未设 `Access-Control-Allow-Origin`。
**解决**：
- 同源部署（推荐）：用 `server.js` 同时托管前端与 `/api/llm`，或 Nginx 把 `/api` 反代到同域（§7），从根上避免跨域。
- 跨域部署：服务端设 `ALLOWED_ORIGIN` 为前端真实域名（**不要用 `*`**），返回对应 CORS 头并处理 `OPTIONS` 预检。

### Q4. 没配 `ANTHROPIC_API_KEY`，游戏会坏吗？

**不会。** 这是纲要 §10 的核心保证：无 key / `/api/llm` 不可用 / 超时 / 出错时，`src/llm/client.js` 自动降级到 `src/llm/fallback.js` 的模板库，**叙事仍正常显示、游戏照常可玩**。缺密钥只影响"是否使用真实大模型生成的动态文案"。

### Q5. LLM 文案不出现/很慢/总是模板

**排查**：
1. 拓扑 A（纯静态）本就无 `/api/llm`，永远走模板——属预期。
2. 拓扑 B：查 `/api/health` 的 `llm` 字段；看后端日志是否大量超时/429/5xx。
3. `LLM_TIMEOUT_MS` 过小（默认 4s）→ 频繁超时降级，按上游延迟适当上调。
4. 限流过严（`RATE_LIMIT_MAX` 太小）→ 命中 429 后降级，按真实流量放宽。
5. 密钥失效或额度耗尽 → 后端会降级，需更换/充值密钥。

### Q6. 端口被占用（`EADDRINUSE` / `address already in use`）

```bash
# 查占用端口的进程（以 8787 为例）
#   Linux/macOS:
lsof -i :8787
kill -9 <PID>
#   Windows (PowerShell):
#   Get-NetTCPConnection -LocalPort 8787 | Select-Object OwningProcess
#   Stop-Process -Id <PID> -Force
```

或改用其它端口：`.env` 改 `PORT=8888`，静态服务器用 `npx serve . -l 5000`。

### Q7. GitHub Pages 子目录下资源 404（`/<repo>/` 路径）

**原因**：`index.html` 用了绝对路径 `/src/...`，在项目页 `https://user.github.io/repo/` 下解析到了错误根。
**解决**：所有引用改相对路径（`./src/main.js`、`./assets/styles.css`），或配置自定义域名使站点位于根路径。

### Q8. 改了 JS 但浏览器不更新

**原因**：浏览器/CDN 缓存了旧文件。
**解决**：开发期用 `http-server -c-1` 或 DevTools「Disable cache」；生产改文件名或 `?v=` 版本串破缓存（见 §5.2），`index.html` 保持 `no-cache`。

### Q9. CSP 拦截导致脚本/样式不加载（控制台 `Refused to ...`）

**原因**：CSP 过严或页面里有内联脚本/样式。
**解决**：游戏脚本均为外部 ES Module，`script-src 'self'` 即可；把内联样式抽到外部 `.css`。**切勿**为图省事放开 `script-src 'unsafe-inline'/'unsafe-eval'`（违反纲要 §13）。如确需内联样式，最多放开 `style-src 'unsafe-inline'`。

### Q10. Nginx 配了安全头但某些响应没有

**原因**：含 `add_header` 的 `location` 块不继承上层 `add_header`。
**解决**：在该 `location`（如静态资源的 `js|css` 块）内重新声明所需安全头（见 §7 说明）。

### Q11. Docker 健康检查一直 unhealthy

**排查**：确认 `server.js` 监听 `0.0.0.0`（非 `127.0.0.1` 内部不可达时）且端口与 `HEALTHCHECK`/`EXPOSE` 一致；`/api/health` 路由已实现；alpine 镜像内有 `wget`（busybox 自带）。手动验证：`docker exec <id> wget -qO- http://127.0.0.1:8787/api/health`。

---

> **总结**：前端是零依赖纯静态资产，源码即产物，最简一条 `npx serve .` 即可本地起跑；需要真实 LLM 叙事时叠加 `server/` Node 代理（拓扑 B），密钥**只**在服务端。两种拓扑下游戏都始终可玩——这是纲要 §10「离线兜底」与 §13「安全基线」共同的硬保证。上线前请逐条过 §11 安全部署清单。
