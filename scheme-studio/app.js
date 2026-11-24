/* 售前方案台 · 方案设计 —— 独立前端
   已接通（迭代 5）：填参数 → POST /api/generate 程序生成 Word（零 AI，纯占位符替换）
   → 右栏 WordCraft 在线编辑（字体注入/批注/修订）→ 保存回传落盘 → 下载留档。
   已接通（迭代 13，DS-GEO-AI-SURVEY-001）：数据集字段「AI 调研」——弹窗检索 GEO
   数据集索引（POST /api/geo-search 流式普通检索），逐条勾选训练集/验证集后按组键回填。
   已接通（DS-GEO-CURATED-001）：AI 调研优先查精选库（精选条目「精选」徽章、稳定排前）；
   调研结果模块级缓存——误关弹窗不丢：重开秒显+恢复勾选，转圈中关闭后台跑完入口提示，
   「重新调研」覆盖旧缓存（缓存键含需求原文+目标块）。
   仍未接通：AI 起草（按钮只做诚实提示）、左栏其他入口。
   STEP 2（迭代 3）：模板是唯一出题人——固定三格已删，模板全部待填参数逐一成格，
   方法仅作分组标题；无自创字段、无遗漏参数。 */
'use strict';
import { hasRealNeed, realNeedsOf } from './geo-needs.mjs';
import {
  docxToEditorHtml,
  editorHtmlToDocx,
  INSERT_SNIPPETS,
  editorWordCount,
  markerParamOf,
  slotRegistryKeyOfMarker,
  paramToMarker,
  planMarkerSyncDecisions,
  applySpanDecision,
  slotParaHtml,
  createDebouncer,
  dateStampOf,
  buildFilenameDefault,
  prefillDecision,
  VIEW_MODE_CLASSES,
  modeClassesAfterSwitch,
} from './editor.js';
import { renderMimicWizard, createMimicState } from './mimic-ui.js';
import { renderFaers, createFaersState } from './faers-ui.js';
import { composeFill, canGeneratePhenotype, fetchJsonWithTimeout, PHENOTYPE_REQUEST_TIMEOUT_MS } from './phenotype-screen.mjs';

/* ---------- 分类与筛选选项（按 assets/scheme/manifest.json 46 条真实清单推导） ---------- */
export const TYPE_CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: 'transcriptome', label: '转录组', kws: ['转录组'] },
  { key: 'singlecell', label: '单细胞', kws: ['单细胞'] },
  { key: 'mr', label: '孟德尔随机化', kws: ['孟德尔', 'MR'] },
  { key: 'network', label: '网络药理学/毒理学', kws: ['网络药理学', '网络毒理学', '网药', '网毒'] },
  { key: 'bibliometrics', label: '文献计量学', kws: ['文献计量学'] },
  { key: 'faers', label: 'FAERS 药物安全', kws: ['FAERS'] },
  { key: 'ml', label: '机器学习/WGCNA/AlphaFold', kws: ['机器学习', 'WGCNA', 'AlphaFold'] },
];

/* 数据方向：清单本身无数据集字段，未命中的值由页面标注「(0)」。 */
export const SOURCE_OPTIONS = [
  { key: 'all', label: '全部' },
  { key: 'NHANES', label: 'NHANES' },
  { key: 'GBD', label: 'GBD' },
  { key: 'MIMIC', label: 'MIMIC' },
  { key: 'SEER', label: 'SEER' },
  { key: 'GEO', label: 'GEO' },
  { key: 'GWAS', label: 'GWAS' },
  { key: 'TCGA', label: 'TCGA' },
];

/* ---------- 迭代 6：铺满布局 + 中右栏可拖动分隔 ---------- */

/* 分隔条常量：预览区默认占比、最小宽（px）、最大占视口比例、存储键。 */
export const DEFAULT_SPLIT_RATIO = 0.5; // 1920 宽屏下预览约 946px，Word 不再被压扁
export const SPLIT_MIN_PX = 360;
export const SPLIT_MAX_RATIO = 0.7;
export const SPLIT_STORAGE_KEY = 'sqtl.scheme-studio.splitRatio';

const state = {
  list: [],
  filters: { type: 'all', source: 'all', query: '' },
  selectedId: null,
  outputFile: null, // /output/<文件名>（本次生成产物，编辑器保存回写同文件）
  splitRatio: DEFAULT_SPLIT_RATIO, // 预览区宽度占比（迭代 6，可拖动分隔）
  previewMode: null, // 'template' 模板原文预览 | 'generated' 生成产物 | null
  exposureBlocks: [], // 暴露标准件清单（{id, inline}）；空数组=库不可用，暴露字段退回文本输入
  companions: {}, // 英文名伴随计划（模板id → {marker,host,hosts,spots}）；空=无伴随，独立行
  activityTags: null, // {tags:[{label,count}], tagsById, categories, categoriesById, admittedIds}
  editorSync: {
    // 表单⇄编辑器实时联动（并入指令 2026-11-23）
    spans: new Map(), // param → { span, marker }（加载时从 .hl 跨度登记；已填值跨度仍按登记簿归属）
    slots: new Map(), // slotNo → { p, originalHtml }（⟦槽:暴露因素N⟧ 段落登记）
    debouncer: createDebouncer(300), // 表单输入防抖 300ms（口径值）
  },
  mimicState: null, // MIMIC 五步向导状态（首次进入时初始化，renderMimicWizard 渲染）
  docFilename: '', // STEP 3 文件名填写项（清洗后用于下载命名；空=模板名-时间戳回落）
  filenameDirty: false, // 用户手改过文件名（手改后同模板内不再预填覆盖）
  filenamePrefilledFor: null, // 已预填过的模板 id（模板切换时重预填一次）
};

const $ = (id) => document.getElementById(id);

/* ---------- 内联工具（筛选/解析/计数） ---------- */
function searchText(t) {
  return [
    t.id,
    t.fileName,
    ...(t.curlyVars || []),
    ...(t.userMarkers || []),
    ...(t.aiMarkers || []),
  ].join(' ');
}

function matchCategory(t, key) {
  if (key === 'all') return true;
  const cat = TYPE_CATEGORIES.find((c) => c.key === key);
  if (!cat) return false;
  return (cat.kws || []).some((kw) => searchText(t).includes(kw));
}

/* ---------- 纯函数（浏览器与测试共用，见 tests/studio.spec.mjs） ---------- */
export function filterTemplates(
  list,
  {
    type = 'all',
    source = 'all',
    query = '',
    tagsById = null,
    categoriesById = null,
    admittedIds = null,
  } = {}
) {
  const q = String(query || '').trim().toLowerCase();
  return (list || []).filter((t) => {
    // STEP1 准入门禁（用户裁定 2026-11-23）：仅台账标准化行对应的模板可显示；
    // 未传 admittedIds（含既有测试与台账降级路径）不设门禁，行为不变。
    if (admittedIds && !admittedIds.includes(t.id)) return false;
    // 研究类型（工单补充）：台账套路大类归属模式；未传 categoriesById（含既有测试）走关键词老语义
    if (type !== 'all') {
      if (categoriesById) {
        const mine = categoriesById[t.id];
        if (!Array.isArray(mine) || !mine.includes(type)) return false;
      } else if (!matchCategory(t, type)) {
        return false;
      }
    }
    if (source !== 'all') {
      // 活动标签模式（工单：STEP1 数据方向→活动标签）：按台账标签精确归属过滤；
      // 未传 tagsById（含既有测试）走文本包含的老语义，逐字节不变。
      if (tagsById) {
        const mine = tagsById[t.id];
        if (!Array.isArray(mine) || !mine.includes(source)) return false;
      } else if (!searchText(t).includes(source)) {
        return false;
      }
    }
    if (q && !searchText(t).toLowerCase().includes(q)) return false;
    return true;
  });
}

export function parsePrice(fileName) {
  const m = /(\d+(?:\.\d+)?)w/i.exec(String(fileName || ''));
  return m ? parseFloat(m[1]) : null;
}

export function parseTier(fileName) {
  const s = String(fileName || '');
  const dang = /(\d+)\s*档/.exec(s);
  if (dang) return `${dang[1]}档`;
  const plus = /(?:^|[^0-9])(\d+)\s*\+/.exec(s);
  return plus ? `${plus[1]}+` : null;
}

export function countFilled(values) {
  return (values || []).filter((v) => v != null && String(v).trim() !== '').length;
}

/* 模板待填标记 = curlyVars + userMarkers 逐条（name 原样，userMarkers 带 []）。
   （迭代 3 前的辅助函数，保留供既有测试与可能的下游使用。） */
export function markersOf(template) {
  const t = template || {};
  return [
    ...(t.curlyVars || []).map((name) => ({ name, source: 'curly' })),
    ...(t.userMarkers || []).map((name) => ({ name, source: 'user' })),
  ];
}

/* 标记名与字段键的剥 [] 精确比对（历史辅助函数）。 */
export function markerMatches(markerName, fieldKey) {
  return String(markerName || '').replace(/^\[|\]$/g, '') === String(fieldKey || '');
}

/* 联动计数：N = 非空值数，M = 模板标记（curly+user）总数。 */
export function computeFillCount(template, values) {
  return { filled: countFilled(values), total: markersOf(template).length };
}

/* ---------- 迭代 3：模板是唯一出题人（参数逐一成格，方法仅作分组标题） ---------- */

/* 网药相关短语：id 含任一即视为网药系模板，WGCNA/机器学习归入网药块。 */
const NETWORK_ID_PHRASES = ['网药', '网络药理', '网络毒理'];

const idIsNetworkRelated = (id) => NETWORK_ID_PHRASES.some((p) => id.includes(p));

/* 方法库：仅保留分组职责（match 判定 + 名称），按编号顺序渲染，顺序稳定。
   预后分析 / NHANES 分析为分组预留（当前 46 条不含）。 */
export const ANALYSIS_METHODS = [
  {
    key: 'transcriptome',
    name: '转录组分析',
    match: (id, ctx) =>
      id.includes('转录组') ||
      id.includes('Gene signature') ||
      id.includes('AlphaFold') ||
      (!ctx.hasNetwork && id.includes('WGCNA')),
  },
  {
    key: 'singlecell',
    name: '单细胞分析',
    match: (id) => id.includes('单细胞'),
  },
  {
    key: 'mr',
    name: '孟德尔随机化',
    match: (id) => id.includes('MR'),
  },
  {
    key: 'network',
    name: '网络药理学',
    match: (id) => id.includes('网药') || id.includes('网络药理学'),
  },
  {
    key: 'tox',
    name: '网络毒理学',
    match: (id) => id.includes('网络毒理学') || id.includes('网毒'),
  },
  {
    key: 'faers',
    name: 'FAERS 信号分析',
    match: (id) => id.includes('FAERS'),
  },
  {
    key: 'bibliometrics',
    name: '文献计量学',
    match: (id) => id.includes('文献计量学'),
  },
  {
    key: 'ml',
    name: '机器学习/WGCNA',
    match: (id, ctx) => !ctx.hasNetwork && (id.includes('机器学习') || id.includes('WGCNA')),
  },
  {
    key: 'docking',
    name: '分子对接',
    match: (id) => id.includes('分子对接'),
  },
  {
    key: 'prognosis',
    name: '预后分析',
    match: (id) => id.includes('预后'),
  },
  {
    key: 'nhanes',
    name: 'NHANES 分析',
    match: (id) => id.includes('NHANES'),
  },
  {
    key: 'mimic',
    name: 'MIMIC 回顾性研究',
    match: (id) => id.includes('MIMIC'),
  },
  {
    key: 'aiscreen',
    name: 'AI 虚拟筛选/药物发现',
    match: (id) => id.includes('虚拟筛选') || id.includes('虚拟敲除') || id.includes('药物发现'),
  },
];

/* 参数 → 友好字段名映射；未收录参数按原名出格兜底（任何参数都不得忽略）。 */
const PARAM_NAME_MAP = {
  疾病: '疾病',
  肿瘤: '疾病',
  代谢性疾病: '疾病',
  疾病1: '疾病 1',
  疾病2: '疾病 2',
  表型: '表型/研究焦点',
  '[数据集]': '数据集（编号）',
  '[1个]': '数据集个数',
  '[2个]': '数据集个数',
  '[3个]': '数据集个数',
  '[训练集 1个]': '训练集',
  '[验证集 1个]': '验证集',
  '[TCGA-疾病]': '肿瘤类型',
  药物: '药物名称',
  中药: '中药名',
  毒物: '毒物来源',
  研究对象: '研究对象',
  '[英文检索式]': '英文检索式',
  '[英文检索词]': '英文检索式',
  '[英文名]': '英文名',
  '[英文]': '英文名',
  '[某一组织]': '组织',
  '[组织]': '组织',
  '[id]': '文献编号',
  '[pmid]': 'PMID',
};

/* 参数 → 分组归属：
   'generic' = 通用需求组（疾病类/表型，置顶）；
   数组 = 优先归入首个命中的方法组；
   未定义 = 归模板首个命中方法组（如 [英文名] 这类通用 AI 参数）。 */
const PARAM_GROUP_OWNERS = {
  疾病: 'generic',
  肿瘤: 'generic',
  代谢性疾病: 'generic',
  疾病1: 'generic',
  疾病2: 'generic',
  表型: 'generic',
  '[数据集]': ['transcriptome'],
  '[TCGA-疾病]': ['transcriptome'],
  '[某一组织]': ['transcriptome'],
  '[组织]': ['transcriptome'],
  '[1个]': ['transcriptome', 'singlecell'],
  '[2个]': ['mr', 'transcriptome'],
  '[3个]': ['transcriptome'],
  '[训练集 1个]': ['singlecell'],
  '[验证集 1个]': ['singlecell'],
  // 迭代10：双疾病模板数据集可重复组（按疾病分开）
  '[疾病1训练集1]': ['transcriptome'],
  '[疾病1验证集1]': ['transcriptome'],
  '[疾病2训练集1]': ['transcriptome'],
  '[疾病2验证集1]': ['transcriptome'],
  药物: ['network', 'faers'],
  中药: ['network'],
  毒物: ['tox'],
  研究对象: ['bibliometrics'],
  '[英文检索式]': ['bibliometrics'],
  '[英文检索词]': ['bibliometrics'],
};

function matchedMethodKeys(id) {
  const ctx = { hasNetwork: idIsNetworkRelated(id) };
  return ANALYSIS_METHODS.filter((m) => m.match(id, ctx)).map((m) => m.key);
}

/* 数据集可重复组标记的解析与命名（表单＋/－按组追加的归拢键）。
   迭代10：单元标记 [疾病N训练集M] / [疾病N验证集M]，组键 = 去尾序号。
   迭代12（DS-FLEX-DATASET-001）：扩展到全部数据集类字段——
   [数据集] 组键=本身；[训练集N个] / [验证集N个] 数量词剥掉只留组语义（[训练集]/[验证集]）。
   模板里的数量只是建议值，实际条数由表单自由加减（用户裁定，2026-11-20）。
   与 generate.mjs 的 datasetParamGroup 保持同口径。 */
export function datasetCellGroup(param) {
  const s = String(param || '');
  const dual = s.match(/^\[(疾病\d+)(训练集|验证集)\d+\]$/);
  if (dual) return `[${dual[1]}${dual[2]}]`;
  if (s === '[数据集]') return '[数据集]';
  const qty = s.match(/^\[(训练集|验证集)\s*\d+个\]$/);
  return qty ? `[${qty[1]}]` : null;
}

function datasetCellName(param) {
  const m = String(param || '').match(/^\[(疾病\d+)(训练集|验证集)\d+\]$/);
  return m ? `${m[1]} · ${m[2]}` : null;
}

/* 迭代13（DS-GEO-AI-SURVEY-001）：数据集「AI 调研」弹窗的块归并（纯函数）。
   训练/验证成对字段共享同一弹窗（三态勾选，训练→训练组、验证→验证组）；
   [数据集] 独占一块（无训练/验证之分，勾选即入选）；双疾病按疾病号分块，
   各自回填各自分组。与 datasetCellGroup 同口径：前者认组键行，本函数认弹窗块。 */
export function datasetSurveyBlock(param) {
  const s = String(param || '');
  const dual = s.match(/^\[(疾病\d+)(训练集|验证集)\d+\]$/);
  if (dual) return { key: `[${dual[1]}]`, kind: 'pair', label: `${dual[1]} · 训练集/验证集` };
  if (s === '[数据集]') return { key: '[数据集]', kind: 'single', label: '数据集' };
  const qty = s.match(/^\[(训练集|验证集)\s*\d+个\]$/);
  if (qty) return { key: '[训练集/验证集]', kind: 'pair', label: '训练集 / 验证集' };
  return null;
}

/* 再增补：回填目标下拉取消——检索结果默认填入第一个数据集块（blocks 按模板参数
   顺序构建，即双疾病模板的疾病 1 侧）；其余侧由用户在表单手动调整。 */
export function surveyDefaultTarget(blocks) {
  return (blocks && blocks.length ? blocks[0] : null) || null;
}

/* 确认回填分配（纯函数）：弹窗勾选 → 各组键应新增的值。
   - pair 模式：pick='train' 进 groups.train 组、'val' 进 groups.val 组（顺序保留）；
   - single 模式（groups.all）：pick 非 none 即入选；
   - 与 existing 中已有值去重（不重复回填）；无新值的组不出现在结果里。 */
export function planSurveyFill(picks, { groups, existing = {} } = {}) {
  const out = {};
  const add = (gk, gse) => {
    const have = existing[gk] || [];
    if (have.includes(gse)) return;
    const planned = out[gk] || [];
    if (planned.includes(gse)) return; // 同轮勾选重复（含跨组改选）也只回填一次
    out[gk] = [...planned, gse];
  };
  for (const p of picks || []) {
    if (!p || !p.gse) continue;
    if (groups && groups.all) {
      if (p.pick !== 'none') add(groups.all, p.gse);
      continue;
    }
    if (p.pick === 'train' && groups && groups.train) add(groups.train, p.gse);
    else if (p.pick === 'val' && groups && groups.val) add(groups.val, p.gse);
  }
  return out;
}

/* ---------- MIMIC 双暴露标准件下拉（工单：双暴露下拉+标准件拼接） ----------
   暴露因素1/2 → 下拉选标准件（12 件库）；选中后亮点句 {{暴露因素N}} 填指标名（inline）、
   「三、变量设定」槽段整段替换为标准件全文并去绿色高亮；留空 → 槽段保留绿色待审。
   互斥：同一标准件不可既做暴露 1 又做暴露 2（下拉联动排除对方已选件）。
   标准件库不可用（服务端 available:false）→ 这两格退回文本输入且必填（老路径零变化）。 */

/** 参数名 → 暴露槽位（纯函数）；非暴露参数返回 null。 */
export const EXPOSURE_SLOT_PARAMS = { 暴露因素1: 'slot1', 暴露因素2: 'slot2' };

export function exposureSlotOf(param) {
  return EXPOSURE_SLOT_PARAMS[param] || null;
}

/** 下拉选项标签（纯函数）：中文名（inline）+ 缩写（id），inline 已含缩写时不重复。 */
export function exposureOptionLabel(block) {
  const b = block || {};
  const id = String(b.id || '');
  const inline = String(b.inline || '');
  if (!inline) return id;
  return !id || inline.includes(id) ? inline : `${inline}（${id}）`;
}

/** 下拉选项集（纯函数）：排除对方槽位已选标准件（互斥联动）。 */
export function exposureOptionsFor(blocks, excludeId) {
  const list = Array.isArray(blocks) ? blocks : [];
  const ex = excludeId ? String(excludeId) : '';
  return ex ? list.filter((b) => String(b && b.id) !== ex) : list;
}

/* ---------- 英文名伴随字段（工单：英文名与对应字段同行） ----------
   docx 实况（2026-11-23 全量勘察 47 份含 [英文名] 模板）：
   · [英文名] 在清单中恒为单一标记（同值填文档全部出现点，1~3 处）；
   · 出现点宿主形态：紧跟 {{疾病}}/{{肿瘤}}/{{中药}}/{{药物}}/{{疾病1}}/{{疾病2}} 之后
     （其间只隔 （）/：/空格等），如「{{疾病}}（[英文名]）」「药物：{{中药}}[英文名]」；
   · FAERS 类有「商品名[英文名]和通用名[英文名]」两个无宿主出现点（同值填入）。
   配对规则：每个出现点向前找最近 {{X}}（窗口 60 字符，间隔只允许 （）()、：:、空格、顿号）；
   宿主 = 文档序首个非空宿主；无任何宿主 → null（维持独立行，不硬配）。 */

export const COMPANION_MARKER = '[英文名]';

/** 纯函数：模板正文纯文本 → [英文名] 各出现点的宿主参数名数组（无宿主为 null）。 */
export function yingwenHostsOfDocText(docText) {
  const text = String(docText || '');
  const out = [];
  let idx = 0;
  for (;;) {
    const at = text.indexOf(COMPANION_MARKER, idx);
    if (at < 0) break;
    const win = text.slice(Math.max(0, at - 60), at);
    const m = [...win.matchAll(/\{\{([^{}]+)\}\}/g)].pop();
    let host = null;
    if (m && /^[（）()、：:\s]*$/.test(win.slice(m.index + m[0].length))) host = m[1];
    out.push(host);
    idx = at + 1;
  }
  return out;
}

/** 纯函数：宿主列表 → 伴随计划（host=文档序首个宿主；hosts=去重宿主如实披露；spots=出现点数）。
    一个 [英文名] 值会填入全部出现点（生成层单标记语义），多宿主在提示行如实披露。 */
export function companionPlanOf(hosts) {
  const list = Array.isArray(hosts) ? hosts : [];
  const withHost = list.filter((h) => h);
  if (!withHost.length) return null;
  return {
    marker: COMPANION_MARKER,
    host: withHost[0],
    hosts: [...new Set(withHost)],
    spots: list.length,
  };
}

/** 纯函数：参数格子 + 伴随计划 → { hostCell, markerCell }（宿主格缺失 → null 维持独立行）。 */
export function companionPairOf(cells, plan) {
  if (!plan || !plan.host) return null;
  const cellsArr = cells || [];
  const hostCell = cellsArr.find((c) => c.param === plan.host);
  const markerCell = cellsArr.find((c) => c.param === plan.marker);
  return hostCell && markerCell ? { hostCell, markerCell } : null;
}

/* ---------- 模板全部待填参数（curlyVars+userMarkers+aiMarkers）逐一成格，顺序 = 参数顺序。
   无遗漏（此前被忽略的 [1个]/疾病1/疾病2 等全部出格）、无自创（格子必有参数依据）。 */
export function paramCellsOf(template) {
  const t = template || {};
  const id = String(t.id || '');
  const matched = matchedMethodKeys(id);
  const firstMatched = matched[0] || null;
  const params = [
    ...(t.curlyVars || []).map((p) => ({ param: p, source: 'curly' })),
    ...(t.userMarkers || []).map((p) => ({ param: p, source: 'user' })),
    ...(t.aiMarkers || []).map((p) => ({ param: p, source: 'ai' })),
  ];
  return params.map(({ param, source }, idx) => {
    const owners = PARAM_GROUP_OWNERS[param];
    let groupKey = 'generic';
    if (owners !== 'generic') {
      const preferred = Array.isArray(owners) ? owners.find((k) => matched.includes(k)) : null;
      groupKey = preferred || firstMatched || 'generic';
    }
    const group =
      groupKey === 'generic'
        ? { key: 'generic', name: '通用需求' }
        : ANALYSIS_METHODS.find((m) => m.key === groupKey);
    return {
      key: `p${idx}.${param}`,
      name: PARAM_NAME_MAP[param] || datasetCellName(param) || param,
      param,
      aiDraft: source === 'ai',
      groupKey: group.key,
      groupTitle: group.name,
    };
  });
}

/* 迭代 3 计数：N = 非空格子数，M = 模板参数总数，手动可填满 M/M。 */
export function computeParamCount(template, values) {
  return { filled: countFilled(values), total: paramCellsOf(template).length };
}

/* 迭代 5 生成门槛：必填格（非 AI）填满即可生成；AI 格可留空（文档保留占位标记）。
   optional 格（暴露标准件下拉，工单口径允许留空——槽段保留绿色待审）不计入必填，
   只在 optionalTotal/optionalFilled 里如实报数；无 optional 标记时行为与旧版逐字节一致。
   values 与 cells 一一对齐。 */
export function gateState(cells, values) {
  const cellsArr = cells || [];
  const vals = values || [];
  let requiredTotal = 0;
  let requiredFilled = 0;
  let aiCount = 0;
  let optionalTotal = 0;
  let optionalFilled = 0;
  const missing = [];
  cellsArr.forEach((c, i) => {
    const v = vals[i];
    const filled = v != null && String(v).trim() !== '';
    if (c.optional) {
      optionalTotal += 1;
      if (filled) optionalFilled += 1;
      return;
    }
    if (c.aiDraft) {
      aiCount += 1;
      return;
    }
    requiredTotal += 1;
    if (filled) {
      requiredFilled += 1;
    } else {
      missing.push(c.name);
    }
  });
  return {
    requiredTotal,
    requiredFilled,
    aiCount,
    optionalTotal,
    optionalFilled,
    missing,
    canGenerate: cellsArr.length > 0 && missing.length === 0,
  };
}

/* ---------- 迭代 6：铺满布局 + 中右栏可拖动分隔（常量见文件头部） ---------- */

/* 钳制预览区宽度比例：[minPx/视口宽, 70%]，窄视口下限可能超过上限则取上限；
   非法输入（NaN/非数值/视口非正）回落默认比例。结果保留 4 位小数。 */
export function clampSplitRatio(ratio, viewportWidth, minPx = SPLIT_MIN_PX, maxRatio = SPLIT_MAX_RATIO) {
  const r = Number(ratio);
  const vw = Number(viewportWidth);
  if (!Number.isFinite(r) || !Number.isFinite(vw) || vw <= 0) return DEFAULT_SPLIT_RATIO;
  const minRatio = Math.min(minPx / vw, maxRatio);
  const clamped = Math.min(Math.max(r, minRatio), maxRatio);
  return Math.round(clamped * 10000) / 10000;
}

/* 宽度记忆：localStorage 写读。写入非法值返回 false 且不破坏原记录；
   读出缺失/非法/超界返回 null（调用方回落默认比例）。 */
export function saveSplitRatio(storage, ratio) {
  const r = Number(ratio);
  if (!storage || !Number.isFinite(r)) return false;
  storage.setItem(SPLIT_STORAGE_KEY, String(r));
  return true;
}

export function loadSplitRatio(storage) {
  if (!storage) return null;
  const raw = storage.getItem(SPLIT_STORAGE_KEY);
  if (raw == null) return null;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
}

/* ---------- 迭代 7：点选即达 + 模板原文预览 ---------- */

/* 模板原文预览入口：走服务端 /api/template-file 路由（assets 只读，返回字节不算改写）。 */
export function resolvePreview(template) {
  const t = template || {};
  const title = String(t.fileName || '').replace(/\.docx$/i, '');
  return {
    mode: 'template',
    file: `/api/template-file?id=${encodeURIComponent(String(t.id || ''))}`,
    name: `${title}.docx`,
  };
}

/* 预览态能否保存回传：模板预览态忽略 wordcraft:save（防覆盖生成产物语义）。 */
export function canSavePreview(mode) {
  return mode !== 'template';
}

export function optionLabels(options, manifest) {
  return (options || []).map((opt) => {
    if (opt.key === 'all') return opt.label;
    // 活动标签选项（工单）：计数随选项下发（=对上清单的模板数），恒显 N，不按关键词重算
    if (opt.count != null) return `${opt.label}(${opt.count})`;
    const n = (manifest || []).filter((t) =>
      opt.kws ? matchCategory(t, opt.key) : searchText(t).includes(opt.key)
    ).length;
    return n === 0 ? `${opt.label}(0)` : opt.label;
  });
}

/* ---------- 浏览器侧小工具（基于上述纯函数） ---------- */
function tplTitle(t) {
  return String(t.fileName || '').replace(/\.docx$/i, '');
}

function moduleOf(t) {
  return t.level2 ? `${t.level1} / ${t.level2}` : String(t.level1 || '');
}

function fillTotal(t) {
  return paramCellsOf(t).length;
}

function currentList() {
  // 活动标签/套路大类模式（工单+补充）：两个筛选按台账归属过滤；准入门禁（标准化行）
  // 随附过滤；台账不可用走关键词老语义且无门禁。
  return filterTemplates(state.list, {
    ...state.filters,
    tagsById: state.activityTags ? state.activityTags.tagsById : null,
    categoriesById: state.activityTags ? state.activityTags.categoriesById : null,
    admittedIds: state.activityTags ? state.activityTags.admittedIds : null,
  });
}

/* ---------- 渲染 ---------- */
function optionLabel(opt) {
  return optionLabels([opt], state.list)[0];
}

function populateSelect(sel, options) {
  sel.innerHTML = '';
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.key;
    o.textContent = optionLabel(opt);
    sel.appendChild(o);
  }
}

function renderGrid() {
  const rows = currentList();
  const grid = $('tplGrid');
  grid.innerHTML = '';
  for (const t of rows) {
    const card = document.createElement('div');
    card.className = 'tpl' + (t.id === state.selectedId ? ' selected' : '');
    card.dataset.id = t.id;
    const metaBits = [moduleOf(t), parseTier(t.fileName), `待填 ${fillTotal(t)} 项`]
      .filter(Boolean)
      .join(' · ');
    const price = parsePrice(t.fileName);
    card.innerHTML = '<b></b><div class="meta"><span class="meta-line"></span></div>';
    card.querySelector('b').textContent = tplTitle(t);
    card.querySelector('.meta-line').textContent = metaBits;
    if (price != null) {
      const p = document.createElement('span');
      p.className = 'price';
      p.textContent = `${price}w`;
      card.querySelector('.meta').appendChild(p);
    }
    card.addEventListener('click', () => selectTemplate(t.id));
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectTemplate(t.id);
      }
    });
    grid.appendChild(card);
  }
  $('tplCount').textContent = `命中 ${rows.length} / 共 ${state.list.length} 个套路`;
}

function selectedTemplate() {
  return state.list.find((x) => x.id === state.selectedId) || null;
}

/* ---------- 暴露标准件下拉（浏览器侧接线，纯函数见文件头部导出） ---------- */

function exposureDropdownActive() {
  return state.exposureBlocks.length > 0;
}

/* 生效格子：标准件库可用时，暴露因素 1/2 两格改为下拉且选填（留空→槽段保留绿色）；
   库不可用时不加标记，两格保持文本输入+必填的老路径（降级零变化）。 */
function effectiveCells(t) {
  const active = exposureDropdownActive();
  return paramCellsOf(t).map((c) => {
    const slot = exposureSlotOf(c.param);
    return slot && active ? { ...c, optional: true, exposureSlot: slot } : c;
  });
}

function exposureSelectEls() {
  return Array.from(document.querySelectorAll('#cellGroups select[data-exposure-slot]'));
}

/* 重建某下拉的选项：排除对方已选件；原选中值仍在选项里则保留，否则回落留空。 */
function renderExposureSelectOptions(sel) {
  const other = exposureSelectEls().find((x) => x !== sel) || null;
  const exclude = other && other.value ? other.value : '';
  const prev = sel.value;
  sel.innerHTML = '';
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = '（留空 · 槽段保留绿色待审）';
  sel.appendChild(empty);
  for (const b of exposureOptionsFor(state.exposureBlocks, exclude)) {
    const o = document.createElement('option');
    o.value = b.id;
    o.textContent = exposureOptionLabel(b);
    sel.appendChild(o);
  }
  sel.value = Array.from(sel.options).some((o) => o.value === prev) ? prev : '';
}

function buildExposureSelectRow(c, slotKey) {
  const row = document.createElement('div');
  row.className = 'marker-row exposure-row';
  row.innerHTML = '<label></label><select></select>';
  const label = row.querySelector('label');
  label.textContent = c.name;
  const sel = row.querySelector('select');
  sel.dataset.key = c.key;
  sel.dataset.param = c.param;
  sel.dataset.exposureSlot = slotKey;
  renderExposureSelectOptions(sel);
  sel.addEventListener('change', () => {
    // 互斥联动：一方选中后，另一方若为同件则回落留空；随后双方选项重排（排除对方已选）
    const sels = exposureSelectEls();
    for (const s of sels) {
      const other = sels.find((x) => x !== s);
      if (other && other.value && other.value === s.value) other.value = '';
    }
    for (const s of sels) renderExposureSelectOptions(s);
    updateFillCount();
    updateGen();
    scheduleEditorSync(); // ⟦槽:暴露因素N⟧ 段 ↔ 标准件全文联动
  });
  return row;
}

/* 渲染参数格子：通用需求组（疾病类/表型）在上，其余按「分析方法 · X」小节归组。 */
function renderParamCells(t) {
  const box = $('cellGroups');
  box.innerHTML = '';
  const cells = paramCellsOf(t);
  // 工单：英文名与对应字段同行——宿主格行内并排「英文名」小格，标记格不再独立渲染
  const plan = state.companions && state.companions[t.id];
  const pair = companionPairOf(cells, plan);
  const surveyBlocks = new Map(); // 块键 → 共享块对象（成对字段的两个 wrap 共用同一 groups，回填才完整）
  let surveyAnchor = null; // 最后一个数据集字段的提示行：唯一调研入口区块插它正下方
  const groups = [];
  for (const c of cells) {
    let g = groups.find((x) => x.key === c.groupKey);
    if (!g) {
      g = { key: c.groupKey, title: c.groupTitle, cells: [] };
      groups.push(g);
    }
    g.cells.push(c);
  }
  for (const g of groups) {
    const div = document.createElement('div');
    div.className = 'method-block';
    const title = document.createElement('div');
    title.className = 'method-name';
    title.textContent = g.key === 'generic' ? g.title : `分析方法 · ${g.title}`;
    div.appendChild(title);
    for (const c of g.cells) {
      const groupKey = datasetCellGroup(c.param);
      if (groupKey) {
        // 迭代10：数据集可重复组——首行必填，＋追加（可选多条），－删除
        // 布局定稿：字段旁按钮全部撤除，唯一调研入口=下方专属区块；成对字段共享同一块对象
        const sb = datasetSurveyBlock(c.param);
        if (sb) {
          let block = surveyBlocks.get(sb.key);
          if (!block) {
            block = { ...sb, groups: {} };
            surveyBlocks.set(sb.key, block);
          }
          if (sb.kind === 'pair') {
            if (String(c.param).includes('训练集')) block.groups.train = groupKey;
            else block.groups.val = groupKey;
          } else {
            block.groups.all = groupKey;
          }
        }
        const wrap = document.createElement('div');
        wrap.className = 'marker-row ds-group';
        wrap.dataset.group = groupKey;
        const label = document.createElement('label');
        label.textContent = c.name;
        wrap.appendChild(label);
        const rows = document.createElement('div');
        rows.className = 'ds-rows';
        rows.dataset.group = groupKey; // AI 回填按组键定位行容器
        const baseRow = document.createElement('div');
        baseRow.className = 'ds-row';
        const baseInput = document.createElement('input');
        baseInput.placeholder = '数据集编号（如 GSE123456）';
        baseInput.dataset.key = c.key;
        baseInput.dataset.param = c.param;
        baseInput.dataset.group = groupKey;
        baseInput.dataset.role = 'base';
        baseInput.addEventListener('input', () => {
          updateFillCount();
          updateGen();
        });
        baseRow.appendChild(baseInput);
        rows.appendChild(baseRow);
        wrap.appendChild(rows);
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn sm ds-add';
        addBtn.textContent = '＋';
        addBtn.title = '追加一条数据集';
        addBtn.addEventListener('click', () => {
          addDatasetExtraRow(rows, groupKey); // 与 AI 回填共用同一补行机制
        });
        wrap.appendChild(addBtn);
        div.appendChild(wrap);
        const tip0 = document.createElement('p');
        tip0.className = 'tip';
        tip0.textContent = `对应模板参数 ${c.param}；点＋可加多条，或在下方「AI 数据集调研」区块检索回填`;
        div.appendChild(tip0);
        surveyAnchor = tip0; // 唯一调研入口区块插最后一个数据集字段行正下方
        continue;
      }
      // 工单：双暴露标准件下拉——库可用时渲染为下拉（12 选 2、互斥联动、选填可留空）
      const slotKey = exposureSlotOf(c.param);
      if (slotKey && exposureDropdownActive()) {
        div.appendChild(buildExposureSelectRow(c, slotKey));
        const tip = document.createElement('p');
        tip.className = 'tip';
        tip.textContent = `对应模板参数 ${c.param}；选中标准件后，生成时亮点句按指标名填充，「三、变量设定」槽段整段替换并去绿色高亮；留空则槽段保留绿色待审`;
        div.appendChild(tip);
        continue;
      }
      // 工单：英文名伴随格已并入宿主行（见下方 host 分支），此处不再独立渲染
      if (pair && c.key === pair.markerCell.key) continue;
      const row = document.createElement('div');
      row.className = 'marker-row';
      row.innerHTML = '<label></label><input>';
      const label = row.querySelector('label');
      label.textContent = c.name;
      if (c.aiDraft) {
        const chip = document.createElement('span');
        chip.className = 'ai-chip';
        chip.textContent = 'AI 起草';
        label.appendChild(chip);
      }
      const input = row.querySelector('input');
      input.placeholder = '待补充';
      input.dataset.key = c.key;
      input.dataset.param = c.param;
      input.addEventListener('input', () => {
        updateFillCount();
        updateGen();
        scheduleEditorSync();
        refreshPhenotypeAiButtons(); // 疾病值变化 → 表型行的「✦ AI 生成」禁用态跟着变
      });
      // 工单（2026-11-24）：表型槽「✦ AI 生成」——疾病为空时禁用，点击弹窗多选快照候选回填
      if (PHENOTYPE_PARAMS.has(String(c.param))) {
        const phenoBtn = document.createElement('button');
        phenoBtn.type = 'button';
        phenoBtn.className = 'btn ai sm pheno-ai';
        phenoBtn.textContent = '✦ AI 生成';
        phenoBtn.addEventListener('click', () => {
          if (phenoBtn.disabled) return;
          const disease = currentDiseaseValue();
          if (!canGeneratePhenotype(disease)) {
            showToast('请先填写疾病');
            return;
          }
          openPhenotypeDialog({ disease, targetInput: input });
        });
        row.appendChild(phenoBtn);
      }
      // 工单：宿主行并排「英文名」小格 + 一个「✦ AI 生成」按钮（按宿主值起草，可改；失败不填值）
      if (pair && c.key === pair.hostCell.key) {
        row.classList.add('companion-row');
        input.classList.add('host-input');
        const tag = document.createElement('span');
        tag.className = 'companion-label';
        tag.textContent = '英文名';
        row.appendChild(tag);
        const cInput = document.createElement('input');
        cInput.className = 'companion-input';
        cInput.placeholder = '英文名（可留空）';
        cInput.dataset.key = pair.markerCell.key;
        cInput.dataset.param = pair.markerCell.param;
        cInput.addEventListener('input', () => {
          updateFillCount();
          updateGen();
          scheduleEditorSync(); // 伴随英文名 ↔ [英文名] 跨度联动
        });
        row.appendChild(cInput);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ai sm';
        btn.textContent = '✦ AI 生成';
        btn.title = '按宿主字段值起草规范英文（LLM），可修改';
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const hostVal = input.value.trim();
          if (!hostVal) {
            showToast('请先填写宿主字段');
            input.focus();
            return;
          }
          const orig = btn.textContent;
          btn.disabled = true;
          btn.textContent = '✦ AI 生成中…';
          try {
            const res = await fetch('/api/ai-draft', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: hostVal, kind: c.param }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
            cInput.value = data.draft; // 用户可改；失败路径绝不填值
            updateFillCount();
            updateGen();
            scheduleEditorSync(); // 起草结果同步到 [英文名] 跨度
            btn.textContent = orig;
            showToast(`已起草英文名「${data.draft}」，可修改`);
          } catch (err) {
            btn.textContent = 'AI 暂不可用';
            showToast(`AI 起草失败：${err.message}`);
            setTimeout(() => {
              btn.textContent = orig;
              btn.disabled = false;
            }, 2500);
            return;
          }
          btn.disabled = false;
        });
        row.appendChild(btn);
      }
      if (c.aiDraft) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ai sm';
        btn.textContent = '✦ AI 起草';
        wireUnwiredAiButton(btn, 'AI 起草中…');
        row.appendChild(btn);
      }
      div.appendChild(row);
      const tip = document.createElement('p');
      tip.className = 'tip';
      // 伴随行如实披露：同一 [英文名] 值会填入文档全部出现点（生成层单标记语义）
      tip.textContent =
        pair && c.key === pair.hostCell.key
          ? `对应模板参数 ${c.param}；英文名将同时填入文档 ${plan.spots || 1} 处（${(plan.hosts || []).join('、')} 之后的 [英文名]）`
          : `对应模板参数 ${c.param}`;
      div.appendChild(tip);
    }
    box.appendChild(div);
  }
  // 布局定稿：唯一调研入口 = 专属区块（紧贴数据集字段行下方、同卡内嵌）。
  // 再增补：无回填目标下拉——默认填第一个数据集块（双疾病即疾病 1 侧），其余侧手动调整。
  // 内容：①标题 ②需求描述框 ③开始按钮+说明 ④打回提示行。
  if (surveyBlocks.size > 0 && surveyAnchor) {
    const blocks = [...surveyBlocks.values()];
    const entry = document.createElement('div');
    entry.className = 'survey-entry';
    const title = document.createElement('div');
    title.className = 'survey-entry-title';
    title.textContent = '✦ AI 数据集调研';
    const tag = document.createElement('span');
    tag.className = 'survey-entry-tag';
    tag.textContent = '唯一入口 · 紧贴数据集字段';
    title.appendChild(tag);
    entry.appendChild(title);
    const need = document.createElement('textarea');
    need.className = 'survey-entry-need';
    need.placeholder =
      '用一句话写调研需求。例：脓毒症，要复发 vs 未复发的对比分组，最好有临床信息和预后随访';
    entry.appendChild(need);
    const actions = document.createElement('div');
    actions.className = 'survey-entry-actions';
    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'btn primary sm';
    goBtn.textContent = '开始 AI 调研';
    const note = document.createElement('span');
    note.className = 'survey-entry-note';
    note.textContent =
      '需求为空会直接提醒，不会发起检索 · 通常十几秒到一分钟 · 双疾病模板默认回填疾病1侧，可手动调整';
    actions.appendChild(goBtn);
    actions.appendChild(note);
    const doneHint = document.createElement('span');
    doneHint.className = 'survey-done-hint';
    doneHint.hidden = true; // 转圈中误关弹窗 → 后台跑完在此提示（DS-GEO-CURATED-001 回看入口）
    doneHint.textContent = '● 调研已完成，点击查看';
    actions.appendChild(doneHint);
    surveyDoneHint = doneHint; // 模块级登记（入口随模板重渲染而更新）
    entry.appendChild(actions);
    const errLine = document.createElement('p');
    errLine.className = 'survey-entry-err';
    errLine.hidden = true;
    entry.appendChild(errLine);
    goBtn.addEventListener('click', () => {
      errLine.hidden = true;
      const needText = need.value.trim();
      const needs = collectParamValues();
      // 需求框与表单值全空（或纯占位）→ 区块内直接打回，不发请求
      if (!needText && !hasRealNeed(needs)) {
        errLine.textContent = '请先填写疾病或研究需求，再点 AI 数据集调研';
        errLine.hidden = false;
        return;
      }
      const target = surveyDefaultTarget(blocks); // 默认第一块（双疾病即疾病 1 侧）
      if (!target) return;
      openGeoSurveyDialog(target, needText);
    });
    surveyAnchor.after(entry);
  }
  refreshPhenotypeAiButtons(); // 模板切换重渲染后，按当前疾病值复位表型 AI 按钮禁用态
}

function renderSelection() {
  const t = selectedTemplate();
  $('tplHint').textContent = t ? `已选：${tplTitle(t)}` : '未选择套路——点一张卡片开始';
  $('step2Empty').hidden = !!t;
  $('step2Form').hidden = !t;
  // STEP 3（并入指令 2026-11-23）：生成区独立成步，随套路选择显隐
  const step3Empty = $('step3Empty');
  const step3Form = $('step3Form');
  if (step3Empty) step3Empty.hidden = !!t;
  if (step3Form) step3Form.hidden = !t;
  if (t) {
    renderParamCells(t);
    prefillDocFilename(t); // STEP3 文件名默认值：模板切换/首次进入时预填一次（手改不覆盖）
    // 迭代 7：点选模板即右栏预览该模板原文（生成后另切换为生成文档）
    const p = resolvePreview(t);
    openEditor(p.file, p.name, 'template');
  }
  updateFillCount();
  updateGen();
}

function selectTemplate(id) {
  state.selectedId = id;
  renderGrid();
  renderSelection();
  // 迭代 7：点选即达——STEP 2 按所选模板刷新后平滑滚动至可见（原「下一步」职责）
  const el = $('step2');
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

function cellValuesByKey() {
  const byKey = {};
  // input 与 select（暴露标准件下拉）都带 data-key；追加行无 key，自然跳过
  Array.from(document.querySelectorAll('#cellGroups [data-key]')).forEach((el) => {
    byKey[el.dataset.key] = el.value;
  });
  return byKey;
}

/* 迭代10：数据集可重复组的追加行取值（按组键归拢，空行不计） */
function datasetExtraValues() {
  const groups = {};
  document.querySelectorAll('#cellGroups input[data-role="extra"]').forEach((input) => {
    const val = input.value.trim();
    if (!val) return;
    (groups[input.dataset.group] = groups[input.dataset.group] || []).push(val);
  });
  return groups;
}

function updateFillCount() {
  const t = selectedTemplate();
  const el = $('fillCount');
  if (!t) {
    el.textContent = '';
    return;
  }
  const cells = effectiveCells(t);
  const byKey = cellValuesByKey();
  const values = cells.map((c) => byKey[c.key] ?? '');
  const g = gateState(cells, values);
  const opt =
    g.optionalTotal > 0 ? ` · 暴露标准件 ${g.optionalFilled}/${g.optionalTotal}（可留空）` : '';
  el.textContent =
    (g.aiCount > 0
      ? `必填 ${g.requiredFilled}/${g.requiredTotal} · AI 项 ${g.aiCount}（可留空）`
      : `必填 ${g.requiredFilled}/${g.requiredTotal}`) + opt;
}

function updateGen() {
  const genBtn = $('genBtn');
  const genHint = $('genHint');
  const t = selectedTemplate();
  if (!t) {
    genBtn.disabled = true;
    genHint.textContent = '';
    return;
  }
  const cells = effectiveCells(t);
  const byKey = cellValuesByKey();
  const values = cells.map((c) => byKey[c.key] ?? '');
  const g = gateState(cells, values);
  genBtn.disabled = !g.canGenerate;
  genHint.textContent = g.canGenerate
    ? '必填已齐——点「生成方案」；AI 项与暴露标准件留空将在文档中保留占位标记/绿色槽段。'
    : `还差 ${g.missing.length} 项必填：${g.missing.join('、')}`;
}

/* ---------- 轻提示 ---------- */
let toastTimer = null;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 2600);
}

/* ---------- 增补：AI 数据集调研（服务端 agentic RAG → 最终结果三态勾选 → 组键回填） ----------
   前端只发一次 POST /api/geo-survey（LLM 编排全在服务端，前端不碰密钥），弹窗只出最终结果
   （用户裁定：不做检索过程直播）。弹窗按 datasetSurveyBlock 归块：成对字段三态（训练集/
   验证集/不用）各回填各组键行；[数据集] 块无三态，勾选即入选；双疾病各块各查各填。
   行不够复用既有「＋」机制补行。降级（LLM 不可用）由服务端做，前端只注明。 */

/* 表单当前值（param → 首个非空输入），作为调研需求发给服务端。
   终验修复一：只回传用户真实键入值——空串/占位文案（待补充等）/值=字段名一律剔除
   （与 geo-needs.mjs 服务端哨兵同口径），严禁把 placeholder 提示文案当成需求发出。 */
function collectParamValues() {
  const raw = {};
  document.querySelectorAll('#cellGroups input[data-param]').forEach((input) => {
    if (!(input.dataset.param in raw)) raw[input.dataset.param] = input.value;
  });
  return realNeedsOf(raw);
}

function groupRowsEl(groupKey) {
  return (
    Array.from(document.querySelectorAll('#cellGroups .ds-rows')).find(
      (el) => el.dataset.group === groupKey
    ) || null
  );
}

/* 某组键行内当前非空值（base 在前、extras 按序，与生成层取值同口径）。 */
function currentGroupValues(groupKey) {
  const el = groupRowsEl(groupKey);
  if (!el) return [];
  return Array.from(el.querySelectorAll('input'))
    .map((inp) => inp.value.trim())
    .filter((v) => v !== '');
}

/* 追加一条数据集行——既有「＋」机制的唯一实现（＋按钮与 AI 回填共用，不另起炉灶）。 */
function addDatasetExtraRow(rowsEl, groupKey, value = '') {
  const extra = document.createElement('div');
  extra.className = 'ds-row ds-extra';
  const input = document.createElement('input');
  input.placeholder = '追加一条（可留空，空行不计）';
  input.dataset.group = groupKey;
  input.dataset.role = 'extra';
  input.value = value;
  input.addEventListener('input', () => {
    updateFillCount();
    updateGen();
  });
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'btn sm';
  del.textContent = '－';
  del.title = '删除这一条';
  del.addEventListener('click', () => {
    extra.remove();
    updateFillCount();
    updateGen();
  });
  extra.appendChild(input);
  extra.appendChild(del);
  rowsEl.appendChild(extra);
  return extra;
}

/* 回填一组组键行：优先填已有空行，行不够自动走「＋」补行；返回实际填入条数。 */
function fillGroupRows(groupKey, values) {
  const rowsEl = groupRowsEl(groupKey);
  if (!rowsEl) return 0;
  let filled = 0;
  for (const v of values || []) {
    const slot = Array.from(rowsEl.querySelectorAll('input')).find((inp) => !inp.value.trim());
    if (slot) slot.value = v;
    else addDatasetExtraRow(rowsEl, groupKey, v);
    filled += 1;
  }
  if (filled) {
    updateFillCount();
    updateGen();
  }
  return filled;
}

/* 索引内容按数据对待：仅 http(s) 外链渲染为链接，其余一律不进 href。 */
function geoSafeHref(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

/* ---------- 增补（终验后 UI 改版）：结果区表格化 ----------
   列：编号/疾病(截断悬停全文)/物种/组织/测序类型(seqTech 并入提示)/分组描述/标记徽章/外链。
   行序 = AI 相关度排序不变；三态归类初始一律未选（DEFAULT_SURVEY_PICK），无任何自动代选/预选。 */
export const DEFAULT_SURVEY_PICK = 'none';

export const GEO_SURVEY_COLUMNS = [
  { key: 'gse', label: '编号' },
  { key: 'disease', label: '疾病' },
  { key: 'species', label: '物种' },
  { key: 'tissue', label: '组织' },
  { key: 'seqType', label: '测序类型' },
  { key: 'groups', label: '分组描述' },
  { key: 'flags', label: '标记' },
  { key: 'links', label: '外链' },
];

function geoTruncate(s, max) {
  const t = String(s == null ? '' : s);
  return t.length > max ? t.slice(0, max) + '…' : t;
}

/* 结果行 → 表格列投影（纯函数，浏览器渲染与单测共用） */
export function surveyRowCells(r) {
  const rec = r || {};
  const links = [];
  for (const [href, label] of [
    [rec.geoLink, 'GEO'],
    [rec.geo2rLink, 'GEOR2'],
    [rec.pubmedLink, 'PubMed'],
  ]) {
    const h = geoSafeHref(href);
    if (h) links.push({ href: h, label });
  }
  return {
    gse: String(rec.gse || ''),
    // 弹窗放大（用户反馈 2026-11-23）后截断列适度放宽：疾病 42→72、分组 60→100（悬停全文不变）
    disease: { text: geoTruncate(rec.disease, 72), full: String(rec.disease || '') },
    species: String(rec.species || ''),
    tissue: String(rec.tissue || ''),
    seqType: {
      text: String(rec.seqType || ''),
      full: [rec.seqType, rec.seqTech].filter(Boolean).join(' / '), // seqTech 并入悬停提示
    },
    groups: { text: geoTruncate(rec.groups, 100), full: String(rec.groups || '') },
    flags: [
      { label: '临床', on: rec.hasClinical === true },
      { label: '预后', on: rec.hasPrognosis === true },
    ],
    curated: rec.curated === true, // 精选标记（DS-GEO-CURATED-001）：编号列「精选」徽章的依据
    links,
  };
}

/* ---------- 工单 DS-GEO-CURATED-001：精选优先 + 调研结果缓存（用户打回修复） ----------
   精选：服务端每轮先查精选库（geo-curated.mjs），条目带 curated:true；客户端行序再稳
   一道「精选在前 + AI 相关度」，编号列加「精选」徽章。
   缓存：最近一次调研结果存模块级内存（缓存键+响应+时间戳+三态勾选）——
   ① 弹窗重开秒显缓存（表格+勾选态一并恢复），顶部注明「上次调研结果 · N 分钟前」
      并给「重新调研」按钮；② 转圈中误关弹窗：请求后台继续跑完写缓存，入口区块提示
   「调研已完成，点击查看」；③ 重新调研覆盖旧缓存；缓存键含需求原文+目标块，需求
   变了旧缓存绝不套用。同键在途请求复用同一次 fetch，重复开弹窗不重复烧 LLM。 */

/** 缓存键（纯函数）：目标块 + 需求原文 + 表单真实键入值（键序无关的稳定序列化）。 */
export function surveyCacheKey(blockKey, needText, values) {
  const vals = values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  const flat = Object.keys(vals)
    .sort()
    .map((k) => `${k}=${String(vals[k] == null ? '' : vals[k])}`)
    .join('|');
  return JSON.stringify([String(blockKey || ''), String(needText || ''), flat]);
}

/** 缓存龄标签（纯函数）：<1 分钟显示「刚刚」，否则「N 分钟前」。 */
export function formatCacheAge(savedAt, now = Date.now()) {
  const mins = Math.max(0, Math.floor(((Number(now) || 0) - (Number(savedAt) || 0)) / 60000));
  return mins < 1 ? '刚刚' : `${mins} 分钟前`;
}

/** 行序（纯函数）：精选条目稳定排前（精选内部与其余各自保持原相对顺序=AI 相关度）。 */
export function orderSurveyRows(results) {
  const yes = [];
  const no = [];
  for (const r of results || []) {
    ((r && r.curated === true) ? yes : no).push(r);
  }
  return [...yes, ...no];
}

/** 调研缓存仓：key → {results, meta, picks, savedAt}。勾选态随关随存、重开恢复。 */
export function createSurveyCacheStore() {
  const map = new Map();
  return {
    get(key, now = Date.now()) {
      const e = map.get(key);
      if (!e) return null;
      return {
        results: e.results,
        meta: e.meta,
        picks: e.picks,
        savedAt: e.savedAt,
        ageLabel: formatCacheAge(e.savedAt, now),
      };
    },
    save(key, payload, now = Date.now()) {
      map.set(key, {
        results: Array.isArray(payload && payload.results) ? payload.results : [],
        meta: (payload && payload.meta) || null,
        picks: (payload && payload.picks) || null,
        savedAt: Number(now) || Date.now(),
      });
    },
    savePicks(key, picks) {
      const e = map.get(key);
      if (e) e.picks = picks || null;
    },
    clear(key) {
      map.delete(key);
    },
  };
}

/** 在途请求仓：同键并发复用同一次请求（重复开弹窗/重新调研并发不重复烧 LLM）；落定即清。 */
export function createSurveyInflightStore() {
  const map = new Map();
  return {
    has(key) {
      return map.has(key);
    },
    run(key, starter) {
      if (map.has(key)) return map.get(key);
      let p;
      try {
        p = Promise.resolve(starter());
      } catch (err) {
        p = Promise.reject(err);
      }
      map.set(key, p);
      const drop = () => {
        if (map.get(key) === p) map.delete(key);
      };
      p.then(drop, drop);
      return p;
    },
  };
}

const surveyCache = createSurveyCacheStore(); // 模块级单例：弹窗反复开合共享（页面生命周期）
const surveyInflight = createSurveyInflightStore();
let surveyDoneHint = null; // 入口区块「调研已完成」提示元素（随入口重渲染更新，见 renderParamCells）

/* 单次调研请求（经在途仓按缓存键复用）：自带 60s 预算与独立中止器——不随任何弹窗
   关闭而中止（工单 DS-GEO-CURATED-001 用户打回修复：误关弹窗后台照样跑完写缓存）。 */
function requestSurveyOnce(cacheKey, needs, needText) {
  return surveyInflight.run(cacheKey, () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), SURVEY_CLIENT_TIMEOUT_MS);
    return fetch('/api/geo-survey', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: needs, needText }),
      signal: ctl.signal,
    })
      .then(async (res) => ({ res, data: await res.json() }))
      .finally(() => clearTimeout(timer));
  });
}

/* AI 数据集调研弹窗（零依赖）：单次请求 → 「调研中」等待态（可关闭后台继续）→ 最终合并结果表格三态勾选 → 确认按组键回填。
   服务端 agentic 循环（最多 3 轮），前端不做过程直播、不展示逐条溯源（用户裁定 2026-11-20）；
   溯源轨迹只在服务端日志。客户端总超时 60s，超时/失败给明确提示。
   工单 DS-GEO-CURATED-001：有缓存先秒显缓存（不发请求），无缓存才发起调研。 */
const SURVEY_CLIENT_TIMEOUT_MS = 60000;

/* ---------- 表型槽 AI 生成（工单 2026-11-24） ----------
   候选来自服务端 /api/phenotype-candidates —— 飞书查重快照初筛，与桌面版
   PhenotypeWorkspace 同一套规则（不是模型生成）；弹窗按单表型/多表型两区展示，
   多选后按「交集（组合表型）/ 并集」组合，回填到本行输入框。 */
const PHENOTYPE_PARAMS = new Set(['表型', '表型/研究焦点', '研究焦点']);

/* 疾病类参数名：表型初筛的关键词取表单里第一个非空的疾病值。 */
const DISEASE_PARAMS = ['疾病', '疾病1', '疾病2', '肿瘤', '代谢性疾病'];

/* 表单当前疾病值（DOM 顺序第一个非空疾病框；空串表示未填）。 */
function currentDiseaseValue() {
  const inputs = document.querySelectorAll('#cellGroups input[data-param]');
  for (const el of inputs) {
    if (DISEASE_PARAMS.includes(el.dataset.param) && el.value.trim() !== '') return el.value.trim();
  }
  return '';
}

/* 按当前疾病值复位所有表型「✦ AI 生成」按钮的禁用态与提示文案。 */
function refreshPhenotypeAiButtons() {
  const enabled = canGeneratePhenotype(currentDiseaseValue());
  document.querySelectorAll('#cellGroups button.pheno-ai').forEach((btn) => {
    btn.disabled = !enabled;
    btn.title = enabled
      ? '按疾病值初筛飞书查重快照：单表型/多表型候选，多选组合回填；候选不是模型生成'
      : '先填写疾病（或疾病 1），才能按快照初筛表型候选';
  });
}

/* 弹窗内已勾选的候选名（DOM 顺序，跨单/多两表统一收集）。 */
function selectedPhenoNames(panel) {
  return Array.from(panel.querySelectorAll('.pheno-cand input[type="checkbox"]:checked')).map(
    (el) => el.dataset.name
  );
}

/* 表型候选弹窗：加载 → 两区候选 → 多选 + 交集/并集 → 填入。失败只在弹窗内报错，不填值。 */
function openPhenotypeDialog({ disease, targetInput }) {
  const overlay = document.createElement('div');
  overlay.className = 'dlg-overlay';
  const panel = document.createElement('div');
  panel.className = 'dlg-panel pheno-panel';
  overlay.appendChild(panel);

  const head = document.createElement('div');
  head.className = 'dlg-head';
  const title = document.createElement('b');
  title.textContent = `AI 生成表型 · ${disease}`;
  const sub = document.createElement('span');
  sub.className = 'dlg-sub';
  sub.textContent = '候选来自飞书查重快照初筛（与桌面版同一套规则），不是模型生成 · 可多选组合';
  head.appendChild(title);
  head.appendChild(sub);
  panel.appendChild(head);

  const status = document.createElement('p');
  status.className = 'dlg-status';
  status.textContent = `正在按「${disease}」初筛快照…`;
  panel.appendChild(status);

  const bodyBox = document.createElement('div');
  bodyBox.className = 'pheno-body';
  bodyBox.hidden = true;
  panel.appendChild(bodyBox);

  const foot = document.createElement('div');
  foot.className = 'dlg-foot pheno-foot';
  const modeBox = document.createElement('div');
  modeBox.className = 'pheno-modes';
  const mkMode = (value, label, hint, checked) => {
    const wrap = document.createElement('label');
    wrap.className = 'pheno-mode';
    wrap.title = hint;
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'phenoMode';
    radio.value = value;
    radio.checked = checked;
    wrap.appendChild(radio);
    wrap.appendChild(document.createTextNode(label));
    modeBox.appendChild(wrap);
  };
  mkMode('intersection', '交集（组合表型）', '多选合并为一个组合表型：A 合并 B（组合表型）', true);
  mkMode('union', '并集', '多选各自独立：A；B', false);
  foot.appendChild(modeBox);
  const countSpan = document.createElement('span');
  countSpan.className = 'dlg-count';
  countSpan.textContent = '已选 0 项（勾选候选后填入）';
  foot.appendChild(countSpan);
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn sm';
  cancelBtn.textContent = '取消';
  const fillBtn = document.createElement('button');
  fillBtn.type = 'button';
  fillBtn.className = 'btn primary sm';
  fillBtn.textContent = '填入';
  fillBtn.disabled = true;
  foot.appendChild(cancelBtn);
  foot.appendChild(fillBtn);
  panel.appendChild(foot);

  // 弹窗关闭即取消未完成请求（Esc/遮罩/取消），不让它继续挂在后台
  const requestController = new AbortController();
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    requestController.abort();
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  cancelBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);

  const updateCount = () => {
    const n = selectedPhenoNames(panel).length;
    countSpan.textContent = n ? `已选 ${n} 项` : '已选 0 项（勾选候选后填入）';
    fillBtn.disabled = n === 0;
  };

  const renderSection = (sheetLabel, sheetData) => {
    const candidates = sheetData && Array.isArray(sheetData.candidates) ? sheetData.candidates : [];
    const sec = document.createElement('div');
    sec.className = 'pheno-sec';
    const secTitle = document.createElement('div');
    secTitle.className = 'pheno-sec-title';
    secTitle.textContent = `${sheetLabel}候选（${candidates.length}）`;
    sec.appendChild(secTitle);
    if (candidates.length === 0) {
      const none = document.createElement('p');
      none.className = 'pheno-empty';
      none.textContent = '本表没有可用候选。';
      sec.appendChild(none);
    } else {
      const list = document.createElement('div');
      list.className = 'pheno-list';
      for (const cand of candidates) {
        const row = document.createElement('label');
        row.className = 'pheno-cand';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.dataset.name = cand.name;
        box.addEventListener('change', updateCount);
        row.appendChild(box);
        const name = document.createElement('span');
        name.className = 'pheno-name';
        name.textContent = cand.name;
        row.appendChild(name);
        if (cand.grade) {
          const tag = document.createElement('span');
          tag.className = 'pheno-tag pheno-grade';
          tag.textContent = `等级 ${cand.grade}`;
          row.appendChild(tag);
        }
        if (cand.tumorOnly) {
          const tag = document.createElement('span');
          tag.className = 'pheno-tag pheno-tumor';
          tag.textContent = '肿瘤专属';
          row.appendChild(tag);
        }
        list.appendChild(row);
      }
      sec.appendChild(list);
    }
    const excludedDone = (sheetData && sheetData.excludedDone) || 0;
    const excludedTumor = (sheetData && sheetData.excludedTumor) || 0;
    const stat = document.createElement('p');
    stat.className = 'pheno-stat';
    stat.textContent =
      `已排除 ${excludedDone + excludedTumor} 项：已做/禁推 ${excludedDone}、` +
      `肿瘤方向不符 ${excludedTumor}（快照里这些方向已做过或禁推，故不推荐）`;
    sec.appendChild(stat);
    bodyBox.appendChild(sec);
  };

  const renderResults = (data) => {
    bodyBox.hidden = false;
    bodyBox.innerHTML = '';
    if (!data.matched) {
      const empty = document.createElement('p');
      empty.className = 'pheno-empty';
      empty.textContent = `快照里没有疾病列匹配「${disease}」（名称或别名都未命中）——不编造候选，请核对疾病名。`;
      bodyBox.appendChild(empty);
      return;
    }
    renderSection('单表型', data.sheets && data.sheets.single);
    renderSection('多表型', data.sheets && data.sheets.multi);
  };

  fillBtn.addEventListener('click', () => {
    const names = selectedPhenoNames(panel);
    if (names.length === 0) return;
    const checked = panel.querySelector('input[name="phenoMode"]:checked');
    const value = composeFill(names, checked ? checked.value : 'intersection');
    if (!value) return;
    targetInput.value = value;
    updateFillCount();
    updateGen();
    scheduleEditorSync(); // 与手填同一条联动：⟦表型⟧ 跨度 / 生成门槛即时更新
    close();
    showToast(`已填入表型：${value}`);
  });

  document.body.appendChild(overlay);

  (async () => {
    try {
      // 30 秒时限 + 弹窗关闭即取消：挂起的请求必然有结局，超时在弹窗内报错且不填值
      const data = await fetchJsonWithTimeout('/api/phenotype-candidates', {
        body: { disease },
        timeoutMs: PHENOTYPE_REQUEST_TIMEOUT_MS,
        signal: requestController.signal,
      });
      if (!overlay.isConnected) return; // 弹窗已关：不再动任何 DOM
      status.hidden = true;
      renderResults(data);
    } catch (err) {
      if (!overlay.isConnected) return;
      if (err && err.code === 'ABORTED') return; // 用户自己关的弹窗：无需再报错
      status.className = 'dlg-status err';
      status.textContent = `表型候选获取失败：${err.message}——未填入任何值`;
    }
  })();
}

/* 布局定稿：需求框文字作为主需求源随请求送服务端（表单已填值作补充上下文）。 */
function openGeoSurveyDialog(block, needText = '') {
  const overlay = document.createElement('div');
  overlay.className = 'dlg-overlay';
  const panel = document.createElement('div');
  panel.className = 'dlg-panel';
  overlay.appendChild(panel);

  const head = document.createElement('div');
  head.className = 'dlg-head';
  const title = document.createElement('b');
  title.textContent = `AI 数据集调研 · ${block.label}`;
  const sub = document.createElement('span');
  sub.className = 'dlg-sub';
  sub.textContent =
    block.kind === 'single'
      ? 'AI 识别需求并循环检索 GEO · 勾选即入选，确认后填入本组'
      : 'AI 识别需求并循环检索 GEO · 逐条标记训练集/验证集，确认后分别回填';
  head.appendChild(title);
  head.appendChild(sub);
  panel.appendChild(head);

  const strategy = document.createElement('div');
  strategy.className = 'geo-strategy';
  strategy.hidden = true; // 返回后展示：AI 意图与关键词 / 降级注明
  panel.appendChild(strategy);

  const status = document.createElement('p');
  status.className = 'dlg-status';
  status.hidden = true;
  panel.appendChild(status);

  const listBox = document.createElement('div');
  listBox.className = 'geo-list';
  panel.appendChild(listBox);

  const foot = document.createElement('div');
  foot.className = 'dlg-foot';
  const countSpan = document.createElement('span');
  countSpan.className = 'dlg-count';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn sm';
  cancelBtn.textContent = '取消';
  const okBtn = document.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'btn primary sm';
  okBtn.textContent = '确认回填';
  okBtn.disabled = true;
  foot.appendChild(countSpan);
  foot.appendChild(cancelBtn);
  foot.appendChild(okBtn);
  panel.appendChild(foot);

  let results = [];
  const rowEls = new Map(); // result → 行元素（勾选态存行 dataset.pick）

  const pickedStats = () => {
    let train = 0;
    let val = 0;
    let picked = 0;
    for (const r of results) {
      const row = rowEls.get(r);
      if (!row) continue;
      const pick = row.dataset.pick;
      if (pick === 'train') train += 1;
      if (pick === 'val') val += 1;
      if (pick !== 'none') picked += 1;
    }
    return { train, val, picked };
  };

  const updateCount = () => {
    const s = pickedStats();
    countSpan.textContent =
      block.kind === 'single'
        ? `已选 ${s.picked} / ${results.length} 条`
        : `训练集 ${s.train} · 验证集 ${s.val}（共 ${results.length} 条）`;
    okBtn.disabled = s.picked === 0;
  };

  const renderRows = (savedPicks = null) => {
    listBox.innerHTML = '';
    rowEls.clear();
    const wrap = document.createElement('div');
    wrap.className = 'geo-table-wrap'; // 窄屏横向滚动
    const table = document.createElement('table');
    table.className = 'geo-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const col of GEO_SURVEY_COLUMNS) {
      const th = document.createElement('th');
      th.textContent = col.label;
      headRow.appendChild(th);
    }
    const thPick = document.createElement('th');
    thPick.textContent = block.kind === 'single' ? '入选' : '归类';
    headRow.appendChild(thPick);
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const r of results) {
      const c = surveyRowCells(r);
      const tr = document.createElement('tr');
      tr.dataset.pick = DEFAULT_SURVEY_PICK; // 增补：所有行初始一律未选，无任何自动代选/预选
      tr.dataset.gse = c.gse;
      const tdOf = (child, title) => {
        const td = document.createElement('td');
        if (typeof child === 'string') td.textContent = child;
        else if (child) td.appendChild(child);
        if (title) td.title = title; // 截断字段悬停看全文
        return td;
      };
      const gseB = document.createElement('b');
      gseB.textContent = c.gse;
      const gseTd = tdOf(gseB);
      if (c.curated) {
        // 工单 DS-GEO-CURATED-001：精选条目编号列加「精选」徽章（复用 .geo-badge 样式）
        const cb = document.createElement('span');
        cb.className = 'geo-badge geo-badge-curated';
        cb.textContent = '精选';
        gseTd.appendChild(cb);
      }
      tr.appendChild(gseTd);
      tr.appendChild(tdOf(c.disease.text, c.disease.full));
      tr.appendChild(tdOf(c.species));
      tr.appendChild(tdOf(c.tissue));
      tr.appendChild(tdOf(c.seqType.text, c.seqType.full)); // seqTech 并入提示
      tr.appendChild(tdOf(c.groups.text, c.groups.full));
      const flagsTd = document.createElement('td');
      for (const f of c.flags) {
        if (!f.on) continue;
        const badge = document.createElement('span');
        badge.className = 'geo-badge';
        badge.textContent = f.label;
        flagsTd.appendChild(badge);
      }
      tr.appendChild(flagsTd);
      const linksTd = document.createElement('td');
      const links = document.createElement('div');
      links.className = 'geo-links';
      for (const l of c.links) {
        const a = document.createElement('a');
        a.href = l.href; // 投影层已过 http(s) 白名单
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = l.label;
        links.appendChild(a);
      }
      linksTd.appendChild(links);
      tr.appendChild(linksTd);
      // 归类列：三态（训练集/验证集/不用）或入选切换，初始一律未选
      const picksTd = document.createElement('td');
      const picks = document.createElement('div');
      picks.className = 'geo-pick';
      let singleBtn = null;
      const applyPick = (v) => {
        tr.dataset.pick = v;
        if (singleBtn) singleBtn.textContent = v === 'none' ? '入选' : '已入选';
        picks.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.pick === v));
        updateCount();
      };
      if (block.kind === 'pair') {
        for (const [v, label] of [
          ['train', '训练集'],
          ['val', '验证集'],
          ['none', '不用'],
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn sm' + (v === DEFAULT_SURVEY_PICK ? ' on' : '');
          b.dataset.pick = v;
          b.textContent = label;
          b.addEventListener('click', () => applyPick(v));
          picks.appendChild(b);
        }
      } else {
        // [数据集] 块无训练/验证之分：勾选即入选
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn sm on';
        b.dataset.pick = DEFAULT_SURVEY_PICK;
        b.textContent = '入选';
        b.addEventListener('click', () => {
          applyPick(tr.dataset.pick === 'none' ? 'in' : 'none');
        });
        picks.appendChild(b);
        singleBtn = b;
      }
      picksTd.appendChild(picks);
      tr.appendChild(picksTd);
      tbody.appendChild(tr);
      rowEls.set(r, tr);
      // 工单 DS-GEO-CURATED-001：缓存秒显时恢复上次三态勾选（未选过照旧默认）
      const savedPick =
        savedPicks && Object.prototype.hasOwnProperty.call(savedPicks, c.gse)
          ? savedPicks[c.gse]
          : null;
      if (savedPick && savedPick !== DEFAULT_SURVEY_PICK) applyPick(savedPick);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    listBox.appendChild(wrap);
    updateCount();
  };

  /* 工单 DS-GEO-CURATED-001（用户打回修复）：关闭弹窗不再中止请求——调研后台继续，
     跑完写缓存并在入口区块提示「调研已完成」；三态勾选随关随存，重开秒显并恢复。 */
  const needs = collectParamValues(); // 打开瞬间收集，已过滤占位（真实键入值才进需求）
  const cacheKey = surveyCacheKey(block.key, needText, needs); // 键含需求原文+目标块：需求变了旧缓存绝不套用
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const savePicksToCache = () => {
    if (!results.length) return;
    if (!surveyCache.get(cacheKey)) return; // 缓存已被清（重新调研中）→ 等新结果落定再存
    const picks = {};
    for (const r of results) {
      const row = rowEls.get(r);
      picks[r.gse] = row ? row.dataset.pick : DEFAULT_SURVEY_PICK;
    }
    surveyCache.savePicks(cacheKey, picks);
  };
  const close = () => {
    savePicksToCache();
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  cancelBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);

  okBtn.addEventListener('click', () => {
    const picks = results.map((r) => {
      const row = rowEls.get(r);
      return { gse: r.gse, pick: row ? row.dataset.pick : 'none' };
    });
    const existing = {};
    for (const gk of Object.values(block.groups || {})) existing[gk] = currentGroupValues(gk);
    const plan = planSurveyFill(picks, { groups: block.groups, existing });
    let total = 0;
    for (const [gk, vals] of Object.entries(plan)) total += fillGroupRows(gk, vals);
    close();
    showToast(total > 0 ? `已回填 ${total} 条数据集` : '没有需要回填的新数据集（可能与已有值重复）');
  });

  const waiting = document.createElement('div');
  waiting.className = 'geo-waiting';
  const spinner = document.createElement('span');
  spinner.className = 'geo-spinner';
  waiting.appendChild(spinner);
  waiting.appendChild(
    document.createTextNode('AI 调研中…（识别需求 → 循环检索，最多 3 轮，通常十几秒）')
  );

  /* 顶部透明展示（缓存命中与新结果共用）：AI 识别出的意图与关键词 / 降级注明 */
  const renderStrategy = (meta) => {
    strategy.hidden = false;
    if (meta && meta.mode === 'fallback') {
      strategy.className = 'geo-strategy fallback';
      strategy.textContent = `AI 识别失败，已用普通检索${
        meta.fallbackReason ? `（${meta.fallbackReason}）` : ''
      }`;
      return;
    }
    strategy.className = 'geo-strategy';
    strategy.textContent = '';
    const line1 = document.createElement('b');
    const bits = [`意图：${(meta && meta.intent && meta.intent.label) || '单纯疾病'}`];
    if (meta && meta.contrastTerms && meta.contrastTerms.length) {
      bits.push(`分组倾向：${meta.contrastTerms.join(' / ')}`);
    }
    line1.textContent = bits.join(' · ');
    const line2 = document.createElement('span');
    line2.className = 'geo-kw';
    line2.textContent = `关键词：${((meta && meta.keywords) || []).join('、') || '（无）'}${
      meta && meta.reason ? ` —— ${meta.reason}` : ''
    }`;
    strategy.appendChild(line1);
    strategy.appendChild(line2);
  };

  const run = async () => {
    // 终验修复（布局定稿续）：需求框与表单值全空 → 直接打回提示，连请求都不发（不调 LLM、零检索）
    if (!needText.trim() && !hasRealNeed(needs)) {
      strategy.hidden = false;
      strategy.className = 'geo-strategy fallback';
      strategy.textContent = '请先填写疾病或研究需求，再点 AI 数据集调研';
      return;
    }
    status.hidden = true;
    listBox.innerHTML = '';
    listBox.appendChild(waiting);
    updateCount();
    const started = Date.now();
    try {
      // 在途仓按缓存键复用同一次请求：转圈中关弹窗后台照样跑完；重开复用不重复烧 LLM
      const { res, data } = await requestSurveyOnce(cacheKey, needs, needText);
      if (!res.ok || !data.ok) {
        const err = new Error((data && data.error) || `HTTP ${res.status}`);
        err.code = data && data.code;
        throw err;
      }
      const meta = {
        mode: data.mode,
        fallbackReason: data.fallbackReason,
        intent: data.intent,
        keywords: data.keywords,
        contrastTerms: data.contrastTerms,
        reason: data.reason,
      };
      results = orderSurveyRows(data.results || []); // 精选在前 + AI 相关度
      if (!overlay.isConnected) {
        // 弹窗已关（误关不丢结果）：后台跑完 → 写缓存 + 入口提示，绝不碰任何弹窗 DOM
        surveyCache.save(cacheKey, { results, meta });
        if (surveyDoneHint && surveyDoneHint.isConnected) surveyDoneHint.hidden = false;
        return;
      }
      waiting.remove();
      renderStrategy(meta);
      surveyCache.save(cacheKey, { results, meta }); // 新结果落定即写缓存（重新调研即覆盖旧缓存）
      if (!results.length) {
        status.hidden = false;
        status.className = 'dlg-status err';
        status.textContent = '无匹配数据集，可换左侧需求表述后重试';
      } else {
        renderRows(null); // 新结果所有行初始一律未选（无任何自动代选）
      }
    } catch (err) {
      if (!overlay.isConnected) return; // 后台失败静默：缓存缺失，下次打开会重新调研
      waiting.remove();
      if (err && err.name === 'AbortError') {
        status.hidden = false;
        status.className = 'dlg-status err';
        status.textContent = `调研超时（${Math.round((Date.now() - started) / 1000)}s），可关闭弹窗后重试`;
      } else if (err.code === 'SURVEY_NO_REQUIREMENT') {
        // 服务端哨兵打回（识别不出需求）：清晰展示同样提示，不套「调研失败」前缀
        status.hidden = false;
        status.className = 'dlg-status err';
        status.textContent = err.message;
      } else {
        status.hidden = false;
        status.className = 'dlg-status err';
        status.textContent = `调研失败：${err.message}`;
      }
    }
  };

  document.body.appendChild(overlay);
  if (surveyDoneHint) surveyDoneHint.hidden = true; // 重开即查看：入口「调研已完成」提示熄灭
  const cached = surveyCache.get(cacheKey);
  if (cached) {
    // 秒显缓存：不发请求不转圈，注明结果年龄并提供「重新调研」（勾选态在 renderRows 内恢复）
    if (cached.meta) renderStrategy(cached.meta);
    results = cached.results;
    if (results.length) renderRows(cached.picks || null);
    status.hidden = false;
    status.className = 'dlg-status cache';
    status.textContent = `上次调研结果 · ${cached.ageLabel}${results.length ? '' : '（无匹配数据集）'}`;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn sm';
    retryBtn.textContent = '重新调研';
    retryBtn.addEventListener('click', () => {
      surveyCache.clear(cacheKey); // 重新调研：旧缓存作废，新结果落定后覆盖
      status.hidden = true;
      run();
    });
    status.appendChild(retryBtn);
    return;
  }
  run(); // 无缓存：打开即调研
}

/* ---------- 迭代 5：生成与阉割版 Word 编辑器（DS-EDITOR-001，方案 B） ----------
   选型勘察结论（2026-11-23）：WordCraft 桥接面在本瘦身构建里只暴露 font.add/file.open/save
   （格式命令为应用内部枚举非桥接 API；工具栏定制需 Rust 重编，工单禁改 wordcraft 资产）
   → 走已批准原型方案：contenteditable + execCommand（editor.js 承载 docx⇄HTML 往返
   与绿色审查语义 .hl；WordCraft 资产文件本体零触碰，仅不再被本页加载）。 */

const TOOLBAR_STATE_CMDS = ['bold', 'italic', 'underline', 'superscript'];

function editorCmd(cmd) {
  $('editorDoc').focus();
  document.execCommand(cmd, false, null);
  syncEditorToolbar();
}

function editorBlock(tag) {
  $('editorDoc').focus();
  document.execCommand('formatBlock', false, `<${tag.toUpperCase()}>`);
}

function editorFont(family) {
  $('editorDoc').focus();
  document.execCommand('fontName', false, family);
}

function editorInsert(kind) {
  $('editorDoc').focus();
  document.execCommand('insertHTML', false, INSERT_SNIPPETS[kind] || '');
  updateWordCount();
}

function updateWordCount() {
  const el = $('editorWordCount');
  if (el) el.textContent = editorWordCount($('editorDoc').innerText).toLocaleString() + ' 字';
}

/* 工具栏状态同步：选中加粗/斜体/下划线文字时按钮亮起（queryCommandState 失败静默）。 */
function syncEditorToolbar() {
  for (const name of TOOLBAR_STATE_CMDS) {
    const btn = document.querySelector(`#editorToolbar [data-cmd="${name}"]`);
    if (!btn) continue;
    let on = false;
    try {
      on = document.queryCommandState(name);
    } catch {
      on = false;
    }
    btn.classList.toggle('on', on);
  }
}

function wireEditorToolbar() {
  const tb = $('editorToolbar');
  tb.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => editorCmd(b.dataset.cmd)));
  tb.querySelectorAll('[data-block]').forEach((b) => b.addEventListener('click', () => editorBlock(b.dataset.block)));
  tb.querySelectorAll('[data-ins]').forEach((b) => b.addEventListener('click', () => editorInsert(b.dataset.ins)));
  const fam = $('editorFont');
  if (fam) fam.addEventListener('change', (e) => editorFont(e.target.value));
  const doc = $('editorDoc');
  doc.addEventListener('input', updateWordCount);
  doc.addEventListener('keyup', syncEditorToolbar);
  doc.addEventListener('mouseup', syncEditorToolbar);
  doc.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveEditorDoc();
    }
  });
  const save = $('editorSaveBtn');
  if (save) save.addEventListener('click', saveEditorDoc);
}

function bytesToBase64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/* ---------- 表单 ⇄ 编辑器实时联动（并入指令 2026-11-23） ----------
   表单输入（防抖 300ms）→ 编辑器标记跨度按登记簿出差异计划：有值=去绿填值（预览=最终
   样子），清空=恢复绿标记（预览里绿=还没填，与生成链路同一审查语义）。暴露下拉 →
   ⟦槽⟧ 段整段替换为标准件全文行（去绿），清空恢复绿槽段。用户选区所在跨度本轮跳过
   （不打断输入，失焦后下轮同步）。只动登记簿内的联动跨度，用户其余手改零触碰。 */
function buildSyncRegistry() {
  const doc = $('editorDoc');
  const spans = new Map();
  const slots = new Map();
  doc.querySelectorAll('.hl').forEach((span) => {
    const text = span.textContent.trim();
    // 修复②（2026-11-23）：槽登记钥匙与 exposureSlotOf 同源字符串（slot1/slot2），
    // 并容忍「暴露因素 1」空格变体（editor.js slotRegistryKeyOfMarker 统一裁决）。
    const slotKey = slotRegistryKeyOfMarker(text);
    if (slotKey) {
      const p = span.closest('p');
      if (p) slots.set(slotKey, { p, originalHtml: p.innerHTML });
      return;
    }
    const param = markerParamOf(text);
    if (!param) return;
    // 修复①（2026-11-23）：同名标记多跨度全登记（如亮点句+研究人群两处 {{疾病}}），
    // 各自独立出差异计划（不再是首登记后跳过）。
    if (!spans.has(param)) spans.set(param, []);
    spans.get(param).push({ span, marker: text });
  });
  state.editorSync.spans = spans;
  state.editorSync.slots = slots;
}

/* 用户选区（光标）是否落在元素内：在内 → 本轮跳过该跨度（避免打断输入）。 */
function selectionInside(el) {
  const sel = document.getSelection();
  if (!sel || !sel.anchorNode || !el) return false;
  return el.contains(sel.anchorNode);
}

function applyEditorSync() {
  const { spans, slots } = state.editorSync;
  const t = selectedTemplate();
  if (!t) return;
  const cells = effectiveCells(t);
  const byKey = cellValuesByKey();
  const values = {};
  cells.forEach((c) => {
    const raw = byKey[c.key] ?? '';
    if (c.exposureSlot) {
      // 暴露下拉（库可用）：亮点句跨度按所选标准件指标名联动
      const blk = raw ? state.exposureBlocks.find((b) => b.id === raw) : null;
      values[c.param] = blk ? blk.inline : '';
    } else {
      values[c.param] = raw;
    }
  });
  // ① 标记跨度联动（纯函数逐跨度出决策；同名多跨度各自独立应用——修复①）
  const items = [];
  const records = [];
  for (const [param, recs] of spans.entries()) {
    for (const rec of recs) {
      const text = rec.span.isConnected ? rec.span.textContent : rec.marker;
      items.push({ param, text });
      records.push(rec);
    }
  }
  const decisions = planMarkerSyncDecisions(items, values);
  decisions.forEach((decision, i) => {
    const rec = records[i];
    if (!rec || !rec.span.isConnected || selectionInside(rec.span)) return; // 选区内本轮跳过
    if (decision.action === 'skip') return;
    const next = applySpanDecision({ text: items[i].text, hl: true }, decision);
    rec.span.textContent = next.text;
    rec.span.classList.toggle('hl', next.hl); // fill 去绿 / restore 回绿
  });
  // ② 暴露槽联动：⟦槽⟧ 段 ↔ 标准件全文行（去绿）/绿槽段（原样）
  for (const c of cells) {
    if (!c.exposureSlot) continue;
    const rec = slots.get(c.exposureSlot);
    if (!rec || !rec.p.isConnected || selectionInside(rec.p)) continue;
    const raw = byKey[c.key] ?? '';
    const blk = raw ? state.exposureBlocks.find((b) => b.id === raw) : null;
    const target = blk ? slotParaHtml(blk.lines) : rec.originalHtml;
    if (target && rec.p.innerHTML !== target) rec.p.innerHTML = target;
  }
  updateWordCount();
}

function scheduleEditorSync() {
  if ($('editorHost').hidden) return; // 编辑器未显示时不做联动
  state.editorSync.debouncer.schedule(applyEditorSync);
}

/* ---------- STEP 3 文件名与下载（并入指令 2026-11-23） ---------- */

/* 文件名清洗纯函数：剔除文件系统非法字符与控制符、去首尾空白、保留中文、截断 ≤80。 */
export function sanitizeFilename(name, max = 80) {
  let s = String(name || '')
    .replace(/[\x00-\x1f\\/:*?"<>|]/g, '')
    .trim();
  if (!s) return '';
  if (s.length > max) s = s.slice(0, max).trimEnd();
  return s;
}

/* 下载触发：blob + a.download（同源 blob 保证自定义中文文件名在各主流浏览器生效）。 */
async function triggerDownload(fileUrl, filename) {
  const buf = await (await fetch(fileUrl)).arrayBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    })
  );
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* STEP3 文件名默认值预填（并入指令 2026-11-23）：当日日期-客户名-工作量-产品名，
   各段取归一匹配到的台账行（空段跳过）；用户手改后同模板内不覆盖；模板切换重预填；
   匹配不到台账行 → 回落自动命名并在说明行注明「未匹配台账，未预填」。 */
function prefillDocFilename(t) {
  const input = $('docFilename');
  if (!input || !t) return;
  const switched = state.filenamePrefilledFor !== t.id;
  if (!switched) return; // 同一模板只预填一次，手改不被覆盖
  state.filenamePrefilledFor = t.id;
  state.filenameDirty = false; // 换模板 → 手改保护解除（新模板重预填一次）
  const note = $('docFilenameNote');
  const match =
    state.activityTags && state.activityTags.ledgerMatches
      ? state.activityTags.ledgerMatches[t.id]
      : null;
  if (!match) {
    if (note) note.textContent = '未匹配台账，未预填：文件名留空则按「模板名-时间戳」自动命名';
    return;
  }
  const value = sanitizeFilename(
    buildFilenameDefault({
      date: dateStampOf(),
      customer: match.customer,
      workload: match.workload,
      productName: match.productName,
    })
  );
  if (value) {
    input.value = value;
    state.docFilename = value;
    if (note)
      note.textContent = `已按台账预填默认文件名（可手改）：匹配台账行「${match.matchedFile || ''}」`;
  } else if (note) {
    note.textContent = '台账行日期/客户/工作量/产品名均为空：未预填，按自动命名';
  }
}

/* ---------- 调研板块 · 文献计量学（DS-调研一期） ----------
   纪律红线：确认前绝不发查询（服务端也强制 confirmed:true）；查询失败/限流如实说明
   绝不报零命中；结果随附检索时间与参数；阈值 300/0.3/0.7 为内部启发式（文案注明）。 */
const lit = { draft: null, confirmed: false, result: null };

function switchLitView(on) {
  applyViewMode(on ? 'lit' : 'design');
  const lm = $('litMain');
  if (lm) lm.hidden = !on;
  const dm = $('designMain');
  if (dm) dm.hidden = on;
  const qm = $('qaMain');
  if (qm && on) qm.hidden = true;
  document.querySelectorAll('.nav').forEach((nav) => {
    const name = nav.dataset.nav || (nav.id === 'navDesign' ? '方案设计' : '');
    nav.classList.toggle(
      'active',
      (on && name === '文献计量学调研') || (!on && name === '方案设计')
    );
  });
  if (!on) {
    // 回到方案设计：恢复右侧预览形态（模板原文或生成产物保持既有 previewMode）
    updateDlLink();
  }
}

/* MIMIC 数据分析视图切换（DS-MIMIC-UI-001）：首进入惰性初始化五步向导。 */
/* 统一模式类管理（TDD 修复 2026-11-24）：一次摘除全部四个模式类再挂目标类，
   杜绝「各函数摘子集 → 多模式类并存 → CSS 互相 :not 全隐 → 白屏」。 */
function applyViewMode(view) {
  const app = document.querySelector('.app');
  if (!app) return;
  for (const cls of VIEW_MODE_CLASSES) app.classList.remove(cls);
  if (view !== 'design') app.classList.add(`${view}-mode`);
}

function switchMimicView(on) {
  applyViewMode(on ? 'mimic' : 'design');
  const mm = $('mimicMain');
  if (mm) mm.hidden = !on;
  const dm = $('designMain');
  if (dm) dm.hidden = on;
  const lm = $('litMain');
  if (lm) lm.hidden = true;
  const qm = $('qaMain');
  if (qm) qm.hidden = true;
  document.querySelectorAll('.nav').forEach((nav) => {
    const name = nav.dataset.nav || (nav.id === 'navDesign' ? '方案设计' : '');
    nav.classList.toggle(
      'active',
      (on && name === 'MIMIC 数据分析') || (!on && name === '方案设计')
    );
  });
  if (on && !state.mimicState) {
    state.mimicState = createMimicState();
    try {
      renderMimicWizard($('mimicWizard'), state.mimicState);
    } catch (err) {
      // 渲染失败可视 surfaced（不静默卡加载）：向导区显示原因，视图切换本身已完成
      const w = $('mimicWizard');
      if (w) w.textContent = `向导渲染失败：${err.message}`;
      console.error('[mimic] 渲染失败:', err);
    }
  }
}

/* FAERS 药物安全视图切换（DS-FAERS-UI）：首进入惰性渲染（模拟示例数据）。 */
function switchFaersView(on) {
  applyViewMode(on ? 'faers' : 'design');
  const fm = $('faersMain');
  if (fm) fm.hidden = !on;
  const dm = $('designMain');
  if (dm) dm.hidden = on;
  const lm = $('litMain');
  if (lm) lm.hidden = true;
  const qm = $('qaMain');
  if (qm) qm.hidden = true;
  const mm = $('mimicMain');
  if (mm) mm.hidden = true;
  document.querySelectorAll('.nav').forEach((nav) => {
    const name = nav.dataset.nav || (nav.id === 'navDesign' ? '方案设计' : '');
    nav.classList.toggle(
      'active',
      (on && name === 'FAERS 药物安全') || (!on && name === '方案设计')
    );
  });
  if (on && !state.faersState) {
    state.faersState = createFaersState();
    renderFaers($('faersRoot'), state.faersState);
  }
}

function litSetStatus(msg) {
  const el = $('litDraftStatus');
  if (el) el.textContent = msg || '';
}

/* AI 起草检索式：{ topic } → 词槽确认稿（每槽中文标签+英文同行文本域+关系下拉）。 */
async function litDraft() {
  const topic = $('litTopic').value.trim();
  if (!topic) {
    showToast('请先填写中文研究主题');
    $('litTopic').focus();
    return;
  }
  const btn = $('litDraftBtn');
  const status = $('litDraftStatus');
  btn.disabled = true;
  status.textContent = 'AI 起草中…';
  try {
    const res = await fetch('/api/lit-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    lit.draft = data.draft;
    lit.confirmed = false;
    renderLitDraft();
    status.textContent = '起草完成——请逐项核对，确认后才会查询';
  } catch (err) {
    status.textContent = `起草失败：${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

/* 确认稿渲染：每槽一张小卡（中文标签 + 英文同行编辑 + 关系下拉在槽间）。 */
function renderLitDraft() {
  const box = $('litDraftBox');
  const draft = lit.draft;
  if (!draft) return;
  box.hidden = false;
  const slotsBox = $('litSlots');
  slotsBox.innerHTML = '';
  draft.slots.forEach((slot, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'lit-slot';
    const label = document.createElement('label');
    label.textContent = `词槽 ${i + 1}：${slot.cn}`;
    wrap.appendChild(label);
    const en = document.createElement('input');
    en.value = slot.en.join(' OR ');
    en.dataset.slot = String(i);
    en.addEventListener('input', () => {
      // 行内编辑实时反映到确认稿检索式（词槽间 AND，同槽 OR）
      const terms = en.value.split(/\s+OR\s+/i).map((x) => x.trim()).filter(Boolean);
      lit.draft.slots[i].en = terms.length ? terms : [slot.en[0]] || [''];
      syncLitQuery();
    });
    wrap.appendChild(en);
    slotsBox.appendChild(wrap);
    if (i < draft.slots.length - 1) {
      const rel = document.createElement('div');
      rel.className = 'frow lit-rel';
      const lab = document.createElement('label');
      lab.textContent = '布尔关系';
      rel.appendChild(lab);
      const sel = document.createElement('select');
      sel.dataset.rel = String(i);
      for (const op of ['AND', 'OR']) {
        const o = document.createElement('option');
        o.value = op;
        o.textContent = op;
        sel.appendChild(o);
      }
      sel.value = draft.relations[i] || 'AND';
      sel.addEventListener('change', () => {
        lit.draft.relations[i] = sel.value;
        syncLitQuery();
      });
      rel.appendChild(sel);
      slotsBox.appendChild(rel);
    }
  });
  syncLitQuery();
  $('litConfirmState').textContent = '尚未确认——确认前不会发起 PubMed 查询';
  $('litRunBtn').disabled = true;
  $('litRunState').textContent = '未确认检索式';
}

/* 确认稿检索式同步（行内编辑后重算；Q 由服务端同款装配规则在前端镜像）。 */
function syncLitQuery() {
  if (!lit.draft) return;
  const groups = lit.draft.slots.map((s) => s.en);
  let q = `(${groups[0].map((t) => `"${t.replace(/"/g, '')}"[Title/Abstract]`).join(' OR ')})`;
  lit.draft.relations.forEach((op, i) => {
    q = `(${q} ${op} (${groups[i + 1].map((t) => `"${t.replace(/"/g, '')}"[Title/Abstract]`).join(' OR ')}))`;
  });
  lit.draft.query = q;
  $('litQuery').value = q;
}

/* 确认检索式：确认前绝不发查询（纪律红线）；确认后才解锁执行按钮。 */
function litConfirm() {
  if (!lit.draft) return;
  const q = $('litQuery').value.trim();
  if (!q) {
    showToast('检索式为空，无法确认');
    return;
  }
  lit.confirmed = true;
  $('litConfirmState').textContent = '✓ 已确认——可执行 PubMed 查询';
  $('litRunBtn').disabled = false;
  $('litRunState').textContent = '已确认检索式';
  showToast('检索式已确认：现在可以执行 PubMed 查询');
}

/* 执行查询：{ query, confirmed:true } → N / B / share / 三档结论 / 候选文献 / 邻近主题。 */
async function litExecute() {
  if (!lit.confirmed) {
    showToast('请先确认检索式（确认前绝不发查询）');
    return;
  }
  const btn = $('litRunBtn');
  const stateEl = $('litRunState');
  btn.disabled = true;
  stateEl.textContent = '查询 PubMed 中…（≤3 次/秒限速内）';
  try {
    const topic = $('litTopic').value.trim();
    const res = await fetch('/api/lit-execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: lit.draft.query,
        confirmed: true,
        topic,
        primaryTerm: lit.draft.slots.at(0)?.en.at(0) || '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    lit.result = data;
    renderLitResult(data);
    stateEl.textContent = `查询完成（${data.retrievedAt}）`;
  } catch (err) {
    stateEl.textContent = `查询未完成：${err.message}`;
    showToast(`查询未完成（不是零命中）：${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

/* 结果渲染：检索式/N/B/share/三档/候选文献/邻近主题/检索时间与限制（纪律要求随附）。 */
function renderLitResult(data) {
  const box = $('litResult');
  box.hidden = false;
  $('litRQuery').value = data.query;
  $('litRBQuery').value = data.bQuery || '';
  $('litRN').value = String(data.totalResults);
  $('litRB').value = data.b == null ? (data.level === 'indeterminate' ? '未读到结果' : '未查询/不适用') : String(data.b);
  $('litRShare').value = data.share ? `${data.share.decimal.toFixed(3)}（${data.share.percent}）` : '不适用';
  $('litRTier').value = data.tier || '';
  $('litRAt').value = data.retrievedAt;
  $('litRLimit').textContent = (data.limitations || []).join(' ');
  const fail = $('litRFail');
  if (data.failure) {
    fail.hidden = false;
    fail.textContent = `部分步骤未完成：${data.failure.message}——失败不是零命中，请人工复核`;
  } else {
    fail.hidden = true;
  }
  const arts = $('litRArticles');
  arts.innerHTML = '';
  (data.topArticles || []).forEach((a) => {
    const p = document.createElement('p');
    p.className = 'lit-article';
    p.textContent = `PMID:${a.pmid}｜${a.title}${a.journal ? `｜${a.journal}${a.year ? ` ${a.year}` : ''}` : ''}`;
    arts.appendChild(p);
  });
  if (!(data.topArticles || []).length) {
    arts.textContent = data.b > 0 ? '候选文献摘要未读到（失败不是零命中）' : '按规则未读取候选文献';
  }
  const seeds = $('litRSeeds');
  seeds.textContent = data.seedUnresolved
    ? '主题未解析出英文种子词（中文主题不在精选对照表内）：邻近主题候选未生成'
    : (data.candidateTopics || []).join('、') || '候选文献未提供可提取的种子词';
}

/* 一键把结论插入右侧编辑器（普通文本，无绿色；含检索时间与参数——纪律要求）。 */
async function litInsertResult() {
  const data = lit.result;
  if (!data) return;
  switchLitView(false);
  const fname = sanitizeFilename(state.docFilename);
  const summary =
    `【文献计量调研】检索时间：${data.retrievedAt}；检索式：${data.query}；` +
    `PubMed 总量 N=${data.totalResults}；` +
    (data.b == null
      ? `计量词组检索：${data.level === 'indeterminate' ? '已发出未取得结果' : '未执行（按规则不适用）'}；`
      : `计量词组检索 B=${data.b}，share=${data.share ? `${data.share.decimal.toFixed(3)}（${data.share.percent}）` : '不适用'}；`) +
    `结论：${data.tier}。${(data.limitations || []).join(' ')}`;
  const doc = $('editorDoc');
  doc.focus();
  document.execCommand('insertHTML', false, `<p>${summary.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`);
  updateWordCount();
  showToast(fname ? `已插入编辑器（保存时将按「${fname}.docx」下载）` : '已插入编辑器');
}

/* 点「生成方案」：POST /api/generate → 落盘 output/ → 右栏打开 WordCraft 送入文档。 */
async function startGeneration() {
  const t = selectedTemplate();
  if (!t) return;
  const genBtn = $('genBtn');
  const genNote = $('genNote');
  genBtn.disabled = true;
  genNote.hidden = false;
  genNote.textContent = '生成中…';
  try {
    const cells = effectiveCells(t);
    const byKey = cellValuesByKey();
    const values = {};
    const exposures = {}; // { slot1: blockId, slot2: blockId }（仅非空选择）
    const blockById = new Map(state.exposureBlocks.map((b) => [b.id, b]));
    cells.forEach((c) => {
      const raw = byKey[c.key] ?? '';
      if (c.exposureSlot) {
        // 暴露下拉：值=标准件 id；亮点句填指标名（inline），槽位 id 随请求送服务端换标准件全文
        const blk = raw ? blockById.get(raw) : null;
        values[c.param] = blk ? blk.inline : '';
        if (blk) exposures[c.exposureSlot] = blk.id;
      } else {
        values[c.param] = raw;
      }
    });
    // 迭代10：数据集组 → 组键=完整条目数组（含首条），供生成层展开编号行
    const extras = datasetExtraValues();
    for (const [groupKey, extraArr] of Object.entries(extras)) {
      const baseCell = cells.find((c) => datasetCellGroup(c.param) === groupKey);
      if (!baseCell) continue;
      const baseVal = String(values[baseCell.param] || '').trim();
      values[groupKey] = [baseVal, ...extraArr].filter((x) => x.length > 0);
    }
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: t.id,
        values,
        exposures: Object.keys(exposures).length ? exposures : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.outputFile = data.file;
    // STEP 3（并入指令 2026-11-23）：文件名有值 → 清洗后作为下载文件名并自动触发下载；
    // 未填 → 回落服务端自动命名（模板名-时间戳）。落盘留存照旧（下载是前端触发）。
    const fname = sanitizeFilename(state.docFilename);
    const fallbackName = decodeURIComponent(String(data.file).split('/').pop() || '');
    const dlName = fname ? `${fname}.docx` : fallbackName;
    genNote.textContent = `已生成 ${tplTitle(t)}（${data.bytes.toLocaleString()} 字节），已触发下载（${dlName}），编辑器加载中…`;
    updateDlLink();
    await triggerDownload(data.file, dlName);
    openEditor(data.file, `${tplTitle(t)}.docx`, 'generated');
    updateGen(); // 恢复按钮可用（必填仍齐），允许改参后再次生成
  } catch (err) {
    genNote.textContent = `生成失败：${err.message}`;
    updateGen();
  }
}

/* 右栏载入文档到阉割版编辑器（docx→HTML，editor.js 往返内核）。
   mode='template' 模板原文预览（保存被忽略）/ 'generated' 生成产物（保存回传落盘）。 */
async function openEditor(file, name, mode = 'generated') {
  state.previewMode = mode;
  $('planEmpty').hidden = true;
  $('editorHost').hidden = false;
  $('editorBadge').textContent = mode === 'template' ? '模板原文预览 · 绿色=待程序替换字段' : '';
  $('editorBadge').hidden = mode !== 'template';
  $('editorSaveBtn').hidden = mode !== 'generated';
  updateDlLink();
  const status = $('editorStatus');
  status.textContent = '文档加载中…';
  try {
    const buf = await (await fetch(file)).arrayBuffer();
    const { html } = await docxToEditorHtml(buf);
    $('editorDoc').innerHTML = html;
    buildSyncRegistry(); // 表单⇄编辑器联动登记簿（.hl 跨度/槽段按加载态登记）
    // 修复③（2026-11-23）：打开编辑器后立即补一次全量同步——把打开前已填的表单值
    // 补进文档（预览即所见）；防抖与选区保护照旧。
    scheduleEditorSync();
    updateWordCount();
    syncEditorToolbar();
    status.textContent =
      mode === 'template'
        ? '模板原文已打开——绿色为待程序替换字段；填写参数点「生成方案」后生成可保存的方案。'
        : '方案已生成并打开——工具栏即可编辑（所见即所得），「保存」即回传落盘。';
  } catch (err) {
    $('editorDoc').innerHTML = '';
    updateWordCount();
    status.textContent = `文档加载失败：${err.message}`;
  }
}

function updateDlLink() {
  const a = $('dlLink');
  if (state.outputFile && state.previewMode === 'generated') {
    a.href = `${state.outputFile}?t=${Date.now()}`; // 绕过缓存，保存后立即取到新字节
    a.hidden = false;
  } else {
    a.hidden = true; // 模板预览态无产物可下，诚实隐藏
  }
}

/* 编辑保存：编辑器 HTML → docx（editor.js 往返）→ /api/save 落盘同一 output/ 文件并刷新下载。
   模板原文预览态忽略保存（防覆盖生成产物语义），只提示（canSavePreview 红线）。 */
async function saveEditorDoc() {
  const status = $('editorStatus');
  if (!canSavePreview(state.previewMode)) {
    status.textContent = '模板预览不保存——填写参数点「生成方案」后再编辑保存。';
    return;
  }
  try {
    if (!state.outputFile) throw new Error('没有已生成的产物文件');
    const docx = await editorHtmlToDocx($('editorDoc').innerHTML);
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: state.outputFile, data: bytesToBase64(docx) }),
    });
    const out = await res.json();
    if (!res.ok || !out.ok) throw new Error(out.error || `HTTP ${res.status}`);
    updateDlLink();
    status.textContent = `已保存并落盘（${out.bytes.toLocaleString()} 字节）——「下载」已更新。`;
    // STEP 3 并入（2026-11-23）：文件名有值时保存后同样触发下载（顺带支持口径）
    const fname = sanitizeFilename(state.docFilename);
    if (fname) await triggerDownload(state.outputFile, `${fname}.docx`);
  } catch (err) {
    status.textContent = `保存回传失败：${err.message}`;
  }
}

/* ---------- 迭代 6：中右栏可拖动分隔 ---------- */

/* 把当前比例落成预览列宽（CSS 变量 --split-w）。
   口径：ratio = 预览px / 视口px；clampSplitRatio 保证 [360px, 70%vw]；
   另保表单列最小 430px（超出时以表单优先），避免拖出溢出布局。
   窄屏堆叠布局移除变量交给媒体查询。 */
function previewWidthPx() {
  const app = document.querySelector('.app');
  const vw = document.documentElement.clientWidth;
  const rect = app.getBoundingClientRect();
  const byRatio = clampSplitRatio(state.splitRatio, vw) * vw;
  const formMin = 430; // 与 styles.css 表单列 minmax(430px,1fr) 同口径
  const maxPx = Math.max(rect.width - 218 - formMin, SPLIT_MIN_PX); // 218 = 左栏 212 + 分隔条 6
  return Math.round(Math.min(byRatio, maxPx));
}

function applySplit() {
  const app = document.querySelector('.app');
  if (!app) return;
  if (window.matchMedia('(max-width: 1200px)').matches) {
    app.style.removeProperty('--split-w');
    return;
  }
  app.style.setProperty('--split-w', `${previewWidthPx()}px`);
}

/* 分隔条接线：按住拖动实时调宽（拖动中禁选字、iframe 不吞事件）、
   松手存 localStorage、双击恢复默认并清记录、窗口缩放重新钳制。 */
function wireSplitter() {
  const splitter = $('splitter');
  const app = document.querySelector('.app');
  let dragging = false;
  const loaded = loadSplitRatio(localStorage);
  state.splitRatio = loaded ?? DEFAULT_SPLIT_RATIO;
  applySplit();

  splitter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    document.body.classList.add('dragging');
    splitter.setPointerCapture(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const vw = document.documentElement.clientWidth;
    const w = Math.max(vw - e.clientX, 0); // 预览右缘到视口右缘
    state.splitRatio = clampSplitRatio(w / vw, vw);
    applySplit();
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging');
    saveSplitRatio(localStorage, state.splitRatio);
  });
  splitter.addEventListener('dblclick', () => {
    state.splitRatio = DEFAULT_SPLIT_RATIO;
    localStorage.removeItem(SPLIT_STORAGE_KEY);
    applySplit();
    showToast('预览宽度已恢复默认');
  });
  window.addEventListener('resize', applySplit);
  // 跨过 1200px 断点时必触发（部分环境模拟视口不派发 resize，此监听兜底）
  window.matchMedia('(max-width: 1200px)').addEventListener('change', applySplit);
}

/* ---------- 事件接线 ---------- */
function wire() {
  ['fType', 'fSource'].forEach((id) => {
    $(id).addEventListener('change', (e) => {
      state.filters[id === 'fType' ? 'type' : 'source'] = e.target.value;
      renderGrid();
    });
  });
  $('fName').addEventListener('input', (e) => {
    state.filters.query = e.target.value;
    renderGrid();
  });

  $('genBtn').addEventListener('click', startGeneration);
  const syncLedgerBtn = $('syncLedgerBtn');
  if (syncLedgerBtn) syncLedgerBtn.addEventListener('click', refreshLedger);
  wireEditorToolbar();
  wireSplitter();

  // STEP 3 文件名填写项（并入指令 2026-11-23；清洗在使用处做，输入原样留存）
  const df = $('docFilename');
  if (df)
    df.addEventListener('input', (e) => {
      state.docFilename = e.target.value;
      state.filenameDirty = true; // 手改保护：同模板内不再自动预填覆盖
    });

  // 调研板块 · 文献计量学（DS-调研一期）
  const litTopicEl = $('litTopic');
  if (litTopicEl)
    litTopicEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') litDraft();
    });
  const litDraftBtn = $('litDraftBtn');
  if (litDraftBtn) litDraftBtn.addEventListener('click', litDraft);
  const litConfirmBtn = $('litConfirmBtn');
  if (litConfirmBtn) litConfirmBtn.addEventListener('click', litConfirm);
  const litRunBtn = $('litRunBtn');
  if (litRunBtn) litRunBtn.addEventListener('click', litExecute);
  const litInsertBtn = $('litInsertBtn');
  if (litInsertBtn) litInsertBtn.addEventListener('click', litInsertResult);

  document.querySelectorAll('.nav[data-nav]').forEach((nav) => {
    nav.addEventListener('click', () => {
      if (nav.dataset.nav === '方案答疑') {
        // 方案答疑由 qa.js 接管；这里只负责退出文献/分析视图（qa-mode CSS 会隐藏其余栏）
        const app = document.querySelector('.app');
        if (app) app.classList.remove('lit-mode');
        const lm = $('litMain');
        if (lm) lm.hidden = true;
        const mm = $('mimicMain');
        if (mm) mm.hidden = true;
        const fm = $('faersMain');
        if (fm) fm.hidden = true;
        if (app) {
          app.classList.remove('mimic-mode');
          app.classList.remove('faers-mode');
        }
        return;
      }
      if (nav.dataset.nav === '文献计量学调研') return; // 已单独接线（下方）
      if (nav.dataset.nav === 'MIMIC 数据分析') return; // 已单独接线（下方）
      if (nav.dataset.nav === 'FAERS 药物安全') return; // 已单独接线（下方）
      showToast(`未接通：${nav.dataset.nav}——当前页面「方案设计」「文献计量学调研」「MIMIC 数据分析」「FAERS 药物安全」可用`);
    });
  });

  const litNav = document.querySelector('.nav[data-nav="文献计量学调研"]');
  if (litNav)
    litNav.addEventListener('click', (e) => {
      e.preventDefault();
      switchLitView(true);
    });
  const designNav = $('navDesign');
  if (designNav)
    designNav.addEventListener('click', () => { switchLitView(false); switchMimicView(false); }); // 与 qa.js 的 design 切换并存，兼容不冲突
  const mimicNav = document.querySelector('.nav[data-nav="MIMIC 数据分析"]');
  if (mimicNav)
    mimicNav.addEventListener('click', (e) => {
      e.preventDefault();
      switchLitView(false);
      switchMimicView(true);
    });
  const faersNav = document.querySelector('.nav[data-nav="FAERS 药物安全"]');
  if (faersNav)
    faersNav.addEventListener('click', (e) => {
      e.preventDefault();
      switchLitView(false);
      switchMimicView(false);
      switchFaersView(true);
    });
}

/* AI 按钮本轮未接通：点击后短暂显示进行中，随后恢复并给出灰色说明，不产生任何内容。 */
function wireUnwiredAiButton(btn, busyText) {
  const original = btn.textContent;
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = busyText;
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = original;
      const note = $('aiNote');
      note.textContent = 'AI 能力待接通：本轮只交付前端，按钮不产生真实结果';
      note.hidden = false;
    }, 800);
  });
}

/* ---------- 台账口径应用（启动与「刷新台账」按钮共用同一段） ----------
   2026-11-24 工单（业主裁定 A+B）：init 与刷新按钮都走 applyActivityTags，
   避免两处口径分叉。台账可用：研究类型=套路大类、数据方向=活动标签；
   不可用：退回硬编码老选项。两下拉原选择若仍在新选项里则保留，否则回落「全部」。 */
function applyActivityTags(td) {
  state.activityTags =
    td && td.available === true && Array.isArray(td.tags) && td.tagsById
      ? {
          tags: td.tags.filter((x) => x && x.label),
          tagsById: td.tagsById,
          categories: Array.isArray(td.categories) ? td.categories : [],
          categoriesById: td.categoriesById || {},
          admittedIds: Array.isArray(td.admittedIds) ? td.admittedIds : null,
        }
      : null;
  // 工单+补充：STEP1 两个筛选——台账可用时研究类型=套路大类、数据方向=活动标签
  // （全部+各值+计数，均为台账动态生成）；台账不可用（未同步）双双降级硬编码老选项，不硬造。
  if (state.activityTags) {
    populateSelect($('fType'), [
      { key: 'all', label: '全部' },
      ...state.activityTags.categories.map((t) => ({
        key: t.label,
        label: t.label,
        count: t.count,
      })),
    ]);
    populateSelect($('fSource'), [
      { key: 'all', label: '全部' },
      ...state.activityTags.tags.map((t) => ({ key: t.label, label: t.label, count: t.count })),
    ]);
    const fSourceLabel = $('fSourceLabel');
    if (fSourceLabel) {
      // P0 二次热修（2026-11-23）：只改首个文本节点的 nodeValue——textContent 赋值会清空
      // 全部子节点，历史上曾因此抹掉内嵌的 fSource 下拉（结构已根治为兄弟节点，此处双保险）
      const tn = fSourceLabel.childNodes[0];
      if (tn && tn.nodeType === 3) tn.nodeValue = '活动标签';
      else fSourceLabel.prepend(document.createTextNode('活动标签'));
    }
  } else {
    populateSelect($('fType'), TYPE_CATEGORIES);
    populateSelect($('fSource'), SOURCE_OPTIONS);
  }
  state.filters.type = restoreSelectValue($('fType'), state.filters.type);
  state.filters.source = restoreSelectValue($('fSource'), state.filters.source);
}

function restoreSelectValue(sel, value) {
  const has = Array.from(sel.options).some((o) => o.value === value);
  sel.value = has ? value : 'all';
  return sel.value;
}

/* 「刷新台账」按钮：服务端重拉飞书台账 → 前端重取口径 → 重绘 STEP1。
   失败如实报错，不动现有清单（不清空、不假装成功）。 */
async function refreshLedger() {
  const btn = $('syncLedgerBtn');
  if (!btn || btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '刷新中…';
  try {
    const res = await fetch('/api/sync-ledger', { method: 'POST' });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok !== true) {
      throw new Error((data && data.error) || `HTTP ${res.status}`);
    }
    const td = await fetch('/api/activity-tags')
      .then((r) => r.json())
      .catch(() => null);
    applyActivityTags(td);
    renderGrid();
    showToast(
      `台账已刷新：${data.rowCount} 行，已标准化 ${data.standardizedRows} 条，可显示 ${data.admittedIds.length} / ${data.total} 个套路`
    );
  } catch (err) {
    showToast(`台账刷新失败：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/* ---------- 启动 ---------- */
async function init() {
  // 三个数据源与 manifest 并行取：任一失败各自降级（不崩、不连坐）
  const blocksP = fetch('/api/exposure-blocks')
    .then((r) => r.json())
    .catch(() => null);
  const compP = fetch('/api/companion-fields')
    .then((r) => r.json())
    .catch(() => null);
  const tagsP = fetch('/api/activity-tags')
    .then((r) => r.json())
    .catch(() => null);
  // 清单失败不再提前 return（并入排查 2026-11-23：早退会吞筛选填充——用户报「选不了」的
  // 次要根因）；网格/STEP2 依赖清单，失败时置标志后跳过渲染，两个筛选照常可用。
  let listOk = false;
  try {
    const res = await fetch('/api/manifest');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.list = await res.json();
    listOk = true;
  } catch (err) {
    $('tplCount').textContent = '清单加载失败';
    showToast(`清单加载失败：${err.message}`);
  }
  try {
    const bd = await blocksP;
    state.exposureBlocks =
      bd && bd.available === true && Array.isArray(bd.blocks) && bd.blocks.length
        ? bd.blocks.filter((b) => b && b.id && b.inline)
        : [];
  } catch {
    state.exposureBlocks = [];
  }
  try {
    const cd = await compP;
    state.companions = cd && cd.companions && typeof cd.companions === 'object' ? cd.companions : {};
  } catch {
    state.companions = {};
  }
  applyActivityTags(await tagsP.catch(() => null));
  // 中检修复（2026-11-23）：网格渲染前移——manifest 成功即出网格（不再被后续阶段异常
  // 卡「清单加载中」）；wire/后续阶段异常由 init().catch 可视化上报，不再静默吞掉。
  if (listOk) renderGrid();
  wire();
  if (!listOk) return; // 清单失败：两个筛选已填充可用，网格/STEP2 无清单不可渲染
  renderSelection();
}

if (typeof document !== 'undefined') {
  init().catch((err) => {
    // 中检修复（2026-11-23）：init 任一阶段异常可视化（不再静默卡「清单加载中」）
    const el = $('tplCount');
    if (el) el.textContent = '页面初始化异常';
    console.error('[init]', err);
    showToast(`页面初始化异常：${err.message}`);
  });
}
