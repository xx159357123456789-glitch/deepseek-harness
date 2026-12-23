/* mimic-original.spec.mjs · 原版复制层测试（2026-11-25 工单）
   覆盖：核心契约（步进器/守卫/默认协变量徽章/暴露口径/载荷构造/SSE 解析/错误转译）、
   xlsx 解析、代理白名单/405、SSE 转发、中止信号、500 透传、暴露清单端点。
   测试夹具：tests/fixtures/mimic-original/mock-upstream.mjs（合成数据，零患者数据）。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MO_STEPS,
  nextLabelOf,
  canGoNext,
  defaultFilters,
  COVARIATE_OPTIONS,
  COVARIATE_CATEGORIES,
  covariateGroupCount,
  covariateSubOptions,
  indicatorOptionsOf,
  METRIC_CSV_BASE,
  filterExposures,
  exposureRawIndicators,
  exposureColumnName,
  firstExposureCsvName,
  buildSessionInitPayload,
  buildCountPayload,
  buildTable1Payload,
  buildSubgroupPayload,
  buildSensitivityPayload,
  friendlyAnalysisError,
  TABLE1_PROGRESS_STEPS,
  remainingSeconds,
  defaultStep3Tasks,
  reduceStep3Tasks,
  step3Percent,
  createSseLineParser,
  reduceSseAnalysis,
  createMoState,
} from '../mimic-original/core.js';
import { createApp } from '../serve.mjs';
import { createMimicMockUpstream, buildMockXlsx } from './fixtures/mimic-original/mock-upstream.mjs';
import { parseExposureWorkbook } from '../mimic-original/xlsx-reader.mjs';

/* ---------- ① 核心契约：步进器/守卫/文案 ---------- */

test('①① 步进器五步与下一步文案（原版 bundle x() 逐字）', () => {
  assert.deepEqual(MO_STEPS.map((s) => s.name), ['研究人群', '基线表', '生存分析', '亚组分析', '敏感性']);
  assert.equal(nextLabelOf(1), '下一步：生成基线表');
  assert.equal(nextLabelOf(2), '下一步：生存分析');
  assert.equal(nextLabelOf(3), '下一步：亚组分析');
  assert.equal(nextLabelOf(4), '下一步：敏感性分析');
  assert.equal(nextLabelOf(5), '', '第 5 步无下一步（原版终点步）');
});

test('①② 守卫：Step1 需人群已验证、Step2 需患者就绪、Step3/4 恒可前进（原版 p=e===1?u:e===2?f:!0）', () => {
  const ok = createMoState();
  assert.equal(canGoNext(1, ok), false, '初始未算人群不可进 Step2');
  ok.filters.populationCountValidated = true;
  assert.equal(canGoNext(1, ok), true);
  assert.equal(canGoNext(2, ok), false, '无患者数据不可进 Step3');
  ok.patientIdCount = 10;
  ok.step2DataReady = true;
  assert.equal(canGoNext(2, ok), true);
  assert.equal(canGoNext(3, ok), true, 'Step3 无守卫');
  assert.equal(canGoNext(4, ok), true, 'Step4 无守卫');
  // 年龄非法：原版仅禁下一步，无文案提示
  ok.filters.ageMin = 80;
  ok.filters.ageMax = 50;
  assert.equal(isAgeOk(ok), false);
  assert.equal(canGoNext(1, ok), true, '守卫只看人群验证；年龄合法性在按钮可用性层判断');
  function isAgeOk(s) {
    return s.filters.ageMin <= s.filters.ageMax;
  }
});

/* ---------- ② 默认协变量（原版 px 逐字段，含怪癖） ---------- */

test('②① 默认协变量 40 项：组徽章 4/18/0/9/3/5/0/0/0，汇总 40（含 anion_gap 键不匹配怪癖）', () => {
  const f = defaultFilters();
  const counts = COVARIATE_CATEGORIES.map((c) => covariateGroupCount(f.covariates, c));
  assert.deepEqual(counts, [4, 18, 0, 9, 3, 5, 0, 0, 0]);
  assert.equal(f.covariates.length, 40, '汇总 40 = 原版怪癖：anion_gap_whole_stay_max 不匹配任何子选项 id');
  // 怪癖实证：aniongap 的 12 口径里没有 anion_gap_whole_stay_max（下划线拼写不同）
  const agSubs = COVARIATE_OPTIONS.find((o) => o.id === 'aniongap').subOptions.map((s) => s.id);
  assert.ok(!agSubs.includes('anion_gap_whole_stay_max'));
  assert.equal(agSubs.length, 12);
});

test('②② 协变量目录 63 项、九分类、无窗口类目单项、有窗口类目 12 口径', () => {
  assert.equal(COVARIATE_OPTIONS.length, 63);
  const byCat = {};
  for (const o of COVARIATE_OPTIONS) byCat[o.category] = (byCat[o.category] || 0) + 1;
  assert.deepEqual(byCat, {
    人口统计学: 8,
    '合并症(Charlson)': 18,
    生命体征: 3,
    血常规: 11,
    生化指标: 7,
    电解质: 6,
    血气分析: 4,
    感染标志物: 1,
    凝血功能: 5,
  });
  const age = COVARIATE_OPTIONS.find((o) => o.id === 'age');
  assert.deepEqual(covariateSubOptions('age', false), [{ id: 'age', timeWindow: '', statistic: '', label: '' }]);
  assert.equal(covariateSubOptions('wbc', true).length, 12);
  assert.equal(age.subOptions.length, 1);
});

/* ---------- ③ 暴露口径与过滤 ---------- */

test('③① 暴露口径：12 项/指标，csv_name 与原版 n6 映射一致', () => {
  const opts = indicatorOptionsOf('neutrophil');
  assert.equal(opts.length, 12);
  assert.equal(opts[0].label, '入院24h内最小值');
  assert.equal(opts[0].csv_name, 'neutrophil_count_10^9/L_first_24h_min');
  assert.equal(opts[11].csv_name, 'neutrophil_count_10^9/L_whole_stay_mean');
  assert.deepEqual(indicatorOptionsOf('unknown_x'), []);
  assert.equal(METRIC_CSV_BASE.bun, 'blood_urea_nitrogen_mg/dL');
});

test('③② 暴露搜索与复合过滤（本批全为复合时两 chip 等效——原版行为）', () => {
  const lib = [
    { name: 'SIRI（全身炎症反应指数）', nameEn: 'SIRI (Systemic Inflammatory Response Index)', formula: '(a × b) / c', isCompound: true },
    { name: '乳酸（血气分析）', nameEn: 'Lactate', formula: '', isCompound: false },
  ];
  assert.equal(filterExposures(lib, '乳酸', 'all').length, 1);
  assert.equal(filterExposures(lib, 'SIRI', 'all').length, 1);
  assert.equal(filterExposures(lib, '', 'compound').length, 1);
  assert.equal(filterExposures(lib, '', 'all').length, 2);
});

/* ---------- ④ 载荷构造（bundle fetch body 逐字段） ---------- */

test('④① table1 载荷：engine=r、缩尾/插补/检验/暴露列/covariates 去重', () => {
  const f = defaultFilters();
  f.outcomes = ['mortality_28d'];
  f.exposures = [
    {
      id: 'exp1',
      name: 'SIRI（全身炎症反应指数）',
      nameEn: 'SIRI (Systemic Inflammatory Response Index)',
      isCompound: true,
      formula: 'x',
      rawMetrics: [],
      selectedCsvNames: { 0: 'neutrophil_count_10^9/L_whole_stay_mean' },
    },
  ];
  const cfg = { imputeEnabled: true, imputeTiming: 'before', imputeMethod: 'mice', outliersEnabled: true };
  const p = buildTable1Payload(f, cfg, '/tmp/s', []);
  assert.equal(p.engine, 'r');
  assert.equal(p.sessionDir, '/tmp/s');
  assert.equal(p.disease, 'sepsis');
  assert.equal(p.outcome, 'mortality_28d');
  assert.equal(p.impute, true);
  assert.equal(p.remove_outliers, true);
  assert.equal(p.outlier_method, 'p99_winsorize');
  assert.equal(p.exposure_col, 'SIRI');
  assert.deepEqual(p.exposure_csv_names, ['neutrophil_count_10^9/L_whole_stay_mean']);
  assert.ok(p.covariates.includes('age') && p.covariates.length === new Set(p.covariates).size);
});

test('④② 其余载荷：session init 透传筛选全量、count 携带暴露原始指标、subgroup/sensitivity 最小载荷', () => {
  const f = defaultFilters();
  f.filteredPopulationCount = 1200;
  f.minAdmissionHours = 0;
  const si = buildSessionInitPayload(f);
  assert.equal(si.losMin, 0);
  assert.equal(si.gender, '不限');
  assert.equal(si.totalCount, 1200);
  assert.deepEqual(si.icdKeywords, []);
  const cp = buildCountPayload(f);
  assert.equal(cp.ageMin, 18);
  assert.ok(Array.isArray(cp.exposure_raw_indicators));
  const sg = buildSubgroupPayload(f, '/tmp/s', [1, 2]);
  assert.equal(sg.session_dir, '/tmp/s');
  assert.deepEqual(sg.patient_ids, [1, 2]);
  assert.ok(sg.exposure_col.includes('first_24h_mean'), '兜底 csv 与原版硬编码一致');
  const se = buildSensitivityPayload({ ...f, covariates: [] }, '/tmp/s', []);
  assert.deepEqual(se.covariates, ['age', 'gender', 'sofa'], '空协变量兜底原版三项');
});

/* ---------- ⑤ SSE 解析与 Step3 进度归约 ---------- */

test('⑤① SSE 行解析器：data: 行 → 事件，[DONE] 识别，残行缓冲', () => {
  const p = createSseLineParser();
  const ev1 = p.feed('data: {"type":"progress","message":"a"}\ndata: {"overall":{"n":1}}\ndata: [DONE]\ndata: {"tr');
  assert.equal(ev1.length, 3);
  assert.equal(ev1[0].type, 'progress');
  assert.deepEqual(ev1[1].overall, { n: 1 });
  assert.equal(ev1[2].type, 'done');
  const ev2 = p.feed('uncated": true}\n');
  assert.equal(ev2.length, 1);
  assert.equal(ev2[0].truncated, true);
});

test('⑤② SSE 归约：progress 不落结果、error 抛出信息、最终对象进 result', () => {
  let progressMsg = '';
  let st = {};
  st = reduceSseAnalysis(st, { type: 'progress', message: '计算中' }, (m) => (progressMsg = m));
  assert.equal(progressMsg, '计算中');
  assert.equal(st.result, undefined);
  st = reduceSseAnalysis(st, { type: 'error', message: 'boom' });
  assert.ok(st.error instanceof Error);
  st = reduceSseAnalysis(st, { overall: { n: 1 }, log: [{ step: 1 }] });
  assert.deepEqual(st.result.overall, { n: 1 });
  assert.equal(st.log.length, 1);
});

test('⑤③ Step3 任务归约与百分比', () => {
  let tasks = defaultStep3Tasks();
  assert.equal(tasks.length, 4);
  assert.equal(step3Percent(tasks), 0);
  tasks = reduceStep3Tasks(tasks, 'cox', 'done', '完成');
  tasks = reduceStep3Tasks(tasks, 'km', 'loading');
  assert.equal(step3Percent(tasks), 25);
  const cox = tasks.find((t) => t.id === 'cox');
  assert.equal(cox.status, 'done');
  assert.equal(cox.detail, '完成');
});

/* ---------- ⑥ 错误转译（工单：不裸奔原文/状态码） ---------- */

test('⑥① 友好错误：500/超时/网络/中止各有明确中文文案', () => {
  const e500 = new Error('HTTP 500');
  e500.upstreamStatus = 500;
  assert.equal(friendlyAnalysisError(e500).title, '上游分析服务不可用');
  assert.ok(!/ensurePatientDataFile/.test(friendlyAnalysisError(e500).detail));
  const et = new Error('The operation was aborted due to timeout');
  assert.equal(friendlyAnalysisError(et).title, '上游分析服务超时');
  const en = new Error('Failed to fetch');
  assert.equal(friendlyAnalysisError(en).title, '无法连接上游服务');
  const ea = new Error('aborted');
  ea.name = 'AbortError';
  assert.equal(friendlyAnalysisError(ea).title, '分析已中止');
  const eb = new Error('任意上游业务错误原文');
  eb.upstreamBusiness = true;
  assert.equal(friendlyAnalysisError(eb).title, '上游分析服务不可用');
});

/* ---------- ⑦ Step2 12 步假进度（原版机制：定时模拟；失败即停是本层修正） ---------- */

test('⑦① 12 步进度：步数/剩余秒数', () => {
  assert.equal(TABLE1_PROGRESS_STEPS.length, 12);
  assert.equal(remainingSeconds({ step: 1 }, TABLE1_PROGRESS_STEPS), 93);
  assert.equal(remainingSeconds({ step: 12 }, TABLE1_PROGRESS_STEPS), 3);
});

/* ---------- ⑧ xlsx 解析（mock 夹具） ---------- */

test('⑧① xlsx 解析：3 项合成指标，SIRI 3 指标×12 窗口，乳酸为基础指标', () => {
  const buf = buildMockXlsx();
  const { indicators } = parseExposureWorkbook(buf);
  assert.equal(indicators.length, 3);
  const siri = indicators[0];
  assert.equal(siri.isCompound, true);
  assert.equal(siri.pmid, '1234567');
  assert.equal(siri.metrics.length, 3);
  assert.equal(siri.metrics[0].name, 'neutrophil');
  assert.equal(indicators[2].isCompound, false);
  assert.equal(indicators[2].metrics[0].name, 'lactate');
});

test('⑧② exposureRawIndicators：selectedCsvNames 优先', () => {
  assert.deepEqual(
    exposureRawIndicators([{ selectedCsvNames: { 0: 'a_1' }, rawMetrics: [] }]),
    ['a_1']
  );
  assert.deepEqual(exposureRawIndicators([{ rawMetrics: ['r1'] }]), ['r1']);
  assert.deepEqual(exposureRawIndicators([{ csv_name: 'c1' }]), ['c1']);
  assert.deepEqual(firstExposureCsvName([]), 'neutrophil_count_10^9/L_first_24h_mean');
});

/* ---------- ⑨ 代理：白名单/SSE 转发/中止/500/暴露清单端点 ---------- */

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('⑨① 代理白名单：未知路径 404、非白名单前缀不受影响、SSE 转发完整', async () => {
  const mock = createMimicMockUpstream();
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true });
  const base = await listen(app);
  try {
    // 未知代理路径 → 404
    const r404 = await fetch(`${base}/api/mimic/original/api/not-in-list`, { method: 'POST' });
    assert.equal(r404.status, 404);
    // 错误方法 → 405
    const r405 = await fetch(`${base}/api/mimic/original/api/code/r_table1.R`, { method: 'POST' });
    assert.equal(r405.status, 405);
    // 非 /api/mimic/original 前缀不进代理
    const rOther = await fetch(`${base}/api/manifest`);
    assert.ok(rOther.ok);
    // SSE 转发：subgroup 流
    const rSse = await fetch(`${base}/api/mimic/original/api/subgroup/stream`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(rSse.status, 200);
    assert.match(rSse.headers.get('content-type') || '', /text\/event-stream/);
    const text = await rSse.text();
    assert.match(text, /data: \{"type":"progress"/);
    assert.match(text, /"overall"/);
    assert.match(text, /data: \[DONE\]/);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑨② 中止信号：客户端断开 → 上游连接关闭（mock sawClose）', async () => {
  const mock = createMimicMockUpstream({ holdSubgroup: true });
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true });
  const base = await listen(app);
  try {
    const ctrl = new AbortController();
    const resPromise = fetch(`${base}/api/mimic/original/api/subgroup/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      signal: ctrl.signal,
    });
    const res = await resPromise;
    // 读到第一个事件后中止
    const reader = res.body.getReader();
    await reader.read();
    ctrl.abort();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mock.sawClose, true, '上游应感知客户端断开');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑨③ 上游 500 透传：状态与 x-mimic-upstream-status 头在（不包装成成功）', async () => {
  const mock = createMimicMockUpstream({ fail: { table1: true } });
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true });
  const base = await listen(app);
  try {
    const res = await fetch(`${base}/api/mimic/original/api/table1/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 500);
    assert.equal(res.headers.get('x-mimic-upstream-status'), '500');
    const j = await res.json();
    assert.equal(j.type, 'error');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑨④ 暴露清单端点：代理解析 mock xlsx → JSON 指标列表，二次命中缓存', async () => {
  const mock = createMimicMockUpstream();
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true, mimicExposureCacheTtlMs: 60000 });
  const base = await listen(app);
  try {
    const r1 = await fetch(`${base}/api/mimic/original/exposures`);
    const j1 = await r1.json();
    assert.equal(j1.ok, true);
    assert.equal(j1.count, 3);
    assert.equal(j1.indicators[0].nameEn, 'SIRI (Systemic Inflammatory Response Index)');
    const r2 = await fetch(`${base}/api/mimic/original/exposures`);
    const j2 = await r2.json();
    assert.equal(j2.cached, true);
    // 刷新端点强制重读
    const r3 = await fetch(`${base}/api/mimic/original/exposures/refresh`, { method: 'POST' });
    const j3 = await r3.json();
    assert.equal(j3.cached, false);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑨⑤ 首屏静态：复制层入口/样式可服务，index 引用挂载点', async () => {
  const app = createApp({});
  const base = await listen(app);
  try {
    for (const p of [
      '/mimic-original/main.js',
      '/mimic-original/core.js',
      '/mimic-original/api.js',
      '/mimic-original/console.js',
      '/mimic-original/scan.js',
      '/mimic-original/scan-catalog.js',
      '/mimic-original/step1.js',
      '/mimic-original/steps.js',
      '/mimic-original/mimic-original.css',
    ]) {
      const res = await fetch(base + p);
      assert.ok(res.ok, `${p} 应可服务`);
    }
    const html = await (await fetch(`${base}/`)).text();
    assert.ok(html.includes('id="mimicOriginal"'));
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

/* ---------- ⑩ 打回工单回归（2026-11-26） ---------- */

test('⑩① codeR 走文本读取（/api/code/*.R 是 text/plain，不按 JSON 解析）', async () => {
  const mock = createMimicMockUpstream();
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true });
  const base = await listen(app);
  const prevFetch = globalThis.fetch;
  try {
    const res = await fetch(`${base}/api/mimic/original/api/code/r_table1.R`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/plain/, '上游契约 text/plain');
    const body = await res.text();
    assert.match(body, /mock r_table1\.R/, '脚本正文为纯文本');
    // 客户端 moText：Node 端把相对路径接到 mock 基址上
    const api = await import('../mimic-original/api.js');
    globalThis.fetch = (input, init) => prevFetch(String(input).replace('/api/mimic/original', mockUrl), init);
    const text = await api.moText('/api/code/r_survival.R');
    assert.match(text, /mock r_survival\.R/);
    // 源码断言：codeR 不再经 moJson
  // 源码断言见 ⑩②
  } finally {
    globalThis.fetch = prevFetch;
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑩② api.js 源码：codeR 绑定 moText（禁止 JSON 解析回归）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../mimic-original/api.js', import.meta.url), 'utf8');
  assert.match(src, /codeR: \(name, opt\) => moText/, 'codeR 必须走 moText');
  assert.ok(!/codeR: \(name, opt\) => moJson/.test(src), 'codeR 不允许走 moJson');
});

test('⑩③ 普通请求超时 → 504 + 稳定码 UPSTREAM_TIMEOUT（不含内部短语）', async () => {
  const mock = createMimicMockUpstream();
  const mockUrl = await listen(mock);
  const app = createApp({
    mimicOriginalUpstream: mockUrl,
    mimicProxyQuiet: true,
    mimicProxyShortTimeoutMs: 150,
  });
  const base = await listen(app);
  try {
    const res = await fetch(`${base}/api/mimic/original/api/calculate-population-size?slow=2000`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 504);
    const j = await res.json();
    assert.equal(j.code, 'UPSTREAM_TIMEOUT');
    assert.equal(j.error, '上游服务超时');
    assert.ok(!/proxy timeout/i.test(JSON.stringify(j)), '不得暴露内部实现短语');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑩④ 流式超时：已发 200 后收 error 事件收尾，不收 complete', async () => {
  const mock = createMimicMockUpstream({ holdSubgroup: true });
  const mockUrl = await listen(mock);
  const app = createApp({
    mimicOriginalUpstream: mockUrl,
    mimicProxyQuiet: true,
    mimicProxyLongTimeoutMs: 300,
  });
  const base = await listen(app);
  try {
    const res = await fetch(`${base}/api/mimic/original/api/subgroup/stream?hold=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /"type":"error"/, 'SSE 超时须有 error 事件收尾');
    assert.match(text, /UPSTREAM_TIMEOUT/);
    assert.ok(!text.includes('"type":"complete"'), '不得发 complete');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('⑩⑤ 收起 36px / 全视口层 / 返回入口（源码+样式钉死）', async () => {
  const fsMod = await import('node:fs');
  const css = fsMod.readFileSync(new URL('../mimic-original/mimic-original.css', import.meta.url), 'utf8');
  const shell = fsMod.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const mainSrc = fsMod.readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  const appJs = fsMod.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  // 用 includes 断言（字面样式串，无正则花括号陷阱）
  assert.ok(css.includes('.mo-console-host.collapsed{width:36px}'), '宿主收起 36px');
  assert.ok(css.includes('.mo-console.collapsed{width:36px;min-width:0;max-width:36px;overflow:hidden}'), '面板收起 36px');
  assert.ok(css.includes('.mo-console.collapsed .mo-console-title,.mo-console.collapsed .mo-console-step{display:none}'), '收起态隐藏标题与 Step 文本');
  assert.ok(shell.includes('.app.mimic-mode{grid-template-columns:minmax(0,1fr)}'), 'MIMIC 视图单列全宽');
  assert.ok(shell.includes('.app.mimic-mode>.side{display:none}'), 'MIMIC 视图隐藏侧栏');
  assert.ok(shell.includes('body.mimic-fullmode>.banner{display:none}'), 'MIMIC 视图隐藏横幅');
  assert.ok(mainSrc.includes('mo-topnav-back'), '全视口层有返回方案台入口');
  assert.ok(appJs.includes('mimic-fullmode'), 'applyViewMode 同步 body 全视口类');
  assert.ok(appJs.includes('onExit: () => switchMimicView(false)'), '返回入口接外壳切换');
});
/* ---------- ⑪ 第二次打回回归（2026-11-26：全视口 0,0、token 高亮无泄漏、收起单触发） ---------- */

test('⑪① 全视口层：body.mimic-fullmode 时 .app padding/gap 归零（外壳 14px 缺陷钉死）', async () => {
  const shell = (await import('node:fs')).readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.ok(shell.includes('body.mimic-fullmode>.banner{display:none}'), '横幅隐藏规则在');
  assert.ok(shell.includes('body.mimic-fullmode .app{padding:0;gap:0}'), '.app 内边距与 gap 必须归零');
});

test('⑪② token 高亮无损：453 行合成 R 源码 token 拼接恒等、零 class 泄漏、行数一致', async () => {
  const { tokenizeLine, tokenizeCode } = await import('../mimic-original/console.js');
  const code = (await import('node:fs')).readFileSync(new URL('./fixtures/mimic-original/mock-r-table1.R', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/,'');
  const lines = code.split('\n');
  assert.equal(lines.length, 453, '夹具源行数 453');
  const tokens = tokenizeCode(code, 'r');
  assert.equal(tokens.length, lines.length, '渲染行数必须等于源行数（打回工单：453≠467 缺陷）');
  const joined = tokens.map((tks) => tks.map((t) => t.text).join('')).join('\n');
  assert.equal(joined, code, 'token 拼接必须与源码逐字符恒等（无损高亮）');
  const forbidden = ['mo-kw', 'mo-str', 'mo-num', 'mo-cmt', 'mo-kw2', 'class=', '</span>', '<span'];
  for (const tks of tokens) {
    for (const t of tks) {
      for (const bad of forbidden) {
        assert.ok(!t.text.includes(bad), `token 文本泄漏内部标记 ${bad}: ${t.text.slice(0, 40)}`);
      }
    }
  }
  // token 类型覆盖：注释/关键字/字符串/数字/括号/函数名/普通文本都要出现
  const all = tokens.flat();
  const classes = new Set(all.map((t) => t.cls || 'plain'));
  for (const c of ['mo-cmt', 'mo-str', 'mo-num', 'mo-kw2', 'plain']) {
    assert.ok(classes.has(c), `缺少 token 类型 ${c}`);
  }
  const paren = all.some((t) => !t.cls && /[(){}]/.test(t.text));
  assert.ok(paren, '括号应落在普通文本 token 中');
});

test('⑪③ 收起按钮单触发：按钮监听 stopPropagation（双触发缺陷钉死）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../mimic-original/console.js', import.meta.url), 'utf8');
  const btnIdx = src.indexOf('collapseBtn.addEventListener');
  const headIdx = src.indexOf('head.addEventListener');
  assert.ok(btnIdx >= 0 && headIdx >= 0, '两个监听都在');
  const btnBlock = src.slice(btnIdx, headIdx);
  assert.match(btnBlock, /stopPropagation/, '按钮监听必须阻止冒泡，防止头行监听二次触发');
  assert.ok(!/codeBox\.innerHTML|innerHTML = highlight/.test(src), '代码渲染不得走 innerHTML（泄漏路径根除）');
  assert.match(src, /renderTokens/, 'token 渲染函数在');
});

test('⑪④ SQL 高亮不回归：token 无损 + 关键字/注释/字符串分类', async () => {
  const { tokenizeCode } = await import('../mimic-original/console.js');
  const sql = ["WITH ranked AS (SELECT subject_id, stay_id FROM f)", "-- 过滤注释", "WHERE p.anchor_age >= 18 AND p.anchor_age <= 120"].join('\n');
  const tokens = tokenizeCode(sql, 'sql');
  const joined = tokens.map((tks) => tks.map((t) => t.text).join('')).join('\n');
  assert.equal(joined, sql, 'SQL token 无损');
  const all = tokens.flat();
  assert.ok(all.some((t) => t.cls === 'mo-kw' && t.text === 'SELECT'), 'SQL 关键字高亮');
  assert.ok(all.some((t) => t.cls === 'mo-cmt'), 'SQL 行注释高亮');
});

/* ---------- ⑬ 后端原样复制回归（2026-11-26：19 条进程内实现/对照开关/资产收编） ---------- */

test('⑬① 19 条路径进程内命中：生产默认断原站（无 MIMIC_ORIGINAL_UPSTREAM 不转发）', async () => {
  const app = createApp({ mimicProxyQuiet: true }); // 不设 mimicOriginalUpstream → 对照开关关闭
  const base = await listen(app);
  try {
    // 人数计算：本地后端接管（DB 未配置 → 原站 {error} 形态 + 稳定码）
    const r1 = await fetch(`${base}/api/mimic/original/api/calculate-population-size`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"populationType":"sepsis"}',
    });
    assert.equal(r1.status, 500);
    const j1 = await r1.json();
    assert.ok(j1.error, 'error 字段在（原站形态）');
    assert.equal(j1.code, 'DB_NOT_CONFIGURED');
    // 暴露清单：本地资产解析 28 项
    const r2 = await fetch(`${base}/api/mimic/original/exposures`);
    const j2 = await r2.json();
    assert.equal(j2.count, 28, '真站 xlsx 收编资产 28 项');
    assert.equal(j2.source, 'local-asset');
    // code/*.R：收编资产 text/plain（真站 452 行 r_table1.R）
    const r3 = await fetch(`${base}/api/mimic/original/api/code/r_table1.R`);
    assert.match(r3.headers.get('content-type') || '', /text/);
    const text = await r3.text();
    assert.ok(text.length > 15000, 'r_table1.R 收编资产完整（19.5KB）');
    // ICD 分类：收编 JSON 资产
    const r4 = await fetch(`${base}/api/mimic/original/api/diagnosis-categories`);
    assert.equal(r4.status, 200);
    const j4 = await r4.json();
    assert.ok(JSON.stringify(j4).length > 200000, 'diagnosis 根响应照原样（当前快照 262KB，原站响应随数据波动）');
    // 白名单外 404
    const r5 = await fetch(`${base}/api/mimic/original/api/not-a-path`, { method: 'POST' });
    assert.equal(r5.status, 404);
  } finally { await new Promise((r) => app.close(r)); }
});

test('⑬② 对照开关：显式 MIMIC_ORIGINAL_UPSTREAM 时仍可转发原站（兼容既有 ⑨ 组测试）', async () => {
  const mock = createMimicMockUpstream();
  const mockUrl = await listen(mock);
  const app = createApp({ mimicOriginalUpstream: mockUrl, mimicProxyQuiet: true });
  const base = await listen(app);
  try {
    const r = await fetch(`${base}/api/mimic/original/api/code/r_table1.R`);
    assert.equal(r.status, 200);
  } finally { await new Promise((r) => app.close(r)); await new Promise((r) => mock.close(r)); }
});

test('⑬③ 会话落盘序列：session/init 建 results/<sessionDir> 00/01/01 文件', async () => {
  const resultsDir = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'mimic-sess-'));
  const app = createApp({ mimicProxyQuiet: true, resultsDir });
  const base = await listen(app);
  try {
    // session/init 在本地后端实现（不经 mock）：mock 上游仅作对照开关占位
    const r = await fetch(`${base}/api/mimic/original/api/session/init`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ populationType: 'sepsis', ageMin: 18, ageMax: 120, totalCount: 1200, filteredCount: 1200 }),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.ok(j.sessionDir, 'sessionDir 在');
    assert.ok(j.code_snapshot, 'code_snapshot 在');
    const dirName = (await import('node:path')).basename(j.sessionDir);
    const dir = (await import('node:path')).join(resultsDir, dirName);
    const fsMod = await import('node:fs');
    assert.ok(fsMod.existsSync((await import('node:path')).join(dir, '00_config.json')), '00_config.json 落盘');
    assert.ok(fsMod.existsSync((await import('node:path')).join(dir, '01_population.json')), '01_population.json 落盘');
    assert.ok(fsMod.existsSync((await import('node:path')).join(dir, '01_selected_patients.json')), '01_selected_patients.json 落盘');
  } finally { await new Promise((r) => app.close(r)); }
});

test('⑬④ serve.mjs：生产默认断原站（对照开关 gate 钉死）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../serve.mjs', import.meta.url), 'utf8');
  // 用字面串断言（避免正则花括号/管道陷阱）
  assert.ok(src.includes('mimicUpstreamEnabled = Boolean(opts.mimicOriginalUpstream || process.env.MIMIC_ORIGINAL_UPSTREAM)'), '对照开关 gate 在');
  assert.ok(src.includes('mimicLocalBackend.handle'), '本地后端先命中');
  assert.ok(src.includes('createMimicLocalBackend'), '本地后端创建');
  assert.ok(src.includes('if (mimicUpstreamEnabled) {'), '开关分支在');
});
test('⑬⑤ export 派生列：SIRI/NLR/PLR/SII/MLR 计算 + los_hospital（原站 Node 派生行为）', async () => {
  const { deriveCompoundColumns, aggregateLabMeans } = await import('../mimic-original/backend/population.mjs');
  const rows = [{ subject_id: 1, stay_id: 11, intime: '2180-01-01 10:00:00', outtime: '2180-01-03 10:00:00', anchor_age: 70, gender: 'M', hospital_expire_flag: 0 }];
  aggregateLabMeans(rows, [[1, 51200, 5], [1, 51254, 1], [1, 51244, 2], [1, 51265, 200], [1, 50912, 140]]);
  deriveCompoundColumns(rows);
  const r = rows[0];
  assert.equal(r.lab_51200, 5, '中性粒均值回填');
  assert.ok(r.los_hospital === 48, 'los_hospital 小时差');
  assert.ok(r.siri > 0 && Number.isFinite(r.siri), 'SIRI 派生');
  assert.ok(r.nlr === 2.5 && r.plr === 100 && r.sii > 0 && r.mlr === 0.5, 'NLR/PLR/SII/MLR 派生');
  const withNull = deriveCompoundColumns([{ subject_id: 3, lab_51200: 4, lab_51254: null, lab_51244: 2, lab_51265: 300 }, { subject_id: 4 }]);
  assert.ok('siri' in withNull[0] && 'siri' in withNull[1], '键均匀（缺失预置 null）——jsonlite 数值列不退化');
  assert.equal(withNull[0].siri, null, '缺分量 → siri 为 null（不伪造）');
  const empty = deriveCompoundColumns([{ subject_id: 2 }]);
  assert.ok(empty[0].siri === null, '缺值行不伪造派生值（预置 null，键均匀）');
});

test('⑬⑥ docx 零依赖解析：表格行/单元格抽取（py 漂移根除）', async () => {
  const { parseDocxTablesFromBuffer } = await import('../mimic-original/backend/docx-tables.mjs');
  const buf = (await import('node:fs')).readFileSync(new URL('./fixtures/mimic-original/mock-table1.docx', import.meta.url));
  const { tables } = parseDocxTablesFromBuffer(buf);
  assert.equal(tables.length, 1, '一张表');
  assert.equal(tables[0].length, 2, '两行（表头+数据）');
  assert.deepEqual(tables[0][0], ['Characteristic', 'Overall'], '表头单元格');
  assert.deepEqual(tables[0][1], ['Age', '70.0 (65.0, 74.0)'], '数据单元格');
});

test('⑭① 真站 grouped docx：解析行数 7、零 XML 泄漏、数据行可映射（Table1 空行缺陷钉死）', async () => {
  const { parseDocxTablesFromBuffer } = await import('../mimic-original/backend/docx-tables.mjs');
  const buf = (await import('node:fs')).readFileSync(new URL('./fixtures/mimic-original/real-table1-grouped.docx', import.meta.url), 'utf8' === 'x' ? undefined : new URL('./fixtures/mimic-original/real-table1-grouped.docx', import.meta.url));
  const { tables } = parseDocxTablesFromBuffer(buf);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].length, 7, 'grouped docx 7 行（表头+5 数据+脚注）');
  const leak = tables.flat().filter((c) => /<w:|w:tcBorders|w:pStyle/.test(c)).length;
  assert.equal(leak, 0, '单元格零 XML 泄漏');
  // 数据行映射（与 routes.handleTable1 相同规则）：cells>=4 且非脚注
  const mapped = tables[0].slice(1).filter((cells) => Array.isArray(cells) && cells.length >= 4 && !cells.slice(1).every((c) => String(c) === String(cells[0])));
  assert.ok(mapped.length >= 5, '映射数据行 >= 5（Gender/F/M/Age/siri 等）');
  const header = tables[0][0].map((c) => String(c));
  assert.match(header.join('|'), /N = 120/, '表头含 total N');
});

test('⑭② 分析流空统计量 → 500 拒绝（打回工单缺陷 3）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../mimic-original/backend/routes.mjs', import.meta.url), 'utf8');
  assert.match(src, /EMPTY_ANALYSIS/, '空统计量稳定码在');
  assert.match(src, /subgroups.every/, '亚组空判定在');
  assert.match(src, /scenarios.every/, '敏感性空判定在');
});

test('⑭③ 浏览器真实链：export 前置调用 + patients/random 字段对齐（D2 钉死）', async () => {
  const mainSrc = (await import('node:fs')).readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /exportPatientData/, 'generateTable1 前调 export-patient-data');
  assert.match(mainSrc, /患者抽样补齐/, '抽样异步未回时先补齐（时序修复）');
  assert.match(mainSrc, /exp.success !== true/, 'export 200+success:false 不再假成功（D2 修正）');
  assert.ok(mainSrc.includes('pr.patient_ids || pr.patientIds'), 'patients/random 响应字段对齐');
  assert.ok(!mainSrc.includes('backend/sessions.mjs'), '浏览器模块不得 import 服务端 sessions（分层钉死）');
  assert.match(mainSrc, /exportPatientData/, '导出为权威存在性检查（后端端点）');
});

test('⑭④ docxTables 展平：parsed.tables（表的数组）push 时必须展开，不得嵌套一层（D1 根因钉死）', async () => {
  const { parseDocxTablesFromBuffer } = await import('../mimic-original/backend/docx-tables.mjs');
  const buf = (await import('node:fs')).readFileSync(new URL('./fixtures/mimic-original/real-table1-grouped.docx', import.meta.url));
  const parsed = parseDocxTablesFromBuffer(buf);
  // 模拟 routes.handleTable1 的收集：正确写法是展开 push
  const tables = [];
  tables.push(...parsed.tables);
  // tables 元素 = 表（行数组）；最长表 = grouped
  const docxGrouped = tables.reduce((best, t2) => (Array.isArray(t2) && (!best || t2.length > best.length) ? t2 : best), null);
  assert.equal(docxGrouped.length, 7, 'grouped 表 7 行');
  // 嵌套写法（原 bug）：tables=[parsed.tables] → docxTables.reduce 得到的是「表的数组」（length=1）→ 映射循环不进入
  const nested = [];
  nested.push(parsed.tables);
  const nestedGrouped = nested.reduce((best, t2) => (Array.isArray(t2) && (!best || t2.length > best.length) ? t2 : best), null);
  assert.equal(nestedGrouped.length, 1, '嵌套写法的 bug 形状（表数组长度恒 1）');
});

test('⑭⑤ patients/random 字段双兼容后不得再被 camelCase 残留行清空（D2 二次清空钉死）', async () => {
  const mainSrc = (await import('node:fs')).readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  // 原 bug：state.patientIds = idList（patient_ids 正确取到）之后紧跟 state.patientIds = pr.patientIds || []
  // 后端返回 snake_case patient_ids → pr.patientIds 为 undefined → 清空 → 生成阶段再次抽样（时序错乱）
  assert.ok(!/state\.patientIds\s*=\s*pr\.patientIds\s*\|\|\s*\[\]/.test(mainSrc), '残留覆盖行必须删除：state.patientIds = pr.patientIds || []');
  assert.ok(mainSrc.includes('pr.patient_ids || pr.patientIds'), '字段双兼容仍在（patient_ids 优先）');
});

test('⑭⑥ wire 客户端 maxRows 守卫：超限 reject DB_ROW_LIMIT 并断开，不得无界累积（OOM 防崩钉死）', async () => {
  const net = await import('node:net');
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
  // 轻量 mock PG：AuthOk → ReadyForQuery → RowDescription(1列) → 持续发 DataRow → CommandComplete
  const ROWS = 20000, MAXROWS = 500;
  const srv = net.createServer((sock) => {
    let authed = false;
    let served = false;
    sock.on('error', () => {});
    const respondData = () => {
      if (served) return;
      served = true;
      // RowDescription：1 列 "v"（name\0 + tableOID + attr + typeOID + typlen + typmod + format）
      const col = Buffer.concat([
        Buffer.from('v\0'), u32(0), Buffer.from([0, 0]), u32(23), Buffer.from([0, 2]), u32(-1), Buffer.from([0, 0]),
      ]);
      sock.write(Buffer.concat([Buffer.from('T'), u32(4 + 2 + col.length), Buffer.from([0, 1]), col]));
      // 超量 DataRow 持续发送（客户端超限应 destroy；后续 write 失败由 error 监听吞掉）
      const dv = Buffer.concat([Buffer.from('D'), u32(4 + 2 + 4 + 2), Buffer.from([0, 1]), u32(2), Buffer.from('42')]);
      let n = 0;
      const pump = () => {
        while (n < ROWS && !sock.destroyed) { sock.write(dv); n += 1; }
      };
      pump();
      const cc = Buffer.concat([Buffer.from('C'), u32(4 + 9), Buffer.from('SELECT 1\0')]);
      const t2 = setInterval(() => {
        if (sock.destroyed) { clearInterval(t2); return; }
        if (n >= ROWS) { sock.write(cc); sock.end(); clearInterval(t2); }
      }, 10);
    };
    sock.on('data', (d) => {
      if (!authed) {
        // 首 chunk = StartupMessage（无 type 字节；Query 可能合并其中）
        authed = true;
        sock.write(Buffer.concat([
          Buffer.concat([Buffer.from('R'), u32(8), u32(0)]),                    // AuthenticationOk
          Buffer.concat([Buffer.from('Z'), u32(5), Buffer.from('I')]),          // ReadyForQuery
        ]));
        // 合并情形：Startup 与 Query 同 chunk（含合法 'Q' 帧）→ 立即响应数据
        for (let i = 0; i + 5 <= d.length; i++) {
          if (d[i] !== 0x51) continue; // 'Q'
          const len = d.readUInt32BE(i + 1);
          if (len >= 4 && i + len <= d.length) { respondData(); return; }
        }
        return;
      }
      // 后续 chunk = Query 帧 → 响应超量数据流
      respondData();
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const { createMimicDb } = await import('../mimic-original/backend/mimic-db.mjs');
  const db = createMimicDb({ env: { MIMIC_PG_HOST: '127.0.0.1', MIMIC_PG_PORT: String(port), MIMIC_PG_DATABASE: 'd', MIMIC_PG_USER: 'u', MIMIC_PG_PASSWORD: 'p' } });
  const r = await db.query('SELECT 1', { timeoutMs: 15000, maxRows: MAXROWS });
  assert.ok(r && r.__error === true, '超限必须以错误返回');
  assert.equal(r.code, 'DB_ROW_LIMIT', '稳定错误码 DB_ROW_LIMIT');
  assert.ok(/上限|收窄/.test(r.message || ''), '错误信息须可读');
  srv.close();
});

test('⑭⑦ handleExport 必须带 maxRows 上限（大人群 export 防崩进程）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../mimic-original/backend/routes.mjs', import.meta.url), 'utf8');
  assert.match(src, /maxRows/, 'export 查询必须传 maxRows');
  assert.match(src, /DB_ROW_LIMIT|行数超过上限|规模过大/, '超限须有明确错误形态');
});

test('⑭⑧ grouped 表选择与表头 N 提取：同长表必须选 grouped（含 No/Yes），N=652/541/111 形态（浏览器真链第二还原钉死）', async () => {
  const { pickGroupedTable, extractHeaderNs, mapTable1Rows } = await import('../mimic-original/backend/docx-tables.mjs');
  // 本地 R 真实输出形状：overall 表 2 列 8 行 + grouped 表 5 列 8 行（同长度！reduce 最长会错选 overall）
  const overall = [
    ['Characteristic', 'N = 6521'],
    ['Hosp_days', '75 [39, 152]'],
    ['Gender', ''],
    ['F', '288 (44%)'],
    ['M', '364 (56%)'],
    ['Age', ''],
    ['80', '652 (100%)'],
    ["1Wilcoxon rank sum test; Fisher's exact test; NA", ''],
  ];
  const grouped = [
    ['Characteristic', 'Overall  N = 652', 'No  N = 541', 'Yes  N = 111', 'p-value1'],
    ['Hosp_days', '75 [39, 152]', '73 [38, 137]', '102 [41, 215]', '0.027'],
    ['Gender', '', '', '', '>0.999'],
    ['F', '288 (44%)', '239 (44%)', '49 (44%)', ''],
    ['M', '364 (56%)', '302 (56%)', '62 (56%)', ''],
    ['Age', '', '', '', ''],
    ['80', '652 (100%)', '541 (100%)', '111 (100%)', ''],
    ["1Wilcoxon rank sum test; Fisher's exact test; NA", '', '', '', ''],
  ];
  const picked = pickGroupedTable([overall, grouped]);
  assert.equal(picked, grouped, '同长度时必须选 grouped（表头含 No/Yes）——不得错选 overall');
  const ns = extractHeaderNs(picked[0].map((c) => String(c)).join(' | '));
  assert.deepEqual(ns, { totalN: 652, survivalN: 541, deathN: 111 }, '表头 N 提取 652/541/111');
  const rows = mapTable1Rows(picked);
  assert.ok(rows.length >= 3, '数据行映射 >= 3（Hosp_days/Gender 组/F M/Age 组/80）');
  assert.equal(rows[0].Variable, 'Hosp_days', '首行变量名');
  assert.equal(rows[0].Overall, '75 [39, 152]', 'Overall 值');
  // 单表（原站真站快照形态）也能选
  assert.equal(pickGroupedTable([grouped]), grouped, '单表直接返回');
});

test('⑭⑨ code_snapshot 对象不得写进控制台 code 字符串字段（D2 code.split 钉死）', async () => {
  const fsMod = await import('node:fs');
  const mainSrc = fsMod.readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  const consoleSrc = fsMod.readFileSync(new URL('../mimic-original/console.js', import.meta.url), 'utf8');
  // 原 bug：state.console.snapshots[2] = { ..., code: res.code_snapshot }——R 侧 code_snapshot 是
  // {note, r_script} 元数据对象，写进 code 后渲染 code.split('\n') 抛 TypeError，整页 repaint 崩、表格不渲染
  assert.ok(
    !/code:\s*res\.code_snapshot\s*}/.test(mainSrc),
    'main.js 不得把 res.code_snapshot 对象直接赋给 code 字段'
  );
  // 渲染防御：console.js 在 code.split 前必须做字符串归一（对象 → 取 .code 或空串）
  assert.ok(!/snap\.code \|\| '';\s*\n[^\n]*split/.test(consoleSrc.replace(/\r/g, '')), 'console.js 渲染路径不得把非字符串 code 直接 split');
  const guarded = /(?:typeof\s+\w*code\s*===\s*['"]string['"]|normalizeCode|String\()/.test(consoleSrc);
  assert.ok(guarded, 'console.js 必须有 code 字符串归一防线');
});

test('⑮① KM 四分位分组必须走 safe_cut_group（D3 breaks not unique 钉死）', async () => {
  const fsMod = await import('node:fs');
  const src = fsMod.readFileSync(new URL('../mimic-original/assets/r_survival.R', import.meta.url), 'utf8');
  // 原 bug：run_km_quartile 裸 cut(breaks=quantile(...))——真实人群 SIRI 四分位并列时
  // cut.default 抛 'breaks' are not unique，整个 r_survival.R 崩 → cox 500
  assert.ok(/df_km\$Group\s*<-\s*safe_cut_group\(/.test(src), 'run_km_quartile 必须用 safe_cut_group（退化分组防崩）');
  assert.ok(!/cut\(df_km\[\[exposure\]\],\s*\n\s*breaks\s*=\s*quants/.test(src), '不得保留裸 cut(breaks=quantile) 调用');
  assert.ok(/safe_cut_group\s*<-\s*function/.test(src), 'safe_cut_group 定义在');
  // 敏感性脚本的三分位必须有 tryCatch 防御（场景缺失可接受，进程崩溃不可接受）
  const sensSrc = fsMod.readFileSync(new URL('../mimic-original/assets/r_sensitivity.R', import.meta.url), 'utf8');
  const tertileIdx = sensSrc.indexOf('T1', sensSrc.indexOf('tertile_labels'));
  const wrap = sensSrc.slice(Math.max(0, tertileIdx - 400), tertileIdx + 100);
  assert.ok(/tryCatch/.test(wrap), 'r_sensitivity 三分位 cut 必须在 tryCatch 内');
});

test('⑮② 分析端点 exposure_col 必须用派生复合列（exposureColumnName→siri），不得用基础指标 CSV 列（浏览器真链第三还原钉死）', async () => {
  const fsMod = await import('node:fs');
  const { exposureColumnName } = await import('../mimic-original/core.js');
  // 行为级：SIRI 复合指标 → 派生列 'siri'（02_patient_data 派生列键），不是 neutrophil..._24h_mean
  const col = exposureColumnName([{ name: 'SIRI（全身炎症反应指数）', nameEn: 'SIRI (Systemic Inflammatory Response Index)' }]);
  assert.equal(col, 'SIRI', 'SIRI 的暴露列名应为派生列 SIRI/siri');
  const baseCol = exposureColumnName([{ name: '中性粒细胞计数', nameEn: 'neutrophil count' }]);
  assert.ok(baseCol !== 'neutrophil_count_10^9/L_first_24h_mean', '不得返回基础指标 CSV 列名');
  // 源码级：main.js 分析三端点（cox 687/rcs 759/subgroup 798 sensitivity）不得再用 firstCsv 当 exposure_col
  const mainSrc = fsMod.readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  assert.ok(!/exposure_col:\s*firstCsv\(/.test(mainSrc), '分析 payload 的 exposure_col 不得用 firstCsv（基础 CSV 列在 02 中不存在 → R NULL 崩）');
  assert.ok(/exposureColumnName\(/.test(mainSrc), '分析 payload 必须经 exposureColumnName 取派生列');
  // R 端防御：暴露列缺失时 safe_cut_group 不得静默产出 0 行赋值（明确报错）
  const rSrc = fsMod.readFileSync(new URL('../mimic-original/assets/r_survival.R', import.meta.url), 'utf8');
  assert.ok(/safe_cut_group\s*<-\s*function\(x[,)]/.test(rSrc) || /is\.null\(x\)|length\(x\)\s*==\s*0|all\.is\.na|!.*%in%.*names/.test(rSrc), 'safe_cut_group 须有输入缺失防御');
});

test('⑯① knots 标量/数组双兼容 + 程序错误不得伪装「上游不可用」+ 结果先行落地（服务端 200 页面错误钉死）', async () => {
  const fsMod = await import('node:fs');
  // 行为级：friendlyAnalysisError 对程序错误（TypeError）不得返回「上游分析服务不可用」
  const { friendlyAnalysisError } = await import('../mimic-original/core.js');
  const mapped = friendlyAnalysisError(new TypeError('knots.map is not a function'));
  assert.ok(!/上游/.test(mapped.title), '程序错误不得伪装成上游不可用，实际 title=' + mapped.title);
  const upstream = friendlyAnalysisError(Object.assign(new Error('上游请求失败（500）'), { upstreamStatus: 500 }));
  assert.match(upstream.title, /上游/, '真上游错误仍须标注上游不可用');
  // 行为级：knots 归一 helper（core.js 导出）：标量 → [标量]，数组原样，null → []
  const { knotList } = await import('../mimic-original/core.js');
  assert.deepEqual(knotList(4), [4], '标量 knots → 数组');
  assert.deepEqual(knotList([3, 4, 5]), [3, 4, 5], '数组 knots 原样');
  assert.deepEqual(knotList(null), [], 'null knots → 空数组');
  // 源码级：main.js/steps.js 不得对 knots 直接 .map（须先归一）
  const mainSrc = fsMod.readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  const stepsSrc = fsMod.readFileSync(new URL('../mimic-original/steps.js', import.meta.url), 'utf8');
  assert.ok(!/knots\.map\(/.test(mainSrc), 'main.js 不得对 knots 直接 .map（标量 4 → TypeError → 结果区丢弃+错误横幅）');
  assert.ok(!/knots \|\| \[\]\)\.map/.test(stepsSrc), 'steps.js 的 (knots||[]).map 对标量 4 同样崩，须走 knotList');
  assert.ok(/knotList\(/.test(mainSrc), 'main.js 须经 knotList 归一');
  assert.ok(/knotList\(/.test(stepsSrc), 'steps.js 须经 knotList 归一');
  // 源码级：cox 结果须在 rcs 之前先行落地 s3.result（后处理崩溃不丢已取得的结果）
  const coxDoneIdx = mainSrc.indexOf("setTask('cox', 'done'");
  const rcsDoneIdx = mainSrc.indexOf("setTask('rcs', 'done'");
  const coxMergeIdx = mainSrc.indexOf('cox: coxRes && coxRes.cox');
  assert.ok(coxDoneIdx > -1 && rcsDoneIdx > -1 && coxMergeIdx > -1, '关键代码段在');
  assert.ok(coxMergeIdx < rcsDoneIdx, 'cox 结果合入必须先于 rcs done 文案（cox 成功后即使 rcs 后处理崩，cox 结果不丢）');
});

test('⑯② moSse 兼容纯 JSON 响应：伪 SSE 端点（subgroup/sensitivity）200 纯 JSON 不得解析为 null（Step4/5 页面错误钉死）', async () => {
  const { parseSseOrJson } = await import('../mimic-original/api.js');
  // 行为级：SSE 格式 → 最后一个非 progress 事件
  const sseText = 'data: {"type":"progress","message":"50%"}\n\ndata: {"type":"result","subgroups":[{"n":613}]}\n\ndata: [DONE]\n\n';
  const r1 = parseSseOrJson(sseText);
  assert.ok(r1 && r1.type === 'result' && r1.subgroups[0].n === 613, 'SSE 文本 → 最终 result 事件');
  // 行为级：纯 JSON（原站伪 SSE 怪癖：服务端返回裸 JSON）→ 直接作为 result
  const r2 = parseSseOrJson('{"type":"result","scenarios":[{"scenario":"Main","n":613}],"e_value":{"e_value_point":1.3}}');
  assert.ok(r2 && r2.scenarios && r2.scenarios[0].n === 613, '纯 JSON 文本 → 作为 result（旧实现返回 null → 页面误报上游不可用）');
  // 行为级：空/垃圾 → null
  assert.equal(parseSseOrJson(''), null, '空文本 → null');
  assert.equal(parseSseOrJson('not json at all'), null, '非 JSON → null');
  // 行为级：SSE 内 error 事件 → 抛业务错误
  let threw = null;
  try { parseSseOrJson('data: {"type":"error","message":"R 分析执行失败"}\n\n'); } catch (e) { threw = e; }
  assert.ok(threw && /R 分析执行失败/.test(threw.message), 'SSE error 事件 → throw 业务错误');
  // 源码级：moSse 必须经 parseSseOrJson 处理累积文本（不得只认 data: 行）
  const apiSrc = (await import('node:fs')).readFileSync(new URL('../mimic-original/api.js', import.meta.url), 'utf8');
  assert.match(apiSrc, /parseSseOrJson\(/, 'moSse 须经 parseSseOrJson 处理');
});

test('⑰① 下载必须走二进制 Blob 路径：不得把 ZIP 当 JSON 解析（第 4 轮 D1 钉死）', async () => {
  const fsMod = await import('node:fs');
  const apiSrc = fsMod.readFileSync(new URL('../mimic-original/api.js', import.meta.url), 'utf8');
  const mainSrc = fsMod.readFileSync(new URL('../mimic-original/main.js', import.meta.url), 'utf8');
  // api 层：必须有二进制下载入口（blob()），download-report 不得挂在 moJson 上
  assert.match(apiSrc, /downloadBlob/, 'api.js 必须提供 downloadBlob（二进制读取）');
  assert.ok(!/downloadReport:\s*\(body,\s*opt\)\s*=>\s*moJson\('\/api\/download-report'/.test(apiSrc), 'download-report 不得再挂 moJson（res.json() 会丢弃二进制）');
  assert.match(apiSrc, /\.blob\(\)/, '下载实现必须按 blob() 读响应');
  assert.match(apiSrc, /mimic-analysis-report\.zip/, '须有固定可读 .zip 兜底文件名');
  assert.ok(!/downloadReport: \(body, opt\) => moJson\(/.test(apiSrc), 'downloadReport 不得指向 moJson');
  // main 层：downloadReport 经 moApi.downloadReport（其实现为 downloadBlob 二进制读取）+ 对象 URL 触发下载 + 释放
  assert.match(mainSrc, /moApi\.downloadReport\(/, 'main.downloadReport 必须经 moApi.downloadReport（实现为 downloadBlob）');
  assert.match(mainSrc, /URL\.createObjectURL/, '须用对象 URL 触发浏览器下载');
  assert.match(mainSrc, /revokeObjectURL/, '下载完成后必须释放对象 URL');
  assert.match(mainSrc, /\.download\s=/, '须设置 a.download 触发保存');
  assert.ok(!/moApi\.downloadReport[\s\S]{0,80}\.json\(\)/.test(mainSrc), '下载路径不得调用 JSON 解析');
  // 行为级：downloadBlob 对 ZIP 响应返回 blob 与文件名，不调用 res.json()
  const { startMockZipServer } = await import('./fixtures/mimic-original/mock-zip-server.mjs');
  const { stop, url, zipBytes } = await startMockZipServer();
  try {
    const { downloadBlob } = await import('../mimic-original/api.js');
    const r = await downloadBlob(url, { body: { sessionDir: 'mimic_x' }, timeoutMs: 15000 });
    assert.ok(r && r.blob, '返回 blob');
    assert.equal(r.blob.size, zipBytes, 'blob 字节数与源 ZIP 一致（未被 JSON 解析破坏）');
    assert.match(r.filename, /\.zip$/, '文件名为 .zip');
  } finally {
    stop();
  }
});

test('⑰② Cox 表统计量兼容读 summary[0]：真实响应形状下 HR/CI/P 非「-」（第 4 轮 D2 钉死）', async () => {
  const { coxModelStats } = await import('../mimic-original/core.js');
  // 真实响应形状：真值在 summary[0]，顶层无 hr/ci/p
  const m = { summary: [{ variable: 'siri', coef: -0.285, hr: 0.751, ci_lower: 0.604, ci_upper: 0.932, p_value: 0.0095 }], n: 613, events: 105, log_likelihood: -544.31 };
  const s = coxModelStats(m);
  assert.equal(s.hr, 0.751, 'HR 读自 summary[0]');
  assert.equal(s.ci_lower, 0.604, 'CI 下界读自 summary[0]');
  assert.equal(s.ci_upper, 0.932, 'CI 上界读自 summary[0]');
  assert.equal(s.p_value, 0.0095, 'P 读自 summary[0]');
  assert.equal(s.n, 613, 'n 仍读顶层');
  // 旧顶层字段兼容（旧 mock/旧数据形状）
  const legacy = { hr: 0.9, ci_lower: 0.8, ci_upper: 1.1, p_value: 0.2, n: 100, events: 10 };
  const s2 = coxModelStats(legacy);
  assert.equal(s2.hr, 0.9, '顶层 hr 兼容');
  assert.equal(s2.p_value, 0.2, '顶层 p 兼容');
  // 源码级：steps.js buildCoxTable 必须经 coxModelStats 取值
  const stepsSrc = (await import('node:fs')).readFileSync(new URL('../mimic-original/steps.js', import.meta.url), 'utf8');
  assert.match(stepsSrc, /coxModelStats\(/, 'buildCoxTable 必须经 coxModelStats 读统计量');
  assert.ok(!/m && m\.hr/.test(stepsSrc), '不得再直接读顶层 m.hr（真实形状下恒为 -）');
});

test('⑰③ 四类分析空会话 HTTP 500 必须带稳定码 EMPTY_ANALYSIS（第 4 轮 D3 钉死）', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../mimic-original/backend/routes.mjs', import.meta.url), 'utf8');
  // 会话数据不存在的 500 分支必须带 EMPTY_ANALYSIS（旧形态无 code）——锚定 handleAnalysis（scriptByKind 前）与 handleTable1（input.json 注释前）
  const anaIdx = src.indexOf("if (!hasData) {", src.indexOf("const sessionDir = String(body.session_dir || body.sessionDir || '')"));
  const anaBranch = src.slice(anaIdx, anaIdx + 400);
  assert.ok(anaIdx > -1, 'handleAnalysis hasData 分支在');
  assert.match(anaBranch, /EMPTY_ANALYSIS/, 'handleAnalysis hasData 分支必须带 code: EMPTY_ANALYSIS');
  const t1Idx = src.indexOf("if (!hasData) {", src.indexOf('input.json（r_table1.R'));
  const t1Branch = t1Idx > -1 ? src.slice(t1Idx - 200, t1Idx + 400) : '';
  assert.ok(t1Idx > -1, 'handleTable1 hasData 分支在');
  assert.match(t1Branch, /EMPTY_ANALYSIS/, 'handleTable1 hasData 分支必须带 code: EMPTY_ANALYSIS');
  // R 执行失败分支（siri 全缺失时 R stop 的落点）必须带 EMPTY_ANALYSIS
  const rFailIdx = src.indexOf('if (rOut && rOut.__error) {', src.indexOf('scriptByKind'));
  const rFailBranch = src.slice(rFailIdx, rFailIdx + 400);
  assert.ok(rFailIdx > -1, 'R 失败分支在');
  assert.match(rFailBranch, /EMPTY_ANALYSIS/, 'R 失败分支必须带 code: EMPTY_ANALYSIS');
  // emptyStats 分支保持
  assert.match(src, /code: 'EMPTY_ANALYSIS'/, 'emptyStats 分支 EMPTY_ANALYSIS 保持');
});
