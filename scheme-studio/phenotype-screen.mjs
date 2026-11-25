// 售前方案台 · 表型槽 AI 候选 —— 飞书查重快照初筛（纯函数，零依赖）
//
// 与桌面版同一套规则：候选名单取自 PhenotypeWorkspace.tsx 的 screenPhenotypes
// （疾病列按名称/别名做包含匹配 → 命中列即目标集；doneAt 命中目标集排除；
// 无肿瘤方向时排除肿瘤专属；单表按等级 A→E→空再按名称、多表按名称排序），
// 排除计数与 scheme-phenotype-candidates.ts 的 screenSchemePhenotypeSheet 一致
// （已做/禁推优先于肿瘤方向不符，一列只计一次）。
//
// 快照清单形状（assets/taolu/phenotypes/manifest.json，生成规则见
// scripts/gen-phenotype-manifest.ts 顶部注释）：
//   {
//     diseases: {
//       single: { '<列号>': { name, aliases: string[], tumor: boolean }, ... },
//       multi:  { '<列号>': { name, aliases: string[], tumor: boolean }, ... },
//     },
//     single: [{ name, grade: 'A'..'E'|null, tumorOnly: boolean, doneAt: number[] }],
//     multi:  [{ name, grade: null, tumorOnly: false, doneAt: number[] }],
//   }
// 两个表的列号是各自独立的名字空间，所以字典分 single / multi 两张。

/**
 * 关键词与疾病名归一化：忽略大小写与全部空白（与桌面版 normalize 逐字一致）。
 * @param {unknown} text 原始文本
 * @returns {string} 归一小写、去空白后的文本
 */
export function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/\s+/gu, '');
}

/** 单表排序用的等级序：A 在前，空等级垫底（桌面版 gradeRank）。 */
const GRADE_RANK = { A: 0, B: 1, C: 2, D: 3, E: 4 };

/** 等级 → 排序权重；空/未知等级一律垫底。 */
function gradeRank(grade) {
  const rank = GRADE_RANK[grade];
  return rank === undefined ? 5 : rank;
}

/** 按代码单元升序比较名称，保证排序与宿主无关（桌面版 compareNames）。 */
function compareNames(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** 一张表的行（防御坏清单：缺表按空数组处理）。 */
function entriesOf(manifest, sheet) {
  const list = manifest && sheet === 'single' ? manifest.single : manifest && manifest.multi;
  return Array.isArray(list) ? list : [];
}

/** 一张表的疾病字典（防御坏清单：缺表按空对象处理）。 */
function dictionaryOf(manifest, sheet) {
  const dict = manifest && manifest.diseases && manifest.diseases[sheet];
  return dict && typeof dict === 'object' ? dict : {};
}

/**
 * 匹配疾病列：名称或任一别名包含关键词即命中。
 * @param {string} query 疾病关键词，原样（内部归一化）
 * @param {string} sheet 'single' | 'multi'
 * @param {object} manifest 快照清单
 * @returns {{ targets: Set<number>, tumorDirection: boolean }} 命中的列号与「是否肿瘤方向」
 */
function matchTargets(query, sheet, manifest) {
  const needle = normalize(String(query == null ? '' : query).trim());
  const targets = new Set();
  let tumorDirection = false;
  if (needle === '') return { targets, tumorDirection };
  for (const [column, disease] of Object.entries(dictionaryOf(manifest, sheet))) {
    const names = [disease.name, ...(Array.isArray(disease.aliases) ? disease.aliases : [])];
    if (names.some((text) => normalize(text).includes(needle))) {
      targets.add(Number(column));
      if (disease.tumor) tumorDirection = true;
    }
  }
  return { targets, tumorDirection };
}

/**
 * 初筛一张表的候选：与桌面版 screenPhenotypes 同规则同排序。
 * @param {{ query: string, sheet?: 'single'|'multi', tumorOnly?: boolean, manifest: object }} input
 *   query=疾病关键词；sheet 缺省 'single'；tumorOnly 缺省 false（只列肿瘤专属由桌面版开关使用）
 * @returns {Array<{ name: string, grade: string|null, tumorOnly: boolean, doneAt: number[] }>} 候选，按显示顺序
 */
export function screenPhenotypes({ query, sheet = 'single', tumorOnly = false, manifest } = {}) {
  const { targets, tumorDirection } = matchTargets(query, sheet, manifest);
  if (targets.size === 0) return [];
  const rows = entriesOf(manifest, sheet);
  const kept = rows.filter((entry) => {
    const doneAt = Array.isArray(entry.doneAt) ? entry.doneAt : [];
    if (doneAt.some((column) => targets.has(column))) return false;
    // 肿瘤专属表型不给「全部命中列都不是肿瘤方向」的方向
    if (!tumorDirection && entry.tumorOnly) return false;
    if (tumorOnly && !entry.tumorOnly) return false;
    return true;
  });
  if (sheet === 'single') {
    return kept.sort((a, b) => {
      const delta = gradeRank(a.grade) - gradeRank(b.grade);
      return delta !== 0 ? delta : compareNames(a.name, b.name);
    });
  }
  return kept.sort((a, b) => compareNames(a.name, b.name));
}

/**
 * 统计一张表被两条规则排除了多少行（已做/禁推优先，一列只计一次）。
 * 与 scheme-phenotype-candidates.ts 的 screenSchemePhenotypeSheet 同口径：
 * 没有疾病列命中时 matched=false、两项计数都为 0（不把整表算成被排除）。
 * @param {string} query 疾病关键词
 * @param {'single'|'multi'} sheet 表名
 * @param {object} manifest 快照清单
 * @returns {{ matched: boolean, excludedDone: number, excludedTumor: number }}
 */
export function countExclusions(query, sheet, manifest) {
  const { targets, tumorDirection } = matchTargets(query, sheet, manifest);
  if (targets.size === 0) return { matched: false, excludedDone: 0, excludedTumor: 0 };
  let excludedDone = 0;
  let excludedTumor = 0;
  for (const row of entriesOf(manifest, sheet)) {
    const doneAt = Array.isArray(row.doneAt) ? row.doneAt : [];
    if (doneAt.some((column) => targets.has(column))) excludedDone += 1;
    else if (!tumorDirection && row.tumorOnly) excludedTumor += 1;
  }
  return { matched: true, excludedDone, excludedTumor };
}

/** 交集模式的两个连接件（与桌面版 t('schemePheno.fill.*') 的中文文案一致）。 */
const JOINER_INTERSECTION = ' 合并 ';
const SUFFIX_INTERSECTION = '（组合表型）';
const JOINER_UNION = '；';

/**
 * 把选中的候选名组合成回填值。
 * @param {string[]} names 选中的候选名（按选择顺序）
 * @param {'intersection'|'union'} [mode] 交集（默认）或并集
 * @returns {string} 1 个 → 原名；交集 → `A 合并 B（组合表型）`；并集 → `A；B`；0 个 → 空串
 */
export function composeFill(names, mode = 'intersection') {
  const list = (Array.isArray(names) ? names : [])
    .map((name) => String(name == null ? '' : name).trim())
    .filter((name) => name !== '');
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  if (mode === 'union') return list.join(JOINER_UNION);
  return list.join(JOINER_INTERSECTION) + SUFFIX_INTERSECTION;
}

/**
 * 表型槽的「✦ AI 生成」是否可点：疾病去空白后非空即可。
 * @param {unknown} disease 疾病框里的值
 * @returns {boolean} 可点与否
 */
export function canGeneratePhenotype(disease) {
  return String(disease == null ? '' : disease).trim() !== '';
}

/* ---------- 在线查重（工单 2026-11-24，B 版）：英文名提取 + 检索式 + 填入闸口 ----------
   PubMed 不索引中文病名/表型词：中文检索会被自动映射成全库或零结果（实测
   「"18种细胞死亡"[Title/Abstract]」返回 195 万条、「"线粒体功能紊乱"」返回 0）。
   所以缺少英文名的项一律显式报错，绝不发中文检索、也绝不把 0 当成「没人做过」。 */

/** 拉丁/希腊字母词元（含数字与 + . / -，用于抓 BDNF-TrkB、ac4C、m6A 这类混合名）。 */
const LATIN_TOKEN = /[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω+.\/-]*/gu;

/**
 * 从候选名提取可检索的英文术语。
 * 优先取括号里含拉丁字母的最长片段（「DNA损伤和修复（DNA damage and repair）」→ 括号内英文）；
 * 否则抽取名称里的拉丁/希腊词元，要求至少含 2 个拉丁字母（「BDNF-TrkB信号通路」→「BDNF-TrkB」）；
 * 全中文名（「18种细胞死亡」）返回空串，由调用方显式报「缺英文名」。
 * @param {unknown} name 候选名
 * @returns {string} 英文检索词；提取不到为空串
 */
export function englishTermOf(name) {
  const s = String(name == null ? '' : name).trim();
  if (!s) return '';
  const parens = [...s.matchAll(/[（(]([^（）()]*)[）)]/gu)]
    .map((match) => match[1].trim())
    .filter((text) => /[A-Za-z]/u.test(text));
  if (parens.length > 0) return parens.sort((a, b) => b.length - a.length)[0];
  const tokens = (s.match(LATIN_TOKEN) || []).filter(
    (token) => (token.match(/[A-Za-z]/gu) || []).length >= 2
  );
  return tokens.join(' ').trim();
}

/**
 * 单条在线查重检索式：疾病英文 AND 表型英文，均限定 Title/Abstract
 * （与文献计量同一口径；引号内双引号剥除，防检索式注入）。
 * @param {string} diseaseEn 疾病英文
 * @param {string} phenotypeEn 表型英文
 * @returns {string} 检索式；任一为空返回空串（调用方必须先判空，不得发空检索）
 */
export function recheckQueryOf(diseaseEn, phenotypeEn) {
  const disease = String(diseaseEn == null ? '' : diseaseEn).replace(/"/gu, '').trim();
  const phenotype = String(phenotypeEn == null ? '' : phenotypeEn).replace(/"/gu, '').trim();
  if (!disease || !phenotype) return '';
  return `"${disease}"[Title/Abstract] AND "${phenotype}"[Title/Abstract]`;
}

/**
 * 勾选集合签名（与勾选顺序无关）：查重结果只在同一疾病 + 同一组候选下有效；
 * 增删任何一项都要重新查重。
 * @param {string} disease 疾病原文
 * @param {string[]} names 已选候选名
 * @returns {string} 签名
 */
export function recheckSignatureOf(disease, names) {
  const list = (Array.isArray(names) ? names : [])
    .map((name) => String(name == null ? '' : name).trim())
    .filter(Boolean)
    .sort();
  return `${String(disease == null ? '' : disease).trim()}\n${list.join('\n')}`;
}

/**
 * 「填入」闸口（纯函数）：未勾选 / 未查重 / 查重中 / 选择已变 / 请求级失败 / 有失败项 / 未跑完
 * 任一成立都不许填入。
 * @param {{ selectedCount?: number, signature?: string, recheck?: {
 *   status?: 'idle'|'running'|'done'|'failed', signature?: string,
 *   failures?: number, pending?: number, error?: string } }} input
 * @returns {{ ok: boolean, reason: string }} ok=false 时 reason 为可直接展示的中文原因
 */
export function phenotypeFillGate({ selectedCount = 0, signature = '', recheck } = {}) {
  if (!selectedCount) return { ok: false, reason: '先勾选候选' };
  if (!recheck || recheck.status === 'idle') return { ok: false, reason: '需先在线查重' };
  if (recheck.signature !== signature) return { ok: false, reason: '选择已变，需重新查重' };
  if (recheck.status === 'running') return { ok: false, reason: '查重进行中' };
  if (recheck.status === 'failed') {
    return { ok: false, reason: recheck.error ? `查重失败：${recheck.error}` : '查重未完成' };
  }
  const pending = recheck.pending || 0;
  if (pending > 0) return { ok: false, reason: `还有 ${pending} 项未查完` };
  const failures = recheck.failures || 0;
  if (failures > 0) return { ok: false, reason: `${failures} 项查询失败，不能填入` };
  return { ok: true, reason: '' };
}

/** 在线查重的单批请求时限（服务端每条 15s、并发 3；3 条一批预留 30s）。 */
export const PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS = 30000;
/** 一次在线查重的最大条数（服务端同一上限，防批量打爆 NCBI）。 */
export const PHENOTYPE_RECHECK_MAX_ITEMS = 50;


/* ---------- 带时限的 JSON 请求（失败诚实：超时必须报出来，不能无限等） ---------- */

/** 表型候选请求时限：与服务端 /api/ai-draft 同一个 30 秒预算口径。 */
export const PHENOTYPE_REQUEST_TIMEOUT_MS = 30000;

/** 超时错误：字段 code='TIMEOUT'、文案含「超时」。 */
function timeoutErrorOf(timeoutMs) {
  const detail = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)} 秒` : `${timeoutMs} 毫秒`;
  return Object.assign(new Error(`请求超时（${detail}未响应）`), { code: 'TIMEOUT' });
}

/** 调用方主动取消（弹窗关闭）的错误：code='ABORTED'。 */
function abortedErrorOf() {
  return Object.assign(new Error('请求已取消'), { code: 'ABORTED' });
}

/**
 * POST 一个 JSON 请求体并解析 JSON 响应，带时限与可取消。
 *
 * 失败都是 reject（绝不把失败当空结果）：超时 → code='TIMEOUT'；调用方取消 →
 * code='ABORTED'；非 2xx 或响应体不是 `{ ok: true, … }` → 沿用既有错误文案
 * （优先响应体里的 error，否则 `HTTP <状态码>`），code 分别为 HTTP_ERROR / BAD_RESPONSE。
 *
 * @param {string} url 请求地址
 * @param {object} [options]
 * @param {unknown} [options.body] 请求体，内部 JSON.stringify
 * @param {number} [options.timeoutMs] 时限，缺省 PHENOTYPE_REQUEST_TIMEOUT_MS
 * @param {typeof fetch|null} [options.fetchImpl] 注入点（测试用替身）；缺省取全局 fetch
 * @param {Record<string,string>} [options.headers] 请求头，缺省 JSON
 * @param {AbortSignal|null} [options.signal] 调用方取消信号（弹窗关闭即取消）
 * @returns {Promise<any>} 解析后的响应体（已确认为 ok:true）
 */
export function fetchJsonWithTimeout(url, options = {}) {
  const {
    body,
    timeoutMs = PHENOTYPE_REQUEST_TIMEOUT_MS,
    fetchImpl = typeof fetch === 'function' ? fetch : null,
    headers = { 'Content-Type': 'application/json' },
    signal = null,
  } = options || {};
  if (typeof fetchImpl !== 'function') {
    return Promise.reject(Object.assign(new Error('当前环境不支持网络请求'), { code: 'NO_FETCH' }));
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  let rejectAbort = null;
  const onExternalAbort = () => {
    controller.abort();
    if (rejectAbort) rejectAbort(abortedErrorOf());
  };
  if (signal) {
    if (signal.aborted) controller.abort();
    signal.addEventListener('abort', onExternalAbort);
  }
  const work = Promise.resolve()
    .then(() =>
      fetchImpl(url, {
        method: 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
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
      reject(timeoutErrorOf(timeoutMs));
    }, timeoutMs);
  });
  const abortGate = signal
    ? new Promise((_, reject) => {
        rejectAbort = reject;
        if (signal.aborted) reject(abortedErrorOf());
      })
    : new Promise(() => {});
  const cleanup = () => {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  };
  return Promise.race([work, timeoutGate, abortGate])
    .catch((err) => {
      if (timedOut) throw timeoutErrorOf(timeoutMs);
      if (signal && signal.aborted && !(err && err.code)) throw abortedErrorOf();
      throw err;
    })
    .finally(cleanup);
}
