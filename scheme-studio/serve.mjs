// 售前方案台 · 方案设计 —— 静态服务（node:http，零依赖）
// 启动即读 assets/scheme/manifest.json；提供静态文件、GET /api/manifest、
// POST /api/generate（生成成品 docx）、POST /api/save（编辑器保存回传落盘）、
// POST /api/geo-search（GEO 数据集索引流式检索）、
// POST /api/geo-survey（agentic RAG 调研循环：LLM 全在服务端，DS-GEO-AI-SURVEY-001 增补；
// 工单 DS-GEO-CURATED-001：每轮先查精选库 curated-library.jsonl，不足再扫全量索引）、
// GET /output/*（成品下载）、/wordcraft/* 与 /fonts/*（静态，MIME 补全）。
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDocx, parseZip } from './generate.mjs';
import { syncLedger, DEFAULT_CRED_PATH as DEFAULT_LEDGER_CRED } from './ledger-sync.mjs';
import { createQaApi } from './qa-engine/qa-server.mjs';
import {
  searchGeoLibrary,
  resolveGeoLibraryPath,
  GEO_DEFAULT_LIMIT,
  GEO_MAX_LIMIT,
} from './geo-search.mjs';
import { runGeoSurvey, SURVEY_DEFAULT_LIMIT } from './geo-survey.mjs';
import { resolveCuratedLibraryPath, loadCuratedLibrary } from './geo-curated.mjs';
import { yingwenHostsOfDocText, companionPlanOf } from './app.js';
import {
  screenPhenotypes,
  countExclusions,
  englishTermOf,
  recheckQueryOf,
  PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS,
  PHENOTYPE_RECHECK_MAX_ITEMS,
} from './phenotype-screen.mjs';
import { defaultLlm } from './qa-engine/llm.mjs';
import {
  litDraftPrompt,
  parseLitDraft,
  assembleQuery,
  duplicateQuery,
  shareOf,
  volumeLevel,
  evidenceLevel,
  tierText,
  searchRequestUrl,
  summaryRequestUrl,
  readSearchFields,
  readSummaryFields,
  eutilsFetch,
  createRateLimiter,
  STANDING_LIMITATION,
  NOT_PERFORMED_LIMITATION,
  NO_RESULT_LIMITATION,
} from './bibliometrics.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/* ---------- 英文名 AI 起草（工单：伴随行接通 AI） ----------
   提示词构造/回复解析为纯函数（可测）。解析诚实原则：模型输出含中文/为空/超长 → 判失败
   返回原因，绝不把不合格输出当草稿填给用户。 */
export function draftPrompt(text, kind) {
  const t = String(text || '').trim();
  const k = String(kind || '').trim() || '术语';
  return [
    {
      role: 'system',
      content:
        '你是医学文献术语翻译助手。把中文医学术语翻译为规范英文（疾病/药物/表型按医学标准命名），只输出英文，不要解释。',
    },
    { role: 'user', content: `请给出「${t}」（${k}）的规范英文医学术语，只输出英文本身。` },
  ];
}

export function parseDraft(reply) {
  let s = String(reply || '').trim();
  if (!s) return { ok: false, reason: '模型返回空内容' };
  s = (s.split('\n').map((x) => x.trim()).filter(Boolean)[0] || '').trim();
  s = s
    .replace(/^["'“”「」『』〔\[（(]+/, '')
    .replace(/["'“”「」『』〕\]）)]+$/, '')
    .trim();
  s = s.replace(/^(?:英文名|英文|English(?:\s*name)?|Term)\s*[:：]\s*/i, '').trim();
  s = s.replace(/[。．]+$/, '').replace(/\.+$/, '').trim(); // 尾句号（中日英）不属术语本体
  if (!s) return { ok: false, reason: '模型返回空内容' };
  if (/[一-龥]/.test(s)) return { ok: false, reason: '模型输出含中文（未按要求只输出英文），已拒绝填充' };
  if (s.length > 200) return { ok: false, reason: '模型输出过长，已拒绝填充' };
  return { ok: true, draft: s };
}

/* 起草超时预算（管家裁定 2026-11-23：15s→30s，长复合术语首试不白丢；测试可经 opts 覆盖）。 */
export const AI_DRAFT_TIMEOUT_MS = 30000;
/* FAERS 转发超时预算（管家裁定 2026-11-24：15s→120s 放宽，companion-tags ⑦① 同名同值；
   实际预算 = opts.faersTimeoutMs 注入优先，缺省取本常量；测试可覆盖）。 */
export const FAERS_QUERY_TIMEOUT_MS = 120000;
const MANIFEST_PATH = path.join(ROOT, '..', 'assets', 'scheme', 'manifest.json');
const ASSETS_SCHEME_DIR = path.join(ROOT, '..', 'assets', 'scheme', 'templates');
const OUTPUT_DIR = path.join(ROOT, 'output');
const LEDGER_PATH = path.join(ROOT, '..', 'assets', 'scheme', 'feishu-ledger.json');
/* 表型初筛快照清单（脚本 scripts/gen-phenotype-manifest.ts 生成；工单：表型槽 AI 生成）。
   与桌面版同一个 manifest，只读、不重算、不改写。 */
const PHENOTYPE_MANIFEST_PATH = path.join(ROOT, '..', 'assets', 'taolu', 'phenotypes', 'manifest.json');

/* ---------- 英文名伴随字段扫描（工单：英文名与对应字段同行） ----------
   对清单中含 [英文名] 的模板读 docx 正文，按文档实况推导宿主（纯函数见 app.js）。
   启动一次性扫描（47 份 × 小文件，毫秒级）；单份读失败跳过不拖垮启动。 */
export function scanCompanions(manifest, templatesDir = ASSETS_SCHEME_DIR) {
  const map = {};
  let scanned = 0;
  for (const t of manifest) {
    if (!(t.aiMarkers || []).includes('[英文名]')) continue;
    try {
      const buf = readFileSync(path.join(templatesDir, t.relativePath));
      const doc = parseZip(buf).find((e) => e.name === 'word/document.xml');
      const text = doc ? doc.data.toString('utf8').replace(/<[^>]+>/g, '') : '';
      const plan = companionPlanOf(yingwenHostsOfDocText(text));
      if (plan) map[t.id] = plan;
      scanned += 1;
    } catch {
      // 单模板读失败：跳过（该模板英文名回退独立行），不影响其余
    }
  }
  return { map, scanned };
}

/* ---------- 飞书台账加载（工单：STEP1 活动标签筛选） ----------
   assets/scheme/feishu-ledger.json 由 scripts/sync-feishu-ledger.mjs 手动同步落盘；
   缺文件/坏 JSON → available:false（前端降级维持数据方向老选项），不崩。 */
export function loadFeishuLedger(p) {
  let raw;
  try {
    raw = readFileSync(p, 'utf8');
  } catch (err) {
    return {
      exists: false,
      rows: [],
      fetchedAt: null,
      reason: err && err.code === 'ENOENT' ? '台账未同步（文件缺失）' : `读取失败：${err.message}`,
    };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { exists: false, rows: [], fetchedAt: null, reason: `JSON 解析失败：${err.message}` };
  }
  const rows = Array.isArray(data && data.rows) ? data.rows : [];
  const usable = rows.filter(
    (r) => r && typeof r.fileName === 'string' && Array.isArray(r.activityTags)
  );
  return {
    exists: usable.length > 0,
    rows: usable,
    fetchedAt: (data && data.fetchedAt) || null,
    rowCount: (data && data.rowCount) || rows.length,
    reason: usable.length === 0 ? '台账无可用行' : null,
  };
}

/* ---------- 台账名称归一匹配（工单：STEP1 准入门禁，用户裁定 2026-11-23） ----------
   台账文件名是销售/活动变体形态（客户名前缀/日期前缀/618 价格前缀/[]后缀/活动尾缀），
   清单文件名是标准化形态。归一规则（纯函数，台账全量实测校准）：
   剥扩展名 → 剥 [] 后缀组（档位/活动/版本）→ 剥 618 价格类前缀 → 剥日期-客户名前缀
   → 剥裸日期前缀 → 剥活动/版本尾缀；归一后相等 = 同一套路。
   验收锚点：台账「4+MIMIC回顾性研究[28DAY][v11月]」→「4+MIMIC回顾性研究」
   ＝清单「4+MIMIC回顾性研究.docx」归一结果。 */
export function normalizeSchemeName(name) {
  let s = String(name || '').trim();
  s = s.replace(/\.(docx?|pdf|xlsx?)$/i, ''); // 扩展名
  s = s.replace(/\[[^\]]*\]/g, ''); // [] 后缀组
  s = s.replace(/^618-[\d.]+[wW]（[^）]*）-/, ''); // 618-3.8w（活动价2.8w）-
  s = s.replace(/^[（(]618活动[\d.]+[wW][）)][\d.]+[wW]-/, ''); // (618活动5.8w)6.8w-
  // 日期-客户名-（生煎包/Shine/何祥宇/Lcccccc）；客户段不含「+」（防误剥「5+肿瘤」类方案结构段）
  s = s.replace(/^\d{6,8}-[^-\s+]{1,12} ?-/, '');
  s = s.replace(/^\d{6,8}(?=[^\d])/, ''); // 裸日期前缀（20250506缺血性卒中-…）
  s = s.replace(/[-–]\d{3,4}直播间?套路$/, ''); // -0901直播间套路 尾缀
  s = s.replace(/[-–]\d{3,4}活动$/, ''); // -0901活动 尾缀
  s = s.replace(/[-–\s]?\d{2}\.\d{1,2}\.\d+$/, ''); // 版本尾缀 24.11.6（三段式，分隔符可省）
  return s.replace(/\s+/g, ' ').trim();
}

/* 台账行 → 清单模板的标签归属（纯函数）：归一匹配（见 normalizeSchemeName）。
   field 选列：'activityTags'（活动标签）| 'categories'（套路大类，工单补充：研究类型筛选）。
   对不齐如实上报（回执附对齐统计），不擅自合并口径。 */
export function ledgerTagMap(rows, manifest, field = 'activityTags') {
  const byNorm = new Map();
  let collisions = 0;
  for (const t of manifest) {
    const k = normalizeSchemeName(t.fileName);
    if (!k) continue;
    if (byNorm.has(k)) {
      // 同名文件多登记（实况：单细胞 肿瘤/非肿瘤 4 对共享同一文件名）——同键全部归属
      collisions += 1;
      byNorm.get(k).push(t.id);
    } else {
      byNorm.set(k, [t.id]);
    }
  }
  const tagsById = {};
  for (const r of rows || []) {
    const tids = byNorm.get(normalizeSchemeName(r.fileName)) || [];
    const values = Array.isArray(r[field]) ? r[field] : [];
    for (const label of values) {
      const name = String(label || '').trim();
      if (!name) continue;
      for (const tid of tids) {
        (tagsById[tid] = tagsById[tid] || new Set()).add(name);
      }
    }
  }
  // 计数 = 携带该标签的「模板数」（tagsById 去重后派生，多行同标签不重复计）
  const counts = {};
  for (const labels of Object.values(tagsById)) {
    for (const label of labels) counts[label] = (counts[label] || 0) + 1;
  }
  // 排序：次数降序，并列按码点序（locale 无关，跨机稳定）
  const tags = Object.entries(counts)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  return {
    tags,
    tagsById: Object.fromEntries(Object.entries(tagsById).map(([k, v]) => [k, [...v]])),
    matchedTemplates: Object.keys(tagsById).length,
    manifestCollisions: collisions,
  };
}

/* 筛选选项全量值域（并入指令 2026-11-23：用户报「活动标签选不了」）：
   options = 台账该列全部去重值域（不随准入/对齐收窄，始终可选）；
   计数 = 当前显示（准入后）模板中含该值的数量（可为 0，如实显示）。 */
export function ledgerFullDomain(rows, admittedManifest, field) {
  const domain = new Set();
  for (const r of rows || []) {
    const values = Array.isArray(r[field]) ? r[field] : [];
    for (const v of values) {
      const s = String(v || '').trim();
      if (s) domain.add(s);
    }
  }
  const counted = ledgerTagMap(rows, admittedManifest, field);
  const countOf = new Map(counted.tags.map((t) => [t.label, t.count]));
  return [...domain]
    .map((label) => ({ label, count: countOf.get(label) || 0 }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

/* ---------- 台账派生状态（准入 / 标签归属 / 文件名预填源） ----------
   2026-11-24 工单（业主裁定 A+B）：网页「刷新台账」按钮要求不重启即生效，
   故把原先只在启动时算一次的派生值收进可重算的状态对象：
   POST /api/sync-ledger 落盘新快照后重建一次，/api/activity-tags 每次读它。
   纯派生，无副作用（除日志）；口径与 2026-11-23 用户裁定完全一致。 */
export function buildLedgerState(manifest, { ledgerPath = LEDGER_PATH, admissionStrict = true } = {}) {
  const ledger = loadFeishuLedger(ledgerPath);
  // 准入门禁（用户裁定 2026-11-23）：仅标准化行可准入 STEP1；台账不可用 → 门禁失效降级全显示（日志注明）。
  const admission = ledger.exists ? buildAdmission(ledger.rows, manifest, admissionStrict) : null;
  const admittedManifest =
    admission && admission.admittedIds.length
      ? manifest.filter((t) => admission.admittedIds.includes(t.id))
      : ledger.exists && admissionStrict
        ? [] // 严格口径下无任何标准化行 → 准入集为空（STEP1 显示 0 个，如实执行用户裁定）
        : manifest; // 台账不可用 → 门禁失效，维持全显示（测试期放宽同走此支：全部可见）
  if (ledger.exists && !admissionStrict) {
    console.log(
      `[admission] 测试期准入放宽（ADMISSION_STRICT=0）：全部 ${manifest.length} 个模板可见（严格口径保留：删环境变量+重启即恢复）`
    );
  }
  const tagInfo = ledger.exists ? ledgerTagMap(ledger.rows, admittedManifest) : null;
  const catInfo = ledger.exists ? ledgerTagMap(ledger.rows, admittedManifest, 'categories') : null;
  // STEP3 文件名默认值数据源（并入指令 2026-11-23）：归一匹配行 → 客户/工作量/产品名。
  // 同一模板命中多行时取「非空段最多」的行（并列取台账序首个），并带 matchedFile 备查。
  const ledgerMatchByTpl = {};
  if (ledger.exists) {
    const byNorm = new Map();
    for (const t of manifest) {
      const k = normalizeSchemeName(t.fileName);
      if (!k) continue;
      if (!byNorm.has(k)) byNorm.set(k, []);
      byNorm.get(k).push(t.id);
    }
    const matches = {};
    for (const r of ledger.rows) {
      const tids = byNorm.get(normalizeSchemeName(r.fileName)) || [];
      for (const tid of tids) (matches[tid] = matches[tid] || []).push(r);
    }
    for (const [tid, rows] of Object.entries(matches)) {
      let best = rows[0];
      let bestScore = -1;
      for (const r of rows) {
        const score = ['customer', 'workload', 'productName'].reduce((s, k) => s + (r[k] ? 1 : 0), 0);
        if (score > bestScore) {
          best = r;
          bestScore = score;
        }
      }
      ledgerMatchByTpl[tid] = {
        customer: best.customer || null,
        workload: best.workload || null,
        productName: best.productName || null,
        matchedFile: best.fileName || null,
      };
    }
  }
  // 选项全量值域（并入指令：选项不随准入收窄，计数按显示模板、0 计数如实显示）
  const tagDomain = ledger.exists ? ledgerFullDomain(ledger.rows, admittedManifest, 'activityTags') : null;
  const catDomain = ledger.exists ? ledgerFullDomain(ledger.rows, admittedManifest, 'categories') : null;
  if (!ledger.exists) {
    console.log(
      `[activity-tags] 台账不可用（${ledgerPath}${ledger.reason ? `：${ledger.reason}` : ''}），STEP1 维持数据方向筛选且准入失效全显示——先跑 node scripts/sync-feishu-ledger.mjs`
    );
  } else {
    console.log(
      `[activity-tags] 台账已加载：${ledger.rowCount} 行（可用 ${ledger.rows.length}），活动标签值域 ${tagDomain.length} 种、套路大类值域 ${catDomain.length} 种（选项取全量值域；准入模板 ${admission.admittedIds.length} 个${admissionStrict ? '' : '，测试期放宽'}，计数按显示模板）`
    );
    console.log(
      `[admission] STEP1 准入（${admissionStrict ? '严格' : '测试期放宽'}）：标准化行 ${admission.standardizedRows} → 准入模板 ${admission.admittedIds.length}/${manifest.length}${admissionStrict ? `（${admission.admittedIds.join('、') || '无'}）` : ''}`
    );
  }
  return { ledger, admission, admittedManifest, tagInfo, catInfo, ledgerMatchByTpl, tagDomain, catDomain };
}

/* STEP1 准入（用户裁定 2026-11-23）：仅「台账行标准化（自动化）非空」的套路可显示。
   归一匹配到标准化行的清单模板才进准入集；匹配不到/未标准化 → 不显示。
   同名文件多登记（肿瘤/非肿瘤共享文件名）按同键全部准入。 */
/* 准入开关（管家裁定 2026-11-23 测试期）：ADMISSION_STRICT 缺省 '1'=严格（仅标准化行准入）；
   ='0' 测试期放宽——跳过标准化过滤、全部模板可见（日志注明）。恢复严格=删除该环境变量+重启。 */
export const ADMISSION_STRICT_DEFAULT = true;

export function buildAdmission(rows, manifest, strict = true) {
  const byNorm = new Map();
  for (const t of manifest) {
    const k = normalizeSchemeName(t.fileName);
    if (!k) continue;
    if (byNorm.has(k)) byNorm.get(k).push(t.id);
    else byNorm.set(k, [t.id]);
  }
  let standardizedRows = 0;
  for (const r of rows || []) {
    if (!r.standardized) continue;
    standardizedRows += 1;
  }
  if (!strict) {
    return {
      admittedIds: manifest.map((t) => t.id).sort(),
      standardizedRows,
      total: manifest.length,
      relaxed: true,
    };
  }
  const admitted = new Set();
  for (const r of rows || []) {
    if (!r.standardized) continue;
    const tids = byNorm.get(normalizeSchemeName(r.fileName)) || [];
    for (const tid of tids) admitted.add(tid);
  }
  return { admittedIds: [...admitted].sort(), standardizedRows, total: manifest.length };
}

/* 暴露标准件库路径：环境变量 EXPOSURE_BLOCKS_PATH 覆盖 > 默认 assets/scheme/exposure-blocks.json。
   （工单：MIMIC 双暴露下拉+标准件拼接；正式资产与 staging/pipeline/blocklib.json 内容一致。） */
export function resolveExposureBlocksPath(env = process.env) {
  const custom = env && env.EXPOSURE_BLOCKS_PATH ? String(env.EXPOSURE_BLOCKS_PATH).trim() : '';
  return custom
    ? path.resolve(custom)
    : path.join(ROOT, '..', 'assets', 'scheme', 'exposure-blocks.json');
}

/* 加载标准件库：只保留生成与下拉所需三字段（id/inline/paras[].rawXml）。
   文件缺失/坏 JSON/结构不符 → exists:false（下拉降级为文本输入，不崩）；
   单件字段残缺或重 id → 跳过计数，不拖垮整库。 */
export function loadExposureBlocks(p) {
  let raw;
  try {
    raw = readFileSync(p, 'utf8');
  } catch (err) {
    return {
      exists: false,
      blocks: [],
      skipped: 0,
      reason: err && err.code === 'ENOENT' ? '文件缺失' : `读取失败：${err.message}`,
    };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { exists: false, blocks: [], skipped: 0, reason: `JSON 解析失败：${err.message}` };
  }
  const arr = Array.isArray(data)
    ? data
    : data && Array.isArray(data.blocks)
      ? data.blocks
      : null;
  if (!arr) {
    return { exists: false, blocks: [], skipped: 0, reason: '结构不符（应为 {blocks:[…]} 或数组）' };
  }
  const blocks = [];
  let skipped = 0;
  for (const b of arr) {
    const id = b && typeof b.id === 'string' ? b.id.trim() : '';
    const inline = b && typeof b.inline === 'string' ? b.inline.trim() : '';
    const paras = b && Array.isArray(b.paras)
      ? b.paras
          .map((x) => (x && typeof x.rawXml === 'string' ? x.rawXml : ''))
          .filter((s) => s.trim())
      : [];
    // 全文行（标准件段落纯文本，工单并入 2026-11-23：编辑器槽段实时联动预览用）
    const lines = b && Array.isArray(b.paras)
      ? b.paras.map((x) => (x && typeof x.text === 'string' ? x.text.trim() : '')).filter(Boolean)
      : [];
    if (!id || !inline || !paras.length || blocks.some((x) => x.id === id)) {
      skipped += 1;
      continue;
    }
    blocks.push({ id, inline, paras, lines });
  }
  return {
    exists: blocks.length > 0,
    blocks,
    skipped,
    reason: blocks.length === 0 ? '无有效标准件' : null,
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ttc': 'font/collection',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
};

const STATIC_FILES = {
  '/': { file: 'index.html' },
  '/index.html': { file: 'index.html' },
  '/styles.css': { file: 'styles.css' },
  '/app.js': { file: 'app.js' },
  '/qa.js': { file: 'qa.js' },
  '/geo-needs.mjs': { file: 'geo-needs.mjs' }, // app.js 的浏览器端依赖（需求收集过滤纯函数）
  '/phenotype-screen.mjs': { file: 'phenotype-screen.mjs' }, // app.js 的浏览器端依赖（表型快照初筛纯函数）
  '/editor.js': { file: 'editor.js' }, // DS-EDITOR-001：阉割版编辑器内核（docx⇄HTML 往返，浏览器端依赖）
  '/mimic.js': { file: 'mimic.js' }, // DS-MIMIC-UI-001：MIMIC 模块内核（步骤/守卫/模拟数据/SVG）
  '/mimic-ui.js': { file: 'mimic-ui.js' }, // DS-MIMIC-UI-001：五步向导 UI 渲染（浏览器端依赖）
  '/faers.js': { file: 'faers.js' }, // DS-FAERS-UI：FAERS 模块内核（查询类型/信号检测/模拟数据）
  '/faers-ui.js': { file: 'faers-ui.js' }, // DS-FAERS-UI：FAERS UI 渲染（浏览器端依赖）
};

/* ---------- 静态资源版本化缓存（产品级缓存策略 2026-11-24） ----------
   ASSET_VERSION = 单一发布常量：改它 → index.html 与模块导入里的资源 URL 全部带上新
   ?v= → 所有客户端下次访问自动取全新副本（零手动清缓存）。
   分级：index.html=no-cache（每次协商校验）；版本化 js/css（URL 带 ?v=）=immutable 一年；
   裸路径（无 ?v=，旧引用兼容）=no-cache（旧客户端永远能拿到新副本重定向链）；
   wordcraft/fonts 既有缓存头不动；/api/* 本就不缓存。
   部署清单条目（2026-11-24 事故流程补丁）：版本化集合（app.js/styles.css/editor.js/
   mimic.js/mimic-ui.js/faers.js/faers-ui.js）任一内容变更 → ASSET_VERSION 必须升级
   → 重启 → CDP 真浏览器回归验证（首例：v20261124 崩溃版未升版本致缓存困死——已升 v20261125；
   2026-11-24 表型弹窗 B 版 + 在线查重改 app.js/styles.css/phenotype-screen.mjs → v20261131）。
   2026-11-25 方案答疑四段改版（qa.js/styles.css/index.html）→ v20261134→v20261136（两次渲染联动修补各升一版）；
   2026-11-25 目验修补：目录行选中补 click 三路绑定 → v20261137；
   2026-11-25 小单：流式区加实时秒表 → v20261138；
   2026-11-25 STEP 2 工单：摘「唯一入口」标签与「数据集个数」行（app.js/styles.css）→ v20261139；
   2026-11-25 工单：复原被误删的 POST /api/phenotype-recheck（在线查重回归修复）→ v20261140；
   2026-11-25 工单：邻近主题候选整块下线+「插入编辑器」按钮删除（app.js/index.html/serve.mjs）+检索时间本地化 → v20261141；
   2026-11-25 小单：补回 FAERS_QUERY_TIMEOUT_MS 导出+faersForwardFetchImpl 注入点（companion-tags 回归修复）→ v20261142；
   2026-11-25 工单：MIMIC 暴露因素改可选——变量多选下拉（可搜索/分类分组/键盘，mimic-ui.js/styles.css）→ v20261143；
   2026-11-25 小单：companion-tags 真台账 3 测去快照锚（期望改从台账现算，tests/companion-tags.spec.mjs）→ v20261144；
   2026-11-25 工单：MIMIC 暴露下拉 caret 文案随开合同步（mimic-ui.js 修补，immutable 缓存要求升版）→ v20261145；
   2026-11-25 工单：方案答疑「选择工作目录」加固——断桥明文原因/弹层三分空态/选中绑定与高亮（qa.js/styles.css）→ v20261146；
   2026-11-25 工单：答疑分诊补门（增项置换付费/投稿分区移入转对接）+范式数据入库与校验脚本（qa-engine 服务端模块）→ v20261147。 */
const ASSET_VERSION = 'v20261147';
const HTML_REF_ASSETS = ['app.js', 'styles.css', 'qa.js']; // index.html 直接引用
const JS_MODULE_IMPORTS = [
  'editor.js',
  'mimic.js',
  'mimic-ui.js',
  'faers.js',
  'faers-ui.js',
  'bibliometrics.js',
  'geo-needs.mjs',
  'phenotype-screen.mjs',
]; // ESM 相对导入的浏览器端模块

function rewriteHtmlAssetRefs(html) {
  let out = html;
  for (const f of HTML_REF_ASSETS) {
    out = out.split(`"/${f}"`).join(`"/${f}?v=${ASSET_VERSION}"`);
  }
  return out;
}

function rewriteJsModuleImports(js) {
  let out = js;
  for (const f of JS_MODULE_IMPORTS) {
    out = out.split(`'./${f}'`).join(`'./${f}?v=${ASSET_VERSION}'`);
  }
  return out;
}

export { ASSET_VERSION };

function serveFile(res, absPath, rawUrl = '') {
  try {
    let body = readFileSync(absPath);
    const type = MIME[path.extname(absPath).toLowerCase()] || 'application/octet-stream';
    const base = path.basename(absPath);
    const versioned = rawUrl.includes(`v=${ASSET_VERSION}`);
    // 缓存分级：wordcraft/fonts 维持现状；index.html=no-cache；
    // 版本化 js/css=immutable；裸路径与其余文件=no-cache（改版即生效兜底）
    let cc = 'no-cache';
    if (absPath.includes(path.join(ROOT, 'wordcraft'))) cc = 'public, max-age=31536000, immutable';
    else if (absPath.includes(path.join(ROOT, 'fonts'))) cc = 'public, max-age=604800';
    else if (base === 'index.html') cc = 'no-cache';
    else if (HTML_REF_ASSETS.includes(base) || JS_MODULE_IMPORTS.includes(base)) {
      cc = versioned ? 'public, max-age=31536000, immutable' : 'no-cache';
    }
    if (base === 'index.html') body = Buffer.from(rewriteHtmlAssetRefs(body.toString('utf8')), 'utf8');
    else if (HTML_REF_ASSETS.includes(base) || JS_MODULE_IMPORTS.includes(base)) {
      body = Buffer.from(rewriteJsModuleImports(body.toString('utf8')), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cc });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

/* 防目录穿越：解析后必须仍在允许的根目录内。 */
function safeJoin(base, urlPath) {
  const target = path.resolve(base, '.' + path.posix.normalize('/' + urlPath));
  return target.startsWith(path.resolve(base)) ? target : null;
}

/* URL 段解码（encodeURIComponent 编码的中文/加号等）；畸形序列按原样兜底。 */
function decodeSafe(seg) {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 100 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function templateTitle(t) {
  return String(t.fileName || '').replace(/\.docx$/i, '');
}

export function createApp(opts = {}) {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  if (!Array.isArray(manifest)) {
    throw new Error('manifest.json 应为 JSON 数组');
  }
  mkdirSync(OUTPUT_DIR, { recursive: true });
  // 产物目录：opts 注入（测试独立目录，不污染生产 output/）；生成/保存/下载三条路由同源
  const outDir = opts.outputDir || OUTPUT_DIR;
  // 暴露标准件库（工单：双暴露下拉）：启动一次性加载常驻内存；
  // 缺文件/坏文件降级为无标准件模式（下拉降级为文本输入），不崩——日志注明。
  const exposureBlocksPath = opts.exposureBlocksPath || resolveExposureBlocksPath();
  const exposureLib = loadExposureBlocks(exposureBlocksPath);
  const exposureById = new Map(exposureLib.blocks.map((b) => [b.id, b]));
  if (!exposureLib.exists) {
    console.log(
      `[exposure-blocks] 标准件库不可用（${exposureBlocksPath}${exposureLib.reason ? `：${exposureLib.reason}` : ''}），暴露字段下拉降级为文本输入`
    );
  } else {
    console.log(
      `[exposure-blocks] 标准件库已加载：${exposureLib.blocks.length} 件，坏件跳过 ${exposureLib.skipped}（${exposureBlocksPath}）`
    );
  }
  // 调研一期 · 文献计量学：NCBI 限速器（无 key ≤3 次/秒 → 请求间隔 ≥400ms，跨端点共享；
  // opts.pubmedRateLimitMs 供测试注入小间隔，缺省 400 不变行为）
  const litLimiter = createRateLimiter(opts.pubmedRateLimitMs || 400);
  // FAERS 转发基址（DS-FAERS 真数据接入）：云端经隧道调本机适配器 43182；opts 注入供测试
  const faersAdapterBase =
    (opts.faersAdapterBase || process.env.FAERS_ADAPTER_BASE || 'http://127.0.0.1:43182').replace(/\/$/, '');
  // FAERS 上游 fetch 注入点（companion-tags ⑦①-⑦③ 口径）：测试注入替身不打真库；缺省全局 fetch
  const faersForwardFetchImpl = opts.faersForwardFetchImpl || fetch;
  // 英文名伴随扫描（工单：英文名同行）：注入优先（测试），缺省按清单实扫
  const companionInfo =
    opts.companionMap != null ? { map: opts.companionMap, scanned: -1 } : scanCompanions(manifest);
  const companionCount = Object.keys(companionInfo.map).length;
  console.log(
    `[companion] 英文名伴随扫描：${companionCount}/${manifest.length} 个模板配到宿主（扫描 ${companionInfo.scanned < 0 ? '注入' : companionInfo.scanned} 份）`
  );
  // 飞书台账（工单：活动标签 + 2026-11-24「刷新台账」按钮）：同步落盘，服务端只读；缺文件降级不崩。
  // 准入门禁（用户裁定 2026-11-23）：仅标准化行可准入 STEP1；派生值集中在 buildLedgerState（可重算）。
  const feishuLedgerPath = opts.feishuLedgerPath || LEDGER_PATH;
  const admissionStrict = opts.admissionStrict !== undefined
    ? Boolean(opts.admissionStrict)
    : String(process.env.ADMISSION_STRICT ?? '1') !== '0';
  let ledgerState = buildLedgerState(manifest, { ledgerPath: feishuLedgerPath, admissionStrict });
  // 刷新按钮接线（业主裁定 A+B）：并发锁 + 3 秒冷却 + 环境变量可整机关闭。
  const ledgerSyncImpl = opts.ledgerSync || syncLedger;
  const ledgerCredPath = opts.feishuCredPath || process.env.FEISHU_CRED_FILE || DEFAULT_LEDGER_CRED;
  const ledgerSyncDisabled = String(process.env.LEDGER_SYNC_DISABLED ?? '') === '1';
  let ledgerSyncInFlight = false;
  let ledgerSyncAt = 0;
  // 方案答疑 API（llmFactory 可注入 mock；缺省时引擎内部按需读密钥配置）
  // 测试可注入独立 outputDir，避免测试会话污染生产 output/qa（2026-11-18 教训）
  const qaOutputDir = opts.outputDir || OUTPUT_DIR;
  const qaApi = createQaApi({
    outputDir: qaOutputDir,
    llmFactory: opts.llmFactory,
    qaBridgeBase: opts.qaBridgeBase, // 流式答疑的本机桥基址（测试注入替身；缺省 127.0.0.1:3181）
    qaBridgeFetchImpl: opts.qaBridgeFetchImpl,
  });
  // GEO 索引路径：opts 注入（测试用 fixtures 小样本）> 环境变量 > 本地默认（见 geo-search.mjs）
  const geoLibraryPath = opts.geoLibraryPath || resolveGeoLibraryPath();
  // 精选库（工单 DS-GEO-CURATED-001）：启动一次性加载常驻内存（约 3.5k 行小文件），
  // 坏行（verified 非 true/字段残缺）跳过并计数；缺文件/读失败降级为无精选模式，不崩。
  const curatedLibraryPath = opts.curatedLibraryPath || resolveCuratedLibraryPath();
  const curatedLib = loadCuratedLibrary(curatedLibraryPath);
  if (!curatedLib.exists) {
    console.log(
      `[curated] 精选库不可用（${curatedLibraryPath}${curatedLib.reason ? `：${curatedLib.reason}` : ''}），降级为无精选模式——AI 调研仅扫全量索引`
    );
  } else {
    console.log(
      `[curated] 精选库已加载：${curatedLib.entries.length} 条有效，坏行跳过 ${curatedLib.skipped}（${curatedLibraryPath}）`
    );
  }
  // LLM 工厂：与 qa 同一注入点（测试注入替身；缺省由 geo-survey 内部走 defaultLlm，未配置自动降级）
  const llmFactory = opts.llmFactory;
  const readBodyJson = async (req) => JSON.parse((await readBody(req)).toString('utf8') || '{}');
  // 表型快照清单：opts 注入路径（测试坏路径验 502）；首次请求时读一次常驻内存，读失败不缓存（下次重试）
  const phenotypeManifestPath = opts.phenotypeManifestPath || PHENOTYPE_MANIFEST_PATH;
  let phenotypeManifestCache = null;

  // 暴露标准件选择（可选）→ generateDocx 第 4 参。
  // exposures 形如 { slot1?: blockId, slot2?: blockId }；空串/缺省 = 未选（槽段留绿）。
  // 坏名（未知槽/非字符串/未知标准件）→ { ok:false, status:400, error }（工单口径：坏名→400）。
  // 一致性守卫：选了标准件但 values 对应参数为空时，以标准件指标名（inline）补上——
  // 亮点句 {{暴露因素N}} 与「三、变量设定」槽段永远同源，不出半填半留的裂缝文档。
  const EXPOSURE_SLOT_MAP = { slot1: 'exposure1', slot2: 'exposure2' };
  const EXPOSURE_SLOT_PARAMS = { exposure1: '暴露因素1', exposure2: '暴露因素2' };
  const buildExposureBlocks = (exposures, values) => {
    if (exposures === undefined || exposures === null) return { ok: true, blocks: null };
    if (typeof exposures !== 'object' || Array.isArray(exposures)) {
      return { ok: false, status: 400, error: 'exposures 必须是对象' };
    }
    const unknownKey = Object.keys(exposures).find((k) => !EXPOSURE_SLOT_MAP[k]);
    if (unknownKey) {
      return { ok: false, status: 400, error: `未知暴露槽：${unknownKey}（仅支持 slot1/slot2）` };
    }
    const built = {};
    for (const slot of Object.keys(EXPOSURE_SLOT_MAP)) {
      const v = exposures[slot];
      if (v === undefined || v === null || v === '') continue;
      if (typeof v !== 'string') {
        return { ok: false, status: 400, error: `exposures.${slot} 必须是标准件名字符串` };
      }
      const blk = exposureById.get(v);
      if (!blk) {
        return { ok: false, status: 400, error: `未知标准件：${v}` };
      }
      const key = EXPOSURE_SLOT_MAP[slot];
      built[key] = { name: blk.inline, paras: blk.paras };
      const param = EXPOSURE_SLOT_PARAMS[key];
      const cur = values[param];
      if (cur == null || (typeof cur === 'string' && cur.trim() === '')) {
        values[param] = blk.inline;
      }
    }
    return { ok: true, blocks: Object.keys(built).length ? built : null };
  };

  return http.createServer(async (req, res) => {
    const url = (req.url || '/').split('?')[0];
    try {
      if (url.startsWith('/api/qa/')) {
        const u = new URL(req.url, 'http://localhost');
        const handled = await qaApi(url, u.pathname, u.searchParams, req, res, readBodyJson, sendJson);
        if (handled) return;
      }
      // ---- API ----
      if (url === '/api/manifest' && req.method === 'GET') {
        sendJson(res, 200, manifest);
        return;
      }
      if (url === '/api/exposure-blocks' && req.method === 'GET') {
        // 暴露标准件清单（下拉数据源）：库不可用时 available:false，前端降级为文本输入
        sendJson(res, 200, {
          ok: true,
          available: exposureLib.exists,
          count: exposureLib.blocks.length,
          skipped: exposureLib.skipped,
          blocks: exposureLib.blocks.map((b) => ({ id: b.id, inline: b.inline, lines: b.lines })),
        });
        return;
      }
      if (url === '/api/companion-fields' && req.method === 'GET') {
        // 英文名伴随计划（下拉数据源同类只读端点）：{ 模板id: {marker, host, hosts, spots} }
        sendJson(res, 200, { ok: true, companions: companionInfo.map });
        return;
      }
      if (url === '/api/lit-draft' && req.method === 'POST') {
        // 调研一期 · 文献计量学①检索式起草：{ topic } → LLM 起草中英文词槽与布尔关系。
        // 正式检索式 Q 由服务端按槽组装配（词槽间 AND，同槽 OR），不采信模型自造的检索式串。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
        if (!topic) {
          sendJson(res, 400, { ok: false, error: '请先填写中文研究主题' });
          return;
        }
        if (topic.length > 200) {
          sendJson(res, 400, { ok: false, error: '主题过长（≤200 字符）' });
          return;
        }
        let llm;
        try {
          llm = llmFactory ? llmFactory() : defaultLlm();
        } catch (err) {
          sendJson(res, 503, { ok: false, error: err.message });
          return;
        }
        let timer = null;
        try {
          const budget = opts.aiDraftTimeoutMs || AI_DRAFT_TIMEOUT_MS;
          const guard = new Promise((_, rej) => {
            timer = setTimeout(() => {
              const e = new Error(`检索式起草超时（${Math.round(budget / 1000)}s 预算）`);
              e.code = 'AI_DRAFT_TIMEOUT';
              rej(e);
            }, budget);
          });
          const reply = await Promise.race([llm.chat(litDraftPrompt(topic), { json: true }), guard]);
          clearTimeout(timer);
          const parsed = parseLitDraft(reply);
          if (!parsed.ok) {
            sendJson(res, 502, { ok: false, error: parsed.reason });
            return;
          }
          const query = assembleQuery(
            parsed.draft.slots.map((s) => s.en),
            parsed.draft.relations
          );
          sendJson(res, 200, { ok: true, topic, draft: { ...parsed.draft, query } });
        } catch (err) {
          clearTimeout(timer);
          if (err && err.name === 'QaConfigError') {
            sendJson(res, 503, { ok: false, error: err.message });
          } else if (err && err.code === 'AI_DRAFT_TIMEOUT') {
            sendJson(res, 504, { ok: false, error: err.message });
          } else {
            sendJson(res, 500, { ok: false, error: (err && err.message) || '检索式起草失败' });
          }
        }
        return;
      }
      if (url === '/api/faers-query' && req.method === 'POST') {
        // FAERS 真数据转发（DS-FAERS 真数据接入）：{ type, params } → 经隧道适配器调本机
        // gongzuotai 后端业务端点。转发映射白名单（刻意不含 reactions-pt——后端 SQL 缺陷
        // 必 500；indi/resolve 路由不存在）。后端不可达/超时 → 诚实报错绝不编造数据。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        const type = typeof body.type === 'string' ? body.type.trim() : '';
        const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
        const faersForward = {
          'drug-resolve': '/api/faers/drug/resolve',
          indications: '/api/faers/query/indications',
          soc: '/api/faers/query/reactions-soc',
          'disease-indication': '/api/faers/query/disease-indication-count',
          'disease-reaction': '/api/faers/query/disease-reaction-count',
          'disease-drug': '/api/faers/query/disease-drug-count',
          'meddra-pt': '/api/faers/query/meddra-pt-search',
        };
        if (!faersForward[type]) {
          sendJson(res, 400, {
            ok: false,
            error:
              type === 'pt'
                ? '查询类型 pt 对应的后端端点当前有缺陷（第二期修），暂不支持真实查询'
                : `未知查询类型：${type || '(空)'}`,
          });
          return;
        }
        let timer = null;
        try {
          // 预算口径（companion-tags ⑦①）：FAERS_QUERY_TIMEOUT_MS=120000（15s→120s 放宽）；测试可经 opts.faersTimeoutMs 覆盖
          const budget = opts.faersTimeoutMs || FAERS_QUERY_TIMEOUT_MS;
          const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => {
              const e = new Error(`FAERS 查询超时（${Math.round(budget / 1000)}s 预算）`);
              e.code = 'FAERS_TIMEOUT';
              reject(e);
            }, budget);
          });
          timeoutPromise.catch(() => {});
          const target = `${faersAdapterBase}${faersForward[type]}`;
          const upstream = await Promise.race([
            faersForwardFetchImpl(target, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(params),
            }),
            timeoutPromise,
          ]);
          clearTimeout(timer);
          const text = await upstream.text();
          if (upstream.status !== 200) {
            sendJson(res, 502, {
              ok: false,
              error: `内网 FAERS 后端返回 HTTP ${upstream.status}——查询未完成，不是零结果`,
              upstreamStatus: upstream.status,
            });
            return;
          }
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            sendJson(res, 502, { ok: false, error: '内网 FAERS 后端返回非 JSON——查询未完成' });
            return;
          }
          sendJson(res, 200, { ok: true, source: 'real', type, rows: data.rows || [], total: data.total ?? null, raw: data });
        } catch (err) {
          clearTimeout(timer);
          if (err && err.code === 'FAERS_TIMEOUT') {
            sendJson(res, 504, { ok: false, error: `${err.message}——内网后端未响应，查询未完成（不是零结果）` });
          } else {
            sendJson(res, 502, {
              ok: false,
              error: `内网后端不可达（本机离线？）：${err.message}——查询未完成，绝不编造数据`,
            });
          }
        }
        return;
      }
      if (url === '/api/lit-execute' && req.method === 'POST') {
        // 调研一期 · 文献计量学②执行：{ query, confirmed, topic?, primaryTerm? } → PubMed 实查。
        // 纪律红线（服务端强制）：confirmed 非 true 绝不发查询。
        // 体量分支：N=0 不查 B；1≤N≤300 不查 B（B/ share 记未查询）；N>300 才查 B=(Q) AND (M)。
        // 失败诚实：限流/超时/失败 ≠ 零命中，错误消息如实说明「未完成」，绝不报 0。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        if (body.confirmed !== true) {
          sendJson(res, 400, {
            ok: false,
            error: '检索式未经确认，不得执行查询（纪律红线）：请先核对确认稿并明确确认',
          });
          return;
        }
        const query = typeof body.query === 'string' ? body.query.trim() : '';
        if (!query) {
          sendJson(res, 400, { ok: false, error: '缺少已确认的完整检索式' });
          return;
        }
        if (query.length > 1000) {
          sendJson(res, 400, { ok: false, error: '检索式过长（≤1000 字符）' });
          return;
        }
        const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
        const retrievedAt = new Date().toISOString();
        const runOne = async (q, retmax) => {
          await litLimiter.ready();
          return eutilsFetch({
            url: searchRequestUrl({ query: q, retmax, apiKey: opts.pubmedApiKey || '' }),
            timeoutMs: opts.pubmedTimeoutMs || 15000,
            fetchImpl: opts.pubmedFetchImpl,
          });
        };
        try {
          const measured = await runOne(query, 0);
          const { totalCount: n, pmids } = readSearchFields(measured.body);
          const level0 = volumeLevel(n);
          const base = { ok: true, query, topic: topic || null, retrievedAt, totalResults: n };
          if (level0 === 'no_results') {
            sendJson(res, 200, {
              ...base,
              totalResults: n,
              bQuery: duplicateQuery(query),
              b: null,
              share: null,
              level: 'no_results',
              tier: tierText('no_results'),
              limitations: [STANDING_LIMITATION],
              topArticles: [],
            });
            return;
          }
          if (level0 === 'below_threshold') {
            sendJson(res, 200, {
              ...base,
              bQuery: duplicateQuery(query),
              b: null,
              share: null,
              level: 'below_threshold',
              tier: tierText('below_threshold'),
              limitations: [STANDING_LIMITATION, NOT_PERFORMED_LIMITATION],
              topArticles: [],
            });
            return;
          }
          // N>300：计量词组检索 B
          const bQuery = duplicateQuery(query);
          let b;
          try {
            const measuredB = await runOne(bQuery, 5);
            b = readSearchFields(measuredB.body);
          } catch (err) {
            // B 检索发出但未读到结果：N 如实保留，share 记 indeterminate，绝不把 0 当命中数
            sendJson(res, 200, {
              ...base,
              bQuery,
              b: null,
              share: null,
              level: 'indeterminate',
              tier: tierText('indeterminate'),
              limitations: [STANDING_LIMITATION, NO_RESULT_LIMITATION],
              failure: { code: err.code || 'PUBMED_FAILED', message: err.message },
              topArticles: [],
            });
            return;
          }
          const share = shareOf(n, b.totalCount);
          const level = evidenceLevel(share);
          const limitations = [STANDING_LIMITATION];
          let topArticles = [];
          let articleFailure = null;
          if (b.pmids.length > 0) {
            try {
              await litLimiter.ready();
              const sum = await eutilsFetch({
                url: summaryRequestUrl({ pmids: b.pmids, apiKey: opts.pubmedApiKey || '' }),
                timeoutMs: opts.pubmedTimeoutMs || 15000,
                fetchImpl: opts.pubmedFetchImpl,
              });
              topArticles = readSummaryFields(sum.body, b.pmids);
            } catch (err) {
              articleFailure = { code: err.code || 'PUBMED_FAILED', message: err.message };
            }
          }
          // 邻近主题候选整块已下线（业主裁定 2026-11-25：候选词含泛词乱词，删块不修算法）——
          // 服务端不再计算/返回候选主题相关字段，响应里没有这三处痕迹。
          sendJson(res, 200, {
            ...base,
            bQuery,
            b: b.totalCount,
            share,
            level,
            tier: tierText(level),
            limitations,
            failure: articleFailure,
            topArticles,
          });
          return;
        } catch (err) {
          // 诚实失败：限流/超时/失败 ≠ 零命中——错误消息必须让用户知道「未完成」而非「无结果」
          sendJson(res, 502, {
            ok: false,
            error: `${err.message}——查询失败或限流不是零命中：本次未能取得总量 N，检索未完成`,
            code: err.code || 'PUBMED_FAILED',
          });
          return;
        }
      }
      if (url === '/api/ai-draft' && req.method === 'POST') {
        // 英文名 AI 起草（工单：伴随行接通 AI）：{ text:宿主值, kind:宿主参数名 } → { draft }
        // LLM 走 qa-engine defaultLlm（或 llmFactory 注入替身）；预算 30s（管家裁定
        // 2026-11-23 放宽，测试可经 opts.aiDraftTimeoutMs 覆盖）超时 504；
        // 未配置密钥 503；模型输出不合格 502——失败一律不产出草稿（诚实原则）。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
        if (!text) {
          sendJson(res, 400, { ok: false, error: '请先填写宿主字段' });
          return;
        }
        if (!kind) {
          sendJson(res, 400, { ok: false, error: '缺少宿主参数名' });
          return;
        }
        let llm;
        try {
          llm = llmFactory ? llmFactory() : defaultLlm();
        } catch (err) {
          sendJson(res, 503, { ok: false, error: err.message });
          return;
        }
        let timer = null;
        try {
          const budget = opts.aiDraftTimeoutMs || AI_DRAFT_TIMEOUT_MS;
          const guard = new Promise((_, rej) => {
            timer = setTimeout(() => {
              const e = new Error(`AI 起草超时（${Math.round(budget / 1000)}s 预算）`);
              e.code = 'AI_DRAFT_TIMEOUT';
              rej(e);
            }, budget);
          });
          const reply = await Promise.race([llm.chat(draftPrompt(text, kind)), guard]);
          clearTimeout(timer);
          const parsed = parseDraft(reply);
          if (!parsed.ok) {
            sendJson(res, 502, { ok: false, error: parsed.reason });
            return;
          }
          sendJson(res, 200, { ok: true, draft: parsed.draft });
        } catch (err) {
          clearTimeout(timer);
          if (err && err.name === 'QaConfigError') {
            sendJson(res, 503, { ok: false, error: err.message });
          } else if (err && err.code === 'AI_DRAFT_TIMEOUT') {
            sendJson(res, 504, { ok: false, error: err.message });
          } else {
            sendJson(res, 500, { ok: false, error: (err && err.message) || 'AI 起草失败' });
          }
        }
        return;
      }
      if (url === '/api/phenotype-candidates' && req.method === 'POST') {
        // 表型槽 AI 生成（工单 2026-11-24）：{ disease } → 飞书查重快照初筛结果。
        // 候选来自脚本生成的 manifest（与桌面版同一个 screenPhenotypes 规则），不是模型生成；
        // 疾病为空 → 400；清单读不到/结构异常 → 502 并说明原因（诚实失败，不编造候选）。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        const disease = typeof body.disease === 'string' ? body.disease.trim() : '';
        if (!disease) {
          sendJson(res, 400, { ok: false, error: '请先填写疾病' });
          return;
        }
        if (!phenotypeManifestCache) {
          try {
            const parsed = JSON.parse(readFileSync(phenotypeManifestPath, 'utf8'));
            // 结构校验：两个表与两张字典都必须在，否则「没匹配」与「清单坏了」会混为一谈
            const wellFormed =
              parsed &&
              typeof parsed === 'object' &&
              Array.isArray(parsed.single) &&
              Array.isArray(parsed.multi) &&
              parsed.diseases &&
              typeof parsed.diseases.single === 'object' &&
              !Array.isArray(parsed.diseases.single) &&
              typeof parsed.diseases.multi === 'object' &&
              !Array.isArray(parsed.diseases.multi);
            if (!wellFormed) throw new Error('缺少 single/multi 行表或 diseases.single/diseases.multi 字典');
            phenotypeManifestCache = parsed;
          } catch (err) {
            sendJson(res, 502, {
              ok: false,
              error: `表型快照清单读取失败：${err.message}——本次未初筛，不编造候选`,
              code: 'PHENOTYPE_MANIFEST_FAILED',
            });
            return;
          }
        }
        const screenSheet = (sheet) => {
          const counts = countExclusions(disease, sheet, phenotypeManifestCache);
          const candidates = screenPhenotypes({ query: disease, sheet, manifest: phenotypeManifestCache }).map(
            (entry) => ({ name: entry.name, grade: entry.grade == null ? null : entry.grade, tumorOnly: !!entry.tumorOnly })
          );
          return { candidates, excludedDone: counts.excludedDone, excludedTumor: counts.excludedTumor, matched: counts.matched };
        };
        const single = screenSheet('single');
        const multi = screenSheet('multi');
        sendJson(res, 200, {
          ok: true,
          // 任一张表有疾病列命中即视为「匹配」；未命中的那张表候选为空（由各表 matched 区分）
          matched: single.matched || multi.matched,
          sheets: {
            single: {
              candidates: single.candidates,
              excludedDone: single.excludedDone,
              excludedTumor: single.excludedTumor,
            },
            multi: {
              candidates: multi.candidates,
              excludedDone: multi.excludedDone,
              excludedTumor: multi.excludedTumor,
            },
          },
        });
        return;
      }
      if (url === '/api/phenotype-recheck' && req.method === 'POST') {
        // 表型在线查重（2026-11-24 工单上线；2026-11-25 qa 流式改造重写本文件时被误删，
        // 本次按原契约复原并补路由守卫测试——该路由此前从未进过 git，唯一契约就是
        // tests/phenotype-ai.spec.mjs 的查重接口①~⑤）。诚实口径：单条失败回
        // hits=null + error，绝不伪装成 0 命中（失败 ≠ 没有重复）。
        // 复用共享 NCBI 限速器 + eutilsFetch；并发闸门 ≤3；单条超时 15s、整批
        // PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS（与前端常量同源）；diseaseEn 缺省用
        // 疾病名括号里的英文兜底（englishTermOf 与前端同一函数）。
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        const disease = typeof body.disease === 'string' ? body.disease.trim() : '';
        if (!disease) {
          sendJson(res, 400, { ok: false, error: '请先填写疾病' });
          return;
        }
        const rawItems = Array.isArray(body.items) ? body.items : [];
        if (rawItems.length === 0) {
          sendJson(res, 400, { ok: false, error: '请先勾选要查重的表型候选' });
          return;
        }
        const diseaseEn =
          (typeof body.diseaseEn === 'string' && body.diseaseEn.trim()) || englishTermOf(disease);
        if (!diseaseEn) {
          sendJson(res, 400, {
            ok: false,
            code: 'DISEASE_EN_REQUIRED',
            error: '疾病英文名缺失：请先在疾病行填写英文名（或写在疾病名括号里）',
          });
          return;
        }
        if (rawItems.length > PHENOTYPE_RECHECK_MAX_ITEMS) {
          sendJson(res, 400, {
            ok: false,
            error: `一次最多查重 ${PHENOTYPE_RECHECK_MAX_ITEMS} 项，请减少勾选`,
          });
          return;
        }
        // 逐项计划：候选名缺 en 时服务端用同一 englishTermOf 提取；检索式服务端组装，
        // 不采信客户端自造检索式（与 lit-execute「组装权在服务端」同一纪律）。
        const plan = rawItems.map((item) => {
          const name = item && typeof item.name === 'string' ? item.name.trim() : '';
          const en =
            item && typeof item.en === 'string' && item.en.trim()
              ? item.en.trim()
              : englishTermOf(name);
          return { name, query: recheckQueryOf(diseaseEn, en) };
        });
        const checkOne = async (entry) => {
          if (!entry.query) {
            return {
              name: entry.name,
              query: '',
              hits: null,
              pmids: [],
              error: '提取不到英文名，无法生成检索式',
            };
          }
          try {
            await litLimiter.ready();
            const r = await eutilsFetch({
              url: searchRequestUrl({ query: entry.query, retmax: 3, apiKey: opts.pubmedApiKey || '' }),
              timeoutMs: opts.phenotypeRecheckTimeoutMs || 15000,
              fetchImpl: opts.pubmedFetchImpl,
            });
            const { totalCount, pmids } = readSearchFields(r.body);
            return { name: entry.name, query: entry.query, hits: totalCount, pmids: pmids.slice(0, 3) };
          } catch (err) {
            return {
              name: entry.name,
              query: entry.query,
              hits: null,
              pmids: [],
              error: (err && err.message) || 'PubMed 查询失败',
            };
          }
        };
        // 并发闸门 ≤3（3 个 worker 逐个领活）；整批预算 = PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS，
        // 超预算未完成的项如实回「超时 + hits=null」，不悬挂、不当 0。
        const results = new Array(plan.length).fill(null);
        let cursor = 0;
        let batchTimedOut = false;
        const worker = async () => {
          while (!batchTimedOut && cursor < plan.length) {
            const i = cursor;
            cursor += 1;
            results[i] = await checkOne(plan[i]);
          }
        };
        let batchTimer = null;
        await Promise.race([
          Promise.all(Array.from({ length: Math.min(3, plan.length) }, () => worker())),
          new Promise((resolve) => {
            batchTimer = setTimeout(() => {
              batchTimedOut = true;
              resolve();
            }, PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS);
          }),
        ]);
        clearTimeout(batchTimer);
        const batchTimeoutMsg = `批次预算内未查完（${Math.round(
          PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS / 1000
        )}s）——超时，未查完不许当 0 命中`;
        sendJson(res, 200, {
          ok: true,
          disease,
          diseaseEn,
          checkedAt: new Date().toISOString(),
          items: plan.map(
            (entry, i) =>
              results[i] || {
                name: entry.name,
                query: entry.query,
                hits: null,
                pmids: [],
                error: batchTimeoutMsg,
              }
          ),
        });
        return;
      }
      if (url === '/api/activity-tags' && req.method === 'GET') {
        // STEP1 两个筛选（工单+补充：数据方向→活动标签、研究类型→套路大类）+ 准入门禁
        // （用户裁定：仅台账标准化行可显示）。计数只数准入模板（联动重算口径）；
        // 台账不可用=available:false（前端双双降级硬编码老选项、准入失效全显示）。
        const ls = ledgerState;
        if (!ls.ledger.exists) {
          sendJson(res, 200, { ok: true, available: false, source: 'fallback' });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          available: true,
          source: 'feishu-ledger',
          fetchedAt: ls.ledger.fetchedAt,
          ledgerRows: ls.ledger.rowCount,
          admittedIds: ls.admission.admittedIds,
          standardizedRows: ls.admission.standardizedRows,
          admissionStrict,
          matchedTemplates: ls.tagInfo.matchedTemplates,
          tags: ls.tagDomain,
          tagsById: ls.tagInfo.tagsById,
          categories: ls.catDomain,
          categoriesById: ls.catInfo.tagsById,
          ledgerMatches: ls.ledgerMatchByTpl,
        });
        return;
      }
      if (url === '/api/sync-ledger' && req.method === 'POST') {
        /* 「刷新台账」按钮（2026-11-24 业主裁定 A+B）：服务端用本机凭证重新拉飞书台账 →
           落盘快照 → 重建准入/标签状态，返回刷新后的口径。不重启服务、不重启进程。
           防护：环境变量 LEDGER_SYNC_DISABLED=1 关闭；并发锁；3 秒冷却（防连点打爆飞书接口）。
           暴露面：该接口会用服务端凭证访问飞书（读多写无），页面若公网可达需按部署情况评估。 */
        if (ledgerSyncDisabled) {
          sendJson(res, 403, { ok: false, error: '台账刷新已关闭（LEDGER_SYNC_DISABLED=1）' });
          return;
        }
        if (ledgerSyncInFlight) {
          sendJson(res, 409, { ok: false, error: '正在刷新中，请稍候' });
          return;
        }
        const sinceLast = Date.now() - ledgerSyncAt;
        if (ledgerSyncAt && sinceLast < 3000) {
          sendJson(res, 429, { ok: false, error: `刚刷新过，请 ${Math.ceil((3000 - sinceLast) / 1000)} 秒后再试` });
          return;
        }
        ledgerSyncInFlight = true;
        try {
          const ledger = await ledgerSyncImpl({ outPath: feishuLedgerPath, credPath: ledgerCredPath });
          ledgerSyncAt = Date.now();
          ledgerState = buildLedgerState(manifest, { ledgerPath: feishuLedgerPath, admissionStrict });
          sendJson(res, 200, {
            ok: true,
            fetchedAt: ledgerState.ledger.fetchedAt || ledger.fetchedAt,
            rowCount: ledgerState.ledger.rowCount,
            standardizedRows: ledgerState.admission ? ledgerState.admission.standardizedRows : 0,
            admittedIds: ledgerState.admission ? ledgerState.admission.admittedIds : [],
            total: manifest.length,
          });
        } catch (err) {
          sendJson(res, 502, { ok: false, error: (err && err.message) || String(err) });
        } finally {
          ledgerSyncInFlight = false;
        }
        return;
      }
      if (url === '/api/generate' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const t = manifest.find((x) => x.id === body.templateId);
        if (!t) {
          sendJson(res, 404, { ok: false, error: `未找到模板：${body.templateId}` });
          return;
        }
        const values =
          body.values && typeof body.values === 'object' && !Array.isArray(body.values)
            ? body.values
            : {};
        // 暴露标准件选择（可选）：校验失败按工单口径回 400，不落任何产物
        const built = buildExposureBlocks(body.exposures, values);
        if (!built.ok) {
          sendJson(res, built.status, { ok: false, error: built.error });
          return;
        }
        const templateBuf = readFileSync(path.join(ASSETS_SCHEME_DIR, t.relativePath));
        const out = generateDocx(templateBuf, t, values, built.blocks);
        const stamp = new Date()
          .toISOString()
          .replace(/[-:T]/g, '')
          .slice(0, 14);
        const name = `${templateTitle(t)}-${stamp}.docx`;
        const abs = path.join(outDir, name);
        writeFileSync(abs, out);
        sendJson(res, 200, { ok: true, file: `/output/${encodeURIComponent(name)}`, bytes: out.length });
        return;
      }
      if (url === '/api/template-file' && req.method === 'GET') {
        // 迭代 7：模板原文预览（assets 只读；id 必须精确命中清单条目，无路径拼接）
        const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
        if (!id) {
          sendJson(res, 400, { ok: false, error: '缺少模板 id' });
          return;
        }
        const t = manifest.find((x) => x.id === id);
        if (!t) {
          sendJson(res, 404, { ok: false, error: `未找到模板：${id}` });
          return;
        }
        const buf = readFileSync(path.join(ASSETS_SCHEME_DIR, t.relativePath));
        res.writeHead(200, { 'Content-Type': MIME['.docx'] });
        res.end(buf);
        return;
      }
      if (url === '/api/save' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        // 前端持有的是下载路径（/output/<encodeURIComponent 文件名>），落盘前归一化
        let rel = decodeSafe(String(body.file || '')).replace(/^\/+/, '');
        if (!rel.startsWith('output/')) {
          sendJson(res, 400, { ok: false, error: '仅允许保存到 output/ 目录' });
          return;
        }
        const abs = safeJoin(outDir, rel.slice('output/'.length));
        if (!abs) {
          sendJson(res, 400, { ok: false, error: '非法路径' });
          return;
        }
        const data = Buffer.from(String(body.data || ''), 'base64');
        if (!data.length) {
          sendJson(res, 400, { ok: false, error: '空文档' });
          return;
        }
        writeFileSync(abs, data);
        sendJson(res, 200, { ok: true, file: rel, bytes: data.length });
        return;
      }
      if (url === '/api/geo-search' && req.method === 'POST') {
        // GEO 数据集检索：{query, limit} → 流式扫描索引（凑满即停，不装死见下）
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' });
          return;
        }
        const query = body.query;
        if (typeof query !== 'string' || query.trim() === '') {
          sendJson(res, 400, { ok: false, error: 'query 必须是非空字符串' });
          return;
        }
        let limit = GEO_DEFAULT_LIMIT;
        if (body.limit !== undefined && body.limit !== null) {
          if (typeof body.limit !== 'number' || !Number.isFinite(body.limit) || body.limit < 1) {
            sendJson(res, 400, { ok: false, error: 'limit 必须是 ≥1 的数字' });
            return;
          }
          limit = Math.min(Math.floor(body.limit), GEO_MAX_LIMIT);
        }
        try {
          const out = await searchGeoLibrary(geoLibraryPath, query, limit);
          const payload = {
            ok: true,
            query,
            results: out.results,
            total: out.results.length,
            scanned: out.scanned,
          };
          if (out.skipped > 0) payload.skipped = out.skipped; // 坏行如实上报，不静默吞
          sendJson(res, 200, payload);
        } catch (err) {
          const status = err && err.code === 'GEO_TIMEOUT' ? 504 : 500;
          sendJson(res, status, { ok: false, error: err.message, code: err.code || 'GEO_ERROR' });
        }
        return;
      }
      if (url === '/api/geo-survey' && req.method === 'POST') {
        // AI 数据集调研（agentic RAG）：{values, limit} → 服务端循环编排，LLM 不可用自动降级单轮
        let body;
        try {
          body = await readBodyJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体必须是合法 JSON' });
          return;
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' });
          return;
        }
        const values = body.values;
        if (values !== undefined && (typeof values !== 'object' || values === null || Array.isArray(values))) {
          sendJson(res, 400, { ok: false, error: 'values 必须是对象' });
          return;
        }
        const needText = body.needText; // 布局定稿：需求框文字（主需求源）
        if (needText !== undefined && typeof needText !== 'string') {
          sendJson(res, 400, { ok: false, error: 'needText 必须是字符串' });
          return;
        }
        let limit = SURVEY_DEFAULT_LIMIT;
        if (body.limit !== undefined && body.limit !== null) {
          if (typeof body.limit !== 'number' || !Number.isFinite(body.limit) || body.limit < 1) {
            sendJson(res, 400, { ok: false, error: 'limit 必须是 ≥1 的数字' });
            return;
          }
          limit = Math.min(Math.floor(body.limit), GEO_MAX_LIMIT);
        }
        try {
          const out = await runGeoSurvey({
            values: values || {},
            needText: needText || '',
            geoPath: geoLibraryPath,
            curatedEntries: curatedLib.entries, // 精选优先（缺文件→空数组→自动纯全量模式）
            llmFactory, // 同 qa 接线：测试注入替身；缺省时内部走 qa-engine defaultLlm（未配置→降级）
            limit,
            log: (trace) => console.log('[geo-survey]', JSON.stringify(trace)), // 溯源留服务端日志备查
          });
          sendJson(res, 200, out);
        } catch (err) {
          const status =
            err && err.code === 'GEO_TIMEOUT'
              ? 504
              : err && (err.code === 'SURVEY_NO_QUERY' || err.code === 'SURVEY_NO_REQUIREMENT')
                ? 400
                : 500;
          sendJson(res, status, { ok: false, error: err.message, code: err.code || 'GEO_SURVEY_ERROR' });
        }
        return;
      }

      // ---- 静态与产物 ----
      const entry = STATIC_FILES[url];
      if (entry) {
        if (!serveFile(res, path.join(ROOT, entry.file), req.url)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('404 Not Found');
        }
        return;
      }
      if (url.startsWith('/output/')) {
        const abs = safeJoin(outDir, decodeSafe(url.slice('/output/'.length)));
        if (abs && existsSync(abs) && serveFile(res, abs)) return;
      }
      if (url.startsWith('/wordcraft/')) {
        const abs = safeJoin(
          path.join(ROOT, 'wordcraft'),
          decodeSafe(url.slice('/wordcraft/'.length)) || 'index.html'
        );
        if (abs && serveFile(res, abs)) return;
      }
      if (url.startsWith('/fonts/')) {
        const abs = safeJoin(path.join(ROOT, 'fonts'), decodeSafe(url.slice('/fonts/'.length)));
        if (abs && serveFile(res, abs)) return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
  });
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const port = Number(process.env.PORT) || 8137;
  // 默认只绑本机回环：对外一律走 Caddy 统一入口（HTTPS+登录），不留裸端口
createApp().listen(port, process.env.QA_BIND || '127.0.0.1', () => {
    console.log(`scheme-studio 已启动 → http://localhost:${port}`);
  });
}
