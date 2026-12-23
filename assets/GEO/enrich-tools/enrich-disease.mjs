// 精选库疾病别名归一 · 数据工脚本（零依赖，Node >= 18）
// 复用 scheme-studio/qa-engine/llm.mjs 的接线模式（OpenAI 兼容 chat/completions + JSON mode）。
// 密钥从 qa-engine/config.local.json 读取；不打印、不进日志、不进回执。
// 用法：node enrich-disease.mjs [--smoke]   （--smoke 只跑前 2 批做冒烟，不写最终输出）
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ENGINE_CFG = 'D:/sqtl/scheme-studio/qa-engine/config.local.json';
const GEO_DIR = 'D:/sqtl/assets/GEO';
const SRC = path.join(GEO_DIR, 'curated-library.jsonl');
const OUT = path.join(GEO_DIR, 'curated-library-enriched.jsonl');
const WORK = path.join(GEO_DIR, 'enrich-tools');
const STATE = path.join(WORK, 'state-sets.jsonl');
const STATS = path.join(WORK, 'stats.json');
const REVIEW = path.join(WORK, 'review-sets.jsonl');
const SAMPLE = path.join(WORK, 'sample20.json');

const SMOKE = process.argv.includes('--smoke');
const BATCH = 25;          // 每次调用归一的别名集数
const CONCURRENCY = 4;     // 并发调用数
const TIMEOUT_MS = 90_000;
const MAX_CONSEC_FAIL = 3; // 连续 3 批全失败 → 中止（同错两现禁三试）

/* ---------- LLM 接线（与 qa-engine/llm.mjs 同构） ---------- */
function loadConfig(file) {
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) {
    throw new Error('config.local.json 缺少 baseUrl/model/apiKey');
  }
  return cfg;
}

function createLlm(cfg) {
  return {
    async chat(messages, opts = {}) {
      const body = { model: cfg.model, messages, temperature: 0.2 };
      if (opts.json) body.response_format = { type: 'json_object' };
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`LLM 调用失败 HTTP ${res.status}：${text.slice(0, 200)}`);
        }
        const data = await res.json();
        const content = data && data.choices && data.choices[0] && data.choices[0].message
          ? data.choices[0].message.content : '';
        if (typeof content !== 'string' || !content.trim()) throw new Error('LLM 返回空内容');
        return content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/* ---------- 提示词 ---------- */
const SYSTEM = `你是医学数据清洗专家。任务：把 GEO 基因表达数据集的人工整理疾病别名归一为规范中文标准病名。

规则：
1. 综合条目的全部别名 diseases 与分组描述 groups 判断该数据集研究的疾病。
2. 每条输出 1-3 个规范中文标准病名，用医学规范命名（如「2型糖尿病」「急性B淋巴细胞白血病」「冠状动脉粥样硬化性心脏病」「脓毒症」），不用缩写、口语、俗称。
3. 别名可能是人工整理的残缺文本，需甄别噪音并忽略：对话残留（如「看一下」「只有一个」「分为感染」「这是妊娠」）、截断片段（如「名糖尿病」「型糖尿病」——除非 groups 上下文能唯一确定）、非疾病词（手术操作如「肝移植」「剖宫产」「肝切除」、检查/处理如「七氟烷处理」「体外受精」、生理过程如「皮肤衰老」「卵巢衰老」、物种描述）。
4. 截断/变体若能由 groups 上下文唯一确定（如 groups 明确写「2型糖尿病」而别名是「名糖尿病」），按确定结果归一。
5. 过滤噪音后无可靠疾病，或疾病无法确定 → std 给空数组、conf 给 "low"、why 写明原因。绝不硬凑。
6. conf 取值："high"（标准名与原意明确对应）或 "low"（靠推断、不确定、或无对应标准病名）。

只返回 JSON，格式：{"results":[{"i":条目序号,"std":["标准病名"...],"conf":"high"或"low","why":"简短说明"}]}，results 必须覆盖输入的每个 i。`;

function buildUser(items) {
  return '输入条目：\n' + JSON.stringify({ items });
}

/* ---------- 读取源数据，构建唯一别名集 ---------- */
function buildSets() {
  const raw = readFileSync(SRC, 'utf8').split('\n').filter((l) => l.trim());
  const rows = raw.map((l) => JSON.parse(l));
  const map = new Map(); // key → {id, diseases, species, groups}
  for (const r of rows) {
    const key = (r.diseases || []).join('\u241F');
    if (!map.has(key)) {
      map.set(key, {
        id: map.size,
        diseases: r.diseases || [],
        species: String(r.species || ''),
        groups: String(r.groups || '').slice(0, 120),
      });
    }
  }
  return {
    rows, sets: [...map.values()],
    keyOf: (r) => (r.diseases || []).join('\u241F'),
    idByKey: new Map([...map.entries()].map(([k, v]) => [k, v.id])),
  };
}

/* ---------- 调用 + 校验 ---------- */
function normalizeItem(item, ids) {
  // 模型输出条目校验：std 字符串数组去空去重截 3；conf 只有 high 才算 high
  const std = Array.isArray(item.std)
    ? [...new Set(item.std.map((s) => String(s).trim()).filter((s) => s.length > 0))].slice(0, 3)
    : [];
  const conf = item.conf === 'high' && std.length > 0 ? 'high' : 'low';
  const why = item.why ? String(item.why).slice(0, 160) : '';
  if (!ids.has(item.i)) return null;
  return { id: item.i, std, conf, why };
}

async function runBatch(llm, batchSets, stats) {
  const ids = new Set(batchSets.map((s) => s.id));
  const byId = new Map(batchSets.map((s) => [s.id, s]));
  const payload = batchSets.map((s) => ({ i: s.id, diseases: s.diseases, species: s.species, groups: s.groups }));
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    stats.llmCalls++;
    try {
      const content = await llm.chat(
        [{ role: 'system', content: SYSTEM }, { role: 'user', content: buildUser(payload) }],
        { json: true },
      );
      const parsed = JSON.parse(content);
      const results = Array.isArray(parsed.results) ? parsed.results : [];
      const out = new Map();
      for (const item of results) {
        const n = normalizeItem(item, ids);
        if (n) out.set(n.id, n);
      }
      // 未返回的条目 → low + 待人工
      for (const id of ids) {
        if (!out.has(id)) {
          out.set(id, { id, std: [], conf: 'low', why: '模型未返回该条' });
        }
      }
      return { ok: true, results: [...out.values()] };
    } catch (err) {
      lastErr = err;
      if (attempt === 1) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  // 重试仍失败 → 整批跳过记录（不硬凑）
  return {
    ok: false,
    results: [...ids].map((id) => ({
      id, std: [], conf: 'skipped',
      why: `LLM整批失败: ${String(lastErr && lastErr.message).slice(0, 100)}`,
    })),
    batchSets,
    error: lastErr,
  };
}

/* ---------- 主流程 ---------- */
async function main() {
  const cfg = loadConfig(ENGINE_CFG);
  const llm = createLlm(cfg);
  const { rows, sets, keyOf, idByKey } = buildSets();
  console.log(`源记录 ${rows.length} 行，唯一别名集 ${sets.length} 个，模型 ${cfg.model}，批次大小 ${BATCH}，并发 ${CONCURRENCY}${SMOKE ? '，SMOKE 模式' : ''}`);

  // 断点续跑：读已完成的集
  const done = new Map();
  if (existsSync(STATE)) {
    for (const l of readFileSync(STATE, 'utf8').split('\n').filter((x) => x.trim())) {
      try { const r = JSON.parse(l); done.set(r.id, r); } catch { /* 跳过坏行 */ }
    }
    console.log(`断点续跑：已有 ${done.size} 个集的结果`);
  }

  const pending = sets.filter((s) => {
    const d = done.get(s.id);
    return !d || d.conf === 'skipped'; // skipped 可在下次续跑重试
  });
  const batches = [];
  for (let i = 0; i < pending.length; i += BATCH) batches.push(pending.slice(i, i + BATCH));
  if (SMOKE) batches.splice(2);
  console.log(`待处理批次 ${batches.length} 个`);

  const stats = { llmCalls: 0, batchesTotal: batches.length, batchesFailed: 0 };
  let consecFail = 0;
  let nextBatch = 0;
  const failedIds = [];

  async function worker() {
    while (nextBatch < batches.length) {
      if (consecFail >= MAX_CONSEC_FAIL) return;
      const my = nextBatch++;
      const batchSets = batches[my];
      const res = await runBatch(llm, batchSets, stats);
      if (res.ok) {
        consecFail = 0;
      } else {
        stats.batchesFailed++;
        consecFail++;
        failedIds.push(...batchSets.map((s) => s.id));
        console.log(`批次 ${my + 1} 连续失败，已跳过记录（累计连续失败 ${consecFail}）`);
      }
      const lines = res.results.map((r) => JSON.stringify(r)).join('\n') + '\n';
      appendFileSync(STATE, lines);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  if (consecFail >= MAX_CONSEC_FAIL) {
    console.error(`连续 ${consecFail} 批全失败，中止（服务不可用或配置异常）。已完成部分已存断点，可直接重跑续接。`);
    writeFileSync(STATS, JSON.stringify({ ...stats, aborted: true, failedSetIds: failedIds }, null, 2));
    process.exit(2);
  }

  /* ---------- 汇总映射回行 + 质检 ---------- */
  for (const l of readFileSync(STATE, 'utf8').split('\n').filter((x) => x.trim())) {
    try { const r = JSON.parse(l); done.set(r.id, r); } catch { /* 跳过坏行 */ }
  }
  const missingSets = sets.filter((s) => !done.has(s.id));
  if (missingSets.length > 0 && !SMOKE) {
    console.error(`有 ${missingSets.length} 个集无结果，中止写输出（覆盖性门禁）。`);
    process.exit(3);
  }

  // 每行追加 standardDiseases / stdConfidence / stdNote（原字段零改动，只增列）
  const confCount = { high: 0, low: 0, skipped: 0 };
  const reviewSets = new Map();
  const enrichedLines = [];
  rows.forEach((r) => {
    const setId = idByKey.get(keyOf(r));
    const res = setId !== undefined ? done.get(setId) : undefined;
    if (!res) {
      if (SMOKE) return; // smoke 只跑部分集，无结果的行跳过
      throw new Error(`行 ${r.gse} 的集(id=${setId})无归一结果——覆盖性破洞，禁止静默跳过`);
    }
    const set = sets[setId]; // 集 id 即 sets 数组下标
    confCount[res.conf] = (confCount[res.conf] || 0) + 1;
    const out = { ...r };
    out.standardDiseases = res.std;
    out.stdConfidence = res.conf;
    if (res.conf !== 'high') {
      out.stdNote = res.why || '';
      const rk = keyOf(r);
      if (!reviewSets.has(rk)) {
        reviewSets.set(rk, {
          diseases: set.diseases, std: res.std, conf: res.conf, why: res.why || '',
          exampleGse: r.gse, affectedRows: 0,
        });
      }
      reviewSets.get(rk).affectedRows++;
    }
    enrichedLines.push(JSON.stringify(out));
  });

  if (!SMOKE) {
    writeFileSync(OUT, enrichedLines.join('\n') + '\n');
  }

  // 随机抽 20 条（种子固定可复现）；smoke 模式下从已有结果的行里抽
  let seed = 20261124;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pool = enrichedLines.length;
  const want = Math.min(20, pool);
  const idx = new Set();
  while (idx.size < want && idx.size < pool) idx.add(Math.floor(rnd() * pool));
  const sample = [...idx].map((i) => {
    const r = JSON.parse(enrichedLines[i]);
    return { gse: r.gse, diseases: r.diseases, standardDiseases: r.standardDiseases, stdConfidence: r.stdConfidence };
  });
  writeFileSync(SAMPLE, JSON.stringify(sample, null, 2));
  writeFileSync(REVIEW, [...reviewSets.values()].map((v) => JSON.stringify(v)).join('\n') + '\n');

  const final = {
    sourceRows: rows.length,
    uniqueSets: sets.length,
    rowsHigh: confCount.high || 0,
    rowsLow: confCount.low || 0,
    rowsSkipped: confCount.skipped || 0,
    reviewSetCount: reviewSets.size,
    llmCalls: stats.llmCalls,
    batchesTotal: stats.batchesTotal,
    batchesFailed: stats.batchesFailed,
    smoke: SMOKE,
  };
  writeFileSync(STATS, JSON.stringify(final, null, 2));
  console.log('统计：' + JSON.stringify(final));
}

main().catch((err) => { console.error('FATAL:', err.message); process.exit(1); });
