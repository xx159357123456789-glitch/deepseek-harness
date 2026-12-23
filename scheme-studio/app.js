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
import { MR_MARKER, GTEX_MARKER } from './mr-fields.js';
import { buildMrField, mrRequestFields, bindMrGeneratedPreview } from './mr-ui.js';
import { FIELD_CONTRACTS } from './field-contracts.js';
import { promptDatasetReview, createDatasetReviewController } from './dataset-review-ui.js';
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
import { renderFaers, createFaersState } from './faers-ui.js';
import {
  composeFill,
  canGeneratePhenotype,
  fetchJsonWithTimeout,
  PHENOTYPE_REQUEST_TIMEOUT_MS,
  englishTermOf,
  recheckSignatureOf,
  phenotypeFillGate,
  PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS,
  PHENOTYPE_RECHECK_MAX_ITEMS,
} from './phenotype-screen.mjs';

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
  datasetSelections: new Map(),
  templateRevision: 0,
  outputFile: null, // /output/<文件名>（本次生成产物，编辑器保存回写同文件）
  splitRatio: DEFAULT_SPLIT_RATIO, // 预览区宽度占比（迭代 6，可拖动分隔）
  previewMode: null, // 'template' 模板原文预览 | 'generated' 生成产物 | null
  exposureBlocks: [], // 暴露标准件清单（{id, inline}）；空数组=库不可用，暴露字段退回文本输入
  companions: {}, // 英文名伴随计划（模板id → {plans:[{marker,host,hosts,spots}…]}；旧形状单计划对象兼容）；空=无伴随，独立行
  activityTags: null, // {tags:[{label,count}], tagsById, categories, categoriesById, admittedIds}
  editorSync: {
    // 表单⇄编辑器实时联动（并入指令 2026-11-23）
    spans: new Map(), // param → { span, marker }（加载时从 .hl 跨度登记；已填值跨度仍按登记簿归属）
    slots: new Map(), // slotNo → { p, originalHtml }（⟦槽:暴露因素N⟧ 段落登记）
    debouncer: createDebouncer(300), // 表单输入防抖 300ms（口径值）
  },
  mimicState: null, // MIMIC 原版复制层状态（首次进入时动态加载 mimic-original/main.js 挂载）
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
  '[数据集]': '数据集',
  [MR_MARKER]: 'MR结局数据集（两个）',
  [GTEX_MARKER]: 'GTEx组织（多选）',
  '[单细胞数据集]': '单细胞数据集',
  '[转录组数据集]': '转录组数据集',
  '[疾病英文名]': '疾病英文名',
  '[疾病2英文名]': '疾病 2 英文名',
  '[表型英文名]': '表型英文名',
  '[肿瘤英文名]': '肿瘤英文名',
  '[毒物英文名]': '毒物英文名',
  '[中药英文名]': '中药英文名',
  '[药物英文名]': '药物英文名',
  '[商品名]': '商品名',
  '[通用名]': '通用名',
  // STEP 2 的「个数键不成格」已废除（工单 2026-11-26）：计数键回归必填格。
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
  '[疾病英文名]': 'generic',
  '[疾病2英文名]': 'generic',
  '[表型英文名]': 'generic',
  '[肿瘤英文名]': 'generic',
  '[毒物英文名]': 'generic',
  '[中药英文名]': 'generic',
  '[药物英文名]': 'generic',
  '[数据集]': ['transcriptome'],
  [MR_MARKER]: ['mr'],
  [GTEX_MARKER]: ['mr'],
  '[单细胞数据集]': ['singlecell'],
  '[转录组数据集]': ['transcriptome'],
  '[TCGA-疾病]': ['transcriptome'],
  '[某一组织]': ['transcriptome'],
  '[组织]': ['transcriptome'],
  // 拆分英文名语义（工单 2026-11-26）+ 槽位重做：训练/验证集槽按模板命中方法组归组
  // （单细胞类模板→singlecell；肿瘤/转录组类模板的 GEO 验证队列槽→transcriptome）
  '[训练集 1个]': ['singlecell', 'transcriptome'],
  '[验证集 1个]': ['singlecell', 'transcriptome'],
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
  // 拆分英文名语义（工单 2026-11-26）：命名数据集主标记自成一组（与 [数据集] 同权）
  const named = s.match(/^\[(单细胞|转录组)数据集\]$/);
  if (named) return `[${named[1]}数据集]`;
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
  const named = s.match(/^\[(单细胞|转录组)数据集\]$/);
  if (named) return { key: `[${named[1]}数据集]`, kind: 'single', label: `${named[1]}数据集` };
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

export function surveyTargets(blocks) {
  const targets = [];
  for (const block of blocks || []) {
    for (const [role, key] of Object.entries(block.groups || {})) {
      if (!key || targets.some((t) => t.key === key)) continue;
      const disease = /^\[(疾病\d+)/.exec(key)?.[1];
      const label = role === 'all' ? block.label : `${disease ? disease + ' · ' : ''}${role === 'train' ? '训练集' : '验证集'}（bulk 转录组）`;
      targets.push({ key, label, sampleType: surveySampleTypeOf({ key, label }) });
    }
  }
  return targets;
}

export function planSurveyFill(picks, { groups, targets, existing = {} } = {}) {
  const out = {};
  const add = (gk, text, gse) => {
    const have = existing[gk] || [];
    // 按编号去重：existing 行是拼装文本，编号必在其中
    if (have.some((x) => String(x).includes(gse))) return;
    const planned = out[gk] || [];
    if (planned.some((x) => x.includes(gse))) return; // 同轮勾选重复（含跨组改选）也只回填一次
    out[gk] = [...planned, text];
  };
  for (const p of picks || []) {
    if (!p || !p.gse) continue;
    const entry = normalizeDatasetEntry(p); // 整行元数据随勾选走（缺失字段如实留空）
    const text = assembleDatasetRow(entry); // 拼装为业主格式：编号（物种，组织，分组描述，测序类型）
    if (targets) {
      if (targets.some((t) => t.key === p.pick)) add(p.pick, text, entry.gse);
      continue;
    }
    if (groups && groups.all) {
      if (p.pick !== 'none') add(groups.all, text, entry.gse);
      continue;
    }
    if (p.pick === 'train' && groups && groups.train) add(groups.train, text, entry.gse);
    else if (p.pick === 'val' && groups && groups.val) add(groups.val, text, entry.gse);
  }
  return out;
}

/* ---------- 数据集条目规整（调研结果 → 拼装行的中间形状） ----------
   条目对象契约：{ gse, species, tissue, groups, seqType, seqTech, disease, curated }；
   confirmed 五件套判定随五项徽章废除而退役，仅保留字段规整供拼装用。 */

/** 纯函数：任意行形状 → 条目对象（字段规整）。 */
export function normalizeDatasetEntry(row) {
  const r = row || {};
  const one = (v) => String(v == null ? '' : v).trim();
  return {
    gse: one(r.gse),
    species: one(r.species),
    tissue: one(r.tissue),
    groups: one(r.groups),
    seqType: one(r.seqType),
    seqTech: one(r.seqTech),
    disease: one(r.disease),
    curated: r.curated === true,
  };
}

/** 纯函数（DOM 只读）：表单当前数据集行 → { 组键: [整行拼装文本数组] }（行序=base+extras）。
    生成请求（datasets 字段）与预览联动共用同一取数口径；行文本逐字上报，不拆字段。 */
function collectDatasetRows() {
  const out = {};
  document.querySelectorAll('#cellGroups .ds-rows').forEach((el) => {
    const gk = el.dataset.group;
    if (!gk) return;
    const rows = [];
    Array.from(el.querySelectorAll('.ds-row')).forEach((row) => {
      const input = row.querySelector(DS_MAIN_INPUT_SELECTOR);
      const v = String((input && input.value) || '').trim();
      if (!v) return;
      rows.push(v);
    });
    if (rows.length) out[gk] = rows;
  });
  return out;
}

/* ---------- 数据集槽位重做（工单 item 37 · 2026-11-26） ----------
   行 = 整行拼装文本「编号（物种，组织，分组描述，测序类型）」，格式基准（逐字对齐）：
   GSE57338（人，左心室，177例心力衰竭样本（95例缺血性心力衰竭+82例特发性扩张性心肌病心力衰竭）+136例未衰竭对照，转录组高通量）
   物种/组织/分组/测序类型不再单独成格（五项徽章机制随工单废除）；测序类型是
   括号内最后一节。AI 调研回填同一格式。 */

/** 纯函数：调研/精选条目 → 整行拼装文本。四节按序拼、空节连逗号一起略去；
    四节全空 → 仅编号。分隔符=中文逗号（与业主样例逐字一致）。 */
export function assembleDatasetRow(entry) {
  const e = normalizeDatasetEntry(entry);
  const seq = [e.seqType, e.seqTech].filter(Boolean).filter((s, i, a) => !a.some((other, j) => i !== j && other.toLowerCase().includes(s.toLowerCase()) && (other.length > s.length || j < i))).join(' / ');
  const parts = [e.species, e.tissue, e.groups, seq].filter((x) => String(x).trim() !== '');
  return parts.length ? `${e.gse}（${parts.join('，')}）` : e.gse;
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

/* 拆分英文名语义（工单 2026-11-26）：语义化英文标记 → 宿主参数名登记簿。
   标记名即宿主语义，宿主不靠正文推导（与模板拆 key 一一对应）；
   旧名 [英文名] 保留正文推导（单宿主模板与 FAERS 同值位仍在用）。 */
export const ENGLISH_MARKER_HOSTS = {
  '[疾病英文名]': '疾病',
  '[疾病2英文名]': '疾病2',
  '[表型英文名]': '表型',
  '[肿瘤英文名]': '肿瘤',
  '[毒物英文名]': '毒物',
  '[中药英文名]': '中药',
  '[药物英文名]': '药物',
};

/** 纯函数：模板正文纯文本 + 指定标记 → 该标记各出现点的宿主参数名数组（无宿主为 null）。
    与旧版 yingwenHostsOfDocText 同一推导规则（向前 60 字符找最近 {{X}}，间隔只允许
    （）()、：:、空格、顿号），标记参数化以便语义标记复用同一把尺子。 */
export function hostsOfDocText(docText, marker) {
  const text = String(docText || '');
  const mk = String(marker || '');
  if (!mk) return [];
  const out = [];
  let idx = 0;
  for (;;) {
    const at = text.indexOf(mk, idx);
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

/** 纯函数：模板正文纯文本 → [英文名] 各出现点的宿主参数名数组（无宿主为 null）。 */
export function yingwenHostsOfDocText(docText) {
  return hostsOfDocText(docText, COMPANION_MARKER);
}

/** 纯函数：宿主列表 → 伴随计划（host=文档序首个宿主；hosts=去重宿主如实披露；spots=出现点数）。
    一个标记值会填入全部同名出现点（生成层单标记语义）；拆 key 后同模板各宿主各有一条计划。 */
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

/** 纯函数：语义英文标记 + 出现点数 → 伴随计划（宿主=登记簿，非正文推导）。 */
export function companionPlanForMarker(marker, spots) {
  const host = ENGLISH_MARKER_HOSTS[String(marker || '')];
  if (!host) return null;
  return { marker: String(marker), host, hosts: [host], spots: Math.max(1, Number(spots) || 1) };
}

/** 纯函数：模板正文纯文本 + 清单 aiMarkers（+curlyVars）→ 全部英文伴随计划数组。
    语义标记（[疾病英文名] 等）宿主取登记簿；登记簿宿主未在该模板登记（如双疾病模板的
    疾病位实为 {{疾病1}}）→ 回退正文推导宿主，保证表单必有宿主格可挂；
    旧名 [英文名] 恒按正文推导。 */
export function companionPlansOfDocText(docText, declaredAiMarkers, declaredCurlyVars) {
  const text = String(docText || '');
  const aiMarkers = Array.isArray(declaredAiMarkers) ? declaredAiMarkers : [];
  const curlyVars = Array.isArray(declaredCurlyVars) ? declaredCurlyVars : [];
  const plans = [];
  for (const marker of aiMarkers) {
    if (!ENGLISH_MARKER_HOSTS[marker]) continue;
    const hosts = hostsOfDocText(text, marker);
    const spots = hosts.length;
    if (spots <= 0) continue;
    const registryHost = ENGLISH_MARKER_HOSTS[marker];
    const host = curlyVars.includes(registryHost)
      ? registryHost
      : hosts.find((h) => h) || registryHost;
    plans.push({ marker, host, hosts: [host], spots });
  }
  if (aiMarkers.includes(COMPANION_MARKER)) {
    const plan = companionPlanOf(yingwenHostsOfDocText(text));
    if (plan) plans.push(plan);
  }
  return plans;
}

/** 纯函数：参数格子 + 伴随计划 → { hostCell, markerCell }（宿主格缺失 → null 维持独立行）。 */
export function companionPairOf(cells, plan) {
  if (!plan || !plan.host) return null;
  const cellsArr = cells || [];
  const hostCell = cellsArr.find((c) => c.param === plan.host);
  const markerCell = cellsArr.find((c) => c.param === plan.marker);
  return hostCell && markerCell ? { hostCell, markerCell } : null;
}

/** 纯函数：参数格子 + 伴随计划数组 → 配对数组（宿主格缺失的计划过滤掉）。
   plans 兼容旧形状：单个计划对象自动包成数组。 */
export function companionPairsOf(cells, plans) {
  const arr = Array.isArray(plans) ? plans : plans ? [plans] : [];
  return arr.map((p) => companionPairOf(cells, p)).filter(Boolean);
}

/* ---------- 模板全部待填参数（curlyVars+userMarkers+aiMarkers）逐一成格，顺序 = 参数顺序。
   无遗漏（此前被忽略的 疾病1/疾病2 等全部出格）、无自创（格子必有参数依据）。
   数据集槽位重做（工单 item 37 · 2026-11-26）：「数据集个数」概念整体废除——
   计数位实为数据集槽位，已随模板手术改为组主标记（DATASET_COUNT_PARAMS、
   isDatasetCountParam、子字段登记/成格排除一并删除；此前「回归必填格」的
   过渡口径由本单取代）。数据集组由组行渲染分支承载（datasetCellGroup）。 */

/* 数据集主输入唯一选择器（缺陷修复 2026-11-25：数据集条数与 AI 回填只认主输入）。
   稳定标识约定：主输入 data-role="base"|"extra"；其余输入永不入数据集池——
   任何 .ds-rows 上的宽泛 querySelectorAll('input') 都会把非数据集输入误当
   数据集条目（条数翻倍），一律禁用。 */
const DS_MAIN_INPUT_SELECTOR = 'input[data-role="base"],input[data-role="extra"]';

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
  return params
    .map(({ param, source }, idx) => {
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
    const contract = FIELD_CONTRACTS[id]?.fields[param] || {};
    return {
      key: `p${idx}.${param}`,
      name: ((datasetCellGroup(param) || ['[id]', '[pmid]', '[TCGA-疾病]'].includes(param)) && contract.label) || PARAM_NAME_MAP[param] || datasetCellName(param) || param,
      displayName: contract.label,
      authority: contract.authority,
      hint: contract.hint,
      survey: contract.survey,
      param,
      aiDraft: contract.aiDraft ?? source === 'ai',
      groupKey: group.key,
      groupTitle: group.name,
    };
  });
}

/* 迭代 3 计数：N = 非空格子数，M = 模板参数总数，手动可填满 M/M。 */
export function computeParamCount(template, values) {
  return { filled: countFilled(values), total: paramCellsOf(template).length };
}

/* 门槛缺项提示标签：[数据集] 槽按业主定版口径（generate.mjs「数据集槽位重做」注释）
   标注整行拼装语义，提示用户该槽须给整行文本「编号（物种，组织，分组描述，测序类型）」；
   其余格子沿用 paramCellsOf 的友好名。仅作用于 gateState 缺项列表，不改格子命名
   （cell.name 仍供铺格与标记匹配使用）。 */
function gateMissingLabel(cell) {
  if (cell && cell.param === '[数据集]') return '数据集（整行拼装）';
  return (cell && cell.name) || '';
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
    const filled = c.param === MR_MARKER
      ? typeof v === 'string' && v.split('；').filter(Boolean).length === 2
      : c.param === GTEX_MARKER
        ? typeof v === 'string' && v.includes('+')
        : v != null && String(v).trim() !== '';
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
      missing.push(gateMissingLabel(c));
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
  // 工单：英文名与对应字段同行——宿主格行内并排「英文名」小格，标记格不再独立渲染。
  // 拆 key（2026-11-26）：每模板可有多条伴随计划（[疾病英文名]/[表型英文名]/…各一条），
  // 各计划在各自宿主行渲染自己的小格与 AI 起草按钮，AI 结果只写自己的格。
  const companionsAll = state.companions && state.companions[t.id];
  const plans = Array.isArray(companionsAll && companionsAll.plans)
    ? companionsAll.plans
    : companionsAll
      ? [companionsAll]
      : [];
  const pairs = companionPairsOf(cells, plans);
  const markerPairOf = (c) => pairs.find((pr) => pr.markerCell.key === c.key) || null;
  const hostPlansOf = (c) =>
    plans.filter((p) => {
      const pr = companionPairOf(cells, p);
      return pr && pr.hostCell.key === c.key;
    });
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
      if (c.param === MR_MARKER || c.param === GTEX_MARKER) {
        div.appendChild(buildMrField(c, () => {
          updateFillCount();
          updateGen();
          scheduleEditorSync();
        }));
        continue;
      }
      const groupKey = datasetCellGroup(c.param);
      if (groupKey) {
        // 迭代10：数据集可重复组——首行必填，＋追加（可选多条），－删除
        // 布局定稿：字段旁按钮全部撤除，唯一调研入口=下方专属区块；成对字段共享同一块对象
        const sb = datasetSurveyBlock(c.param);
        if (sb && c.survey !== false) {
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
        label.textContent = c.displayName || c.name;
        wrap.appendChild(label);
        const rows = document.createElement('div');
        rows.className = 'ds-rows';
        rows.dataset.group = groupKey; // AI 回填按组键定位行容器
        const baseRow = document.createElement('div');
        baseRow.className = 'ds-row';
        const baseInput = document.createElement('input');
        baseInput.placeholder = c.hint || '请输入数据集信息';
        baseInput.id = `field-${cells.indexOf(c)}`;
        label.htmlFor = baseInput.id;
        baseInput.setAttribute('aria-label', c.displayName || c.name);
        baseInput.dataset.key = c.key;
        baseInput.dataset.param = c.param;
        baseInput.dataset.group = groupKey;
        baseInput.dataset.role = 'base';
        baseInput.addEventListener('input', () => {
          updateFillCount();
          updateGen();
          scheduleEditorSync();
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
        if (c.authority) {
          const help = document.createElement('p');
          help.className = 'tip field-source';
          help.id = `${baseInput.id}-source`;
          help.textContent = `来源：${c.authority}。${c.hint}`;
          baseInput.setAttribute('aria-describedby', help.id);
          wrap.appendChild(help);
        }
        div.appendChild(wrap);
        surveyAnchor = wrap;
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
      if (markerPairOf(c)) continue;
      const row = document.createElement('div');
      row.className = 'marker-row';
      row.innerHTML = '<label></label><input>';
      const label = row.querySelector('label');
      label.textContent = c.displayName || c.name;
      if (c.aiDraft) {
        const chip = document.createElement('span');
        chip.className = 'ai-chip';
        chip.textContent = 'AI 起草';
        label.appendChild(chip);
      }
      const input = row.querySelector('input');
      input.placeholder = c.hint || '待补充';
      input.id = `field-${cells.indexOf(c)}`;
      label.htmlFor = input.id;
      input.setAttribute('aria-label', c.displayName || c.name);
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
      // 工单：宿主行并排「英文名」小格 + 一个「✦ AI 生成」按钮（按宿主值起草，可改；失败不填值）。
      // 拆 key：该行可能对应多条计划（各语义标记），逐条渲染，AI 结果只写自己的格。
      for (const cPlan of hostPlansOf(c)) {
        const pair = companionPairOf(cells, cPlan);
        if (!pair) continue;
        row.classList.add('companion-row');
        input.classList.add('host-input');
        const tag = document.createElement('span');
        tag.className = 'companion-label';
        tag.textContent = pair.markerCell.displayName || pair.markerCell.name;
        row.appendChild(tag);
        const cInput = document.createElement('input');
        cInput.className = 'companion-input';
        cInput.placeholder = `${pair.markerCell.displayName || pair.markerCell.name}（${pair.markerCell.aiDraft ? '可留空' : '手动填写'}）`;
        cInput.setAttribute('aria-label', pair.markerCell.displayName || pair.markerCell.name);
        cInput.title = `${pair.markerCell.authority || ''}。${pair.markerCell.hint || ''}`;
        cInput.dataset.key = pair.markerCell.key;
        cInput.dataset.param = pair.markerCell.param;
        cInput.addEventListener('input', () => {
          updateFillCount();
          updateGen();
          scheduleEditorSync(); // 伴随英文名 ↔ 标记跨度联动（各自参数独立）
        });
        row.appendChild(cInput);
        if (!pair.markerCell.aiDraft) continue;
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
            cInput.value = data.draft; // 只写本格；失败路径绝不填值
            updateFillCount();
            updateGen();
            scheduleEditorSync(); // 起草结果同步到本格对应标记跨度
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
      // 伴随行如实披露：各计划的标记值填入文档全部同名出现点（生成层单标记语义）
      const hostPlans = hostPlansOf(c);
      tip.textContent = hostPlans.length
        ? hostPlans
            .map((p) => {
              const spotDesc =
                p.marker === COMPANION_MARKER
                  ? `（${(p.hosts || []).join('、')} 之后）`
                  : `（${(p.hosts || []).join('、')} 行）`;
              const marker = companionPairOf(cells, p)?.markerCell;
              const warning = marker && !marker.aiDraft ? `；${marker.authority}。${marker.hint}` : '';
              return `${p.marker} 将同时填入文档 ${p.spots || 1} 处${spotDesc}${warning}`;
            })
            .join('；')
        : `对应模板参数 ${c.param}`;
      if (c.authority) tip.textContent += `；来源：${c.authority}。${c.hint}`;
      tip.id = `${input.id}-source`;
      input.setAttribute('aria-describedby', tip.id);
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
    // STEP 2 工单（2026-11-25）：「唯一入口 · 紧贴数据集字段」提示标签已按业主要求摘除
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
      '需求为空会直接提醒，不会发起检索 · 通常十几秒到一分钟 · 按当前表单选择回填目标';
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
      const targets = surveyTargets(blocks);
      if (!targets.length) return;
      openGeoSurveyDialog({ key: JSON.stringify([t.id, targets]), templateId: t.id, label: '全部数据集', targets }, needText);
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
  state.templateRevision++;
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

/* STEP 2 工单补偿取数（2026-11-25）：全部数据集组键行的当前非空值（base+extras，
   base 在前，与生成层取值同口径），供「数据集个数 = 训练集条数+验证集条数」计数。 */
/** STEP 2 工单补偿取数（2026-11-25）：全部数据集组键行的当前非空值（base+extras，
   base 在前，与生成层取值同口径），供「数据集个数 = 训练集条数+验证集条数」计数。
   缺陷修复（2026-11-25）：只数主输入（DS_MAIN_INPUT_SELECTOR）——宽泛 querySelectorAll('input')
   会把行旁物种/组织/分组/测序类型元数据输入一并计入（3 条完整条目误算 12）。 */
export function datasetGroupValuesAll() {
  const groups = {};
  document.querySelectorAll('#cellGroups .ds-rows').forEach((el) => {
    const gk = el.dataset.group;
    if (!gk) return;
    const vals = Array.from(el.querySelectorAll(DS_MAIN_INPUT_SELECTOR))
      .map((inp) => inp.value.trim())
      .filter((v) => v !== '');
    if (vals.length) groups[gk] = vals;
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
    if ([MR_MARKER, GTEX_MARKER].includes(input.dataset.param)) return;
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

/* 追加一条数据集行——既有「＋」机制的唯一实现（＋按钮与 AI 回填共用，不另起炉灶）。
   数据集槽位重做：行 = 整行拼装文本单输入框（五项徽章容器随工单废除）。 */
function addDatasetExtraRow(rowsEl, groupKey, value = '') {
  const extra = document.createElement('div');
  extra.className = 'ds-row ds-extra';
  const input = document.createElement('input');
  input.placeholder = '追加一行（可留空，空行不计）';
  input.dataset.group = groupKey;
  input.dataset.role = 'extra';
  input.value = value;
  input.addEventListener('input', () => {
    updateFillCount();
    updateGen();
    scheduleEditorSync();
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
    scheduleEditorSync();
  });
  extra.appendChild(input);
  extra.appendChild(del);
  rowsEl.appendChild(extra);
  return extra;
}

/* 回填一组组键行：优先填已有空行，行不够自动走「＋」补行；返回实际填入条数。
   数据集槽位重做：values 为整行拼装文本数组（逐字进输入框）；条目对象兼容——
   经 assembleDatasetRow 拼装为业主格式后回填。
   空槽只认主输入（DS_MAIN_INPUT_SELECTOR）的既有口径不变。 */
export function fillGroupRows(groupKey, entries) {
  const rowsEl = groupRowsEl(groupKey);
  if (!rowsEl) return 0;
  let filled = 0;
  for (const item of entries || []) {
    const text =
      typeof item === 'string' ? item.trim() : assembleDatasetRow(item);
    if (!text) continue;
    const slot = Array.from(rowsEl.querySelectorAll(DS_MAIN_INPUT_SELECTOR)).find(
      (inp) => !inp.value.trim()
    );
    if (slot) {
      slot.value = text;
    } else {
      addDatasetExtraRow(rowsEl, groupKey, text);
    }
    filled += 1;
  }
  if (filled) {
    updateFillCount();
    updateGen();
    scheduleEditorSync(); // 回填 → 编辑器预览联动（组槽首行投影）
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
  // 用户裁定（2026-11-25）：长文本完整展示，不做展示截断（服务端同步不截断）
  const diseaseText = String(rec.disease || '');
  const groupsText = String(rec.groups || '');
  return {
    gse: String(rec.gse || ''),
    disease: { text: diseaseText, full: diseaseText },
    species: String(rec.species || ''),
    tissue: String(rec.tissue || ''),
    seqType: {
      text: String(rec.seqType || ''),
      full: [rec.seqType, rec.seqTech].filter(Boolean).join(' / '), // seqTech 并入悬停提示
    },
    groups: { text: groupsText, full: groupsText },
    flags: [
      { label: '临床', on: rec.hasClinical === true },
      { label: '预后', on: rec.hasPrognosis === true },
    ],
    curated: rec.curated === true, // 精选标记（DS-GEO-CURATED-001）：编号列「精选」徽章的依据
    links,
  };
}

export function surveyRequest(input) {
  const needText = String(input.needText || '').trim().replace(/\s+/g, ' ');
  const values = {};
  for (const [key, value] of Object.entries(realNeedsOf(input.values || {})).sort(([a], [b]) => a.localeCompare(b))) {
    if (/^(疾病\d*|肿瘤|代谢性疾病|表型|表型\/研究焦点|研究焦点|药物|药品|中药|毒物|组织|某一组织|临床|临床信息|预后|预后信息|生存|随访|drug)$/i.test(key)) values[key] = value;
  }
  const textType = /空间|spatial/i.test(needText) ? 'spatial' : /单细胞|sc\s*[- ]?rna|single[-\s]?cell/i.test(needText) ? 'singlecell' : /bulk|普通转录组/i.test(needText) ? 'bulk' : null;
  const sampleType = textType || (['singlecell', 'bulk'].includes(input.sampleType) ? input.sampleType : null);
  return { needText, values, sampleType };
}

export function surveyCacheKey(input) {
  return JSON.stringify(surveyRequest(input));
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

export function createSurveyController(starter) {
  const cache = createSurveyCacheStore();
  const inflight = createSurveyInflightStore();
  const selections = new Map();
  const selectionKey = (input) => JSON.stringify([surveyCacheKey(input), input.selectionKey]);
  return {
    get(input) {
      const result = cache.get(surveyCacheKey(input));
      return result ? { ...result, picks: selections.get(selectionKey(input)) || null } : null;
    },
    savePicks(input, picks) {
      if (cache.get(surveyCacheKey(input))) selections.set(selectionKey(input), picks);
    },
    open(input, refresh = false) {
      const key = surveyCacheKey(input);
      if (refresh) {
        cache.clear(key);
        for (const k of selections.keys()) if (JSON.parse(k)[0] === key) selections.delete(k);
      }
      const hit = this.get(input);
      if (hit) return Promise.resolve(hit);
      return inflight.run(key, async () => {
        const payload = await starter(surveyRequest(input));
        cache.save(key, payload);
        return payload;
      }).then(() => this.get(input));
    },
  };
}

const datasetReviewController = createDatasetReviewController(async (gse, needText) => {
  const response = await fetch('/api/dataset-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gse, needText }) });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
});

const surveyController = createSurveyController(async (request) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), SURVEY_CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch('/api/geo-survey', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request), signal: ctl.signal,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const err = new Error((data && data.error) || `HTTP ${res.status}`);
      err.code = data && data.code;
      throw err;
    }
    return {
      results: orderSurveyRows(data.results || []),
      meta: { mode: data.mode, fallbackReason: data.fallbackReason, intent: data.intent, keywords: data.keywords, contrastTerms: data.contrastTerms, sampleType: data.sampleType, reason: data.reason },
    };
  } finally {
    clearTimeout(timer);
  }
});
let surveyDoneHint = null;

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

/* 疾病行同行的英文名伴随格（模板有 [英文名] 时才有）。在线查重必须用英文病名：
   PubMed 不索引中文病名，中文检索会被映射成全库或零结果。不猜、不自动翻译。 */
function currentDiseaseEnglish() {
  const inputs = document.querySelectorAll('#cellGroups input[data-param]');
  for (const el of inputs) {
    if (DISEASE_PARAMS.includes(el.dataset.param) && el.value.trim() !== '') {
      const row = el.closest('.marker-row');
      const companion = row && row.querySelector('.companion-input');
      return companion ? companion.value.trim() : '';
    }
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

/* 表型候选弹窗（B 版 · 工单 2026-11-24）：单列清单 + 搜索 + 只看 A 级 + 全选当前结果；
   勾选后必须在线查重（PubMed 逐项实查）且无失败项才允许填入，改选即作废查重结果。
   失败只在弹窗内报错，不填值。 */
function openPhenotypeDialog({ disease, targetInput }) {
  const diseaseEn = (currentDiseaseEnglish() || englishTermOf(disease)).trim();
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
  sub.textContent = '候选来自飞书查重快照初筛（与桌面版同一套规则），不是模型生成 · 勾选后需在线查重才能填入';
  head.appendChild(title);
  head.appendChild(sub);
  panel.appendChild(head);

  /* ---------- 工具条：搜索 + 只看 A 级 + 命中数 ---------- */
  const toolbar = document.createElement('div');
  toolbar.className = 'pheno-toolbar';
  const searchWrap = document.createElement('div');
  searchWrap.className = 'pheno-search';
  const searchIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  searchIcon.setAttribute('viewBox', '0 0 24 24');
  searchIcon.setAttribute('width', '15');
  searchIcon.setAttribute('height', '15');
  searchIcon.setAttribute('fill', 'none');
  searchIcon.setAttribute('stroke', 'currentColor');
  searchIcon.setAttribute('stroke-width', '2');
  searchIcon.setAttribute('stroke-linecap', 'round');
  searchIcon.setAttribute('aria-hidden', 'true');
  const iconCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  iconCircle.setAttribute('cx', '11');
  iconCircle.setAttribute('cy', '11');
  iconCircle.setAttribute('r', '7');
  const iconLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  iconLine.setAttribute('x1', '16.5');
  iconLine.setAttribute('y1', '16.5');
  iconLine.setAttribute('x2', '21');
  iconLine.setAttribute('y2', '21');
  searchIcon.appendChild(iconCircle);
  searchIcon.appendChild(iconLine);
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索表型名称，如：线粒体、DNA、巨噬';
  searchInput.setAttribute('aria-label', '搜索候选');
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'pheno-search-clear';
  clearBtn.textContent = '×';
  clearBtn.setAttribute('aria-label', '清空搜索');
  clearBtn.hidden = true;
  searchWrap.appendChild(searchIcon);
  searchWrap.appendChild(searchInput);
  searchWrap.appendChild(clearBtn);
  const onlyABtn = document.createElement('button');
  onlyABtn.type = 'button';
  onlyABtn.className = 'pheno-filter';
  onlyABtn.setAttribute('aria-pressed', 'false');
  onlyABtn.innerHTML = '<span class="pheno-a-mark" aria-hidden="true">A</span>只看 A 级';
  const hitSpan = document.createElement('span');
  hitSpan.className = 'pheno-hit';
  hitSpan.setAttribute('aria-live', 'polite');
  toolbar.appendChild(searchWrap);
  toolbar.appendChild(onlyABtn);
  toolbar.appendChild(hitSpan);
  panel.appendChild(toolbar);

  const note = document.createElement('p');
  note.className = 'pheno-toolbar-note';
  note.textContent = '在线查重：PubMed 命中只作风险提示，不等于重复；需人工读文确认（不会自动剔除候选）';
  panel.appendChild(note);
  const NOTE_DEFAULT = note.textContent;
  /* 悬停查重结果 → 顶部说明行显示实际检索式（列表会裁切浮层，所以用说明行复核） */
  panel.addEventListener('mouseover', (e) => {
    const tag = e.target && e.target.closest ? e.target.closest('.pheno-recheck') : null;
    if (!tag || tag.hidden || !tag.title) return;
    note.textContent = tag.title.replace(/\n/gu, ' · ');
    note.classList.add('is-detail');
  });
  panel.addEventListener('mouseout', (e) => {
    const tag = e.target && e.target.closest ? e.target.closest('.pheno-recheck') : null;
    if (!tag) return;
    note.textContent = NOTE_DEFAULT;
    note.classList.remove('is-detail');
  });
  const status = document.createElement('p');
  status.className = 'dlg-status';
  status.textContent = `正在按「${disease}」初筛快照…`;
  panel.appendChild(status);

  const bodyBox = document.createElement('div');
  bodyBox.className = 'pheno-body';
  bodyBox.hidden = true;
  panel.appendChild(bodyBox);

  /* ---------- 底栏：左组合方式 / 中已选数与闸口 / 右查重 + 取消 + 填入 ---------- */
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

  const countBox = document.createElement('div');
  countBox.className = 'pheno-countbox';
  const countSpan = document.createElement('b');
  countSpan.className = 'pheno-count';
  countSpan.textContent = '已选 0 项';
  const gateHint = document.createElement('span');
  gateHint.className = 'pheno-gate-hint';
  gateHint.textContent = '勾选候选后填入';
  countBox.appendChild(countSpan);
  countBox.appendChild(gateHint);
  foot.appendChild(countBox);

  const actions = document.createElement('div');
  actions.className = 'pheno-actions';
  const recheckBtn = document.createElement('button');
  recheckBtn.type = 'button';
  recheckBtn.className = 'btn sm pheno-recheck-btn';
  recheckBtn.textContent = '在线查重';
  recheckBtn.hidden = true;
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn sm';
  cancelBtn.textContent = '取消';
  const fillBtn = document.createElement('button');
  fillBtn.type = 'button';
  fillBtn.className = 'btn primary sm';
  fillBtn.textContent = '填入';
  fillBtn.disabled = true;
  actions.appendChild(recheckBtn);
  actions.appendChild(cancelBtn);
  actions.appendChild(fillBtn);
  foot.appendChild(actions);
  panel.appendChild(foot);

  const state = {
    q: '',
    onlyA: false,
    mode: 'intersection',
    selected: new Set(),
    // recheck.results: Map<候选名, { hits, pmids, query, error? }>
    recheck: { status: 'idle', signature: '', results: new Map(), done: 0, total: 0, error: '' },
  };
  const rowEntries = []; // { sheetKey, index, item, row, box, recheckTag }
  const sheetEntries = []; // { key, items, badge, empty, selectAll }
  let recheckToken = 0;
  let recheckController = null;

  // 弹窗关闭即取消未完成请求（候选 + 查重），不让它继续挂在后台
  const requestController = new AbortController();
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    requestController.abort();
    recheckToken += 1;
    if (recheckController) recheckController.abort();
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  cancelBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);

  const matchesFilter = (item) => {
    if (state.onlyA && item.grade !== 'A') return false;
    if (!state.q) return true;
    return item.name.toLowerCase().includes(state.q.toLowerCase());
  };
  const visibleRows = (sheetKey) =>
    rowEntries.filter((entry) => entry.sheetKey === sheetKey && !entry.row.hidden);
  const uniqueSelected = () => [...new Set(selectedPhenoNames(panel))];
  const recheckStats = (names) => {
    let failures = 0;
    let pending = 0;
    for (const name of new Set(names)) {
      const result = state.recheck.results.get(name);
      if (!result) pending += 1;
      else if (result.error) failures += 1;
    }
    return { failures, pending };
  };

  const invalidateRecheck = () => {
    recheckToken += 1;
    if (recheckController) {
      recheckController.abort();
      recheckController = null;
    }
    state.recheck = { status: 'idle', signature: '', results: new Map(), done: 0, total: 0, error: '' };
    note.textContent = NOTE_DEFAULT;
    note.classList.remove('is-detail');
    for (const entry of rowEntries) {
      entry.recheckTag.hidden = true;
      entry.recheckTag.className = 'pheno-recheck';
      entry.recheckTag.textContent = '';
      entry.recheckTag.title = '';
    }
  };

  const shortError = (message) => {
    const text = String(message || '查询失败');
    if (text.includes('超时')) return '超时';
    if (text.includes('限流')) return '限流';
    if (text.includes('服务端')) return '服务错误';
    if (text.includes('英文名')) return '缺英文名';
    return text.length > 12 ? `${text.slice(0, 12)}…` : text;
  };

  /* 查重结果写回每行右侧：命中=黄、未命中=灰、失败=红；悬停给完整原因与检索式。 */
  const paintRecheck = () => {
    for (const entry of rowEntries) {
      const tag = entry.recheckTag;
      const result = state.recheck.results.get(entry.item.name);
      tag.className = 'pheno-recheck';
      if (result && entry.box.checked) {
        tag.hidden = false;
        if (result.error) {
          tag.classList.add('err');
          tag.textContent = `查询失败：${shortError(result.error)}`;
          tag.title = `${result.error}${result.query ? `\n检索式：${result.query}` : ''}`;
        } else if (result.hits == null) {
          tag.classList.add('pending');
          tag.textContent = '未查';
          tag.title = result.query ? `检索式：${result.query}` : '';
        } else if (result.hits > 0) {
          tag.classList.add('warn');
          tag.textContent = `命中 ${result.hits} 篇 · 可能已做`;
          tag.title = `可能已做，需人工读文确认\n检索式：${result.query}`;
        } else {
          tag.classList.add('none');
          tag.textContent = '未命中';
          tag.title = `本次 PubMed 检索无命中\n检索式：${result.query}`;
        }
      } else if (state.recheck.status === 'running' && entry.box.checked) {
        tag.hidden = false;
        tag.classList.add('pending');
        tag.textContent = '查重中…';
        tag.title = '正在查询 PubMed';
      } else {
        tag.hidden = true;
        tag.textContent = '';
        tag.title = '';
      }
    }
  };

  const applyFilter = () => {
    let visibleTotal = 0;
    for (const sheet of sheetEntries) {
      let visible = 0;
      for (const entry of rowEntries) {
        if (entry.sheetKey !== sheet.key) continue;
        const ok = matchesFilter(entry.item);
        entry.row.hidden = !ok;
        if (ok) visible += 1;
      }
      visibleTotal += visible;
      const total = sheet.items.length;
      sheet.badge.textContent = visible === total ? String(total) : `${visible}/${total}`;
      sheet.badge.classList.toggle('filtered', visible !== total);
      sheet.badge.title = visible === total ? `共 ${total} 条候选` : `筛选后显示 ${visible} 条，共 ${total} 条`;
      sheet.empty.hidden = visible > 0;
      sheet.empty.textContent =
        state.onlyA && !state.q ? '本组没有 A 级候选。' : `没有匹配「${state.q}」的候选。`;
      const rows = visibleRows(sheet.key);
      const allSelected = rows.length > 0 && rows.every((entry) => entry.box.checked);
      sheet.selectAll.textContent = allSelected ? '取消全选' : '全选当前结果';
      sheet.selectAll.disabled = rows.length === 0;
    }
    const totalAll = rowEntries.length;
    hitSpan.textContent =
      visibleTotal === totalAll ? `候选 ${totalAll} 条` : `显示 ${visibleTotal} / ${totalAll} 条候选`;
    clearBtn.hidden = !state.q;
    updateChrome();
  };

  const updateChrome = () => {
    const names = selectedPhenoNames(panel);
    const n = names.length;
    const unique = new Set(names);
    const signature = recheckSignatureOf(disease, names);
    const { failures, pending } = recheckStats(names);

    countSpan.textContent = `已选 ${n} 项`;
    const hiddenCount = rowEntries.filter((entry) => entry.box.checked && entry.row.hidden).length;
    if (hiddenCount > 0) {
      const hiddenNote = document.createElement('span');
      hiddenNote.className = 'pheno-hidden-note';
      hiddenNote.textContent = ` · ${hiddenCount} 项被筛选隐藏`;
      countSpan.appendChild(hiddenNote);
    }

    let gate = phenotypeFillGate({
      selectedCount: n,
      signature,
      recheck: {
        status: state.recheck.status,
        signature: state.recheck.signature,
        failures,
        pending,
        error: state.recheck.error,
      },
    });
    if (n > PHENOTYPE_RECHECK_MAX_ITEMS) {
      gate = { ok: false, reason: `一次最多查重 ${PHENOTYPE_RECHECK_MAX_ITEMS} 项，请减少勾选` };
    } else if (n > 0 && !diseaseEn) {
      gate = { ok: false, reason: '疾病英文名为空，无法查重：请先在疾病行补英文名' };
    }
    fillBtn.disabled = !gate.ok;
    gateHint.textContent = gate.ok ? `将填入：${composeFill(names, state.mode)}` : gate.reason;
    gateHint.title = gate.ok ? composeFill(names, state.mode) : '';

    recheckBtn.hidden = n === 0;
    const running = state.recheck.status === 'running';
    recheckBtn.disabled = running || n > PHENOTYPE_RECHECK_MAX_ITEMS || !diseaseEn;
    if (running) {
      recheckBtn.classList.add('is-loading');
      recheckBtn.textContent = `查重中 ${state.recheck.done}/${state.recheck.total}…`;
    } else {
      recheckBtn.classList.remove('is-loading');
      if (n > PHENOTYPE_RECHECK_MAX_ITEMS) {
        recheckBtn.textContent = `在线查重（最多 ${PHENOTYPE_RECHECK_MAX_ITEMS} 项）`;
      } else if (!diseaseEn) {
        recheckBtn.textContent = '在线查重（缺疾病英文名）';
      } else if (state.recheck.status === 'done' && state.recheck.signature === signature) {
        recheckBtn.textContent = `重新查重（${unique.size} 项）`;
      } else {
        recheckBtn.textContent = `在线查重（${unique.size} 项）`;
      }
    }
    recheckBtn.title = !diseaseEn
      ? 'PubMed 不索引中文病名：请先在疾病行填写英文名'
      : '勾选后点这里逐项实查 PubMed；结果只作风险提示，不会自动剔除候选';
  };

  const toggleSelectAll = (sheetKey) => {
    const rows = visibleRows(sheetKey);
    if (rows.length === 0) return;
    const allSelected = rows.every((entry) => entry.box.checked);
    for (const entry of rows) {
      entry.box.checked = !allSelected;
      entry.row.classList.toggle('on', entry.box.checked);
      const id = `${entry.sheetKey}:${entry.index}`;
      if (entry.box.checked) state.selected.add(id);
      else state.selected.delete(id);
    }
    invalidateRecheck();
    applyFilter();
  };

  const renderSection = (key, label, sheetData) => {
    const candidates = sheetData && Array.isArray(sheetData.candidates) ? sheetData.candidates : [];
    const sec = document.createElement('div');
    sec.className = `pheno-sec pheno-sec-${key}`;
    const secHead = document.createElement('div');
    secHead.className = 'pheno-sec-head';
    const h3 = document.createElement('h3');
    h3.textContent = label;
    const badge = document.createElement('span');
    badge.className = 'pheno-badge';
    badge.textContent = String(candidates.length);
    const selectAll = document.createElement('button');
    selectAll.type = 'button';
    selectAll.className = 'pheno-selectall';
    selectAll.textContent = '全选当前结果';
    selectAll.title = '只勾选当前筛选后可见的候选（受搜索与「只看 A 级」影响）';
    secHead.appendChild(h3);
    secHead.appendChild(badge);
    secHead.appendChild(selectAll);
    sec.appendChild(secHead);

    const list = document.createElement('div');
    list.className = 'pheno-list';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', `${label}候选列表`);
    for (let index = 0; index < candidates.length; index += 1) {
      const cand = candidates[index];
      const row = document.createElement('label');
      row.className = 'pheno-cand';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'pheno-check';
      box.dataset.name = cand.name;
      const nameEl = document.createElement('span');
      nameEl.className = 'pheno-name';
      nameEl.textContent = cand.name;
      const side = document.createElement('span');
      side.className = 'pheno-side';
      if (cand.grade) {
        const tag = document.createElement('span');
        tag.className = 'pheno-tag pheno-grade';
        tag.textContent = `${cand.grade} 级`;
        side.appendChild(tag);
      }
      if (cand.tumorOnly) {
        const tag = document.createElement('span');
        tag.className = 'pheno-tag pheno-tumor';
        tag.textContent = '肿瘤专属';
        side.appendChild(tag);
      }
      const recheckTag = document.createElement('span');
      recheckTag.className = 'pheno-recheck';
      recheckTag.hidden = true;
      side.appendChild(recheckTag);
      row.appendChild(box);
      row.appendChild(nameEl);
      row.appendChild(side);
      list.appendChild(row);

      rowEntries.push({ sheetKey: key, index, item: cand, row, box, recheckTag });
      box.addEventListener('change', () => {
        const id = `${key}:${index}`;
        if (box.checked) state.selected.add(id);
        else state.selected.delete(id);
        row.classList.toggle('on', box.checked);
        invalidateRecheck(); // 改选即作废：必须对新集合重查
        updateChrome();
      });
    }
    const empty = document.createElement('p');
    empty.className = 'pheno-empty';
    empty.hidden = true;
    empty.textContent = '没有匹配的候选。';
    list.appendChild(empty);
    sec.appendChild(list);

    const excludedDone = (sheetData && sheetData.excludedDone) || 0;
    const excludedTumor = (sheetData && sheetData.excludedTumor) || 0;
    const stat = document.createElement('p');
    stat.className = 'pheno-stat';
    stat.textContent =
      `已排除 ${excludedDone + excludedTumor} 项：已做/禁推 ${excludedDone}、` +
      `肿瘤方向不符 ${excludedTumor}（快照里这些方向已做过或禁推，故不推荐）`;
    sec.appendChild(stat);
    bodyBox.appendChild(sec);
    sheetEntries.push({ key, items: candidates, badge, empty, selectAll });
    selectAll.addEventListener('click', () => toggleSelectAll(key));
  };

  const renderResults = (data) => {
    bodyBox.hidden = false;
    bodyBox.innerHTML = '';
    rowEntries.length = 0;
    sheetEntries.length = 0;
    if (!data.matched) {
      const empty = document.createElement('p');
      empty.className = 'pheno-empty';
      empty.textContent = `快照里没有疾病列匹配「${disease}」（名称或别名都未命中）——不编造候选，请核对疾病名。`;
      bodyBox.appendChild(empty);
      hitSpan.textContent = '候选 0 条';
      updateChrome();
      return;
    }
    renderSection('single', '单表型', data.sheets && data.sheets.single);
    renderSection('multi', '多表型', data.sheets && data.sheets.multi);
    applyFilter();
  };

  const runRecheck = async () => {
    const names = uniqueSelected();
    if (names.length === 0) return;
    if (!diseaseEn) {
      showToast('疾病英文名为空：请先在疾病行填写英文名');
      return;
    }
    if (names.length > PHENOTYPE_RECHECK_MAX_ITEMS) {
      showToast(`一次最多查重 ${PHENOTYPE_RECHECK_MAX_ITEMS} 项，请减少勾选`);
      return;
    }
    const selectedAll = selectedPhenoNames(panel);
    const signature = recheckSignatureOf(disease, selectedAll);
    recheckToken += 1;
    const runToken = recheckToken;
    if (recheckController) recheckController.abort();
    recheckController = new AbortController();
    state.recheck = {
      status: 'running',
      signature,
      results: new Map(),
      done: 0,
      total: names.length,
      error: '',
    };
    note.textContent = NOTE_DEFAULT;
    note.classList.remove('is-detail');
    paintRecheck();
    updateChrome();
    const items = names.map((name) => ({ name, en: englishTermOf(name) }));
    try {
      // 3 条一批：服务端并发上限也是 3；分批才能给出真实进度
      for (let offset = 0; offset < items.length; offset += 3) {
        if (runToken !== recheckToken) return;
        const chunk = items.slice(offset, offset + 3);
        const data = await fetchJsonWithTimeout('/api/phenotype-recheck', {
          body: { disease, diseaseEn, items: chunk },
          timeoutMs: PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS,
          signal: recheckController.signal,
        });
        if (runToken !== recheckToken) return;
        for (const result of data.items || []) state.recheck.results.set(result.name, result);
        state.recheck.done = Math.min(items.length, offset + chunk.length);
        paintRecheck();
        updateChrome();
      }
      if (runToken !== recheckToken) return;
      state.recheck.status = 'done';
      paintRecheck();
      updateChrome();
      const hits = names.filter((name) => {
        const result = state.recheck.results.get(name);
        return result && !result.error && result.hits > 0;
      }).length;
      const failures = names.filter((name) => {
        const result = state.recheck.results.get(name);
        return result && result.error;
      }).length;
      showToast(
        `查重完成：${names.length} 项，${hits} 项有命中${failures ? `，${failures} 项失败` : ''}（只作风险提示）`
      );
    } catch (err) {
      if (runToken !== recheckToken) return;
      if (err && err.code === 'ABORTED') return;
      const message = (err && err.message) || '查重请求失败';
      // 请求级失败：本批及后续没出结果的项全部标失败（未查完 ≠ 0 命中）
      for (const item of items) {
        if (!state.recheck.results.has(item.name)) {
          state.recheck.results.set(item.name, {
            name: item.name,
            query: '',
            hits: null,
            pmids: [],
            error: message,
          });
        }
      }
      state.recheck.status = 'failed';
      state.recheck.error = message;
      paintRecheck();
      updateChrome();
      showToast(`查重失败：${message}——未完成，不能填入`);
    } finally {
      if (runToken === recheckToken) recheckController = null;
    }
  };

  searchInput.addEventListener('input', () => {
    state.q = searchInput.value.trim();
    applyFilter();
  });
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    state.q = '';
    searchInput.focus();
    applyFilter();
  });
  onlyABtn.addEventListener('click', () => {
    state.onlyA = !state.onlyA;
    onlyABtn.setAttribute('aria-pressed', String(state.onlyA));
    applyFilter();
  });
  for (const radio of panel.querySelectorAll('input[name="phenoMode"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.mode = radio.value;
      for (const mode of panel.querySelectorAll('.pheno-mode')) {
        mode.classList.toggle('on', Boolean(mode.querySelector('input').checked));
      }
      updateChrome();
    });
  }
  recheckBtn.addEventListener('click', () => {
    if (state.recheck.status === 'running') return;
    runRecheck();
  });
  fillBtn.addEventListener('click', () => {
    const names = selectedPhenoNames(panel);
    const { failures, pending } = recheckStats(names);
    const gate = phenotypeFillGate({
      selectedCount: names.length,
      signature: recheckSignatureOf(disease, names),
      recheck: {
        status: state.recheck.status,
        signature: state.recheck.signature,
        failures,
        pending,
        error: state.recheck.error,
      },
    });
    if (!gate.ok) {
      showToast(`不能填入：${gate.reason}`);
      return;
    }
    const value = composeFill(names, state.mode);
    if (!value) return;
    targetInput.value = value;
    updateFillCount();
    updateGen();
    scheduleEditorSync(); // 与手填同一条联动：⟦表型⟧ 跨度 / 生成门槛即时更新
    close();
    showToast(`已填入表型：${value}`);
  });

  // 初态：未勾选时底栏/按钮就位（候选加载完再按实际数据刷新）
  document.body.appendChild(overlay);
  updateChrome();
  // 初始把焦点放到搜索框：键盘可直接输入筛选
  window.setTimeout(() => searchInput.focus(), 30);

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
/** 纯函数：数据集组块 → 调研样本类型（工单 item 37：检索类型跟数据集组走）。
    命名组语义明确：[单细胞数据集] → singlecell；[转录组数据集]/训练/验证 → bulk。
    [数据集]（中性组键，如标靶通讯的「单细胞数据集：[数据集]」）→ null：
    交需求原文的类型词裁决（手动「单细胞」真进检索与过滤），组不越权代判。 */
export function surveySampleTypeOf(block) {
  const key = String((block && block.key) || '');
  const label = String((block && block.label) || '');
  if (key === '[单细胞数据集]' || label.includes('单细胞数据集')) return 'singlecell';
  if (key === '[转录组数据集]' || label.includes('转录组数据集')) return 'bulk';
  if (/^\[(?:疾病\d+)?(?:训练集|验证集)\]/.test(key) || key === '[训练集/验证集]') return 'bulk';
  return null;
}

export function bindSurveyConfirmButton({ button, block, templateRevision, getResults, rowEls, needText, surveyInput, strategy, close, dialogController, studioState = state, reviewController = datasetReviewController, promptReview = promptDatasetReview, notify = showToast }) {
  button.addEventListener('click', async () => {
    if (studioState.selectedId !== block.templateId || studioState.templateRevision !== templateRevision) { close(); notify('方案已切换，请重新调研'); return; }
    const picks = getResults().map(r => ({ ...r, pick: rowEls.get(r)?.dataset.pick || 'none' })).filter(r => block.targets.some(t => t.key === r.pick));
    if (!picks.length) { notify('请先选择数据集及回填目标'); return; }
    button.disabled = true;
    const confirmed = [];
    try {
      for (let i = 0; i < picks.length; i++) {
        const pick = picks[i];
        strategy.hidden = false;
        strategy.textContent = `在线核验 ${i + 1}/${picks.length}：${pick.gse}`;
        const reviewNeedText = [needText, ...Object.entries(surveyRequest(surveyInput).values).map(([key, value]) => `${key}：${value}`)].filter(Boolean).join('；');
        const data = await reviewController.open(pick.gse, reviewNeedText);
        if (dialogController.signal.aborted) return;
        if (studioState.selectedId !== block.templateId || studioState.templateRevision !== templateRevision) { close(); notify('方案已切换，核验结果未回填'); return; }
        const selected = await promptReview({ ...data, targetKey: pick.pick, progress: `${i + 1}/${picks.length}`, needText: reviewNeedText, signal: dialogController.signal });
        if (dialogController.signal.aborted) return;
        if (studioState.selectedId !== block.templateId || studioState.templateRevision !== templateRevision) { close(); notify('方案已切换，核验结果未回填'); return; }
        if (!selected) return;
        confirmed.push(selected);
      }
      let stored = [...(studioState.datasetSelections.get(block.templateId) || [])];
      const unique = new Map(confirmed.map(item => [JSON.stringify([item.selection.targetKey, item.selection.gse.toUpperCase()]), item]));
      const plans = [];
      for (const item of unique.values()) {
        const { targetKey, gse } = item.selection;
        const rowsEl = groupRowsEl(targetKey);
        if (!rowsEl) { notify('数据集目标已不存在，请重新选择方案'); return; }
        const belongs = entry => entry.selection.targetKey === targetKey && String(entry.selection.gse).toUpperCase() === gse.toUpperCase();
        const oldTexts = new Set(stored.filter(belongs).map(entry => entry.text.trim()));
        const matches = Array.from(rowsEl.querySelectorAll(DS_MAIN_INPUT_SELECTOR)).filter(input => /^\s*(GSE\d+)(?![A-Za-z0-9_])/i.exec(input.value)?.[1].toUpperCase() === gse.toUpperCase());
        if (matches.some(input => !oldTexts.has(input.value.trim()))) {
          notify(`${gse} 的已有行已手动编辑或不属于此前确认记录，请取消弹窗并先处理该行`);
          return;
        }
        plans.push({ item, targetKey, matches, belongs });
      }
      for (const { item, targetKey, matches, belongs } of plans) {
        if (matches.length) {
          matches[0].value = item.text;
          for (const duplicate of matches.slice(1)) {
            if (duplicate.dataset.role === 'extra') duplicate.closest('.ds-row').remove();
            else duplicate.value = '';
          }
          updateFillCount(); updateGen(); scheduleEditorSync();
        } else {
          fillGroupRows(targetKey, [item.text]);
        }
        stored = [...stored.filter(entry => !belongs(entry)), item];
      }
      studioState.datasetSelections.set(block.templateId, stored);
      close();
      notify(plans.length ? `已回填 ${plans.length} 条经用户确认的数据集` : '没有需要回填的新数据集');
    } catch (err) { if (!dialogController.signal.aborted) notify(`在线核验失败：${err.message}`); }
    finally { button.disabled = false; }
  });
}

function openGeoSurveyDialog(block, needText = '') {
  const dialogController = new AbortController();
  const templateRevision = state.templateRevision;
  const overlay = document.createElement('div');
  overlay.className = 'dlg-overlay';
  const panel = document.createElement('div');
  panel.className = 'dlg-panel geo-panel'; // 2026-11-25：修饰类承载近满屏尺寸，不影响表型弹窗
  overlay.appendChild(panel);

  const head = document.createElement('div');
  head.className = 'dlg-head';
  const title = document.createElement('b');
  title.textContent = `AI 数据集调研 · ${block.label}`;
  const sub = document.createElement('span');
  sub.className = 'dlg-sub';
  sub.textContent = 'AI 识别需求并循环检索 GEO · 逐条选择回填目标';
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
    countSpan.textContent = `已选 ${s.picked} / ${results.length} 条`;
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
    thPick.textContent = '归类';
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
        badge.textContent = `离线登记${f.label}`;
        badge.title = '离线登记，尚未在线核实';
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
      const applyPick = (v) => {
        tr.dataset.pick = v;
        picks.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.pick === v));
        updateCount();
      };
      for (const target of [...block.targets, { key: 'none', label: '不用' }]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn sm' + (target.key === DEFAULT_SURVEY_PICK ? ' on' : '');
        b.dataset.pick = target.key;
        b.textContent = target.label;
        b.addEventListener('click', () => applyPick(target.key));
        picks.appendChild(b);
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
      if (savedPick && block.targets.some((t) => t.key === savedPick)) applyPick(savedPick);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    listBox.appendChild(wrap);
    updateCount();
  };

  /* 工单 DS-GEO-CURATED-001（用户打回修复）：关闭弹窗不再中止请求——调研后台继续，
     跑完写缓存并在入口区块提示「调研已完成」；三态勾选随关随存，重开秒显并恢复。 */
  const needs = collectParamValues(); // 打开瞬间收集，已过滤占位（真实键入值才进需求）
  const sampleTypes = [...new Set(block.targets.map((t) => t.sampleType))];
  const sampleType = sampleTypes.length === 1 ? sampleTypes[0] : null;
  const surveyInput = { selectionKey: block.key, needText, values: needs, sampleType };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const savePicksToCache = () => {
    if (!results.length) return;
    if (!surveyController.get(surveyInput)) return;
    const picks = {};
    for (const r of results) {
      const row = rowEls.get(r);
      picks[r.gse] = row ? row.dataset.pick : DEFAULT_SURVEY_PICK;
    }
    surveyController.savePicks(surveyInput, picks);
  };
  const close = () => {
    dialogController.abort();
    savePicksToCache();
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  cancelBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);

  bindSurveyConfirmButton({ button: okBtn, block, templateRevision, getResults: () => results, rowEls, needText, surveyInput, strategy, close, dialogController });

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
      const typeLabel = { singlecell: '单细胞', bulk: 'bulk 转录组', spatial: '空间转录组' }[meta.sampleType];
      strategy.textContent = `AI 识别失败，已用普通检索${typeLabel ? ` · 样本类型：${typeLabel}` : ''}${
        meta.fallbackReason ? `（${meta.fallbackReason}）` : ''
      }`;
      return;
    }
    strategy.className = 'geo-strategy';
    strategy.textContent = '';
    const line1 = document.createElement('b');
    const bits = [`意图：${(meta && meta.intent && meta.intent.label) || '单纯疾病'}`];
    // 工单 item 37：检索类型跟数据集组走——样本类型如实展示
    const stLabel = { singlecell: '单细胞', bulk: 'bulk 转录组', spatial: '空间转录组' }[meta && meta.sampleType];
    if (stLabel) bits.push(`样本类型：${stLabel}`);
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

  const run = async (refresh = false) => {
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
      const cached = await surveyController.open(surveyInput, refresh);
      const meta = cached.meta;
      results = cached.results;
      if (!overlay.isConnected) {
        if (surveyDoneHint && surveyDoneHint.isConnected) surveyDoneHint.hidden = false;
        return;
      }
      waiting.remove();
      renderStrategy(meta);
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
  const cached = surveyController.get(surveyInput);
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
      status.hidden = true;
      run(true);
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
  // 数据集槽位重做：组主标记跨度 ← 该组首行整行拼装文本（预览=最终样子）；
  // 无行 → 恢复绿标记原文。子字段联动机制随五项徽章废除。
  const dsRows = collectDatasetRows();
  for (const param of spans.keys()) {
    if (values[param] !== undefined) continue;
    const gk = datasetCellGroup(param);
    if (!gk) continue;
    const rows = dsRows[gk] || [];
    values[param] = rows[0] || '';
  }
  // ① 标记跨度联动（纯函数逐跨度出决策；同名多跨度各自独立应用——修复①）
  const items = [];
  const records = [];
  for (const [param, recs] of spans.entries()) {
    for (const rec of recs) {
      const text = rec.span.isConnected ? rec.span.textContent : rec.marker;
      const valueParam = rec.datasetIndex == null ? param : `${param}.${rec.datasetIndex}`;
      if (rec.datasetIndex != null) values[valueParam] = (dsRows[param] || [])[rec.datasetIndex] || '';
      items.push({ param: valueParam, text });
      records.push(rec);
    }
  }
  const decisions = planMarkerSyncDecisions(items, values);
  decisions.forEach((decision, i) => {
    const rec = records[i];
    if (!rec || !rec.span.isConnected || selectionInside(rec.span)) return; // 选区内本轮跳过
    if (decision.action === 'skip') return;
    const next = applySpanDecision({ text: items[i].text, hl: true }, decision);
    if (decision.action === 'restore' && rec.datasetIndex != null) next.text = rec.datasetIndex === 0 ? rec.marker : '';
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

/* ---------- 调研板块 · 文献计量学（四步工作台，2026-11-25 照 packages/client/ui-taolu-research
   LitWorkspace/LitBuilder 信息结构重写；后端 /api/lit-draft、/api/lit-execute 原样不动） ----------
   四步：①拆解主题词（/api/lit-draft 起草词槽+英文扩展词）→ ②检索式构建器（词槽增删 +
   AND/OR/NOT + 实时检索式预览）→ ③扩展明细（扩展词逐条禁用，来源 MeSH/词典/手动）
   → ④确认并检索（点击即确认，/api/lit-execute 实查；失败绝不报 0）。
   纪律红线：未点「确认并检索」绝不发查询（服务端也强制 confirmed:true）；改动词槽/关系/
   扩展词后确认态复位；share 三档口径=后端 tier 文案逐字展示；结果随附检索时间与参数。 */
const LIT_MAX_SLOTS = 8; // 词槽上限（照参考实现 LIT_MAX_TERMS）
const LIT_RELATIONS = ['AND', 'OR', 'NOT']; // 关系词表（照参考实现；后端 execute 不校验关系值，按原文执行）
const LIT_TOPIC_LIMIT = 200; // 与服务端 /api/lit-draft 的主题长度界同值（serve.mjs 只认 200，前端同界预检）
const LIT_QUERY_LIMIT = 1000; // 与服务端 /api/lit-execute 的检索式长度界同值

/* 来源标注镜像：bibliometrics.js CURATED_TOPIC_TRANSLATIONS 的 meshTerms 字段（2026-11-25 快照，
   表本体以后端为准，此处只用于前端来源标注）。扩展词命中词槽中文词（或整主题）的 MeSH 建议
   词 → 标「MeSH」，其余起草词标「词典」，用户手补词标「手动」。 */
const LIT_MESH_BY_CN = {
  中医: ['Medicine, Chinese Traditional'],
  中医药: ['Medicine, Chinese Traditional'],
  针灸: ['Acupuncture Therapy'],
  电针: ['Electroacupuncture'],
  非药物治疗: ['Nonpharmacological interventions'],
  乳腺癌: ['Breast Neoplasms'],
  肺癌: ['Lung Neoplasms'],
  结直肠癌: ['Colorectal Neoplasms'],
  糖尿病: ['Diabetes Mellitus'],
  高血压: ['Hypertension'],
  脑卒中: ['Stroke'],
  抑郁症: ['Depression'],
  阿尔茨海默病: ['Alzheimer Disease'],
};

const lit = {
  draft: null, // 最近一次 /api/lit-draft 返回（审计用；构建器状态以 slots/relations/terms 为准）
  topic: '', // 起草时的主题快照
  slots: [], // 构建器词槽文本（可编辑；不进检索式，作概念标注与来源判定）
  relations: [], // slots.length-1 个 AND/OR/NOT（左结合）
  terms: [], // 与 slots 平行：每槽 [{term, source:'MeSH'|'词典'|'手动', off}]
  draftQuery: '', // 当前可确认的检索式原文（每槽都有参与词时才拼装）
  confirmed: false, // 最近一次执行所用的检索式是否仍是当前预览（任何改动即复位）
  running: false, // 查询在途
  drafting: false, // 起草在途
  result: null, // 最近一次已完成检索的响应（插入编辑器用）
};

function litSetStatus(msg) {
  const el = $('litDraftStatus');
  if (el) el.textContent = msg || '';
}

/* 扩展词来源：命中精选表 meshTerms → MeSH；否则 词典（起草对照提案）。 */
function litSourceOf(term, cn, topic) {
  const probe = String(term || '').toLowerCase();
  for (const key of [cn, topic]) {
    const mesh = key ? LIT_MESH_BY_CN[key] : null;
    if (Array.isArray(mesh) && mesh.some((m) => m.toLowerCase() === probe)) return 'MeSH';
  }
  return '词典';
}

/* PubMed 短语与装配：镜像 bibliometrics.js quotePubmedTerm/groupExpression/assembleQuery（口径逐字一致）。 */
function litQuoteTerm(term) {
  return `"${String(term || '').replace(/"/gu, '')}"[Title/Abstract]`;
}
function litGroupExpr(terms) {
  return `(${terms.map(litQuoteTerm).join(' OR ')})`;
}
function litAssembleQuery(groups, relations) {
  let expr = litGroupExpr(groups[0]);
  relations.forEach((op, i) => {
    expr = `(${expr} ${op} ${litGroupExpr(groups[i + 1])})`;
  });
  return expr;
}

/* 每槽参与检索的扩展词（未禁用）。 */
function litActiveTerms(slotTerms) {
  return (slotTerms || []).filter((t) => !t.off).map((t) => t.term);
}

/* 第一个没有参与词的词槽序号（0 起）；全齐返回 -1。 */
function litFirstIncomplete() {
  for (let i = 0; i < lit.terms.length; i++) {
    if (litActiveTerms(lit.terms[i]).length === 0) return i;
  }
  return -1;
}

/* ④ 执行闸门：预览可拼装才允许「确认并检索」（点击即确认；确认前绝不发查询）。 */
function updateLitRunGate() {
  const btn = $('litRunBtn');
  if (!btn) return;
  const ready = lit.slots.length > 0 && lit.draftQuery !== '' && !lit.running;
  btn.disabled = !ready;
  btn.title = ready
    ? '点击即确认该检索式并执行 PubMed 查询'
    : '检索式未就绪（先拆解主题词/补齐每槽扩展词）——确认前绝不发查询';
  const state = $('litRunState');
  if (state && !lit.running) {
    state.textContent = ready
      ? lit.confirmed
        ? `已按当前检索式完成查询${lit.result && lit.result.retrievedAt ? `（检索时间 ${formatLocalDateTime(lit.result.retrievedAt)}）` : ''}——改动后再次点击即确认新检索式`
        : '已就绪——点击「确认并检索」即明确确认并执行查询'
      : '未确认检索式——确认前不会发起 PubMed 查询';
  }
}

/* 实时检索式预览：每槽都有参与词才左结合拼装；否则清空并如实说明缺哪个槽。 */
function updateLitPreview() {
  const qEl = $('litQuery');
  if (!qEl) return;
  const note = $('litQueryNote');
  const missing = litFirstIncomplete();
  if (lit.slots.length === 0 || missing !== -1) {
    lit.draftQuery = '';
    qEl.value = '';
    if (note) {
      note.hidden = false;
      note.textContent = lit.slots.length === 0
        ? '还没有词槽：拆解主题词或新增词槽后，这里会拼出检索式预览。'
        : `检索式暂不能拼装：第 ${missing + 1} 个词槽没有参与检索的扩展词（恢复或添加至少一个后再确认）。`;
    }
    updateLitRunGate();
    return;
  }
  lit.draftQuery = litAssembleQuery(lit.terms.map(litActiveTerms), lit.relations);
  qEl.value = lit.draftQuery;
  if (note) {
    note.hidden = true;
    note.textContent = '';
  }
  updateLitRunGate();
}

/* 任何词槽/关系/扩展词改动：确认态复位（改任何一项需重新确认——纪律红线）。 */
function litTouch() {
  lit.confirmed = false;
  updateLitPreview();
}

/* ① 拆解主题词：{ topic } → /api/lit-draft → 词槽草案自动载入构建器与扩展明细。 */
async function litDecompose() {
  const topicEl = $('litTopic');
  const topic = (topicEl ? topicEl.value : '').trim();
  if (!topic) {
    showToast('请先填写研究主题');
    if (topicEl) topicEl.focus();
    return;
  }
  if (topic.length > LIT_TOPIC_LIMIT) {
    showToast(`主题过长（≤${LIT_TOPIC_LIMIT} 字符）`);
    return;
  }
  if (lit.drafting) return;
  const btn = $('litDraftBtn');
  lit.drafting = true;
  if (btn) btn.disabled = true;
  litSetStatus('正在拆解主题词…（草案落地后自动载入构建器）');
  try {
    const res = await fetch('/api/lit-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    lit.draft = data.draft;
    lit.topic = topic;
    lit.slots = data.draft.slots.map((s) => s.cn);
    lit.relations = data.draft.relations.map((r) => (LIT_RELATIONS.includes(r) ? r : 'AND'));
    lit.terms = data.draft.slots.map((s) =>
      s.en.map((term) => ({ term, source: litSourceOf(term, s.cn, topic), off: false }))
    );
    lit.confirmed = false;
    renderLitBuilder();
    renderLitPlan();
    updateLitPreview();
    litSetStatus('草案已载入：请核对词槽与关系、禁用不需要的扩展词，再点「确认并检索」');
    const box = $('litResult');
    if (box) box.hidden = true; // 新草案起新调研：上一主题的旧结果不再并排展示
  } catch (err) {
    litSetStatus(`拆解失败：${err.message}——本次未产生草案，构建器保持原状，可修改后重试`);
  } finally {
    lit.drafting = false;
    if (btn) btn.disabled = false;
  }
}

/* ② 构建器渲染：每槽一行（词槽文本 + 关系下拉[非末槽] + 删除），下方新增词槽与计数。 */
function renderLitBuilder() {
  const wrap = $('litSlots');
  if (!wrap) return;
  wrap.innerHTML = '';
  const empty = $('litBuilderEmpty');
  if (empty) empty.hidden = lit.slots.length > 0;
  lit.slots.forEach((text, i) => {
    const row = document.createElement('div');
    row.className = 'lit-row';
    const lab = document.createElement('label');
    lab.className = 'lit-row-field';
    const span = document.createElement('span');
    span.textContent = `词槽 ${i + 1}`;
    lab.appendChild(span);
    const input = document.createElement('input');
    input.value = text;
    input.dataset.slot = String(i);
    input.setAttribute('aria-label', `第 ${i + 1} 个词槽`);
    input.addEventListener('input', () => setLitSlotText(i, input.value));
    lab.appendChild(input);
    row.appendChild(lab);
    if (i < lit.relations.length) {
      const rel = document.createElement('label');
      rel.className = 'lit-row-rel';
      const rspan = document.createElement('span');
      rspan.textContent = '关系';
      rel.appendChild(rspan);
      const sel = document.createElement('select');
      sel.dataset.rel = String(i);
      sel.setAttribute('aria-label', `第 ${i + 1} 个关系`);
      for (const op of LIT_RELATIONS) {
        const o = document.createElement('option');
        o.value = op;
        o.textContent = op;
        sel.appendChild(o);
      }
      sel.value = LIT_RELATIONS.includes(lit.relations[i]) ? lit.relations[i] : 'AND';
      sel.addEventListener('change', () => setLitRelation(i, sel.value));
      rel.appendChild(sel);
      row.appendChild(rel);
    }
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn ghost sm lit-row-del';
    del.textContent = '删除';
    del.disabled = lit.slots.length <= 1; // 唯一词槽不可删（照参考实现：至少保留一词槽）
    del.title = del.disabled ? '至少保留一个词槽' : `删除词槽 ${i + 1}（连带一个相邻关系）`;
    del.addEventListener('click', () => removeLitSlot(i));
    row.appendChild(del);
    wrap.appendChild(row);
  });
  const add = $('litAddSlotBtn');
  if (add) {
    add.disabled = lit.slots.length >= LIT_MAX_SLOTS;
    add.title = add.disabled ? `最多 ${LIT_MAX_SLOTS} 个词槽` : '追加一个空词槽（默认 AND 连接）';
  }
  const count = $('litSlotCount');
  if (count) count.textContent = `词槽 ${lit.slots.length} / ${LIT_MAX_SLOTS}`;
}

/* 新增词槽：空文本 + 无扩展词；检索式在其补齐扩展词前不能拼装（诚实守卫）。 */
function addLitSlot() {
  if (lit.slots.length >= LIT_MAX_SLOTS) return;
  lit.slots.push('');
  lit.relations.push('AND');
  lit.terms.push([]);
  renderLitBuilder();
  renderLitPlan();
  litTouch();
}

/* 删除词槽：连带删一个相邻关系（右邻的关系；末槽删左邻——照参考实现 removeSlot）。 */
function removeLitSlot(index) {
  if (lit.slots.length <= 1) return;
  const cut = index < lit.relations.length ? index : index - 1;
  lit.slots.splice(index, 1);
  lit.relations.splice(cut, 1);
  lit.terms.splice(index, 1);
  renderLitBuilder();
  renderLitPlan();
  litTouch();
}

function setLitRelation(index, value) {
  if (!LIT_RELATIONS.includes(value) || index < 0 || index >= lit.relations.length) return;
  lit.relations[index] = value;
  litTouch();
}

/* 词槽文本只作概念标注（不进检索式），改动同步 ③ 的词槽标题。 */
function setLitSlotText(index, text) {
  if (index < 0 || index >= lit.slots.length) return;
  lit.slots[index] = text;
  const title = document.querySelector(`#litPlan .lit-plan-slot[data-slot="${index}"] .lit-plan-title`);
  if (title) title.textContent = `词槽 ${index + 1}：${text.trim() || '（未命名）'}`;
  litTouch();
}

/* ③ 扩展词禁用/恢复：禁用即不参与检索，实时重拼预览；点击 chips 重画明细。 */
function toggleLitTerm(slotIndex, term) {
  const entry = (lit.terms[slotIndex] || []).find((t) => t.term === term);
  if (!entry) return;
  entry.off = !entry.off;
  renderLitPlan();
  litTouch();
}

/* 手动补写扩展词：来源标「手动」（诚实区分于 MeSH/词典提案）。 */
function addLitTerm(slotIndex, rawTerm) {
  const term = String(rawTerm || '').trim().replace(/"/g, '');
  if (!term) return;
  const list = lit.terms[slotIndex] || (lit.terms[slotIndex] = []);
  if (list.some((t) => t.term === term)) {
    showToast('该扩展词已存在');
    return;
  }
  list.push({ term, source: '手动', off: false });
  renderLitPlan();
  litTouch();
}

/* ③ 扩展明细渲染：每槽一块——词槽标题 + 扩展词 chips（划线=禁用）+ 手动补词输入。 */
function renderLitPlan() {
  const wrap = $('litPlan');
  if (!wrap) return;
  wrap.innerHTML = '';
  const empty = $('litPlanEmpty');
  const hasAny = lit.terms.some((ts) => ts && ts.length > 0);
  if (empty) empty.hidden = hasAny;
  if (!hasAny) return;
  lit.slots.forEach((text, i) => {
    const block = document.createElement('div');
    block.className = 'lit-plan-slot';
    block.dataset.slot = String(i);
    const title = document.createElement('p');
    title.className = 'lit-plan-title';
    title.textContent = `词槽 ${i + 1}：${text.trim() || '（未命名）'}`;
    block.appendChild(title);
    const list = lit.terms[i] || [];
    if (list.length === 0) {
      const none = document.createElement('p');
      none.className = 'tip';
      none.textContent = '该词槽还没有任何扩展词：手动补写英文检索词，或删除该词槽。';
      block.appendChild(none);
    } else {
      const chips = document.createElement('div');
      chips.className = 'lit-terms';
      list.forEach((entry) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `lit-term${entry.off ? ' off' : ''}`;
        chip.dataset.slot = String(i);
        chip.dataset.term = entry.term;
        chip.setAttribute('aria-pressed', entry.off ? 'true' : 'false');
        chip.title = entry.off ? `恢复 ${entry.term}（重新参与检索）` : `禁用 ${entry.term}（不参与检索）`;
        const src = document.createElement('span');
        src.className = `lit-term-src${entry.source === 'MeSH' ? ' mesh' : ''}`;
        src.textContent = entry.source;
        chip.appendChild(src);
        chip.appendChild(document.createTextNode(entry.term));
        chip.addEventListener('click', () => toggleLitTerm(i, entry.term));
        chips.appendChild(chip);
      });
      block.appendChild(chips);
    }
    const addRow = document.createElement('div');
    addRow.className = 'lit-term-add';
    const inp = document.createElement('input');
    inp.placeholder = '手动添加英文检索词，回车确认';
    inp.setAttribute('aria-label', `词槽 ${i + 1} 手动添加扩展词`);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addLitTerm(i, inp.value);
        inp.value = '';
      }
    });
    addRow.appendChild(inp);
    block.appendChild(addRow);
    wrap.appendChild(block);
  });
}

/* ① 主题字数计数（与服务端 200 界同值；超界变色提示）。 */
function updateLitCounter() {
  const el = $('litCounter');
  const topicEl = $('litTopic');
  if (!el || !topicEl) return;
  const n = topicEl.value.trim().length;
  el.textContent = `${n} / ${LIT_TOPIC_LIMIT} 字符`;
  el.classList.toggle('over', n > LIT_TOPIC_LIMIT);
}

/* 主题计数与视图切换（lit-mode 类统一由 applyViewMode 管理）。 */
function switchLitView(on) {
  applyViewMode(on ? 'lit' : 'design');
  const lm = $('litMain');
  if (lm) lm.hidden = !on;
  const dm = $('designMain');
  if (dm) dm.hidden = on;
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
  // 打回工单缺陷 1：MIMIC 视图启用全视口原版层（隐藏横幅+侧栏，#mimicOriginal 占满视口）；
  // 离开即恢复方案台外壳；其它视图不受影响。
  document.body.classList.toggle('mimic-fullmode', view === 'mimic');
}

function switchMimicView(on) {
  applyViewMode(on ? 'mimic' : 'design');
  const mm = $('mimicMain');
  if (mm) mm.hidden = !on;
  const dm = $('designMain');
  if (dm) dm.hidden = on;
  const lm = $('litMain');
  if (lm) lm.hidden = true;
  document.querySelectorAll('.nav').forEach((nav) => {
    const name = nav.dataset.nav || (nav.id === 'navDesign' ? '方案设计' : '');
    nav.classList.toggle(
      'active',
      (on && name === 'MIMIC 数据分析') || (!on && name === '方案设计')
    );
  });
  if (on && !state.mimicState) {
    // MIMIC 原版复制层（2026-11-25 工单）：动态加载 mimic-original/main.js 挂载五步向导。
    // opts.onExit：全视口原版层的「← 方案台」返回外壳入口（打回工单缺陷 1）。
    // 渲染失败可视 surfaced（不静默卡加载）：向导区显示原因，视图切换本身已完成。
    import('./mimic-original/main.js')
      .then((mo) => mo.mountMimicOriginal($('mimicOriginal'), { onExit: () => switchMimicView(false) }))
      .then((moState) => {
        state.mimicState = moState || true;
      })
      .catch((err) => {
        const w = $('mimicOriginal');
        if (w) w.textContent = `向导加载失败：${err.message}`;
        console.error('[mimic] 复制层加载失败:', err);
      });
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

/* 执行查询（④ 确认并检索）：点击即确认当前预览原文；{ query, confirmed:true } →
   N / B / share / 三档结论 / 查重判断清单。失败诚实：不是零命中。 */
async function litExecute() {
  if (lit.running) return;
  const missing = litFirstIncomplete();
  if (lit.slots.length === 0 || missing !== -1 || !lit.draftQuery) {
    showToast(
      missing !== -1
        ? `第 ${missing + 1} 个词槽没有参与检索的扩展词，无法确认`
        : '检索式尚未就绪，无法确认'
    );
    return;
  }
  if (lit.draftQuery.length > LIT_QUERY_LIMIT) {
    showToast(`检索式 ${lit.draftQuery.length} 字符，超出服务端 ${LIT_QUERY_LIMIT} 上限——请禁用部分扩展词`);
    return;
  }
  const btn = $('litRunBtn');
  const stateEl = $('litRunState');
  lit.running = true;
  if (btn) btn.disabled = true;
  if (stateEl) stateEl.textContent = '已确认，正在检索 PubMed…（≤3 次/秒限速内）';
  try {
    const res = await fetch('/api/lit-execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: lit.draftQuery,
        confirmed: true,
        topic: (($('litTopic') ? $('litTopic').value : '').trim() || lit.topic || ''),
        primaryTerm: litActiveTerms(lit.terms[0])[0] || '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    lit.result = data;
    lit.confirmed = true;
    renderLitResult(data);
    showToast('检索完成：三档结论与查重判断见下方（判定只是重复风险提示，不是重复确认）');
  } catch (err) {
    if (stateEl) stateEl.textContent = `查询未完成：${err.message}`;
    showToast(`查询未完成（不是零命中）：${err.message}`);
  } finally {
    lit.running = false;
    updateLitRunGate();
  }
}

/* 结果渲染：检索式/N/B/share/三档/查重判断清单/检索时间与限制（纪律要求随附）。
   （邻近主题候选已下线、插入编辑器按钮已删——业主裁定 2026-11-25，前端不再渲染这两块。） */
function renderLitResult(data) {
  const box = $('litResult');
  box.hidden = false;
  $('litRQuery').value = data.query;
  $('litRBQuery').value = data.bQuery || '';
  $('litRN').value = String(data.totalResults);
  $('litRB').value = data.b == null ? (data.level === 'indeterminate' ? '未读到结果' : '未查询/不适用') : String(data.b);
  $('litRShare').value = data.share ? `${data.share.decimal.toFixed(3)}（${data.share.percent}）` : '不适用';
  $('litRTier').value = data.tier || '';
  $('litRAt').value = formatLocalDateTime(data.retrievedAt); // 本机时区显示，不再出现 UTC 原文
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
}

/* 服务端 ISO（UTC）→ 本机时区「YYYY-MM-DD HH:mm:ss」显示。纯函数（无 DOM）：
   空/非法输入原样返回（诚实：不编造时间，也不猜格式）。业主工单 2026-11-25：
   页面不再出现 UTC 原文，检索时间一律本机时间。 */
export function formatLocalDateTime(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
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
    // 数据集槽位重做（工单 item 37 · 2026-11-26）：行 = 整行拼装文本，随 datasets
    // 送服务端（组键→行文本数组）；values 组键数组同步携带（生成层两条取数路等价）。
    // 「数据集个数」概念整体废除——计数位已改为数据集组主标记（模板手术），无补偿。
    const dsRows = collectDatasetRows();
    for (const [key, rows] of Object.entries(dsRows)) values[key] = rows;
    let adopted = state.datasetSelections.get(t.id) || [];
    const stale = adopted.filter(item => !(dsRows[item.selection.targetKey] || []).includes(item.text));
    if (stale.length) {
      if (!window.confirm('已确认的数据集行发生变化。撤销失配的分组采用记录并继续生成吗？取消可返回重新核验。')) { updateGen(); genNote.textContent = '请重新确认数据集分组'; return; }
      adopted = adopted.filter(item => !stale.includes(item));
      state.datasetSelections.set(t.id, adopted);
    }
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: t.id,
        values,
        ...mrRequestFields($('cellGroups')),
        datasets: Object.keys(dsRows).length ? dsRows : undefined,
        datasetSelections: adopted.map(item => item.selection),
        exposures: Object.keys(exposures).length ? exposures : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (!data.adoptionError && data.adoption) {
      for (const item of adopted) datasetReviewController.recordAdoption({ gse: item.selection.gse });
    }
    state.outputFile = data.file;
    state.generatedMrValues = (t.userMarkers || []).includes(MR_MARKER) ? { templateId: t.id, values } : null;
    // STEP 3（并入指令 2026-11-23）：文件名有值 → 清洗后作为下载文件名并自动触发下载；
    // 未填 → 回落服务端自动命名（模板名-时间戳）。落盘留存照旧（下载是前端触发）。
    const fname = sanitizeFilename(state.docFilename);
    const fallbackName = decodeURIComponent(String(data.file).split('/').pop() || '');
    const dlName = fname ? `${fname}.docx` : fallbackName;
    genNote.textContent = data.adoptionError || `已生成 ${tplTitle(t)}（${data.bytes.toLocaleString()} 字节），已触发下载（${dlName}），编辑器加载中…`;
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
    if (mode === 'generated' && state.generatedMrValues?.templateId === state.selectedId) {
      for (const [param, bindings] of bindMrGeneratedPreview($('editorDoc'), state.generatedMrValues.values)) {
        state.editorSync.spans.set(param, bindings);
      }
    }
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

  // 调研板块 · 文献计量学（四步工作台）：①拆解 ②构建器 ③扩展 ④确认并检索
  const litTopicEl = $('litTopic');
  if (litTopicEl) {
    litTopicEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') litDecompose();
    });
    litTopicEl.addEventListener('input', updateLitCounter);
  }
  const litDraftBtn = $('litDraftBtn');
  if (litDraftBtn) litDraftBtn.addEventListener('click', litDecompose);
  const litAddSlotBtn = $('litAddSlotBtn');
  if (litAddSlotBtn) litAddSlotBtn.addEventListener('click', addLitSlot);
  const litRunBtn = $('litRunBtn');
  if (litRunBtn) litRunBtn.addEventListener('click', litExecute);
  renderLitBuilder(); // 初始空态（词槽 0/8、预览说明）
  renderLitPlan();
  updateLitPreview();
  updateLitCounter();

  document.querySelectorAll('.nav[data-nav]').forEach((nav) => {
    nav.addEventListener('click', () => {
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
    designNav.addEventListener('click', () => { switchLitView(false); switchMimicView(false); }); // 切回方案设计视图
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

/* ---------- 「刷新台账」的纯逻辑（工单 2026-11-24：加载反馈与结果提示） ----------
   抽出可测部分：成功文案 / 失败文案 / 按钮可点判断 / 带时限请求。
   零依赖纯函数；文案只用接口给的数字，缺数字如实显示 0，不编造。 */
export const LEDGER_REFRESH_TIMEOUT_MS = 30000; // 客户端时限：超时必须中止并报出来
export const LEDGER_SUCCESS_HIDE_MS = 4000; // 成功提示自动隐藏的时长

/**
 * 成功提示文案：三个数字全部取自接口。
 * @param {{rowCount?: number, admittedIds?: string[], total?: number}} data 接口成功响应
 * @returns {string} 例如 `已刷新：台账 207 行，准入 2 条（共 52 条模板）`
 */
export function formatSyncSuccess(data) {
  const d = data || {};
  const rowCount = Number.isFinite(Number(d.rowCount)) ? Number(d.rowCount) : 0;
  const admitted = Array.isArray(d.admittedIds) ? d.admittedIds.length : 0;
  const total = Number.isFinite(Number(d.total)) ? Number(d.total) : 0;
  return `已刷新：台账 ${rowCount} 行，准入 ${admitted} 条（共 ${total} 条模板）`;
}

/**
 * 失败提示文案：按状态码给可读原因；409 与 429 保持「正在刷新 / 刚刷新过」语义。
 * @param {number} status HTTP 状态码；0 表示网络层失败（未拿到响应）
 * @param {{error?: string}} [data] 响应体（服务端原因）
 * @returns {string} 可读文案
 */
export function formatSyncError(status, data) {
  const detail = data && typeof data.error === 'string' ? data.error.trim() : '';
  switch (Number(status)) {
    case 403:
      // 服务端原因已含「已关闭」语义时直接用它的原话，避免重复拼接
      return detail || '刷新已关闭（服务端未开启台账刷新）';
    case 409:
      return detail || '正在刷新中，请稍候再试';
    case 429:
      return detail || '刚刷新过，请稍后再试';
    case 502:
      return `拉取飞书台账失败：${detail || '未知原因'}`;
    default:
      if (!Number(status)) return `网络异常，未能连接服务${detail ? `：${detail}` : ''}`;
      return detail || `刷新失败（HTTP ${status}）`;
  }
}

/**
 * 按钮是否可点：不在刷新中、按钮未禁用才可发起。
 * @param {{inFlight?: boolean, buttonDisabled?: boolean}} [state]
 * @returns {boolean}
 */
export function canStartLedgerRefresh({ inFlight = false, buttonDisabled = false } = {}) {
  return !inFlight && !buttonDisabled;
}

/**
 * 发一次刷新请求（30 秒时限；超时以 code='TIMEOUT' 拒绝）。
 * @param {{timeoutMs?: number, fetchImpl?: typeof fetch, signal?: AbortSignal}} [options]
 * @returns {Promise<any>} 接口成功响应
 */
export async function requestLedgerSync({ timeoutMs = LEDGER_REFRESH_TIMEOUT_MS, fetchImpl, signal } = {}) {
  return fetchJsonWithTimeout('/api/sync-ledger', { body: {}, timeoutMs, fetchImpl, signal });
}

/**
 * GET 一个 JSON 接口，带时限与可取消（刷新成功后跟随拉取页面清单用）。
 * 错误契约与 requestLedgerSync 一致：超时 code='TIMEOUT'、取消 'ABORTED'、
 * 非 2xx 'HTTP_ERROR'（带 status）、响应非 ok:true 'BAD_RESPONSE'（带 status）。
 * @param {{timeoutMs?: number, fetchImpl?: typeof fetch, signal?: AbortSignal}} [options]
 * @returns {Promise<any>} 接口成功响应
 */
export async function requestActivityTags({ timeoutMs = LEDGER_REFRESH_TIMEOUT_MS, fetchImpl, signal } = {}) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (typeof doFetch !== 'function') {
    throw Object.assign(new Error('当前环境不支持网络请求'), { code: 'NO_FETCH' });
  }
  const timeoutMessage = () => {
    const detail = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)} 秒` : `${timeoutMs} 毫秒`;
    return Object.assign(new Error(`请求超时（${detail}未响应）`), { code: 'TIMEOUT' });
  };
  const abortedMessage = () => Object.assign(new Error('请求已取消'), { code: 'ABORTED' });
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  let rejectAbort = null;
  const onExternalAbort = () => {
    controller.abort();
    if (rejectAbort) rejectAbort(abortedMessage());
  };
  if (signal) {
    if (signal.aborted) controller.abort();
    signal.addEventListener('abort', onExternalAbort);
  }
  const work = Promise.resolve()
    .then(() =>
      doFetch('/api/activity-tags', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    )
    .then(async (res) => {
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw Object.assign(new Error((data && data.error) || `HTTP ${res.status}`), {
          code: 'HTTP_ERROR',
          status: res.status,
        });
      }
      if (!data || data.ok !== true) {
        throw Object.assign(new Error((data && data.error) || `HTTP ${res.status}`), {
          code: 'BAD_RESPONSE',
          status: res.status,
        });
      }
      return data;
    });
  const timeoutGate = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(timeoutMessage());
    }, timeoutMs);
  });
  const abortGate = signal
    ? new Promise((_, reject) => {
        rejectAbort = reject;
        if (signal.aborted) reject(abortedMessage());
      })
    : new Promise(() => {});
  try {
    return await Promise.race([work, timeoutGate, abortGate]);
  } catch (err) {
    if (timedOut) throw timeoutMessage();
    if (signal && signal.aborted && !(err && err.code)) throw abortedMessage();
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * 跟随拉取失败时的提示文案：明确区分「服务端已刷新」与「页面清单没更新」。
 * @param {{rowCount?: number}} data 刷新接口的成功响应（服务端已完成）
 * @param {{code?: string, message?: string, status?: number}} err 跟随 GET 的错误
 * @returns {string} 可读警示文案（不是成功文案）
 */
export function formatFollowUpFailure(data, err) {
  const rows = Number.isFinite(Number(data && data.rowCount)) ? Number(data.rowCount) : 0;
  let reason;
  if (err && err.code === 'TIMEOUT') reason = '拉取页面清单超时';
  else if (err && err.code === 'ABORTED') reason = '拉取页面清单已取消';
  else if (err && err.status) reason = `拉取页面清单失败（HTTP ${err.status}：${err.message || '未知原因'}）`;
  else reason = `拉取页面清单失败（${(err && err.message) || '未知原因'}）`;
  return `服务端已刷新（台账 ${rows} 行），但页面清单没更新：${reason}；清单保持不变，可再点一次刷新`;
}

let ledgerRefreshInFlight = false;
let ledgerMsgTimer = null;
let ledgerMsgNode = null;

/* 按钮旁的结果行（index.html 不动，首次使用时挂在按钮后面；用模块变量持有节点）。 */
function ledgerMsgEl() {
  if (ledgerMsgNode && ledgerMsgNode.isConnected) return ledgerMsgNode;
  const btn = $('syncLedgerBtn');
  if (!btn) return null;
  const el = document.createElement('span');
  el.className = 'ledger-msg';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  btn.after(el);
  ledgerMsgNode = el;
  return el;
}

/**
 * 显示结果行：成功 4 秒后自动隐藏；失败（autoHideMs=0）停留可见。
 * @param {string} text 文案
 * @param {'ok'|'err'|''} [kind] 样式
 * @param {number} [autoHideMs] >0 时到点隐藏
 */
function showLedgerMsg(text, kind = '', autoHideMs = 0) {
  const el = ledgerMsgEl();
  if (!el) return;
  clearTimeout(ledgerMsgTimer);
  el.textContent = text;
  el.className = `ledger-msg${kind ? ` ${kind}` : ''}`;
  el.hidden = false;
  if (autoHideMs > 0) {
    ledgerMsgTimer = setTimeout(() => {
      el.hidden = true;
    }, autoHideMs);
  }
}

/* 「刷新台账」按钮：服务端重拉飞书台账 → 前端重取口径 → 重绘 STEP1。
   进行中：按钮禁用 + 转圈 +「刷新中…」；成功显示接口数字并 4 秒后隐藏；
   失败停留显示原因，不清空清单、不假装成功；两个请求都 30 秒超时中止。
   注意区分两种失败：刷新本身失败（formatSyncError）与「服务端已刷新、但页面清单没拉下来」
   （formatFollowUpFailure）——后者绝不显示成功文案，清单保持不动。 */
async function refreshLedger() {
  const btn = $('syncLedgerBtn');
  if (!btn || !canStartLedgerRefresh({ inFlight: ledgerRefreshInFlight, buttonDisabled: btn.disabled })) {
    return;
  }
  ledgerRefreshInFlight = true;
  const label = btn.textContent;
  const msgEl = ledgerMsgEl();
  if (msgEl) msgEl.hidden = true; // 先收起上一条旧结果，避免误读
  btn.disabled = true;
  btn.classList.add('is-loading');
  btn.setAttribute('aria-busy', 'true');
  btn.textContent = '刷新中…';
  try {
    const data = await requestLedgerSync();
    let td = null;
    let followUpError = null;
    try {
      td = await requestActivityTags();
    } catch (err) {
      followUpError = err; // 跟随请求失败：不套用口径、不重绘、不报成功
    }
    if (followUpError) {
      showLedgerMsg(formatFollowUpFailure(data, followUpError), 'err');
    } else {
      applyActivityTags(td);
      renderGrid();
      showLedgerMsg(formatSyncSuccess(data), 'ok', LEDGER_SUCCESS_HIDE_MS);
    }
  } catch (err) {
    const message =
      err && err.code === 'TIMEOUT'
        ? '刷新超时，请重试'
        : formatSyncError(err && err.status ? err.status : 0, { error: (err && err.message) || '' });
    showLedgerMsg(message, 'err');
  } finally {
    ledgerRefreshInFlight = false;
    btn.disabled = false;
    btn.classList.remove('is-loading');
    btn.removeAttribute('aria-busy');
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
