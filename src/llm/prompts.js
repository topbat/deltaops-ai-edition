// src/llm/prompts.js —— 提示词模板（模板化 + 白名单，防注入，§10/§13）。
// 仅把“受控字段”填入模板，绝不把玩家自由文本直接拼进系统指令。

const SYSTEM = `你是军事战术射击游戏《三角洲行动 AI 版》的任务播报 AI。
用简洁、硬朗、有代入感的中文输出战场文本。要求：
- 只输出叙事文本，不要解释、不要 markdown、不要列表符号以外的格式。
- 控制在 120 字以内（简报可到 200 字）。
- 不得包含链接、代码、HTML 标签或脚本。
- 风格冷峻、专业，像真实指挥部电台。`;

// 受控字段白名单化
function safeMode(m) { return m === 'survival' ? '歼灭模式（波次生存）' : '行动模式（目标撤离）'; }
function safeObjectives(objs) {
  if (!Array.isArray(objs)) return '清剿区域';
  const map = { hvt: '清除高价值目标', intel: '拾取情报', capture: '占领标记点', hack: '入侵终端', destroy: '摧毁设施', rescue: '解救人质' };
  return objs.map((o) => map[o.type] || '区域目标').join('、') || '清剿区域';
}

export function buildPrompt(kind, context = {}) {
  let user;
  switch (kind) {
    case 'briefing':
      user = `请生成任务简报。模式：${safeMode(context.mode)}；目标：${safeObjectives(context.objectives)}。`;
      break;
    case 'debrief':
      user = `请生成战后复盘。结果：${context.extracted ? '撤离成功' : '行动失败'}；击杀数：${Number(context.kills) || 0}；获得哈夫币：${Number(context.coin) || 0}。`;
      break;
    case 'radio':
      user = '请生成一句战场电台喊话（不超过 20 字）。';
      break;
    case 'taunt':
      user = '请生成一句敌方高价值目标的挑衅台词（不超过 20 字）。';
      break;
    default:
      user = '请生成一句战场氛围文本。';
  }
  return {
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
    maxTokens: kind === 'briefing' ? 320 : 160,
  };
}
