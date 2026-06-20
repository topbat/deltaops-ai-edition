// src/llm/fallback.js —— 离线模板内容库（无 key/离线/超时/出错时降级，§10）。
// 纯叙事，不影响数值。多套随机组合，保证游戏始终有“AI 风味”文本。

const REGIONS = ['黑潮港区', '阿夏巴德旧城', '断裂峡谷', '红砂炼油厂', '灰隼电厂', '九号哨站', '盐湖货场', '废弃机场'];
const FACTIONS = ['“铁蝎”雇佣军', '“黑曜石”武装', '“沙狼”集团', '“夜枭”小队', '叛军残部'];
const WEATHER = ['沙暴将至', '阴云密布', '夜幕降临', '正午烈日', '小雨', '浓雾弥漫'];

function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

function objLine(type) {
  switch (type) {
    case 'hvt': return '• 定位并清除高价值目标（HVT），其携带关键情报';
    case 'intel': return '• 拾取散落的作战情报';
    case 'capture': return '• 占领并控制标记点';
    case 'hack': return '• 接入敌方终端完成数据入侵';
    case 'destroy': return '• 摧毁指定军事设施';
    case 'rescue': return '• 解救被俘人质并护送撤离';
    default: return '• 完成区域目标';
  }
}

export function briefing(c = {}) {
  const region = pick(REGIONS);
  const foe = pick(FACTIONS);
  const weather = pick(WEATHER);
  const mode = c.mode === 'survival' ? '歼灭' : '行动';
  const objs = (c.objectives && c.objectives.length)
    ? c.objectives.map((o) => objLine(o.type)).join('\n')
    : '• 肃清区域内所有敌对武装';
  const intro = pick([
    `干员，欢迎来到${region}。`,
    `行动代号「沙暴之刃」。目标区域：${region}。`,
    `指挥部呼叫前线——${region}的局势正在恶化。`,
  ]);
  const threat = pick([
    `卫星显示${foe}已在此布防，火力中等偏上。`,
    `${foe}控制了该区域，警戒森严，谨防交叉火力。`,
    `情报指出${foe}正在转移物资，行动窗口有限。`,
  ]);
  return [
    `【任务简报 · ${mode}模式】`,
    '',
    intro,
    `${threat}（天气：${weather}）`,
    '',
    '作战目标：',
    objs,
    '',
    '完成目标后前往撤离区。祝你好运，干员。',
  ].join('\n');
}

export function debrief(c = {}) {
  const win = !!c.extracted;
  const kills = c.kills ?? 0;
  const coin = c.coin ?? 0;
  if (win) {
    const praise = pick([
      '漂亮的撤离。战利品已入库。',
      '干净利落，指挥部对你的表现很满意。',
      '任务圆满。你为小队赢得了喘息之机。',
    ]);
    return [
      '【战后复盘 · 撤离成功】',
      '',
      praise,
      `本次行动击杀 ${kills} 名敌人，回收战利品折合 ${coin} 哈夫币。`,
      pick(['继续保持，下一个目标已在路上。', '休整片刻，战争不会等人。', '装备升级了吗？下一次会更硬。']),
    ].join('\n');
  }
  const condolence = pick([
    '信号中断……干员，你倒下了。',
    '撤离失败。我们失去了与你的联系。',
    '这一战很艰难，本局战利品已遗失。',
  ]);
  return [
    '【战后复盘 · 行动失败】',
    '',
    condolence,
    `阵亡前击杀 ${kills} 名敌人。`,
    pick(['重整旗鼓，下次注意掩体与撤离时机。', '别灰心，每一次失败都是情报。', '换套打法，敌人也在适应你。']),
  ].join('\n');
}

const RADIO = [
  '“发现敌踪，保持警戒。”', '“左翼有动静！”', '“弹药充足，掩护我！”',
  '“目标就在前方，推进。”', '“小心狙击手！”', '“撤离点已标记。”',
  '“他们在包抄，注意侧翼。”', '“干得漂亮，继续前进。”',
];
export function radio() { return pick(RADIO); }

const TAUNTS = [
  '“你以为能拿到情报？做梦！”', '“又一个送死的。”', '“这里是我们的地盘！”',
  '“别想活着离开。”', '“火力压制，干掉他！”',
];
export function hvtTaunt() { return pick(TAUNTS); }

export function fallbackFor(kind, context) {
  switch (kind) {
    case 'briefing': return briefing(context);
    case 'debrief': return debrief(context);
    case 'radio': return radio();
    case 'taunt': return hvtTaunt();
    default: return '';
  }
}
