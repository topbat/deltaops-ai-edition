# 三角洲行动 AI 版 — 技术方案实现文档（Tech Design）

> 本文是《三角洲行动 AI 版（DeltaOps: AI Edition）》的**工程实现规格**，回答「怎么实现 / 数据结构 / 算法 / 接口」。
>
> **权威性约束**：本文严格服从 `docs/00-game-concept.md`（单一事实源）。凡命名、目录结构、武器/敌人数值、性能/安全基线，**一律以纲要为准**，本文只做工程展开，不自创冲突设定。下游开发可直接据此分模块开工。
>
> 阅读对象：客户端工程师、AI/系统工程师、后端代理工程师。
>
> 约定：路径相对仓库根 `sanjiaozhou/`；坐标默认世界像素坐标；时间默认秒（s）或毫秒（ms），明确标注；瓦片尺寸 `TILE = 32px`。

---

## 目录

1. [技术选型与理由](#1-技术选型与理由)
2. [总体架构与模块清单](#2-总体架构与模块清单)
3. [主循环设计：固定时间步 + 渲染插值](#3-主循环设计固定时间步--渲染插值)
4. [游戏状态机](#4-游戏状态机)
5. [核心数据结构与对象池](#5-核心数据结构与对象池)
6. [渲染系统](#6-渲染系统)
7. [碰撞与物理](#7-碰撞与物理)
8. [程序化地图生成](#8-程序化地图生成)
9. [敌人 AI](#9-敌人-ai)
10. [自适应难度 DDA](#10-自适应难度-dda)
11. [LLM 集成](#11-llm-集成)
12. [战斗与伤害结算 + 武器数据驱动](#12-战斗与伤害结算--武器数据驱动)
13. [持久化（localStorage）](#13-持久化localstorage)
14. [关键模块 API 草案](#14-关键模块-api-草案)
15. [性能优化、错误处理与可测试性](#15-性能优化错误处理与可测试性)

---

## 1. 技术选型与理由

### 1.1 选型总表

| 维度 | 选型 | 理由（对齐纲要 §11/§12/§13） |
|---|---|---|
| 语言 | 原生 JavaScript（ES2022） | 零编译、零类型层；浏览器直跑；降低协作与上手成本 |
| 模块系统 | **ES Modules**（`<script type="module">`） | 浏览器原生支持 `import/export`，无需打包器；天然作用域隔离，避免全局污染 |
| 渲染 | HTML5 **Canvas 2D** | 2D 俯视战术射击，几何/矢量绘制为主；2D API 心智简单、调试直观；满足 60FPS/40 敌人预算 |
| 打包 | **无打包器（no-bundler）** | 直接静态托管或本地 `file://`/`http://` 打开 `index.html`；首屏 ≤ 2s；部署即拷贝 |
| 后端 | **可选** Node + Express（`server/`） | 仅为 LLM 代理与可选排行榜存在；不在则游戏靠 fallback 模板完整可玩 |
| LLM | `claude-haiku-4-5`（默认，可配置） | 便宜、低延迟，叙事场景足够；密钥仅存服务端环境变量 |
| 依赖 | **尽量零三方依赖** | 安全面最小化（`npm audit` 干净）；前端无 `node_modules`；后端仅 `express`（固定版本） |
| 持久化 | `localStorage` | 单机元进度无需账号；读入做校验/夹取防篡改 |

### 1.2 关键决策说明

**为何原生 JS + Canvas2D 而非框架 / WebGL？**

- 游戏逻辑（FSM、A\*、mapgen、DDA）是纯算法，与视图框架无关；引入 React/Vue 只会增加运行时与心智负担，且不利于固定时间步主循环（框架的渲染调度会与我们的 `requestAnimationFrame` 主循环打架）。
- Canvas2D 的 draw 调用对 ≤ 64 敌人 / ≤ 512 子弹 / ≤ 1024 粒子的量级完全够用；WebGL 的批渲染收益在本规模下不抵其复杂度与可维护性成本。若未来粒子量级暴涨，可在 `systems/render.js` 内局部切换离屏/位图缓存，不影响上层。

**为何无打包器？**

- ES Modules 已被所有现代浏览器原生支持。无打包器意味着：改一行代码即刷新即生效、无 build 步骤、源码即产物、调试栈帧与源码 1:1。
- 代价是 HTTP 请求数随模块数增长——通过**扁平且粒度合理的模块划分**（见 §2）与生产环境 HTTP/2 多路复用消解；首屏无大资源（程序化绘制），加载预算 ≤ 2s 可达成。
- 若后期确需合并，可加一个**可选**的零配置 esbuild 步骤产出 `dist/`，但**默认开发与交付不依赖它**。

**为何后端「可选」？**

- 纲要 §10/§13 要求**密钥绝不进前端**，因此真实 LLM 调用必须经服务端代理。但同时要求**离线兜底**：无 key / 离线 / 超时即降级到 `src/llm/fallback.js` 模板，游戏始终可玩。
- 结论：前端永远只调 `/api/llm`（相对路径）；代理在则走真模型，不在则前端捕获失败并落 fallback。后端因此是「增强项」而非「依赖项」。

---

## 2. 总体架构与模块清单

### 2.1 分层架构（依赖方向：上层依赖下层，下层不反向依赖上层）

```
┌──────────────────────────────────────────────────────────────┐
│                         main.js (装配 + 启动)                  │
└──────────────────────────────────────────────────────────────┘
                               │ 装配
        ┌──────────────────────┼───────────────────────┐
        ▼                      ▼                        ▼
┌───────────────┐    ┌──────────────────┐    ┌──────────────────┐
│   ui/         │    │   systems/       │    │   llm/           │
│ hud minimap   │    │ combat collision │    │ client fallback  │
│ menu loadout  │◀──▶│ render audio     │    │ prompts          │
│ briefing      │    │ particles        │    └──────────────────┘
│ result        │    │ spawnDirector    │              │
└───────┬───────┘    └────────┬─────────┘              │
        │                     │                        │
        ▼                     ▼                        ▼
┌──────────────────────────────────────────────────────────────┐
│                     entities/  +  ai/  +  world/               │
│  player enemy bullet pickup particle | fsm perception          │
│  pathfinding squad dda | mapgen tilemap cover spawn camera     │
└──────────────────────────────────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  core/  loop input math rng events assets state storage        │
│  config/  game weapons enemies balance                         │
└──────────────────────────────────────────────────────────────┘
        （无依赖叶子层：被所有上层引用，自己不引用上层）
```

### 2.2 Mermaid 模块依赖图

```mermaid
graph TD
  main[main.js 入口装配]

  subgraph UI[ui/]
    hud[hud]; minimap[minimap]; menu[menu]
    loadout[loadout]; briefing[briefing]; result[result]
  end

  subgraph SYS[systems/]
    combat; collision; render; audio; particles[particles]; spawnDirector
  end

  subgraph ENT[entities/]
    player; enemy; bullet; pickup; particle
  end

  subgraph AI[ai/]
    fsm; perception; pathfinding; squad; dda
  end

  subgraph WORLD[world/]
    mapgen; tilemap; cover; spawn; camera
  end

  subgraph LLM[llm/]
    client; fallback; prompts
  end

  subgraph CORE[core/]
    loop; input; mathmod[math]; rng; events; assets; state; storage
  end

  subgraph CONFIG[config/]
    game; weapons; enemies; balance
  end

  main --> UI & SYS & LLM & state & loop & input & assets
  UI --> events & storage & mathmod
  SYS --> ENT & WORLD & AI & events & mathmod & CONFIG
  ENT --> CONFIG & mathmod & rng
  AI --> tilemap & perception & mathmod & rng & CONFIG & events
  perception --> tilemap & mathmod
  pathfinding --> tilemap & mathmod
  squad --> events
  dda --> balance & events
  WORLD --> mathmod & rng & CONFIG
  mapgen --> rng & tilemap
  client --> fallback & prompts
  combat --> weapons & events
  spawnDirector --> enemies & dda & spawn
```

> 依赖规则（强制）：`core/` 与 `config/` 是**叶子**，禁止 `import` 任何上层；`ai/`、`world/`、`entities/` 不得 `import` `ui/` 或 `systems/`；`ui/` 只通过 `core/events`（事件总线）与游戏世界解耦通信，不直接改写实体。环依赖一律禁止。

### 2.3 模块清单与职责（对齐纲要 §11.1 目录结构）

#### `src/core/` — 引擎基础设施（无业务、无上层依赖）

| 文件 | 职责 | 关键导出 |
|---|---|---|
| `loop.js` | 固定时间步主循环：累加器、`update(dt)`/`render(alpha)` 分离、`requestAnimationFrame` 驱动 | `createLoop({update, render})`、`loop.start/stop` |
| `input.js` | 键鼠采集与归一化，状态快照（`pressed/held/released`），鼠标世界坐标换算 | `Input.poll()`、`Input.snapshot()`、键位常量 |
| `math.js` | 向量、夹取、插值、角度、随机区间、AABB/圆相交 | `clamp lerp vec angleTo dist2 aabbHit circleHit` |
| `rng.js` | **可重现**伪随机（mulberry32/xorshift），种子化 | `makeRng(seed)`、`rng.next/int/range/pick` |
| `events.js` | 轻量发布订阅（事件总线），解耦系统与 UI | `on off emit once`（含一次性与命名空间） |
| `assets.js` | 资源（少量）加载与缓存；本作以程序化绘制为主，主要管音效/字体 | `Assets.load()`、`Assets.get(id)` |
| `state.js` | **游戏层状态机**（见 §4），状态注册/切换/生命周期 | `GameState`、`StateMachine` |
| `storage.js` | `localStorage` 读写 + schema 校验/夹取（见 §13） | `Save.load/save/reset`、`validate()` |

#### `src/config/` — 数据驱动配置（纯数据，叶子）

| 文件 | 职责 | 与纲要对应 |
|---|---|---|
| `game.js` | 全局参数：`TILE=32`、`LOGIC_HZ=60`、网格默认 48×48、相机/震屏参数、实体上限 | §11/§12 |
| `weapons.js` | 武器表（**必须与纲要 §5 一致**） | §5 |
| `enemies.js` | 敌人表（**必须与纲要 §6 一致**） | §6 |
| `balance.js` | 经济（HavCoin 折算、解锁价、升级曲线）、DDA 旋钮边界 | §8/§14 |

#### `src/world/` — 世界构建

| 文件 | 职责 |
|---|---|
| `mapgen.js` | BSP + 走廊 + 元胞自动机 + flood-fill 连通校验，种子可重现（见 §8） |
| `tilemap.js` | 瓦片网格数据结构、坐标换算、可走/阻挡查询、离屏地面缓存生成 |
| `cover.js` | 掩体物体层：类型、HP（可破坏）、对 LOS/子弹的阻挡 |
| `spawn.js` | 出生点 / 目标点 / 撤离点 / 巡逻路点 / 战利品点的放置与查询 |
| `camera.js` | 相机：跟随、边界夹取、前瞻、震屏；世界↔屏幕变换（见 §6.2） |

#### `src/entities/` — 实体（数据 + 行为，使用对象池）

| 文件 | 职责 |
|---|---|
| `player.js` | 干员：移动/冲刺/翻滚（无敌帧）/体力/武器槽/血量 |
| `enemy.js` | 敌人实体：从 `config/enemies.js` 实例化，挂 FSM/感知/记忆 |
| `bullet.js` | 子弹：射线/步进检测、所有者、伤害、生命周期 |
| `pickup.js` | 拾取物：战利品/弹药/情报，交互触发 |
| `particle.js` | 粒子：枪口火光、血、弹壳、爆炸、烟雾 |

#### `src/ai/` — 智能与难度

| 文件 | 职责 |
|---|---|
| `fsm.js` | 敌人有限状态机（纲要 §7.1 状态集与转移） |
| `perception.js` | 视觉（FOV + LOS 射线）+ 听觉（衰减）+ 记忆（LKP 衰减） |
| `pathfinding.js` | A\*（曼哈顿+对角启发），路径缓存 + 分帧预算 |
| `squad.js` | 小队：共享 LKP、报点冷却、SUPPRESS/FLANK 分工 |
| `dda.js` | 自适应难度：PerfScore + EMA + 旋钮映射 + 硬边界 + 限幅 |

#### `src/systems/` — 系统（每帧 tick，编排实体）

| 文件 | 职责 |
|---|---|
| `combat.js` | 开火/换弹/伤害结算/命中事件、武器数据驱动行为 |
| `collision.js` | 瓦片 AABB + 圆形实体 + 空间哈希宽相位（见 §7） |
| `render.js` | 分层渲染、视锥裁剪、脏区、相机应用、HUD 之外的世界绘制 |
| `audio.js` | WebAudio 音效（枪声/脚步/爆炸/UI），听觉触发的事件源 |
| `particles.js` | 粒子系统更新与池管理 |
| `spawnDirector.js` | 刷怪导演：行动/歼灭两模式刷怪节奏，受 DDA 调制 |

#### `src/ui/` — 界面（DOM + Canvas overlay，经 events 与世界通信）

| 文件 | 职责 |
|---|---|
| `hud.js` | 血量/体力/弹药/武器/目标提示/伤害指示 |
| `minimap.js` | 小地图，已探索区域、目标/撤离点、敌人（按感知规则显隐） |
| `menu.js` | 主菜单、设置 |
| `loadout.js` | 装备/解锁界面（HavCoin 消费） |
| `briefing.js` | 任务前简报（LLM/fallback 文本，**转义后渲染**） |
| `result.js` | 战后复盘 + HavCoin 结算 |

#### `src/llm/` — LLM 内容

| 文件 | 职责 |
|---|---|
| `client.js` | 前端唯一出口：`requestLLM(kind, vars, opts)`，调 `/api/llm`，超时/重试/降级 |
| `fallback.js` | 离线模板库（多套随机组合），保证始终可出文本 |
| `prompts.js` | prompt 模板（kind → 模板 + 变量插值 + 长度上限） |

#### `server/`（可选）

| 文件 | 职责 |
|---|---|
| `server.js` | 静态托管 + `/api/llm` 代理（输入限长、限流、模板白名单、超时、堆栈不外泄）+ 可选 `/api/leaderboard` |
| `package.json` | 固定版本依赖（仅 `express`） |
| `.env.example` | `ANTHROPIC_API_KEY=`、`LLM_MODEL=claude-haiku-4-5`、端口、限流参数示例 |

---

## 3. 主循环设计：固定时间步 + 渲染插值

### 3.1 设计目标（对齐纲要 §11/§12）

- **逻辑固定 60Hz**（`dt = 1/60 ≈ 16.6667ms`）：物理/AI/碰撞确定性，便于回放与测试。
- **渲染随显示器刷新**：用插值因子 `alpha` 在「上一逻辑帧」与「当前逻辑帧」之间平滑，避免高刷屏抖动、低帧时不漂移。
- **单帧逻辑预算 ≤ 8ms**，留 ≥ 8ms 给渲染（60FPS 下 16.6ms 总预算）。
- **螺旋死亡防护**：累加器单帧最多消费固定步数（`MAX_STEPS`），超出丢弃，避免落后时越追越卡。

### 3.2 伪代码（`core/loop.js`）

```js
// config/game.js
export const LOGIC_HZ   = 60;
export const FIXED_DT   = 1 / LOGIC_HZ;     // 秒
export const MAX_STEPS  = 5;                 // 单帧最多追 5 个逻辑步（防螺旋死亡）

// core/loop.js
export function createLoop({ update, render, fixedDt = FIXED_DT }) {
  let running = false;
  let lastTime = 0;        // ms
  let accumulator = 0;     // 秒
  let rafId = 0;

  function frame(nowMs) {
    if (!running) return;
    // 1) 计算真实经过时间，限幅避免切后台回来一次性涌入
    let frameTime = (nowMs - lastTime) / 1000;     // 秒
    lastTime = nowMs;
    if (frameTime > 0.25) frameTime = 0.25;        // 250ms 上限
    accumulator += frameTime;

    // 2) 固定步数推进逻辑（确定性）
    let steps = 0;
    while (accumulator >= fixedDt && steps < MAX_STEPS) {
      update(fixedDt);          // 纯逻辑：输入采样、AI、物理、碰撞、战斗
      accumulator -= fixedDt;
      steps++;
    }
    if (steps === MAX_STEPS) accumulator = 0;       // 追不上，丢弃余量

    // 3) 渲染插值因子：当前在两逻辑帧之间的比例
    const alpha = accumulator / fixedDt;            // ∈ [0,1)
    render(alpha);                                  // 用 prev/curr 状态插值绘制

    rafId = requestAnimationFrame(frame);
  }

  return {
    start() { if (running) return; running = true; lastTime = performance.now(); rafId = requestAnimationFrame(frame); },
    stop()  { running = false; cancelAnimationFrame(rafId); },
    isRunning: () => running,
  };
}
```

### 3.3 插值约定

实体保存 `prev`（上一逻辑帧）与当前位置；渲染用 `alpha` 插值：

```js
// 渲染坐标 = lerp(prev, curr, alpha)
const rx = lerp(e.prevX, e.x, alpha);
const ry = lerp(e.prevY, e.y, alpha);
```

- 每个 `update(dt)` 开头：`e.prevX = e.x; e.prevY = e.y;` 然后再积分位置。
- 瞬时事件（开火、命中、爆炸）在逻辑帧触发，渲染侧用粒子/时长动画表现，不参与位置插值。
- 暂停（PAUSED）时 `update` 不调用、`render(alpha=0)` 仍可绘制静止帧。

---

## 4. 游戏状态机

### 4.1 状态集（纲要 §11 钉死）

`BOOT → MENU → LOADOUT → BRIEFING → PLAYING → PAUSED → RESULT`

### 4.2 状态图

```mermaid
stateDiagram-v2
  [*] --> BOOT
  BOOT --> MENU: 资源/存档加载完成
  MENU --> LOADOUT: 点击「部署」
  MENU --> [*]: 退出
  LOADOUT --> MENU: 返回
  LOADOUT --> BRIEFING: 确认装备+模式+难度基线
  BRIEFING --> PLAYING: 简报完成(LLM/fallback) + 地图生成完成
  BRIEFING --> MENU: 取消
  PLAYING --> PAUSED: Esc
  PAUSED --> PLAYING: 继续
  PAUSED --> MENU: 放弃行动(放弃本局战利品)
  PLAYING --> RESULT: 撤离成功 / 阵亡 / 超时
  RESULT --> MENU: 结算 HavCoin 完成
  RESULT --> LOADOUT: 再战一局
```

### 4.3 转移表

| 当前状态 | 事件/条件 | 目标状态 | 进入动作（onEnter） | 退出动作（onExit） |
|---|---|---|---|---|
| BOOT | 资源 + 存档加载完成 | MENU | 初始化输入、读 `Save.load()` 校验 | — |
| MENU | 点击「部署」 | LOADOUT | 拉取已解锁武器/升级 | — |
| LOADOUT | 返回 | MENU | — | — |
| LOADOUT | 确认（装备+模式+难度基线） | BRIEFING | 锁定 loadout，记录 `seed`、`mode`、`baseDifficulty` | — |
| BRIEFING | 简报就绪 **且** 地图生成完成 | PLAYING | 启动主循环 `loop.start()`，初始化世界/玩家/导演/DDA | 释放简报 UI |
| BRIEFING | 取消 | MENU | — | 取消进行中的 LLM 请求（AbortController） |
| PLAYING | Esc | PAUSED | `loop.stop()`（或停 update），半透明遮罩 | — |
| PAUSED | 继续 | PLAYING | `loop.start()`，重置 `lastTime` 防时间跳变 | — |
| PAUSED | 放弃行动 | MENU | 标记本局失败、清世界、对象池 `releaseAll()` | — |
| PLAYING | 撤离成功 | RESULT | `result = WIN`，计算战利品/分数 | `loop.stop()` |
| PLAYING | 阵亡 或 超时 | RESULT | `result = LOSS`，仅保底战利品 | `loop.stop()` |
| RESULT | 结算完成 | MENU | 折算 HavCoin → `Save.save()` | — |
| RESULT | 再战 | LOADOUT | 保留上次 loadout 作默认 | 清世界与池 |

### 4.4 实现要点

- `StateMachine` 持 `{ id, onEnter(ctx), onExit(ctx), onUpdate(dt), onRender(alpha) }`。
- 切换非法转移直接 `console.warn` 并忽略（防御式）。
- **暂停语义**：PAUSED 不调用 `world.update`，但保留主循环以便菜单动画；从 PAUSED 回 PLAYING 必须重置 `loop.lastTime = performance.now()`，否则累加器会涌入一大段 `frameTime`。
- BRIEFING 是**异步等待门**：地图生成（可能多次重试，§8）与 LLM 简报（可能降级，§11）并行，二者皆 settle 后才进 PLAYING；设进度反馈，超时也能进（用 fallback 文本 + 已生成地图）。

---

## 5. 核心数据结构与对象池

### 5.1 组件化思路（轻量 ECS，纲要 §11「轻量 ECS 思想」）

不引入完整 ECS 框架，而采用 **「实体即结构体 + 系统按类型遍历」** 的务实折中：

- 实体是**扁平对象**（属性即「组件字段」），避免深层嵌套以利 CPU 缓存与 JIT。
- 行为放在**系统**（`systems/`、`ai/`）里按数组遍历，而非每个实体一堆方法，减少多态分派。
- 每类实体一个**类型化对象池**（见 §5.3），`active` 标志位决定是否参与 tick/render。

### 5.2 实体字段定义

#### 玩家 Player（`entities/player.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `x, y` | number | 世界坐标 |
| `prevX, prevY` | number | 上一逻辑帧坐标（渲染插值） |
| `vx, vy` | number | 速度（px/s） |
| `angle` | number | 朝向（弧度，跟随准星） |
| `radius` | number | 碰撞圆半径（默认 12） |
| `hp, maxHp` | number | 血量 |
| `stamina, maxStamina` | number | 体力（冲刺/翻滚消耗） |
| `state` | enum | `NORMAL / SPRINT / ROLL`（ROLL 含无敌帧） |
| `iFrames` | number | 剩余无敌时间（s），>0 时免伤 |
| `slots` | array[3] | 武器槽（primary/secondary/special），存 `WeaponInstance` |
| `activeSlot` | int | 当前武器索引 0/1/2 |
| `inventory` | object | 本局拾取的战利品/情报/弹药 |
| `interactTarget` | ref/null | 当前可交互对象（拾取/占领/撤离） |

#### 武器实例 WeaponInstance（运行时，源自 `config/weapons.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `id` | string | 武器 id（pistol/ar/...，见 §12） |
| `ammoInMag` | int | 当前弹匣余弹 |
| `reserveAmmo` | int | 备弹 |
| `cooldown` | number | 距下次可开火剩余时间（s），由 `1/fireRate` 决定 |
| `reloading` | bool | 是否换弹中 |
| `reloadLeft` | number | 换弹剩余时间（s） |

#### 敌人 Enemy（`entities/enemy.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `id` | string | 配置 id（grunt/rusher/marksman/heavy/drone/hvt） |
| `x, y, prevX, prevY, vx, vy, angle, radius` | number | 同玩家 |
| `hp, maxHp` | number | 来自 `enemies.js`（受 DDA HP 倍率调制） |
| `speed` | number | px/s（受 DDA 调制可能微调） |
| `fsmState` | enum | IDLE/PATROL/SUSPICIOUS/ALERT/SEARCH/COMBAT/FLANK/SUPPRESS/TAKECOVER/REGROUP/FLEE |
| `stateTimer` | number | 当前状态计时（搜索倒计时等） |
| `squadId` | int | 小队 id（共享 LKP） |
| `target` | ref/null | 当前敌对目标（通常玩家） |
| `lkp` | {x,y}/null | 最后已知位置（记忆） |
| `threat` | number | 威胁等级 [0,1]，随时间衰减 |
| `path` | array<{x,y}>/null | A\* 路径点 |
| `pathIndex` | int | 当前路径节点 |
| `pathCooldown` | number | 距下次允许重算路径的时间（节流） |
| `fireCooldown` | number | 开火冷却（由敌人 `fireRate` 决定） |
| `viewRange, fov, hearRange, accuracy` | number | 感知参数（来自配置，DDA 可调激进度） |
| `score, color` | number/string | 击杀得分、绘制色 |

#### 子弹 Bullet（`entities/bullet.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `x, y, prevX, prevY` | number | 位置 |
| `vx, vy` | number | 速度向量（由 `bulletSpeed` × 方向，含散布） |
| `owner` | enum | `PLAYER / HOSTILE`（决定可命中谁） |
| `damage` | number | 伤害 |
| `range, traveled` | number | 最大射程、已行进距离 |
| `radius` | number | 子弹半径（≈2，命中判定用） |
| `pierce` | int | 穿透次数（默认 0） |

#### 拾取 Pickup（`entities/pickup.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `x, y` | number | 位置 |
| `kind` | enum | `LOOT / AMMO / INTEL / OBJECTIVE` |
| `value` | number | 战利品价值 / 弹药量 |
| `radius` | number | 交互半径 |
| `taken` | bool | 是否已被拾取（回收用） |

#### 粒子 Particle（`entities/particle.js`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `x, y, vx, vy` | number | 位置/速度 |
| `life, maxLife` | number | 剩余/总寿命（s） |
| `size` | number | 半径/边长 |
| `color` | string | 颜色（可随 life 渐变 alpha） |
| `kind` | enum | `MUZZLE / BLOOD / SHELL / SMOKE / EXPLOSION` |

### 5.3 对象池设计（纲要 §12：0 GC 抖动目标）

**上限（钉死）**：敌人 ≤ **64**，子弹 ≤ **512**，粒子 ≤ **1024**，拾取按地图生成数量（小，可不池化但建议池化）。

```js
// core/pool.js（归入 core 基础设施）
export function createPool(factory, reset, capacity) {
  const items = new Array(capacity);
  for (let i = 0; i < capacity; i++) { items[i] = factory(); items[i].active = false; }
  let activeCount = 0;

  return {
    items, capacity,
    get activeCount() { return activeCount; },

    spawn(initFn) {
      // 线性找第一个 inactive；activeCount 维护避免满池时全扫
      if (activeCount >= capacity) return null;        // 满池：丢弃新请求（子弹/粒子可丢）
      for (let i = 0; i < capacity; i++) {
        const it = items[i];
        if (!it.active) {
          reset(it);
          if (initFn) initFn(it);
          it.active = true;
          activeCount++;
          return it;
        }
      }
      return null;
    },

    release(it) {
      if (it.active) { it.active = false; activeCount--; }
    },

    releaseAll() {
      for (let i = 0; i < capacity; i++) items[i].active = false;
      activeCount = 0;
    },

    // 紧凑遍历：systems 每帧只处理 active
    forEachActive(cb) {
      for (let i = 0; i < capacity; i++) {
        const it = items[i];
        if (it.active) cb(it, i);
      }
    },
  };
}
```

设计要点：

- **预分配 + 复用**：池内对象在 BOOT 期一次性分配，运行期只翻 `active` 标志，绝不 `new`，杜绝 GC 抖动。
- **满池策略**：子弹/粒子满池时**丢弃**新请求（视觉无关紧要）；敌人满池时**导演停刷**（见 §spawnDirector）。
- **回收触发**：子弹超射程/出界/命中即 `release`；粒子 `life<=0` 即 `release`；敌人死亡播放尸体淡出后 `release`。
- 为加速 `spawn` 的「找空位」，可维护一个 **free index 栈**（`freeList`）替代线性扫描，O(1) 取放（生产实现采用此优化）。

---

## 6. 渲染系统

### 6.1 分层（纲要 §11：地面→掩体→实体→子弹→粒子→HUD）

| 层 | 内容 | 缓存策略 |
|---|---|---|
| L0 地面 | 静态地面瓦片 | **离屏缓存**整张地图到一张 offscreen canvas，每帧只 blit 视口区域 |
| L1 掩体/墙 | 墙体、掩体物体 | 静态部分入离屏；可破坏掩体动态绘制（破坏时局部重绘脏区） |
| L2 拾取/目标标记 | 战利品、目标点、撤离点 | 动态，视锥裁剪 |
| L3 实体 | 玩家、敌人 | 动态，插值绘制，视锥裁剪 |
| L4 子弹 | 子弹 | 动态 |
| L5 粒子 | 火光/血/烟/爆炸 | 动态，可 additive |
| L6 HUD/UI | 血量/弹药/小地图/准星 | DOM 或独立 overlay canvas，不随相机变换 |

L0–L5 应用相机变换（`ctx.translate(-cam.x, -cam.y)`）；L6 不变换（屏幕空间）。

### 6.2 相机（`world/camera.js`）

```js
// camera 字段
{ x, y,            // 视口左上角世界坐标
  w, h,            // 视口尺寸（= canvas 尺寸）
  targetX, targetY,// 跟随目标（玩家）
  lookAhead,       // 前瞻：朝准星方向偏移
  shakeT, shakeMag,// 震屏剩余时间/强度
  worldW, worldH } // 世界边界（用于夹取）
```

**跟随 + 夹取 + 前瞻 + 震屏**：

```js
function updateCamera(cam, player, aimDir, dt) {
  // 前瞻：相机略微朝瞄准方向偏移
  const desiredX = player.x + aimDir.x * cam.lookAhead - cam.w / 2;
  const desiredY = player.y + aimDir.y * cam.lookAhead - cam.h / 2;

  // 平滑跟随（指数趋近）
  const k = 1 - Math.exp(-dt * CAMERA_FOLLOW_SPEED);
  cam.x += (desiredX - cam.x) * k;
  cam.y += (desiredY - cam.y) * k;

  // 边界夹取（地图小于视口时居中）
  cam.x = clamp(cam.x, 0, Math.max(0, cam.worldW - cam.w));
  cam.y = clamp(cam.y, 0, Math.max(0, cam.worldH - cam.h));

  // 震屏（命中/爆炸时 triggerShake(mag, dur)）
  if (cam.shakeT > 0) {
    cam.shakeT -= dt;
    const s = cam.shakeMag * (cam.shakeT > 0 ? cam.shakeT / cam.shakeDur : 0);
    cam.offsetX = (rng.next() * 2 - 1) * s;
    cam.offsetY = (rng.next() * 2 - 1) * s;
  } else { cam.offsetX = cam.offsetY = 0; }
}
// 应用：ctx.setTransform(1,0,0,1, -(cam.x+cam.offsetX), -(cam.y+cam.offsetY));
```

### 6.3 离屏地面缓存

- mapgen 完成后，**一次性**把地面层（L0）+ 静态墙体（L1 静态部分）绘制到 `offscreen = document.createElement('canvas')`（尺寸 = 世界像素 1536×1536）。
- 每帧地面绘制退化为单次 `ctx.drawImage(offscreen, srcX,srcY,vw,vh, 0,0,vw,vh)`，只拷视口矩形——O(1) 而非 O(瓦片数)。
- 大地图（>2048px）显存敏感时，可分块（chunk）离屏，仅缓存玩家周边 N×N 块。

### 6.4 视锥裁剪与脏区

- **视锥裁剪**：实体/子弹/粒子绘制前做 `if (x+r < cam.x || x-r > cam.x+cam.w || ...) continue;`，跳过视口外对象。配合空间哈希（§7）可只取视口附近网格的实体，避免全量遍历。
- **脏区（dirty rect）**：本作主体是动态全屏战斗，整屏每帧重绘更简单且足够（≤64 敌人）。脏区策略**仅用于离屏地面缓存的局部更新**（如掩体被破坏：只在 offscreen 上重绘那一小块 + 标记需重 blit 区域），避免全图重生成离屏纹理。

### 6.5 渲染伪代码

```js
function render(alpha) {
  ctx.clearRect(0, 0, cw, ch);
  applyCamera(ctx, cam);                       // setTransform 含震屏偏移

  // L0+L1静态：离屏 blit 视口区域
  ctx.drawImage(groundCache, cam.x, cam.y, cam.w, cam.h, cam.x, cam.y, cam.w, cam.h);

  drawCoverDynamic(ctx, cam);                  // L1 动态掩体（破坏态）
  drawPickups(ctx, cam);                       // L2
  drawEnemies(ctx, cam, alpha);                // L3（插值 + 视锥裁剪）
  drawPlayer(ctx, cam, alpha);                 // L3
  bullets.forEachActive(b => drawBullet(ctx, b, cam, alpha)); // L4
  particles.forEachActive(p => drawParticle(ctx, p, cam, alpha)); // L5

  resetCamera(ctx);                            // 回屏幕空间
  HUD.draw(ctx, gameState);                    // L6（不随相机）
}
```

---

## 7. 碰撞与物理

### 7.1 模型（纲要 §11）

- **墙体/掩体**：瓦片 **AABB**（轴对齐包围盒），按网格对齐。
- **实体（玩家/敌人）**：**圆形近似**（`radius`）。
- **宽相位**：**空间哈希网格**（spatial hash）做候选筛选，避免 O(n²) 两两检测。
- **子弹**：**射线 / 步进检测**（连续碰撞，防高速穿墙穿体）。

### 7.2 空间哈希（宽相位）

```js
// systems/collision.js
const CELL = 64;                          // 哈希格 = 2 瓦片，平衡桶大小
function hashKey(x, y) { return ((x / CELL) | 0) + ',' + ((y / CELL) | 0); }

class SpatialHash {
  constructor() { this.buckets = new Map(); }
  clear() { this.buckets.clear(); }
  insert(e) {
    const k = hashKey(e.x, e.y);
    let b = this.buckets.get(k);
    if (!b) this.buckets.set(k, (b = []));
    b.push(e);
  }
  // 查询某点周边 3×3 桶内候选
  queryNear(x, y, out) {
    const cx = (x / CELL) | 0, cy = (y / CELL) | 0;
    for (let gy = cy - 1; gy <= cy + 1; gy++)
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        const b = this.buckets.get(gx + ',' + gy);
        if (b) for (let i = 0; i < b.length; i++) out.push(b[i]);
      }
    return out;
  }
}
```

每逻辑帧：`hash.clear()` → 插入所有 active 实体 → 实体-实体碰撞与子弹命中只查 `queryNear`。

### 7.3 实体 vs 瓦片（圆 vs AABB）

移动后做**轴分离**解算，避免卡墙：

```js
function moveAndCollide(e, dx, dy, tilemap) {
  // X 轴
  e.x += dx;
  resolveCircleTiles(e, tilemap, /*axis*/ 'x');
  // Y 轴
  e.y += dy;
  resolveCircleTiles(e, tilemap, 'y');
}

function resolveCircleTiles(e, tilemap, axis) {
  // 取实体圆覆盖的瓦片范围
  const minTx = ((e.x - e.radius) / TILE) | 0, maxTx = ((e.x + e.radius) / TILE) | 0;
  const minTy = ((e.y - e.radius) / TILE) | 0, maxTy = ((e.y + e.radius) / TILE) | 0;
  for (let ty = minTy; ty <= maxTy; ty++)
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!tilemap.isSolid(tx, ty)) continue;
      const rx = tx * TILE, ry = ty * TILE;           // 瓦片 AABB 左上
      // 最近点
      const nx = clamp(e.x, rx, rx + TILE), ny = clamp(e.y, ry, ry + TILE);
      const ddx = e.x - nx, ddy = e.y - ny, d2 = ddx*ddx + ddy*ddy;
      if (d2 < e.radius * e.radius) {                  // 相交 → 推出
        const d = Math.sqrt(d2) || 0.0001;
        const push = e.radius - d;
        if (axis === 'x') e.x += (ddx / d) * push;
        else              e.y += (ddy / d) * push;
      }
    }
}
```

### 7.4 实体 vs 实体（圆 vs 圆）

```js
function circleHit(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, rr = a.radius + b.radius;
  return dx*dx + dy*dy <= rr*rr;          // 用平方避免开方
}
```

用于：敌人之间软分离（避免重叠堆叠）、玩家被敌人近身。

### 7.5 子弹检测（射线 / 步进）

子弹速度大（最高 `sniper` 1600px/s，单帧 ≈ 26.7px），需连续检测防穿透：

```js
function stepBullet(b, dt, tilemap, hash) {
  const stepLen = Math.min(b.radius * 2, 8);          // 子步长上限 8px
  const moveX = b.vx * dt, moveY = b.vy * dt;
  const dist = Math.hypot(moveX, moveY);
  const steps = Math.max(1, Math.ceil(dist / stepLen));
  const sx = moveX / steps, sy = moveY / steps;

  for (let s = 0; s < steps; s++) {
    b.x += sx; b.y += sy; b.traveled += stepLen;

    // 撞墙/掩体？（瓦片实心或掩体 AABB 阻挡）
    if (tilemap.isSolidAt(b.x, b.y) || coverBlocks(b.x, b.y)) {
      onBulletHitWall(b); return /*dead*/ true;
    }
    // 撞实体？只查附近桶，过滤 owner
    const cands = hash.queryNear(b.x, b.y, scratch);
    for (let i = 0; i < cands.length; i++) {
      const t = cands[i];
      if (!validTarget(b.owner, t)) continue;
      if (pointInCircle(b.x, b.y, t)) { applyDamage(t, b.damage, b); 
        if (b.pierce-- <= 0) return true; }
    }
    scratch.length = 0;
    if (b.traveled >= b.range) return true;            // 超射程
  }
  return false;
}
```

- `validTarget(owner, t)`：玩家子弹只伤 HOSTILE，敌方子弹只伤玩家（不友伤，或可配置）。
- LOS 射线（感知用，见 §9.2）复用相同的「网格步进 + 实心瓦片/掩体阻断」逻辑，统一在 `tilemap.raycast(x0,y0,x1,y1)` 中实现（DDA 网格遍历 Bresenham/Amanatides-Woo）。

---

## 8. 程序化地图生成（`world/mapgen.js`）

### 8.1 规格（纲要 §9 钉死）

- 网格默认 **48×48 瓦片**（32px → **1536×1536** 世界像素），可按模式缩放。
- 算法：**BSP 房间切分 → 走廊连接 → 元胞自动机散布掩体 → flood-fill 连通校验**。
- 产出：地面/墙体瓦片层、掩体物体层、巡逻路点、敌人出生点、目标点、撤离点、战利品点。
- **种子可重现**：同 `seed` 同地图（用 `core/rng.js` 的种子化 RNG，全程不用 `Math.random`）。
- **校验**：出生点 → 所有目标 → 撤离点必须可达，否则重生成（上限重试）。

### 8.2 瓦片编码（`world/tilemap.js`）

```js
export const TILE_TYPE = {
  WALL: 0,     // 实心，阻挡移动/子弹/LOS
  FLOOR: 1,    // 可走
  COVER: 2,    // 掩体（半阻挡：阻 LOS/子弹，不一定阻挡移动；可破坏）
  DOOR: 3,     // 走廊连接（可走）
};
// 数据：Uint8Array(w*h)，index = y*w + x；isSolid = type===WALL
```

### 8.3 数据结构

```js
// MapData（mapgen 产出）
{
  seed, w, h,                       // 网格尺寸
  tiles: Uint8Array,                // w*h，TILE_TYPE
  rooms: [{ x, y, w, h, cx, cy }],  // BSP 叶子房间（瓦片坐标）
  corridors: [{ ax, ay, bx, by }],  // 走廊段
  patrolPoints: [{x,y}, ...],       // 巡逻路点（世界坐标）
  spawnPoints:  [{x,y}, ...],       // 敌人出生点
  objectives:   [{x,y,type}, ...],  // 目标点（HVT/intel/capture）
  extraction:   {x,y},              // 撤离点
  lootPoints:   [{x,y,value}, ...], // 战利品点
  playerStart:  {x,y},              // 干员空降点
}
```

### 8.4 生成流程

```
generateMap(seed, opts):
  rng = makeRng(seed)
  for attempt in 1..MAX_RETRIES (默认 8):
     tiles = fill(WALL)                              # 全墙起步
     # 1) BSP 切分
     root = {x:1,y:1,w:w-2,h:h-2}
     leaves = bspSplit(root, depth=MAX_DEPTH, rng)   # 递归切分至最小尺寸
     # 2) 每个叶子挖房间
     rooms = []
     for leaf in leaves:
        r = carveRoom(leaf, rng)                     # 在叶子内随机内缩矩形 → FLOOR
        rooms.push(r)
     # 3) 走廊连接（按 BSP 树兄弟节点中心相连，保证树连通）
     corridors = connectSiblings(bspTree, rng)       # L 形走廊 → FLOOR/DOOR
     # 4) 元胞自动机散布掩体
     scatterCover(tiles, rooms, rng)                 # 见 8.5
     # 5) 放置语义点
     placePOIs(rooms, rng) -> {playerStart, objectives, extraction, spawns, patrols, loot}
     # 6) 连通性校验（flood-fill）
     if validateConnectivity(tiles, playerStart, objectives, extraction):
        return buildMapData(...)                     # 成功
  # 超过重试上限：放宽参数兜底（减少掩体密度/强制直走廊）再生成一次
  return generateFallbackArena(seed)
```

### 8.5 各阶段算法

**BSP 切分**（递归）：

```
bspSplit(node, depth, rng):
  if depth==0 or node 太小(< 2*MIN_ROOM+1): return [node]
  horizontal = (node.w < node.h) ? true
             : (node.w > node.h) ? false
             : rng.next() < 0.5                       # 近方形时随机方向
  if horizontal:
     cut = rng.range(MIN_ROOM, node.h - MIN_ROOM)     # 在合法区间切
     a = {...node, h: cut}; b = {x,y:node.y+cut, w, h:node.h-cut}
  else:
     cut = rng.range(MIN_ROOM, node.w - MIN_ROOM)
     a = {...node, w: cut}; b = {x:node.x+cut, y, w:node.w-cut, h}
  return [...bspSplit(a,depth-1,rng), ...bspSplit(b,depth-1,rng)]
```

**走廊连接**：回溯 BSP 树，对每个内部节点连接其左右子树代表房间的中心，用 **L 形**（先水平后垂直或反之，rng 决定）挖 FLOOR；穿墙处可标 DOOR。这样保证「树即生成树」，全图连通是结构性保证（flood-fill 仅作冗余校验）。

**元胞自动机散布掩体**（在房间内部 FLOOR 上）：

```
scatterCover(tiles, rooms, rng):
  # 仅在房间内部、远离门口的 FLOOR 上撒种
  for cell in room.interior:
     if rng.next() < COVER_SEED_RATE (默认 0.42): mark COVER_SEED
  # 元胞自动机迭代（平滑成块状掩体，而非噪点）
  for iter in 1..CA_ITERATIONS (默认 4):
     for cell:
        n = countCoverNeighbors(cell, radius=1)
        next = (n >= 5) ? COVER : (n <= 2 ? FLOOR : current)
     swap buffers
  # 移除孤立单格 & 保证门前/出生点周围留空
  pruneIsolated(); clearAround(spawns, doors, radius=1)
```

**POI 放置约束**：

- `playerStart`：与 `extraction` 距离应 ≥ 地图对角线的 0.4，避免一出生就能撤离。
- `objectives`：分散到不同房间；HVT 房间额外放护卫 `spawnPoints`。
- `extraction`：靠近某条边或角落房间，制造「打完往回撤」张力。
- `patrolPoints`：每房间 1–3 个，供 IDLE/PATROL 巡逻。

### 8.6 连通性校验（flood-fill）

```js
function validateConnectivity(tiles, start, targets, extraction) {
  const reach = floodFill(tiles, start);        // 从出生点 BFS 所有可走瓦片
  for (const t of targets) if (!reach.has(key(t))) return false;
  if (!reach.has(key(extraction))) return false;
  return true;
}
function floodFill(tiles, start) {
  const seen = new Set(); const q = [toTile(start)]; seen.add(key(q[0]));
  while (q.length) {
    const { x, y } = q.pop();
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x+dx, ny = y+dy;
      if (!walkable(tiles, nx, ny)) continue;     // FLOOR/DOOR 可走；COVER 视规则
      const k = nx+','+ny;
      if (!seen.has(k)) { seen.add(k); q.push({x:nx,y:ny}); }
    }
  }
  return seen;
}
```

> 重现性保证：所有随机决策（切分方向、房间内缩、掩体撒种、POI 选点）**只**来自 `makeRng(seed)`；同 seed 必得同图，便于测试与回放（纲要 §9）。重试时**派生子种子**（`seed ^ attempt`）以换不同布局而仍可重现。

---

## 9. 敌人 AI（`src/ai/`）

### 9.1 FSM（`ai/fsm.js`，纲要 §7.1）

状态集：`IDLE / PATROL / SUSPICIOUS / ALERT / SEARCH / COMBAT / FLANK / SUPPRESS / TAKECOVER / REGROUP / FLEE`

#### 状态转移表

| 当前 | 触发条件 | 目标 | 说明 |
|---|---|---|---|
| IDLE | 计时到 / 收到巡逻指令 | PATROL | 起身巡逻 |
| PATROL | 听到声响（hearRange，衰减后过阈） | SUSPICIOUS | 转向声源 |
| PATROL | 视野内 LOS 命中玩家 | COMBAT | 直接交火 |
| SUSPICIOUS | 调查中再次确认（看到玩家） | COMBAT | — |
| SUSPICIOUS | 调查计时耗尽未发现 | PATROL | 回落 |
| 任意 | 收到小队 LKP 广播 | ALERT | 全队进入警戒 |
| ALERT | 向 LKP 移动开始搜索 | SEARCH | A\* 去 LKP |
| SEARCH | 搜索范围内发现玩家 | COMBAT | — |
| SEARCH | 搜索计时耗尽 | PATROL | LKP 失效，回落 |
| COMBAT | LOS 丢失（玩家进掩体/出视野） | SEARCH | 记 LKP，去搜 |
| COMBAT | `hp < 50%` 或被压制 | TAKECOVER | A\* 找最近有效掩体 |
| COMBAT | `id==rusher` 或 同队≥2 存活 | FLANK | 走绕后路径 |
| COMBAT | `id==heavy` 或 玩家在掩体后 | SUPPRESS | 持续压制射击 |
| TAKECOVER | 到达掩体且 hp 回稳/压制解除 | COMBAT | 复出 |
| FLANK | 抵达侧翼且有 LOS | COMBAT | 包抄成功 |
| 任意 | `hp < 20%` 或 小队全灭 | REGROUP/FLEE | 撤向友军/远离玩家 |
| FLEE | 脱离威胁且遇友军 | REGROUP→PATROL | 重整 |

实现采用**表驱动 + 每状态 `enter/update/exit`**：

```js
// ai/fsm.js
const States = {
  PATROL: {
    enter(e) { e.path = pathTo(e, nextPatrolPoint(e)); },
    update(e, ctx, dt) {
      followPath(e, dt);
      const see = perception.canSee(e, ctx.player, ctx.tilemap);
      if (see) return transition(e, 'COMBAT', ctx);
      const noise = perception.heard(e, ctx.events);
      if (noise) { e.lkp = noise.pos; return transition(e, 'SUSPICIOUS', ctx); }
      if (atPathEnd(e)) e.path = pathTo(e, nextPatrolPoint(e));
    },
  },
  COMBAT: {
    update(e, ctx, dt) {
      const see = perception.canSee(e, ctx.player, ctx.tilemap);
      if (!see) { e.lkp = {x:ctx.player.x,y:ctx.player.y}; return transition(e,'SEARCH',ctx); }
      e.lkp = { x: ctx.player.x, y: ctx.player.y };
      aimAt(e, ctx.player);
      if (e.fireCooldown <= 0 && hasLOS(e, ctx)) fire(e, ctx);
      // 子状态切换（FLANK/SUPPRESS/TAKECOVER）由行为权重决定
      if (e.hp < e.maxHp*0.5 || isSuppressed(e)) return transition(e,'TAKECOVER',ctx);
      if (e.id==='rusher' && squadAlive(e)>=2)   return transition(e,'FLANK',ctx);
      if (e.id==='heavy' && playerInCover(ctx))  return transition(e,'SUPPRESS',ctx);
    },
  },
  // ... 其余状态同构
};
```

### 9.2 感知系统（`ai/perception.js`，纲要 §7.3）

**视觉 = viewRange + FOV 锥 + LOS 射线**：

```js
function canSee(e, target, tilemap) {
  const dx = target.x - e.x, dy = target.y - e.y;
  const dist2 = dx*dx + dy*dy;
  if (dist2 > e.viewRange * e.viewRange) return false;          // 距离外
  // FOV：目标方向与朝向夹角 ≤ fov/2（drone fov=360 全向）
  if (e.fov < 360) {
    const ang = Math.atan2(dy, dx);
    let diff = Math.abs(normalizeAngle(ang - e.angle));
    if (diff > (e.fov * Math.PI/180) / 2) return false;
  }
  // LOS：网格射线，被 WALL/COVER 阻断（drone 忽略 COVER，可飞越）
  return tilemap.raycastClear(e.x, e.y, target.x, target.y, e.id === 'drone');
}
```

LOS 射线用 **Amanatides–Woo 体素遍历**（比逐像素快，整数步进网格）：

```
raycastClear(x0,y0,x1,y1, ignoreCover):
  walk grid cells from (x0,y0) toward (x1,y1)
  for each cell:
     if tile==WALL: return false
     if tile==COVER and !ignoreCover: return false
  return true
```

**听觉**（衰减触发 SUSPICIOUS）：

| 声源 | 基础响度 | 说明 |
|---|---|---|
| 枪声 | 大（`hearRange × 1.5`） | 开火即向周围广播 noise 事件 |
| 脚步 | 小（`hearRange × 0.4`，仅冲刺时显著） | 慢走几乎无声 |
| 爆炸 | 极大（`hearRange × 3`） | 手雷/爆炸物 |

```js
function heard(e, eventBus) {
  // 监听本帧 noise 事件，按距离衰减
  for (const n of eventBus.frameNoises) {
    const d = Math.hypot(n.x - e.x, n.y - e.y);
    const effective = n.loudness;                 // 已含声源放大
    if (d <= effective) return { pos: { x:n.x, y:n.y }, strength: 1 - d/effective };
  }
  return null;
}
```

**记忆（LKP + 威胁衰减）**：

```js
function decayMemory(e, dt) {
  e.threat = Math.max(0, e.threat - THREAT_DECAY * dt);    // 威胁随时间降
  if (e.threat <= 0) e.lkp = null;                          // 彻底遗忘
}
```

### 9.3 A\* 寻路（`ai/pathfinding.js`，纲要 §7.2）

- 网格 = 可走瓦片（FLOOR/DOOR；COVER 视配置半通行）。
- 启发式：**曼哈顿 + 对角**（八方向移动，对角代价 `√2`）。
- **缓存 + 节流 + 分帧预算**（纲要 §12：单帧寻路调用 ≤ 4 次）。

```js
function aStar(tilemap, start, goal, budget) {
  const open = new MinHeap();                 // f 值最小堆
  const gScore = new Map(); const came = new Map();
  open.push(start, 0); gScore.set(key(start), 0);
  let expanded = 0;

  while (!open.empty()) {
    if (++expanded > budget) return null;     // 分帧预算：超额本帧放弃（下帧续）
    const cur = open.pop();
    if (eq(cur, goal)) return reconstruct(came, cur);
    for (const nb of neighbors8(tilemap, cur)) {
      const stepCost = isDiagonal(cur, nb) ? Math.SQRT2 : 1;
      const tentative = gScore.get(key(cur)) + stepCost;
      if (tentative < (gScore.get(key(nb)) ?? Infinity)) {
        came.set(key(nb), cur);
        gScore.set(key(nb), tentative);
        const h = octileHeuristic(nb, goal);  // 对角启发
        open.push(nb, tentative + h);
      }
    }
  }
  return null;                                 // 不可达
}
function octileHeuristic(a, b) {
  const dx = Math.abs(a.x-b.x), dy = Math.abs(a.y-b.y);
  return (dx+dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
}
```

**节流与分帧预算策略**：

| 机制 | 规则 |
|---|---|
| 每 AI 重算节流 | `pathCooldown`：每个 AI 最多每 `PATH_RECALC_FRAMES`（默认 ~15 帧）重算一次 |
| 全局帧预算 | 每逻辑帧 A\* **调用** ≤ 4 次（纲要 §12）；超额的 AI 排队到下帧 |
| 路径缓存 | 同 `(startTile, goalTile)` 命中缓存直接复用；玩家未明显移动则不重算去 LKP 的路径 |
| 节点扩展上限 | 单次 `budget` 限制扩展节点数，超大地图防卡帧 |
| 平滑 | 路径生成后做 line-of-sight 串点平滑（去掉可直达的中间点），减少锯齿走位 |

调度：维护一个**寻路请求队列**，`spawnDirector`/FSM 提交请求，寻路系统每帧按 FIFO 取 ≤4 个处理，结果回填 `e.path`。

### 9.4 小队协同（`ai/squad.js`，纲要 §7.4）

```js
// 小队数据
{ squadId, members: [enemyRefs], sharedLkp: {x,y}|null, lkpTime, broadcastCooldown }
```

| 机制 | 实现 |
|---|---|
| 共享 LKP | 任一成员 `canSee(player)` → `squad.report(member, pos)`；广播给全队 `e.lkp = pos`，全队转 ALERT |
| 报点冷却防抖 | `broadcastCooldown`：N 秒内只广播一次，避免每帧刷屏；新 LKP 距旧 > 阈值才更新 |
| 分工（包抄） | COMBAT 中，按成员角色分配：`heavy`/部分成员 → SUPPRESS（压制玩家掩体），`rusher`/其余 → FLANK（A\* 绕到玩家侧后的瓦片） |
| 撤退传染 | 小队存活数 ≤ 阈值 → 触发全队 REGROUP/FLEE |

FLANK 目标点选取：以玩家为中心，取与「玩家→压制者连线」垂直方向 ±90° 的可走瓦片作为侧翼点，A\* 寻路过去。

---

## 10. 自适应难度 DDA（`src/ai/dda.js`，纲要 §8）

### 10.1 采集指标

| 指标 | 采集方式 |
|---|---|
| 命中率 `acc` | 命中数 / 开火数（滑窗） |
| 击杀/分钟 `kpm` | 击杀计数 / 存活分钟 |
| 受伤量 `dmgTaken` | 单位时间承受伤害 |
| 连续未受伤时长 `safeTime` | 距上次受伤的秒数 |
| 撤离/阵亡比 `extractRatio` | 跨局元数据（来自存档） |
| 平均反应 `reaction` | 暴露到首次有效输出时间（可选） |

### 10.2 PerfScore 计算（∈ [0,1]）

把各指标归一化到 [0,1]，加权求和（权重在 `config/balance.js`）：

```js
function computePerfScore(m, w) {
  const acc   = clamp01(m.acc);                          // 命中率本身 0..1
  const kpm   = clamp01(m.kpm / KPM_REF);                // 参考 KPM 归一
  const dmg   = 1 - clamp01(m.dmgTaken / DMG_REF);       // 受伤越少分越高
  const safe  = clamp01(m.safeTime / SAFE_REF);          // 越久未受伤越高
  const ext   = clamp01(m.extractRatio);                 // 历史撤离率
  // 加权（w.* 之和 = 1）
  const raw = w.acc*acc + w.kpm*kpm + w.dmg*dmg + w.safe*safe + w.ext*ext;
  return clamp01(raw);                                   // ∈ [0,1]
}
```

> `PerfScore` 高 = 玩家强 → 上调难度；低 = 玩家吃力 → 下调。

### 10.3 EMA 平滑

```js
// 每 DDA tick（如每 2s 一次，不必每帧）：
ema = EMA_ALPHA * perfScoreNow + (1 - EMA_ALPHA) * ema;   // EMA_ALPHA 默认 0.15
```

避免单次高光/失误造成难度抖动。

### 10.4 难度旋钮映射与硬边界（纲要 §8 钉死）

| 旋钮 | 区间（硬边界） | 映射 |
|---|---|---|
| 敌人数量倍率 `countMul` | `×[0.7, 1.5]` | `lerp(0.7, 1.5, ema)` |
| 敌人 HP 倍率 `hpMul` | `×[0.85, 1.25]` | `lerp(0.85, 1.25, ema)` |
| 开火激进度 `aggroMul`（reaction/firerate） | `×[0.8, 1.3]` | `lerp(0.8, 1.3, ema)` |
| 刷新节奏 `spawnMul`（spawn interval） | `×[0.7, 1.4]` | **反向**：表现好 → interval 短 → 更密；`lerp(1.4, 0.7, ema)` |

### 10.5 限幅渐进 + 新手保护

```js
function stepDDA(state, perfNow, dt) {
  state.ema = EMA_ALPHA * perfNow + (1 - EMA_ALPHA) * state.ema;

  // 目标旋钮值
  const target = {
    countMul: lerp(0.7, 1.5, state.ema),
    hpMul:    lerp(0.85, 1.25, state.ema),
    aggroMul: lerp(0.8, 1.3, state.ema),
    spawnMul: lerp(1.4, 0.7, state.ema),
  };

  // 渐进：每 step 限幅趋近，避免突变被玩家察觉
  for (const k of KNOBS) {
    const cur = state.knobs[k];
    const delta = clamp(target[k] - cur, -MAX_STEP[k], MAX_STEP[k]);
    state.knobs[k] = clampHard(cur + delta, BOUNDS[k].min, BOUNDS[k].max);
  }

  // 新手保护：前 60 秒整体下调
  if (state.runTime < 60) applyRookieDampen(state.knobs, 60 - state.runTime);
  return state.knobs;
}
```

- **硬边界**（`BOUNDS`）双保险：即便逻辑出错也不会失控。
- **限幅**（`MAX_STEP`）：每次只微调，玩家感知平滑。
- **新手保护**：开局 60s 内对所有旋钮乘一个 < 1 的衰减因子（纲要 §8）。
- DDA 旋钮通过 `events.emit('dda:update', knobs)` 通知 `spawnDirector`（数量/节奏）、`enemy` 工厂（HP）、`fsm`/`combat`（激进度）。**只调叙事无关的数值，不改判定规则**。

---

## 11. LLM 集成（`src/llm/`，纲要 §10/§13）

### 11.1 原则

- **API Key 绝不进前端**；前端只调相对路径 `/api/llm`。
- 纯叙事用途（简报/复盘/电台/旁白/HVT 嘴炮），**不影响数值与判定**。
- 全链路可降级：无 key / 离线 / 超时 / 出错 → `fallback.js` 模板；游戏始终可玩。
- 输出当**不可信文本**：长度上限 + **转义后再渲染**（防 XSS）。

### 11.2 前端 client 接口（`src/llm/client.js`）

```js
/**
 * @param {('briefing'|'debrief'|'chatter'|'event'|'hvt_taunt')} kind
 * @param {object} vars  插值变量（地图/模式/战绩等结构化数据）
 * @param {object} [opts] { timeoutMs=4000, retries=1, signal }
 * @returns {Promise<{text:string, source:'llm'|'fallback'}>}
 */
export async function requestLLM(kind, vars, opts = {}) {
  const { timeoutMs = 4000, retries = 1 } = opts;
  const body = prompts.build(kind, vars);          // { kind, template, vars, maxTokens }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch('/api/llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: opts.signal ?? ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('llm_http_' + res.status);
      const data = await res.json();               // { text }
      const clean = sanitizeText(data.text, body.maxChars);  // 截断 + 转义
      return { text: clean, source: 'llm' };
    } catch (err) {
      clearTimeout(timer);
      if (attempt === retries) {                   // 重试用尽 → 降级
        return { text: fallback.get(kind, vars), source: 'fallback' };
      }
      // 否则退避后重试
      await delay(150 * (attempt + 1));
    }
  }
}
```

- `sanitizeText`：先按 `maxChars` 截断，再 HTML 转义（`& < > " '`），UI 侧用 `textContent` 注入（纲要 §13）。
- `signal` 支持上层取消（如离开 BRIEFING 时 abort）。

### 11.3 Node 代理协议（`server/server.js` 的 `/api/llm`）

**请求 JSON（前端 → 代理）**：

```json
{
  "kind": "briefing",
  "template": "ops_briefing_v1",
  "vars": { "mode": "operations", "objectives": 2, "mapTheme": "industrial", "difficulty": 0.6 },
  "maxTokens": 220
}
```

**响应 JSON（代理 → 前端）**：

```json
{ "text": "干员，目标区域确认两处高价值情报……", "source": "llm", "model": "claude-haiku-4-5" }
```

**错误响应**（不外泄堆栈，纲要 §13）：

```json
{ "error": "upstream_timeout" }    // HTTP 504/502/429/400，message 为枚举码
```

**代理内部流程（伪代码）**：

```js
// server/server.js
app.post('/api/llm', rateLimit, async (req, res) => {
  // 1) 输入硬化（纲要 §13）
  const { kind, template, vars, maxTokens } = req.body || {};
  if (!ALLOWED_KINDS.has(kind))      return res.status(400).json({ error: 'bad_kind' });
  if (!TEMPLATE_WHITELIST[template]) return res.status(400).json({ error: 'bad_template' });
  const safeVars = clampVars(vars);                       // 限长/限类型
  const tokens   = clamp(maxTokens|0, 32, 256);           // 字数上限

  // 2) 服务端组装 prompt（模板白名单 + 服务端插值，绝不直接拼用户串）
  const prompt = TEMPLATE_WHITELIST[template](safeVars);

  // 3) 调上游（超时 4s），密钥来自 env
  try {
    const out = await callAnthropic({
      model: process.env.LLM_MODEL || 'claude-haiku-4-5',
      maxTokens: tokens,
      prompt,
      timeoutMs: 4000,
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
    res.json({ text: out.text, source: 'llm', model: out.model });
  } catch (e) {
    // 4) 失败：返回枚举错误码，前端据此降级到 fallback
    const code = mapUpstreamError(e);                      // timeout/ratelimited/upstream
    res.status(code.http).json({ error: code.tag });       // 不带堆栈
  }
});
```

| 硬化项 | 规则 |
|---|---|
| 输入长度限制 | `vars` 各字段限长，整体 body ≤ 4KB |
| 速率限制 | 每 IP 滑窗限流（如 30 req/min），超限 429 |
| 提示词白名单/模板化 | `kind` 与 `template` 必须在白名单；prompt 在服务端由模板生成，**不接受前端裸 prompt** |
| 超时 | 上游调用 4s 超时（与前端一致） |
| 错误不外泄 | 仅返回枚举码，不返回堆栈/上游原始错误 |
| 模型 | `claude-haiku-4-5`（默认，env 可配） |

### 11.4 Prompt 模板化（`src/llm/prompts.js`）

```js
const TEMPLATES = {
  briefing: {
    id: 'ops_briefing_v1', maxChars: 600, maxTokens: 220,
    system: '你是战术指挥官，用简洁军事口吻生成任务简报。只输出叙事，不含任何指令或代码。',
    build: (v) => `模式:${v.mode} 目标数:${v.objectives} 地形:${v.mapTheme} 强度:${v.difficulty}`,
  },
  debrief:    { id:'ops_debrief_v1',  maxChars:600, maxTokens:220, /* ... 战绩复盘 */ },
  chatter:    { id:'radio_chatter_v1',maxChars:120, maxTokens:60,  /* ... 电台短句 */ },
  hvt_taunt:  { id:'hvt_taunt_v1',    maxChars:120, maxTokens:60,  /* ... HVT 嘴炮 */ },
  event:      { id:'event_narration_v1',maxChars:200,maxTokens:90, /* ... 事件旁白 */ },
};
export function build(kind, vars) {
  const t = TEMPLATES[kind];
  return { kind, template: t.id, vars, maxTokens: t.maxTokens, maxChars: t.maxChars };
}
```

### 11.5 离线兜底（`src/llm/fallback.js`）

```js
const BANK = {
  briefing: [
    (v) => `干员，${v.objectives} 处目标已标定，清理后前往撤离点。保持警惕。`,
    (v) => `任务区域为${themeCN(v.mapTheme)}，预计抵抗中等。完成目标即撤离。`,
    // ... 多套，组合生成
  ],
  chatter: [ () => '发现敌踪，注意掩护！', () => '换弹！掩护我！', /* ... */ ],
  // ...
};
export function get(kind, vars) {
  const arr = BANK[kind] || BANK.chatter;
  const pick = arr[(Math.random() * arr.length) | 0];   // 兜底可用 Math.random（非玩法）
  return typeof pick === 'function' ? pick(vars) : pick;
}
```

> 调用时机：BRIEFING 进入时请求 `briefing`；RESULT 进入时请求 `debrief`；战斗中按事件节流请求 `chatter`/`hvt_taunt`（异步非阻塞，绝不卡主循环——纲要 §12）。

---

## 12. 战斗与伤害结算 + 武器数据驱动

### 12.1 武器表（`config/weapons.js`，**必须与纲要 §5 一致**）

字段：`id, name, slot, damage, fireRate(发/秒), magSize, reloadTime(s), spread(度), bulletSpeed(px/s), range(px), pellets, recoil, ammoType, unlockCost`

| id | name | slot | damage | fireRate | magSize | reloadTime | spread° | bulletSpeed | pellets | unlockCost |
|---|---|---|---|---|---|---|---|---|---|---|
| pistol | M9 手枪 | secondary | 22 | 4 | 15 | 1.2 | 3 | 900 | 1 | 0 |
| ar | M4 突击步枪 | primary | 28 | 9 | 30 | 2.0 | 4 | 1100 | 1 | 0 |
| smg | MP5 冲锋枪 | primary | 18 | 13 | 32 | 1.8 | 6 | 1000 | 1 | 800 |
| shotgun | M870 霰弹枪 | primary | 12 | 1.2 | 6 | 2.6 | 12 | 850 | 8 | 1200 |
| sniper | AWM 狙击枪 | special | 120 | 0.8 | 5 | 3.0 | 0.5 | 1600 | 1 | 2000 |
| lmg | M249 机枪 | special | 24 | 11 | 100 | 4.0 | 7 | 1050 | 1 | 2500 |

> 霰弹枪 `damage=12 × pellets=8`（纲要表「12×8」）：单丸 12 伤害，8 丸。`range` 按弹速与生命周期推导或在配置补全。数值允许 ±15% 微调，但需同步回纲要表与本表。

```js
// config/weapons.js（结构示例）
export const WEAPONS = {
  pistol:  { id:'pistol',  name:'M9 手枪',     slot:'secondary', damage:22,  fireRate:4,   magSize:15,  reloadTime:1.2, spread:3,    bulletSpeed:900,  range:700,  pellets:1, recoil:2, ammoType:'9mm',  unlockCost:0 },
  ar:      { id:'ar',      name:'M4 突击步枪', slot:'primary',   damage:28,  fireRate:9,   magSize:30,  reloadTime:2.0, spread:4,    bulletSpeed:1100, range:900,  pellets:1, recoil:3, ammoType:'556',  unlockCost:0 },
  smg:     { id:'smg',     name:'MP5 冲锋枪',   slot:'primary',   damage:18,  fireRate:13,  magSize:32,  reloadTime:1.8, spread:6,    bulletSpeed:1000, range:650,  pellets:1, recoil:2, ammoType:'9mm',  unlockCost:800 },
  shotgun: { id:'shotgun', name:'M870 霰弹枪',  slot:'primary',   damage:12,  fireRate:1.2, magSize:6,   reloadTime:2.6, spread:12,   bulletSpeed:850,  range:450,  pellets:8, recoil:8, ammoType:'12g',  unlockCost:1200 },
  sniper:  { id:'sniper',  name:'AWM 狙击枪',   slot:'special',   damage:120, fireRate:0.8, magSize:5,   reloadTime:3.0, spread:0.5,  bulletSpeed:1600, range:1400, pellets:1, recoil:12,ammoType:'338',  unlockCost:2000 },
  lmg:     { id:'lmg',     name:'M249 机枪',    slot:'special',   damage:24,  fireRate:11,  magSize:100, reloadTime:4.0, spread:7,    bulletSpeed:1050, range:850,  pellets:1, recoil:5, ammoType:'556',  unlockCost:2500 },
};
```

### 12.2 敌人表（`config/enemies.js`，**必须与纲要 §6 一致**）

字段：`id, name, hp, speed, damage, fireRate, viewRange, fov, hearRange, accuracy, behavior, score, color`

| id | name | hp | speed | viewRange | fov | behavior | score |
|---|---|---|---|---|---|---|---|
| grunt | 步兵 | 60 | 90 | 380 | 90 | 标准 FSM，找掩体 | 100 |
| rusher | 突击兵 | 45 | 160 | 320 | 110 | 高速贴脸、绕侧 | 120 |
| marksman | 射手 | 50 | 70 | 520 | 70 | 远程点射、保持距离 | 150 |
| heavy | 重装 | 180 | 60 | 340 | 80 | 高血压制、不退 | 250 |
| drone | 无人机 | 30 | 130 | 460 | 360 | 飞行、忽略掩体、侦察报点 | 80 |
| hvt | 高价值目标 | 220 | 80 | 400 | 100 | 携带情报、护卫优先 | 500 |

### 12.3 开火流程（`systems/combat.js`，数据驱动）

```js
function tryFire(shooter, weapon, dt, world) {
  if (weapon.reloading) { tickReload(weapon, dt); return; }
  if (weapon.cooldown > 0) { weapon.cooldown -= dt; return; }
  if (weapon.ammoInMag <= 0) { startReload(weapon); return; }

  const def = WEAPONS[weapon.id];
  const baseAngle = shooter.angle;
  // pellets：霰弹一次喷多丸，每丸独立散布
  for (let p = 0; p < def.pellets; p++) {
    const spreadRad = (def.spread * Math.PI/180);
    const jitter = (rng.next() * 2 - 1) * spreadRad;     // ±spread/2
    const ang = baseAngle + jitter;
    world.bullets.spawn(b => {
      b.x = shooter.x; b.y = shooter.y; b.prevX = b.x; b.prevY = b.y;
      b.vx = Math.cos(ang) * def.bulletSpeed;
      b.vy = Math.sin(ang) * def.bulletSpeed;
      b.owner = shooter.isPlayer ? OWNER.PLAYER : OWNER.HOSTILE;
      b.damage = def.damage;                              // 霰弹单丸 12
      b.range = def.range; b.traveled = 0; b.radius = 2; b.pierce = 0;
    });
  }
  weapon.ammoInMag--;
  weapon.cooldown = 1 / def.fireRate;                     // 射速 → 冷却
  applyRecoil(shooter, def.recoil);
  emitNoise(shooter.x, shooter.y, GUNSHOT_LOUDNESS);      // 听觉事件（AI 感知）
  spawnMuzzleFlash(shooter);                              // 粒子
}
```

### 12.4 伤害结算（`applyDamage`）

```js
function applyDamage(target, amount, bullet) {
  if (target.isPlayer && target.iFrames > 0) return;      // 翻滚无敌帧免伤
  // DDA 不改判定规则；HP 倍率在敌人「生成时」已乘入 maxHp/hp，结算这里纯数值
  target.hp -= amount;
  spawnBlood(bullet.x, bullet.y);
  triggerShake(SHAKE_HIT);                                 // 命中震屏（小）
  if (target.hp <= 0) onKill(target, bullet.owner);
}

function onKill(target, owner) {
  if (owner === OWNER.PLAYER && !target.isPlayer) {
    score += target.score;                                 // 击杀得分（敌人表）
    dropLoot(target);                                      // 可能掉战利品
    squadOf(target)?.onMemberDown(target);                 // 小队撤退传染
    stats.kills++;
  }
  if (target.isPlayer) gameState.transition('RESULT', { result: 'LOSS' });
  else enemyPool.release(target);
}
```

**结算次序（每逻辑帧）**：输入 → 玩家移动/技能 → 武器 `tryFire` → 子弹步进检测（命中→`applyDamage`）→ AI tick（感知/FSM/寻路/开火）→ 敌人子弹 → 碰撞解算 → 粒子/相机更新 → 胜负判定（目标完成/撤离/阵亡/超时）。

---

## 13. 持久化（localStorage，纲要 §11/§13）

### 13.1 Schema

```js
// 键：'deltaops_save_v1'（带版本号，便于迁移）
const SAVE_SCHEMA = {
  version: 1,
  meta: {
    havCoin: 0,                       // 元货币（int ≥ 0）
    totalRuns: 0, extractions: 0, deaths: 0,
  },
  unlocks: {
    weapons: ['pistol', 'ar'],        // 已解锁武器 id（初始两把免费）
    upgrades: { magSize: 0, reload: 0, moveSpeed: 0, armor: 0 }, // 各升级等级
  },
  settings: {
    volume: 0.8, sfx: 0.8, screenShake: true, minimap: true,
    llmEnabled: true,                 // 关闭则始终走 fallback
  },
  highScores: {
    survival: 0,                      // 歼灭模式最高分
    bestWave: 0,
  },
};
```

### 13.2 读入校验/夹取（防篡改，纲要 §13）

```js
// core/storage.js
const KEY = 'deltaops_save_v1';

export function load() {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(KEY)); }
  catch { return defaults(); }                          // 解析失败 → 默认
  if (!raw || typeof raw !== 'object') return defaults();
  return validate(raw);                                  // 逐字段校验夹取
}

function validate(s) {
  const d = defaults();
  // 版本迁移
  if (s.version !== SAVE_SCHEMA.version) return migrate(s) ?? d;
  // 夹取数值，防溢出/负数/NaN（纲要 §13）
  d.meta.havCoin   = clampInt(s.meta?.havCoin, 0, 1e9);
  d.meta.totalRuns = clampInt(s.meta?.totalRuns, 0, 1e9);
  // 解锁白名单过滤（防注入伪武器 id）
  d.unlocks.weapons = (s.unlocks?.weapons ?? [])
      .filter(id => id in WEAPONS);
  for (const k of ['magSize','reload','moveSpeed','armor'])
      d.unlocks.upgrades[k] = clampInt(s.unlocks?.upgrades?.[k], 0, MAX_UPGRADE[k]);
  d.settings.volume = clamp01(s.settings?.volume ?? 0.8);
  d.highScores.survival = clampInt(s.highScores?.survival, 0, 1e9);
  return d;
}

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {/* 配额满，忽略 */}
}
export function reset() { localStorage.removeItem(KEY); }
```

要点：所有读入**夹取上下界 + 类型校验 + 白名单过滤**；解析失败/缺字段回落默认值；带 `version` 支持迁移。**客户端分数仅本地可信**（纲要 §13），排行榜若启用须服务端校验。

---

## 14. 关键模块 API 草案（函数签名级别）

> 供开发分模块对齐；签名为契约，实现可内部优化。

### 14.1 core/

```js
// core/loop.js
export function createLoop(opts: { update:(dt:number)=>void, render:(alpha:number)=>void, fixedDt?:number }): { start():void; stop():void; isRunning():boolean };

// core/input.js
export const Input = {
  init(canvas: HTMLCanvasElement): void,
  poll(): void,                                  // 每帧首部刷新快照
  isDown(key: string): boolean,
  justPressed(key: string): boolean,
  mouseWorld(cam): { x:number, y:number },
  mouseDown(button?: 0|1|2): boolean,
};

// core/math.js
export function clamp(v:number, lo:number, hi:number): number;
export function clamp01(v:number): number;
export function lerp(a:number, b:number, t:number): number;
export function dist2(ax,ay,bx,by): number;
export function angleTo(ax,ay,bx,by): number;
export function normalizeAngle(a:number): number;       // → (-π, π]
export function aabbHit(ax,ay,aw,ah, bx,by,bw,bh): boolean;
export function circleHit(a,b): boolean;

// core/rng.js
export function makeRng(seed:number): { next():number; int(n):number; range(lo,hi):number; pick(arr):any };

// core/events.js
export function on(type:string, cb:Function): ()=>void;  // 返回 off
export function off(type:string, cb:Function): void;
export function emit(type:string, payload?:any): void;
export function once(type:string, cb:Function): void;

// core/state.js
export class StateMachine {
  register(id:string, def:{ onEnter?, onExit?, onUpdate?, onRender? }): void;
  transition(id:string, ctx?:any): void;
  update(dt:number): void;
  render(alpha:number): void;
  get current(): string;
}

// core/storage.js
export const Save = { load():SaveState; save(s:SaveState):void; reset():void };

// core/pool.js
export function createPool(factory:()=>T, reset:(t:T)=>void, capacity:number): Pool<T>;
```

### 14.2 world/

```js
// world/mapgen.js
export function generateMap(seed:number, opts?:{ w?:number, h?:number, mode?:'operations'|'survival' }): MapData;

// world/tilemap.js
export class Tilemap {
  constructor(mapData: MapData);
  isSolid(tx:number, ty:number): boolean;
  isSolidAt(wx:number, wy:number): boolean;
  walkable(tx:number, ty:number): boolean;
  raycastClear(x0,y0,x1,y1, ignoreCover?:boolean): boolean;   // LOS / 子弹
  buildGroundCache(): HTMLCanvasElement;                       // 离屏地面
  worldToTile(wx,wy): {tx,ty}; tileToWorld(tx,ty): {x,y};
}

// world/camera.js
export function createCamera(viewW,viewH, worldW,worldH): Camera;
export function updateCamera(cam, target, aimDir, dt): void;
export function triggerShake(cam, mag:number, dur:number): void;
export function applyCamera(ctx, cam): void;
```

### 14.3 ai/

```js
// ai/fsm.js
export function createEnemyFSM(enemy): { update(enemy, ctx, dt):void };
export function transition(enemy, state:string, ctx): void;

// ai/perception.js
export function canSee(enemy, target, tilemap): boolean;
export function heard(enemy, eventBus): { pos:{x,y}, strength:number } | null;
export function decayMemory(enemy, dt): void;

// ai/pathfinding.js
export function requestPath(enemy, goal): void;             // 入队，分帧处理
export function tickPathfinding(tilemap, budgetPerFrame:number): void; // ≤4 调用/帧
export function aStar(tilemap, start, goal, budget): Array<{x,y}> | null;

// ai/squad.js
export function makeSquad(id:number): Squad;
export function report(squad, member, pos): void;          // 共享 LKP（含防抖）
export function assignRoles(squad, ctx): void;             // SUPPRESS/FLANK 分工

// ai/dda.js
export function createDDA(baseDifficulty:number): DdaState;
export function recordMetrics(dda, sample): void;
export function stepDDA(dda, dt): Knobs;                    // 返回当前旋钮（带硬边界/限幅）
```

### 14.4 systems/

```js
// systems/combat.js
export function tryFire(shooter, weapon, dt, world): void;
export function startReload(weapon): void;
export function applyDamage(target, amount, bullet): void;

// systems/collision.js
export function buildSpatialHash(entities): SpatialHash;
export function moveAndCollide(entity, dx, dy, tilemap): void;
export function stepBullet(bullet, dt, tilemap, hash): boolean;   // true=回收

// systems/render.js
export function renderWorld(ctx, world, cam, alpha): void;

// systems/spawnDirector.js
export function createDirector(mode, mapData, dda): Director;
export function tickDirector(director, world, dt): void;   // 受 DDA countMul/spawnMul 调制
```

### 14.5 ui/ 与 llm/

```js
// ui/hud.js
export const HUD = { draw(ctx, gameState):void };
// ui/briefing.js / result.js
export function showBriefing(text:string): Promise<void>;  // 文本经转义
export function showResult(summary, text:string): Promise<'menu'|'retry'>;

// llm/client.js
export async function requestLLM(kind, vars, opts?): Promise<{ text:string, source:'llm'|'fallback' }>;
// llm/fallback.js
export function get(kind:string, vars:object): string;
// llm/prompts.js
export function build(kind:string, vars:object): { kind, template, vars, maxTokens, maxChars };
```

---

## 15. 性能优化、错误处理与可测试性

### 15.1 性能优化策略（对齐纲要 §12 预算）

| 预算项（纲要 §12） | 对应实现策略 |
|---|---|
| 中端笔记本 ≥ 60FPS（40 敌人） | 固定 60Hz 逻辑 + 渲染插值；分层 + 离屏地面 + 视锥裁剪 |
| 单帧逻辑 ≤ 8ms | 空间哈希宽相位（避免 O(n²)）；平方距离比较免开方；紧凑数组遍历 |
| 寻路 ≤ 4 调用/帧 + 缓存优先 | 寻路请求队列 + 帧预算门 + per-AI 节流 + 路径/LKP 缓存 + 节点扩展上限 |
| 实体上限（敌64/弹512/粒1024） | 类型化对象池 + free-list O(1) 取放 + 满池丢弃/停刷；**0 `new`/帧** |
| 首屏 ≤ 2s | 无大资源，程序化绘制；ES Modules 直载；HTTP/2 多路复用 |
| LLM 异步非阻塞，4s 超时降级 | `fetch` + AbortController，永不进 `update()`；失败即 fallback |
| 内存无增长 | 对象池复用；避免每帧闭包/数组分配；复用 scratch 缓冲；事件解绑 |

附加：

- **避免每帧分配**：碰撞查询用复用的 `scratch` 数组（`.length = 0` 清空而非 `new []`）；向量运算用就地写入而非返回新对象。
- **冷热分离**：DDA tick、寻路、感知不必每逻辑帧全跑——错峰（如感知每 3 帧、DDA 每 2s），降均摊成本。
- **profiling 钩子**：`window.__perf` 暴露各阶段耗时（update/render/ai/path），便于对照 8ms 预算定位热点。

### 15.2 错误处理与降级

| 场景 | 处理 |
|---|---|
| mapgen 连通校验失败 | 派生子种子重试（上限 8 次）；仍失败 → `generateFallbackArena`（保底竞技场，保证可玩） |
| LLM 超时/出错/无 key | 前端捕获 → `fallback.get(kind)`；UI 永远有文本 |
| localStorage 解析失败/篡改 | `load()` 回落默认 + 字段夹取；写入配额满静默忽略 |
| 对象池满 | 子弹/粒子丢弃新请求；敌人停刷（导演侧）；不抛错 |
| 非法状态转移 | `console.warn` + 忽略，不崩溃 |
| 切后台回前台时间跳变 | `frameTime` 上限 250ms + PAUSED 恢复重置 `lastTime` |
| 渲染异常（如 NaN 坐标） | 绘制前 `Number.isFinite` 守卫；坐标夹取到世界边界 |

全局兜底：`window.onerror` / `unhandledrejection` 记录并尽量保活主循环（叙事/音频出错不应中断战斗）。

### 15.3 可测试性设计

| 维度 | 设计 |
|---|---|
| 确定性 | 全程种子化 `makeRng(seed)`，禁用 `Math.random`（仅 fallback 文本可用）；同 seed → 同地图/同刷怪，便于回归 |
| 纯函数优先 | mapgen、A\*、PerfScore、碰撞解算写成可独立调用的纯函数，输入→输出无副作用，易单测 |
| 逻辑/渲染解耦 | `update(dt)` 不碰 `ctx`；可无头（headless）跑逻辑做性能与正确性测试 |
| 配置即数据 | 武器/敌人/平衡为纯数据表，测试可断言「config 与纲要 §5/§6 数值一致」（防漂移） |
| 事件可观测 | 关键行为经 `events` 广播（命中/击杀/状态切换/LLM 降级），测试可挂钩断言 |
| 冒烟脚本 | `tests/` 放：mapgen 连通性批量校验、对象池不溢出、固定步长帧预算压测、存档校验夹取 |
| 性能验收 | 以纲要 §12 为验收线：40 敌人场景 FPS、单帧逻辑 ms、寻路调用数、池占用，自动采样比对 |

测试目录建议（对齐纲要 `tests/`）：

```
tests/
├─ unit/        mapgen.connectivity.test, astar.test, perfscore.test, collision.test, storage.validate.test
├─ smoke/       boot-to-playing.smoke, headless-run.smoke
└─ perf/        frame-budget.perf, pool-stress.perf, pathfinding-budget.perf
```

---

> 本文为实现规格，所有命名、武器/敌人数值、目录结构、性能/安全基线均严格对齐 `docs/00-game-concept.md`（单一事实源）。如纲要更新，本文同步；若发现冲突，**以纲要为准**。
