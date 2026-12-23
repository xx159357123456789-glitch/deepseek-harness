// 售前方案台 · 数据集「AI 调研」测试（工单 DS-GEO-AI-SURVEY-001，node:test，零依赖）
// 覆盖三块：① geo-search.mjs 纯函数（分层匹配/投影截断/流式收集）与真实文件检索
// ② POST /api/geo-search 接口冒烟（测试端口起真实服务，fixtures 小样本，绝不碰 133MB 真索引）
// ③ 前端纯函数（弹窗块归并/检索词预填/勾选分配回填）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import { generateDocx, parseZip, buildZip } from '../generate.mjs';
import {
  matchLayer,
  projectRecord,
  collectMatches,
  searchGeoLibrary,
  findByGse,
  resolveGeoLibraryPath,
  truncateText,
  safeHttpLink,
  GEO_LOCAL_DEFAULT_PATH,
  GEO_DEFAULT_LIMIT,
  GEO_MAX_LIMIT,
} from '../geo-search.mjs';
import {
  datasetSurveyBlock,
  surveyDefaultTarget,
  surveyTargets,
  assembleDatasetRow,
  planSurveyFill,
  datasetCellGroup,
  paramCellsOf,
  normalizeDatasetEntry,
  surveyRowCells,
  GEO_SURVEY_COLUMNS,
  DEFAULT_SURVEY_PICK,
  surveySampleTypeOf,
} from '../app.js';
import {
  fallbackQueryOf,
  buildStrategyPrompt,
  parseSurveyStrategy,
  buildDecisionPrompt,
  parseAgentDecision,
  mergeRoundResults,
  applyContrastRanking,
  applyCuratedFirst,
  runGeoSurvey,
  filterBySampleType,
  isSingleCellRecord,
  sampleTypeOfText,
  SAMPLE_TYPE_LABELS,
  SURVEY_MAX_ROUNDS,
} from '../geo-survey.mjs';
import {
  resolveCuratedLibraryPath,
  loadCuratedLibrary,
  normalizeCuratedRecord,
  matchCuratedEntries,
  projectCuratedRecord,
  mergeCuratedAndFull,
  CURATED_LOCAL_DEFAULT_PATH,
} from '../geo-curated.mjs';
import * as surveyApp from '../app.js';
import {
  surveyCacheKey,
  formatCacheAge,
  createSurveyCacheStore,
  createSurveyInflightStore,
  orderSurveyRows,
} from '../app.js';
import {
  isPlaceholderTerm,
  isPlaceholderText,
  realNeedsOf,
  hasRealNeed,
  placeholderTermsOf,
} from '../geo-needs.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/geo-mini.jsonl', import.meta.url));
const CURATED_FIXTURE = fileURLToPath(new URL('./fixtures/curated-mini.jsonl', import.meta.url));
const FIXTURE_LINES = readFileSync(FIXTURE, 'utf8').split('\n').filter((l) => l.trim() !== '');
const lineFactory = () => FIXTURE_LINES.values(); // 每次调用给新迭代器（每遍从头扫）

test('数据集字段使用简洁名称，调研入口不展示过时说明', () => {
  const cells = paramCellsOf({ userMarkers: ['[数据集]', '[单细胞数据集]', '[转录组数据集]'] });
  assert.deepEqual(cells.map((cell) => cell.name), ['数据集', '单细胞数据集', '转录组数据集']);
  const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(!source.includes('点＋可加多条，或在下方「AI 数据集调研」区块检索回填'));
  assert.ok(!source.includes('双疾病模板默认回填疾病1侧，可手动调整'));
  assert.ok(source.includes('按当前表单选择回填目标'));
});

test('调研约束在配额前过滤类型且排除无关疾病', async () => {
  const lines = [...Array.from({ length: 25 }, (_, i) => JSON.stringify({ gse: `GSE${i}`, diseaseKeywords: ['sepsis'], seqType: 'bulk RNA-seq' })), JSON.stringify({ gse: 'GSE999', diseaseKeywords: ['sepsis'], seqType: 'scRNA-seq' })];
  const out = await collectMatches(() => lines.values(), 'sepsis', 1, { sampleType: 'singlecell' });
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE999']);
  assert.deepEqual(filterBySampleType([{ seqType: 'spatial transcriptomics' }, { seqType: '' }, { seqType: 'bulk RNA-seq' }], 'bulk').map((r) => r.seqType), ['bulk RNA-seq']);
  assert.equal(sampleTypeOfText('sepsis scRNA-seq'), 'singlecell');
});

test('测序类型中英文变体和空间、未知类型互不混淆', () => {
  const rows = ['单细胞转录组', 'single-cell RNA-seq', 'scRNA-seq', 'bulk RNA-seq', '普通转录组', 'spatial transcriptomics', '空间转录组', '未知'].map((seqType) => ({ seqType }));
  assert.deepEqual(filterBySampleType(rows, 'singlecell').map((r) => r.seqType), ['单细胞转录组', 'single-cell RNA-seq', 'scRNA-seq']);
  assert.equal(sampleTypeOfText('脓毒症 spatial transcriptomics'), 'spatial');
  assert.deepEqual(filterBySampleType(rows, 'spatial').map((r) => r.seqType), ['spatial transcriptomics', '空间转录组']);
  assert.deepEqual(filterBySampleType(rows, 'bulk').map((r) => r.seqType), ['bulk RNA-seq', '普通转录组']);
});

test('归类目标对应全部表单组且仅回填选中组', () => {
  const targets = surveyTargets([
    { label: '训练集 / 验证集', groups: { train: '[训练集]', val: '[验证集]' } },
    { label: '单细胞数据集', groups: { all: '[单细胞数据集]' } },
    { label: '疾病2', groups: { train: '[疾病2训练集]', val: '[疾病2验证集]' } },
  ]);
  assert.deepEqual(targets.map((x) => x.label), ['训练集（bulk 转录组）', '验证集（bulk 转录组）', '单细胞数据集', '疾病2 · 训练集（bulk 转录组）', '疾病2 · 验证集（bulk 转录组）']);
  const plan = planSurveyFill([{ gse: 'GSE10', species: '人', seqType: '转录组', seqTech: 'RNA-seq', pick: '[单细胞数据集]' }, { gse: 'GSE11', pick: 'none' }], { targets, existing: { '[训练集]': ['GSE1'] } });
  assert.deepEqual(plan, { '[单细胞数据集]': ['GSE10（人，转录组 / RNA-seq）'] });
  assert.equal(assembleDatasetRow({ gse: 'GSE2', seqType: 'RNA-seq', seqTech: 'RNA-seq' }), 'GSE2（RNA-seq）');
});

test('混合组学选中目标、多行和缓存签名均独立', () => {
  const blocks = [
    { label: '训练集 / 验证集', groups: { train: '[训练集]', val: '[验证集]' } },
    { label: '单细胞数据集', groups: { all: '[单细胞数据集]' } },
  ];
  const targets = surveyTargets(blocks);
  const rows = [
    { gse: 'GSE11', species: '人', tissue: '血', groups: '病例对照', seqType: '单细胞', seqTech: 'scRNA-seq', pick: '[单细胞数据集]' },
    { gse: 'GSE12', seqTech: 'scRNA-seq', pick: '[单细胞数据集]' },
    { gse: 'GSE13', pick: '[验证集]' },
  ];
  const plan = planSurveyFill(rows, { targets, existing: { '[训练集]': ['GSE已有'] } });
  assert.deepEqual(plan, { '[单细胞数据集]': ['GSE11（人，血，病例对照，单细胞 / scRNA-seq）', 'GSE12（scRNA-seq）'], '[验证集]': ['GSE13'] });
  const store = createSurveyCacheStore();
  const first = surveyCacheKey({ needText: '脓毒症', sampleType: 'bulk', values: {} });
  const changed = surveyCacheKey({ needText: '糖尿病', sampleType: 'bulk', values: {} });
  store.save(first, { results: rows });
  store.savePicks(first, { GSE11: '[单细胞数据集]' });
  assert.equal(store.get(changed), null);
  assert.equal(surveyTargets([{ label: '数据集', groups: { all: '[数据集]' } }])[0].sampleType, null);
  assert.equal(surveyTargets([{ label: '单细胞数据集', groups: { all: '[单细胞数据集]' } }])[0].sampleType, 'singlecell');
  const dual = surveyTargets([{ groups: { train: '[疾病1训练集]', val: '[疾病1验证集]' } }, { groups: { train: '[疾病2训练集]', val: '[疾病2验证集]' } }]);
  assert.deepEqual(dual.map((t) => t.key), ['[疾病1训练集]', '[疾病1验证集]', '[疾病2训练集]', '[疾病2验证集]']);
});

test('精选配额先过滤且需求中单细胞覆盖目标推断', async () => {
  const curatedEntries = [
    ...Array.from({ length: 25 }, (_, i) => ({ gse: `GSE${i}`, diseases: ['脓毒症'], seqType: '转录组' })),
    { gse: 'GSE999', diseases: ['脓毒症'], seqType: 'scRNA-seq' },
    { gse: 'GSE998', diseases: ['肾病'], seqType: 'scRNA-seq' },
  ];
  const out = await runGeoSurvey({ needText: '脓毒症 单细胞', sampleType: 'bulk', curatedEntries, geoPath: 'missing', limit: 1, perTermLimit: 1, llmFactory: fakeLlm(['{"intent":"disease","keywords":["脓毒症","单细胞"]}', '{"action":"stop"}']).factory });
  assert.equal(out.sampleType, 'singlecell');
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE999']);
  assert.deepEqual(out.keywords, ['脓毒症']);
  const fallback = await runGeoSurvey({ needText: '脓毒症 单细胞', curatedEntries, geoPath: 'missing', limit: 1, llmFactory: fakeLlm([new Error('offline')]).factory });
  assert.deepEqual(fallback.results.map((r) => r.gse), ['GSE999']);
  assert.deepEqual(fallback.keywords, ['脓毒症']);
});

test('疾病条件独立约束首轮关键词', async () => {
  const out = await runGeoSurvey({
    values: { 疾病: '脓毒症' }, needText: '脓毒症 单细胞', sampleType: 'bulk', geoPath: FIXTURE,
    llmFactory: fakeLlm(['{"intent":"disease","diseaseTerms":["脓毒症"],"keywords":["肾病"]}', '{"action":"stop"}']).factory,
  });
  assert.deepEqual(out.diseaseTerms, ['脓毒症']);
  assert.deepEqual(out.results, []);
});

test('补词不能跨越独立疾病条件，精选和全量均受约束', async () => {
  const curatedEntries = [{ gse: 'GSEbad', diseases: ['肾病'], seqType: '单细胞' }];
  const out = await runGeoSurvey({ values: { 疾病: '脓毒症' }, geoPath: FIXTURE, curatedEntries, sampleType: 'singlecell', llmFactory: fakeLlm(['{"intent":"disease","diseaseTerms":["脓毒症"],"keywords":["脓毒症"]}', '{"action":"search","terms":["肾病"]}', '{"action":"stop"}']).factory });
  assert.equal(out.rounds.length, 2);
  assert.deepEqual(out.results, []);
});

test('只有药物字段不能被模型当成疾病检索', async () => {
  await assert.rejects(() => runGeoSurvey({ values: { 药物: '黄芪' }, geoPath: FIXTURE, llmFactory: fakeLlm(['{"intent":"disease_drug","diseaseTerms":["黄芪"],"keywords":["黄芪"]}']).factory }), (e) => e.code === 'SURVEY_NO_QUERY');
});

test('纯测序类型请求不发起泛检索', async () => {
  const llm = fakeLlm(['{"intent":"disease","diseaseTerms":["糖尿病"],"keywords":["糖尿病"]}']);
  await assert.rejects(() => runGeoSurvey({ needText: '单细胞', geoPath: FIXTURE, llmFactory: llm.factory }), (e) => e.code === 'SURVEY_NO_REQUIREMENT');
  assert.equal(llm.calls.length, 0);
});

/* ---------- ① 匹配纯函数 ---------- */

test('GEO① matchLayer：diseaseKeywords/terms/disease 三层命中，大小写不敏感', () => {
  const r = {
    diseaseKeywords: ['2 型糖尿病（Type 2 Diabetes Mellitus', 'T2DM）'],
    terms: ['2 型糖尿病'],
    disease: '2 型糖尿病（Type 2 Diabetes Mellitus, T2DM）',
  };
  assert.equal(matchLayer(r, '糖尿病'), 0, 'diseaseKeywords 命中最优先');
  assert.equal(matchLayer(r, 'T2DM'), 0, '大小写不敏感（原文 T2DM，查 t2dm 同样命中）');
  assert.equal(matchLayer(r, 'tYpE'), 0, '查词大写小写混排也命中');
  const termsOnly = { diseaseKeywords: ['代谢综合征'], terms: ['糖尿病'], disease: '代谢病研究' };
  assert.equal(matchLayer(termsOnly, '糖尿病'), 1, '仅 terms 命中 → 层 1');
  const diseaseOnly = { diseaseKeywords: ['儿童肾病'], terms: ['肾病'], disease: '儿童糖尿病并发症研究' };
  assert.equal(matchLayer(diseaseOnly, '糖尿病'), 2, '仅 disease 正文命中 → 层 2');
  assert.equal(matchLayer(diseaseOnly, '关节炎'), -1, '不命中 → -1');
  assert.equal(matchLayer(diseaseOnly, ''), -1, '空查词 → -1');
  assert.equal(matchLayer({}, '糖尿病'), -1, '空记录 → -1');
  assert.equal(matchLayer(null, 'x'), -1, 'null 记录不炸');
});

test('GEO② truncateText/safeHttpLink：截断带省略号、链接仅 http(s) 放行', () => {
  assert.equal(truncateText('abc', 5), 'abc');
  assert.equal(truncateText('abcdef', 5), 'abcde…', '超长截断加省略号');
  assert.equal(truncateText(null, 5), '', 'null 按空串');
  assert.equal(safeHttpLink('https://x.example/a'), 'https://x.example/a');
  assert.equal(safeHttpLink('HTTPS://x.example/a'), 'HTTPS://x.example/a', '协议大小写不敏感且原样保留');
  assert.equal(safeHttpLink('javascript:alert(1)'), '', 'javascript: 拒绝');
  assert.equal(safeHttpLink('ftp://example.invalid/bad'), '', '非 http(s) 拒绝');
  assert.equal(safeHttpLink(''), '');
  assert.equal(safeHttpLink(null), '');
});

test('GEO③ projectRecord：精简字段（无长字段原样外泄）、数组拼接、长字段截断', () => {
  const p = projectRecord({
    gse: 'GSE1',
    disease: '甲'.repeat(300),
    diseaseKeywords: ['不该回传的字段'],
    terms: ['同上'],
    species: ['人', '小鼠'],
    seqType: ['转录组', '单细胞转录组'],
    seqTech: '测序',
    tissue: '全血',
    tumorType: '非肿瘤',
    hasClinical: true,
    hasPrognosis: 'yes-but-not-boolean',
    groups: '乙'.repeat(300),
    geoLink: 'https://ok.example/',
    geo2rLink: 'javascript:bad',
    pubmedLink: '',
  });
  assert.equal(p.gse, 'GSE1');
  assert.equal(p.species, '人、小鼠', 'species 数组拼接');
  assert.equal(p.seqType, '转录组、单细胞转录组', 'seqType 数组拼接');
  assert.equal(p.hasClinical, true);
  assert.equal(p.hasPrognosis, false, '非布尔真值一律按 false');
  assert.ok(!('diseaseKeywords' in p) && !('terms' in p), '不回传全文长字段');
  assert.equal(p.disease.length, 300, 'disease 不截断：300 字原样返回（2026-11-25 业主裁定）');
  assert.ok(!p.disease.endsWith('…'), '正文无省略号');
  assert.equal(p.groups.length, 300, 'groups 不截断：300 字原样返回（超旧上限 160）');
  assert.ok(!p.groups.endsWith('…'), 'groups 无省略号');
  assert.equal(p.geoLink, 'https://ok.example/');
  assert.equal(p.geo2rLink, '', '坏协议链接置空');
  assert.equal(p.pubmedLink, '');
});

test('GEO③-2 超旧上限长文本原样返回：projectRecord 与 projectCuratedRecord 均不截断（2026-11-25 业主裁定）', () => {
  const longDisease = '病'.repeat(1000);
  const longGroups = '长'.repeat(1200);
  const p = projectRecord({ gse: 'G1', disease: longDisease, groups: longGroups });
  assert.equal(p.disease, longDisease, '1000 字疾病超旧上限 120，原样返回');
  assert.equal(p.groups, longGroups, '1200 字分组超旧上限 160，原样返回无省略号');
  const c = projectCuratedRecord({ gse: 'G2', diseases: [longDisease], groups: longGroups, links: {} });
  assert.equal(c.disease, longDisease, '精选投影：疾病全文');
  assert.equal(c.groups, longGroups, '精选投影：分组全文');
  const emptyish = projectRecord({ gse: 'G3' });
  assert.equal(emptyish.disease, '', '缺字段仍归空串不炸');
  assert.equal(emptyish.groups, '');
});

/* ---------- ① 收集与文件检索 ---------- */

test('GEO④ collectMatches：分层排序（层0→层1→层2，同层按文件序）', async () => {
  // 「糖尿病」：GSE900001 层0（diseaseKeywords）、GSE900002 层1（terms）、
  // GSE900003 层2（disease 正文）；GSE900004/5 不命中
  const out = await collectMatches(lineFactory, '糖尿病', 20);
  assert.deepEqual(
    out.results.map((r) => r.gse),
    ['GSE900001', 'GSE900002', 'GSE900003'],
    '命中层越靠前排越前；同层按原文件顺序'
  );
  assert.equal(out.skipped, 1, '畸形行如实计入 skipped');
  assert.ok(out.scanned > 0);
  const r1 = out.results[0];
  assert.equal(r1.seqType, '转录组');
  assert.equal(r1.species, '人');
  assert.ok(r1.groups.includes('30例患者'));
  assert.equal(r1.hasClinical, true);
});

test('GEO⑤ collectMatches：limit 上限生效；空查词直接空结果', async () => {
  const out = await collectMatches(lineFactory, '糖尿病', 2);
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE900001', 'GSE900002'], 'limit=2 只取前 2');
  const none = await collectMatches(lineFactory, '   ', 20);
  assert.deepEqual(none.results, [], '空查词空结果');
  assert.equal(none.scanned, 0, '空查词不扫描');
  const miss = await collectMatches(lineFactory, '不存在的病名xyz', 20);
  assert.deepEqual(miss.results, [], '无命中空结果');
  assert.equal(miss.skipped, 1, '扫全文件仍计入坏行');
});

test('GEO⑥ collectMatches：凑满即停（第 1 遍命中即止，不读全文件）；中止信号生效', async () => {
  // 「长文」命中在第 6 行（共 7 行）：limit=1 时第 1 遍到第 6 行就停，第 7 行坏行不被读
  const out = await collectMatches(lineFactory, '长文', 1);
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE900006']);
  assert.equal(out.scanned, 6, '凑满即停：只扫到命中行，第 7 行不再读');
  assert.equal(out.skipped, 0, '未扫到的坏行不计');
  // 英文大小写不敏感走真实文件路径
  const en = await collectMatches(lineFactory, 'SARCOIDOSIS', 20);
  assert.deepEqual(en.results.map((r) => r.gse), ['GSE900005']);
  // 预先中止的信号 → 立即 GEO_TIMEOUT
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(
    () => collectMatches(lineFactory, '糖尿病', 20, { signal: ctrl.signal }),
    (e) => e.code === 'GEO_TIMEOUT'
  );
});

test('GEO⑦ searchGeoLibrary：真实文件命中、缺失文件明确报错、中止传播', async () => {
  const out = await searchGeoLibrary(FIXTURE, '糖尿病', 20);
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE900001', 'GSE900002', 'GSE900003']);
  assert.equal(out.skipped, 1);
  await assert.rejects(
    () => searchGeoLibrary('D:/ nowhere /no-such-index.jsonl', '糖尿病', 20),
    (e) => {
      assert.equal(e.code, 'GEO_MISSING', '缺失文件错误码');
      assert.ok(e.message.includes('不存在'), '错误信息明说「不存在」');
      return true;
    }
  );
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(
    () => searchGeoLibrary(FIXTURE, '糖尿病', 20, { signal: ctrl.signal }),
    (e) => e.code === 'GEO_TIMEOUT'
  );
});

test('GEO⑧ resolveGeoLibraryPath：环境变量优先、trim、缺省回落本地默认', () => {
  assert.equal(resolveGeoLibraryPath({ GEO_LIBRARY_PATH: '/data/geo.jsonl' }), '/data/geo.jsonl');
  assert.equal(resolveGeoLibraryPath({ GEO_LIBRARY_PATH: '  /data/geo.jsonl  ' }), '/data/geo.jsonl', '首尾空白剥掉');
  assert.equal(resolveGeoLibraryPath({ GEO_LIBRARY_PATH: '   ' }), GEO_LOCAL_DEFAULT_PATH, '空白视同未配置');
  assert.equal(resolveGeoLibraryPath({}), GEO_LOCAL_DEFAULT_PATH);
  assert.equal(typeof GEO_LOCAL_DEFAULT_PATH, 'string');
  assert.ok(GEO_LOCAL_DEFAULT_PATH.endsWith('geo-datasets.jsonl'));
  assert.equal(GEO_DEFAULT_LIMIT, 20);
  assert.equal(GEO_MAX_LIMIT, 50);
});

/* ---------- ② 接口冒烟（真实服务，fixtures 注入） ---------- */

let server;
let base;

before(async () => {
  const app = createApp({ geoLibraryPath: FIXTURE });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

const post = (body, raw) =>
  fetch(base + '/api/geo-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: raw !== undefined ? raw : JSON.stringify(body),
  });

test('GEO⑨ POST /api/geo-search：正常检索返回精简结果', async () => {
  const res = await post({ query: '糖尿病' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.query, '糖尿病');
  assert.equal(body.total, 3);
  assert.deepEqual(body.results.map((r) => r.gse), ['GSE900001', 'GSE900002', 'GSE900003']);
  const r = body.results[0];
  for (const k of ['gse', 'disease', 'seqType', 'seqTech', 'species', 'tissue', 'tumorType', 'hasClinical', 'hasPrognosis', 'groups', 'geoLink', 'geo2rLink', 'pubmedLink']) {
    assert.ok(k in r, `精简结果应含 ${k}`);
  }
  assert.ok(!('diseaseKeywords' in r) && !('terms' in r), '不回传全文长字段');
  assert.ok(typeof r.scanned === 'undefined' || typeof body.scanned === 'number', 'scanned 计数在顶层');
  assert.equal(typeof body.scanned, 'number');
});

test('GEO⑩ POST /api/geo-search：limit 默认/钳制与请求体非法 400', async () => {
  const limited = await post({ query: '糖尿病', limit: 2 });
  assert.equal((await limited.json()).results.length, 2, 'limit=2 生效');
  const def = await post({ query: '糖尿病' });
  assert.equal((await def.json()).results.length, 3, '缺省 limit 走默认（fixture 不足 20 条全返回）');
  for (const [label, raw] of [
    ['坏 JSON', '{not json'],
    ['JSON null', 'null'],
    ['JSON 数组', '[]'],
    ['query 缺失', '{}'],
    ['query 空串', JSON.stringify({ query: '   ' })],
    ['query 非字符串', JSON.stringify({ query: 123 })],
    ['limit 非数字', JSON.stringify({ query: '糖尿病', limit: 'x' })],
    ['limit 为 0', JSON.stringify({ query: '糖尿病', limit: 0 })],
    ['limit 负数', JSON.stringify({ query: '糖尿病', limit: -3 })],
  ]) {
    const res = await post(undefined, raw);
    assert.equal(res.status, 400, `${label} 应 400`);
    const b = await res.json();
    assert.equal(b.ok, false);
    assert.ok(b.error, `${label} 应带明确错误信息`);
  }
});

test('GEO⑪ POST /api/geo-search：截断投影与坏协议链接过滤走通全链路', async () => {
  const res = await post({ query: '长文' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.results.map((r) => r.gse), ['GSE900006']);
  const r = body.results[0];
  assert.equal(r.disease.length, 300, '服务端不截断：300 字 disease 原样返回（2026-11-25 裁定）');
  assert.ok(!r.disease.endsWith('…'), '接口正文无省略号');
  assert.equal(r.groups.length, 300, '服务端不截断：300 字 groups 原样返回（超旧上限 160）');
  assert.ok(!r.groups.endsWith('…'), '接口正文无省略号');
  assert.equal(r.geoLink, '', 'javascript: 链接不出接口');
  assert.equal(r.geo2rLink, '', 'ftp: 链接不出接口');
  assert.match(r.pubmedLink, /^HTTPS:\/\//, 'http(s) 大写协议原样放行');
});

test('GEO⑫ POST /api/geo-search：索引缺失/超时给明确错误不装死', async () => {
  const app2 = createApp({ geoLibraryPath: fileURLToPath(new URL('./fixtures/no-such-geo.jsonl', import.meta.url)) });
  await new Promise((resolve) => app2.listen(0, '127.0.0.1', resolve));
  try {
    const b2 = `http://127.0.0.1:${app2.address().port}`;
    const res = await fetch(b2 + '/api/geo-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '糖尿病' }),
    });
    assert.equal(res.status, 500, '索引缺失应 500（不是静默空结果）');
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.ok(body.error.includes('不存在'), `错误应明说索引不存在：${body.error}`);
    assert.equal(body.code, 'GEO_MISSING');
    // 非 POST 方法走 404 兜底
    const get = await fetch(base + '/api/geo-search');
    assert.equal(get.status, 404, 'GET 不在路由内 → 404');
  } finally {
    await new Promise((resolve) => app2.close(resolve));
  }
});

/* ---------- ③ 前端纯函数（弹窗块归并/预填/回填分配） ---------- */

test('GEO⑬ datasetSurveyBlock：成对字段/独块/双疾病归块，与 datasetCellGroup 同口径', () => {
  assert.deepEqual(datasetSurveyBlock('[数据集]'), { key: '[数据集]', kind: 'single', label: '数据集' });
  const pair = datasetSurveyBlock('[训练集 1个]');
  assert.equal(pair.key, '[训练集/验证集]');
  assert.equal(pair.kind, 'pair');
  assert.equal(datasetSurveyBlock('[验证集 3个]').key, '[训练集/验证集]', '任意数量词同归一对块');
  const d1 = datasetSurveyBlock('[疾病1训练集1]');
  assert.equal(d1.key, '[疾病1]');
  assert.equal(d1.kind, 'pair');
  assert.equal(d1.label, '疾病1 · 训练集/验证集');
  assert.equal(datasetSurveyBlock('[疾病2验证集3]').key, '[疾病2]', '双疾病按疾病号分块');
  assert.equal(datasetSurveyBlock('[英文名]'), null);
  assert.equal(datasetSurveyBlock('[1个]'), null);
  assert.equal(datasetSurveyBlock('疾病'), null);
  assert.equal(datasetSurveyBlock(''), null);
  assert.equal(datasetSurveyBlock(null), null);
});

test('GEO⑭ datasetSurveyBlock × datasetCellGroup：52 条真实清单逐格同口径互证', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
  );
  let groupCells = 0;
  for (const t of manifest) {
    const params = [
      ...(t.curlyVars || []),
      ...(t.userMarkers || []),
      ...(t.aiMarkers || []),
    ];
    for (const p of params) {
      const gk = datasetCellGroup(p);
      const block = datasetSurveyBlock(p);
      assert.ok(
        (gk != null) === (block != null),
        `组键与弹窗块必须同判：${t.id} → ${p}（gk=${gk} block=${block && block.key}）`
      );
      if (gk != null) groupCells += 1;
    }
  }
  assert.ok(groupCells > 0, '真实清单应含数据集类格子');
});

test('GEO⑮ fallbackQueryOf 降级取词：疾病→疾病1→疾病2 首个非空', () => {
  assert.equal(fallbackQueryOf({ 疾病: '痛风', 疾病1: '', 疾病2: 'NAFLD' }), '痛风');
  assert.equal(fallbackQueryOf({ 疾病: '  ', 疾病1: '脓毒症', 疾病2: 'TBI' }), '脓毒症', '疾病空则取疾病1');
  assert.equal(fallbackQueryOf({ 疾病2: '创伤性脑损伤' }), '创伤性脑损伤');
  assert.equal(fallbackQueryOf({ 表型: '免疫浸润' }), '', '无疾病字段值 → 空串（上层报 400 不装死）');
  assert.equal(fallbackQueryOf(null), '');
});

test('GEO⑯ planSurveyFill：pair 模式三分归组 + 已有值按编号去重；single 模式勾选即入选（拼装文本）', () => {
  const plan = planSurveyFill(
    [
      { gse: 'GSE1', pick: 'train', species: '人', tissue: 'T1', groups: 'G1', seqType: '转录组' },
      { gse: 'GSE2', pick: 'train' },
      { gse: 'GSE3', pick: 'val', species: '小鼠', tissue: 'T3', groups: 'G3', seqType: '单细胞转录组' },
      { gse: 'GSE4', pick: 'none' },
      { gse: 'GSE1', pick: 'val' },
    ],
    { groups: { train: '[训练集]', val: '[验证集]' }, existing: { '[训练集]': ['GSE1（人，T1，G1，转录组）'] } }
  );
  assert.deepEqual(plan['[训练集]'], ['GSE2'], 'train 按编号去重后只补 GSE2（拼装文本）');
  assert.deepEqual(
    plan['[验证集]'],
    ['GSE3（小鼠，T3，G3，单细胞转录组）', 'GSE1'],
    'val 全收且保序；无元数据的 picks 拼装=编号（不伪填）'
  );
  const single = planSurveyFill(
    [
      { gse: 'A', pick: 'in', species: '人', tissue: '全血', groups: '40 vs 40', seqType: '转录组' },
      { gse: 'B', pick: 'none' },
      { gse: 'A', pick: 'in' },
    ],
    { groups: { all: '[数据集]' }, existing: {} }
  );
  assert.deepEqual(single['[数据集]'], ['A（人，全血，40 vs 40，转录组）'], 'single：非 none 即入选，重复去重，四节拼装');
  const none = planSurveyFill([{ gse: 'X', pick: 'none' }], { groups: { all: '[数据集]' } });
  assert.deepEqual(none, {}, '全不用 → 无回填');
  const empty = planSurveyFill([], { groups: { train: '[训练集]', val: '[验证集]' } });
  assert.deepEqual(empty, {}, '空勾选 → 无回填');
  const partial = planSurveyFill(
    [{ gse: 'T', pick: 'train' }, { gse: 'V', pick: 'val' }],
    { groups: { train: '[疾病1训练集]' } }
  );
  assert.deepEqual(partial['[疾病1训练集]'], ['T'], '组键缺失的一侧静默不填（防御）');
});

/* ---------- 增补：AI 数据集调研（服务端 agentic RAG 循环，假 LLM 驱动） ---------- */

test('GEO⑰ parseSurveyStrategy：干净 JSON/围栏/散文包裹/字符串关键词/中文别名 全容错', () => {
  const clean = parseSurveyStrategy(
    '{"intent":"contrast","keywords":["糖尿病","diabetes mellitus"],"contrastTerms":["复发","未复发"],"reason":"需要对比队列"}'
  );
  assert.deepEqual(clean.intent, { key: 'contrast', label: '对比分组' });
  assert.deepEqual(clean.keywords, ['糖尿病', 'diabetes mellitus']);
  assert.deepEqual(clean.contrastTerms, ['复发', '未复发']);
  assert.equal(clean.reason, '需要对比队列');
  const messy = parseSurveyStrategy(
    '好的，以下是策略：\n```json\n{"intent":"disease_drug","keywords":"脓毒症, sepsis、退热药"}\n```\n以上。'
  );
  assert.deepEqual(messy.intent, { key: 'disease_drug', label: '疾病+用药' });
  assert.deepEqual(messy.keywords, ['脓毒症', 'sepsis', '退热药'], '字符串关键词按分隔符切且保住词内空格');
  assert.equal(
    parseSurveyStrategy('{"意图":"对比分组","keywords":["a"],"对比词":["复发","未复发"]}').intent.key,
    'contrast',
    '中文键别名（意图+对比词）'
  );
  assert.deepEqual(
    parseSurveyStrategy('{"意图":"对比分组","keywords":["a"],"对比词":["复发"]}').contrastTerms,
    ['复发']
  );
  assert.equal(parseSurveyStrategy('{"intent":"药物相关","keywords":["a"]}').intent.key, 'disease_drug');
  assert.equal(parseSurveyStrategy('{"keywords":["a"]}').intent.key, 'disease', '缺意图默认单纯疾病');
  const noCt = parseSurveyStrategy('{"intent":"contrast","keywords":["a"]}');
  assert.equal(noCt.intent.key, 'disease', '对比意图没给对比词 → 退回单纯疾病');
  assert.deepEqual(noCt.contrastTerms, []);
  assert.equal(parseSurveyStrategy('{"keywords":["1","2","3","4","5","6"]}').keywords.length, 4, '关键词上限 4');
  assert.equal(parseSurveyStrategy(' totally not json '), null);
  assert.equal(parseSurveyStrategy('{"reason":"没有关键词"}'), null);
  assert.equal(parseSurveyStrategy(''), null);
  assert.equal(parseSurveyStrategy(null), null);
  assert.equal(parseSurveyStrategy('["数组不是对象"]'), null);
});

test('GEO⑱ parseAgentDecision：search/stop 正常；任何漂移都安全停在 stop，绝不空转', () => {
  assert.deepEqual(parseAgentDecision('{"action":"search","terms":["肾病","kidney"],"reason":"补英文"}'), {
    action: 'search',
    terms: ['肾病', 'kidney'],
    reason: '补英文',
  });
  assert.deepEqual(parseAgentDecision('{"action":"stop","reason":"覆盖足够"}'), {
    action: 'stop',
    terms: [],
    reason: '覆盖足够',
  });
  assert.deepEqual(parseAgentDecision('```json\n{"action":"search","关键词":["a"]}\n```').terms, ['a'], '中文键名别名');
  assert.deepEqual(
    parseAgentDecision('{"action":"search","terms":[]}'),
    { action: 'stop', terms: [], reason: '决策未给有效新词，停止循环' },
    'search 无词 → 停'
  );
  assert.equal(parseAgentDecision('{"terms":["a"]}').action, 'stop', '缺 action → 停');
  assert.equal(parseAgentDecision('garbage').action, 'stop');
  assert.ok(parseAgentDecision(null).reason.includes('解析失败'));
  assert.equal(parseAgentDecision('{"action":"search","terms":["1","2","3","4","5"]}').terms.length, 4, '上限 4');
});

test('GEO⑲ mergeRoundResults：gse 去重合并 + hitBy 溯源累积 + 不改入参', () => {
  const r1 = [
    { gse: 'A', groups: 'g-A', hitBy: [{ round: 1, term: 'x' }] },
    { gse: 'B', groups: 'g-B' },
  ];
  const r2 = [
    { gse: 'A', groups: 'g-A' },
    { gse: 'C', groups: 'g-C' },
  ];
  const merged = mergeRoundResults(r1, r2, 2, 'y');
  assert.deepEqual(merged.map((r) => r.gse), ['A', 'B', 'C'], '按 gse 去重，首见顺序保留');
  assert.deepEqual(merged[0].hitBy, [{ round: 1, term: 'x' }, { round: 2, term: 'y' }], '溯源累积');
  assert.deepEqual(merged[1].hitBy, [], 'B 首轮带出（补空 hitBy）');
  assert.deepEqual(merged[2].hitBy, [{ round: 2, term: 'y' }]);
  assert.deepEqual(r1[0].hitBy, [{ round: 1, term: 'x' }], '入参不被改写');
});

test('GEO⑳ applyContrastRanking：groups 含对比词的排前且稳定；无对比词原样', () => {
  const rows = [
    { gse: 'A', groups: '分为复发组20例，未复发组18例' },
    { gse: 'B', groups: '30例患者，20例对照' },
    { gse: 'C', groups: '复发组10例，对照组10例' },
    { gse: 'D', groups: '疾病组与健康组' },
  ];
  assert.deepEqual(
    applyContrastRanking(rows, ['复发', '未复发']).map((r) => r.gse),
    ['A', 'C', 'B', 'D'],
    '含对比词的 A/C 排前，相对顺序不变'
  );
  assert.deepEqual(applyContrastRanking(rows, []), rows);
  assert.deepEqual(
    applyContrastRanking(rows, ['不存在的词']).map((r) => r.gse),
    ['A', 'B', 'C', 'D'],
    '无命中保持原序'
  );
  assert.deepEqual(applyContrastRanking(null, ['x']), []);
});

test('GEO㉑ 提示词构造：策略提示含表单需求（空字段剔除/长字段截断）；自评提示含轮次与样例', () => {
  const sp = buildStrategyPrompt({ 疾病: '脓毒症', 表型: '   ', 药物: '黄芪', 长字段: 'x'.repeat(300) });
  assert.ok(sp.includes('脓毒症') && sp.includes('黄芪'));
  assert.ok(!sp.includes('表型：'), '空字段不进提示词');
  assert.ok(!sp.includes('x'.repeat(201)), '超长字段值截断到 200 字内');
  assert.ok(sp.includes('disease_drug') && sp.includes('contrastTerms'));
  assert.ok(buildStrategyPrompt({}).includes('暂无已填需求'));
  const dp = buildDecisionPrompt({
    intentLabel: '对比分组',
    rounds: [{ round: 1, terms: ['糖尿病'], found: 3 }],
    total: 3,
    samples: ['GSE900001（2 型糖尿病：30例…）'],
  });
  assert.ok(dp.includes('对比分组'));
  assert.ok(dp.includes('第1轮 关键词[糖尿病] 命中 3 条'));
  assert.ok(dp.includes('GSE900001'));
  assert.ok(dp.includes('stop') && dp.includes('terms'), '给出两种决策的 JSON 形态');
});

/* 假 LLM：脚本化回复序列驱动循环，不打真模型（真实 LLM 交互留管家终验）。 */
function fakeLlm(responses) {
  const calls = [];
  const factory = () => ({
    chat: async (messages) => {
      calls.push(String((messages[1] && messages[1].content) || ''));
      const next = responses[calls.length - 1];
      if (next instanceof Error) throw next;
      if (typeof next === 'function') return next();
      return next;
    },
  });
  return { factory, calls };
}

const STRATEGY_DIABETES = '{"intent":"disease","diseaseTerms":["糖尿病"],"keywords":["糖尿病"],"reason":"单疾病调研"}';

test('GEO㉒ runGeoSurvey：两轮循环（查→读→自评→补词），去重溯源+对比倾向生效', async () => {
  const llm = fakeLlm([
    '{"intent":"contrast","keywords":["糖尿病"],"contrastTerms":["复发"],"reason":"需要复发对比队列"}',
    '{"action":"search","terms":["复发"],"reason":"补对比分组"}',
    '{"action":"stop","reason":"覆盖足够"}',
  ]);
  const out = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    geoPath: FIXTURE,
    llmFactory: llm.factory,
  });
  assert.equal(out.mode, 'ai');
  assert.equal(out.intent.key, 'contrast');
  assert.deepEqual(out.keywords, ['糖尿病', '复发']);
  assert.equal(out.rounds.length, 2);
  assert.equal(out.rounds[0].found, 3, '第1轮「糖尿病」命中 fixture 3 条');
  assert.equal(out.rounds[0].decision, 'search', '第1轮自评：补词继续');
  assert.equal(out.rounds[0].reason, '补对比分组');
  assert.equal(out.rounds[1].decision, 'stop', '第2轮自评：覆盖足够停住');
  assert.equal(out.rounds[1].reason, '覆盖足够');
  const byGse = new Map(out.results.map((r) => [r.gse, r]));
  assert.ok(!byGse.has('GSE900007'), '补词不得引入不含疾病的无关队列');
  assert.ok(byGse.has('GSE900001'));
  assert.deepEqual(byGse.get('GSE900001').hitBy, [{ round: 1, term: '糖尿病' }], '溯源：第1轮命中');
  assert.equal(llm.calls.length, 3, '策略 1 次 + 自评 2 次');
  assert.ok(llm.calls[1].includes('命中 3 条'), 'agent 自评读得到上一轮命中数');
});

test('GEO㉓ runGeoSurvey：轮次上限 3 轮强制停（防烧钱），不再多打 LLM', async () => {
  const llm = fakeLlm([
    STRATEGY_DIABETES,
    '{"action":"search","terms":["肾病"],"reason":"补并发症"}',
    '{"action":"search","terms":["长文"],"reason":"补边界样例"}',
  ]);
  const out = await runGeoSurvey({ values: { 疾病: '糖尿病' }, geoPath: FIXTURE, llmFactory: llm.factory });
  assert.equal(out.rounds.length, SURVEY_MAX_ROUNDS, '恰好 3 轮');
  assert.deepEqual(out.rounds[2].terms, ['长文']);
  assert.ok(String(out.rounds[2].reason).includes('轮次上限'));
  assert.equal(llm.calls.length, 3, '策略 1 + 自评 2（第 3 轮触顶不再自评）');
  assert.ok(out.results.length > 0);
});

test('GEO㉔ runGeoSurvey：决策漂移（重复已查词/坏 JSON/调用失败）安全停，不空转不降级', async () => {
  const llm1 = fakeLlm([STRATEGY_DIABETES, '{"action":"search","terms":["糖尿病"]}']);
  const out1 = await runGeoSurvey({ values: { 疾病: 'x' }, geoPath: FIXTURE, llmFactory: llm1.factory });
  assert.equal(out1.rounds.length, 1, '决策只给已查过的词 → 无新词不再扫描');
  assert.equal(llm1.calls.length, 2, '策略 + 1 次自评，无空转');
  const llm2 = fakeLlm([STRATEGY_DIABETES, '完全不是 JSON 的回复']);
  const out2 = await runGeoSurvey({ values: { 疾病: 'x' }, geoPath: FIXTURE, llmFactory: llm2.factory });
  assert.equal(out2.mode, 'ai', '自评解析失败不降级，保留 AI 结果');
  assert.equal(out2.rounds[0].decision, 'stop');
  assert.ok(out2.rounds[0].reason.includes('解析失败'));
  const llm3 = fakeLlm([STRATEGY_DIABETES, new Error('网络断了')]);
  const out3 = await runGeoSurvey({ values: { 疾病: 'x' }, geoPath: FIXTURE, llmFactory: llm3.factory });
  assert.equal(out3.rounds[0].decision, 'stop');
  assert.ok(out3.rounds[0].reason.includes('自评调用失败'), '自评挂了保留现有结果停住');
});

test('GEO㉕ 降级路径：LLM 抛错/策略坏输出 → 单轮普通检索并注明；无疾病值明确报错', async () => {
  const boom = fakeLlm([new Error('密钥未配置')]);
  const out1 = await runGeoSurvey({
    values: { 疾病: '糖尿病', 表型: '免疫浸润' },
    geoPath: FIXTURE,
    llmFactory: boom.factory,
  });
  assert.equal(out1.mode, 'fallback');
  assert.ok(out1.fallbackReason.includes('AI 识别失败'));
  assert.ok(out1.fallbackReason.includes('密钥未配置'));
  assert.deepEqual(out1.keywords, ['糖尿病'], '降级用疾病字段值检索');
  assert.equal(out1.results.length, 3);
  assert.equal(out1.rounds.length, 1, '降级单轮');
  assert.deepEqual(out1.intent, null);
  const garbage = fakeLlm(['我理解您的需求是……（通篇没有 JSON）']);
  const out2 = await runGeoSurvey({ values: { 疾病: '糖尿病' }, geoPath: FIXTURE, llmFactory: garbage.factory });
  assert.equal(out2.mode, 'fallback');
  assert.ok(out2.fallbackReason.includes('策略解析失败'));
  await assert.rejects(
    () => runGeoSurvey({ values: { 表型: '免疫浸润' }, geoPath: FIXTURE, llmFactory: boom.factory }),
    (e) => e.code === 'SURVEY_NO_QUERY',
    '有真实需求但无疾病值 + LLM 坏 → 降级无词可用明确报错（路由层转 400）'
  );
  await assert.rejects(
    () => runGeoSurvey({ values: {}, geoPath: FIXTURE, llmFactory: boom.factory }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT',
    '空需求在入口即打回（终验修复：零 LLM 零检索）'
  );
});

test('GEO㉖ runGeoSurvey：LLM 挂起被总预算掐断（GEO_TIMEOUT，不拖入降级死等）', async () => {
  const hangFactory = () => ({ chat: () => new Promise(() => {}) });
  await assert.rejects(
    () => runGeoSurvey({ values: { 疾病: 'x' }, geoPath: FIXTURE, llmFactory: hangFactory, timeoutMs: 60 }),
    (e) => e.code === 'GEO_TIMEOUT'
  );
});

test('GEO㉗ runGeoSurvey：自评阶段卡死 → 预算内止损，保留 AI 结果', { timeout: 5000 }, async () => {
  const halfHang = fakeLlm([STRATEGY_DIABETES, () => new Promise(() => {})]);
  const out = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    geoPath: FIXTURE,
    llmFactory: halfHang.factory,
    timeoutMs: 400,
  });
  assert.equal(out.mode, 'ai', '策略成功即 AI 模式');
  assert.equal(out.rounds.length, 1);
  assert.equal(out.rounds[0].decision, 'stop');
  assert.ok(out.rounds[0].reason.includes('自评调用失败'));
});

test('GEO㉘ POST /api/geo-survey：ai 端到端（假 LLM）+ 降级注明 + 非法请求 400', async () => {
  // 密闭性：显式指无精选库——默认路径的真实精选库交付后（3250 条），
  // 不指明会用真库且精选够配额早停，fixture 结果不再入榜（单测不得依赖盘上真文件）
  const noCurated = fileURLToPath(new URL('./fixtures/no-such-curated.jsonl', import.meta.url));
  const good = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const appA = createApp({ geoLibraryPath: FIXTURE, curatedLibraryPath: noCurated, llmFactory: good.factory });
  await new Promise((resolve) => appA.listen(0, '127.0.0.1', resolve));
  const post = (app, body) =>
    fetch(`http://127.0.0.1:${app.address().port}/api/geo-survey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  try {
    // 浏览器端 app.js import './geo-needs.mjs'——静态路由必须可取，否则前端全功能瘫
    const needsJs = await fetch(`http://127.0.0.1:${appA.address().port}/geo-needs.mjs`);
    assert.equal(needsJs.status, 200, '/geo-needs.mjs 应可静态获取');
    assert.match(await needsJs.text(), /realNeedsOf/, '内容应为需求过滤模块');
    const res = await post(appA, { values: { 疾病: '糖尿病', 表型: '免疫浸润' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.mode, 'ai');
    assert.equal(body.intent.label, '单纯疾病');
    assert.ok(body.results.some((r) => r.gse === 'GSE900001'));
    assert.ok(Array.isArray(body.rounds), '轮次轨迹随响应返回（前端不展示，备查）');
  } finally {
    await new Promise((resolve) => appA.close(resolve));
  }
  const boom = () => {
    throw new Error('密钥未配置');
  };
  const appB = createApp({ geoLibraryPath: FIXTURE, curatedLibraryPath: noCurated, llmFactory: boom });
  await new Promise((resolve) => appB.listen(0, '127.0.0.1', resolve));
  try {
    const fb = await post(appB, { values: { 疾病: '糖尿病' } });
    assert.equal(fb.status, 200);
    const fbBody = await fb.json();
    assert.equal(fbBody.mode, 'fallback', 'LLM 工厂抛错 → 降级单轮');
    assert.ok(fbBody.fallbackReason.includes('AI 识别失败'));
    const bad = await post(appB, { values: 'abc' });
    assert.equal(bad.status, 400, 'values 非对象 → 400');
    const noQuery = await post(appB, { values: {} });
    assert.equal(noQuery.status, 400, '空需求 → 400 打回');
    assert.equal((await noQuery.json()).code, 'SURVEY_NO_REQUIREMENT', '终验修复：入口打回 code');
    const noDisease = await post(appB, { values: { 表型: '免疫浸润' } });
    assert.equal((await noDisease.json()).code, 'SURVEY_NO_QUERY', '有需求但无疾病值 → 降级无词报错');
    const badLimit = await post(appB, { values: { 疾病: 'x' }, limit: 'y' });
    assert.equal(badLimit.status, 400, 'limit 非数字 → 400');
  } finally {
    await new Promise((resolve) => appB.close(resolve));
  }
});

/* ---------- 终验打回修复：占位泄露 + 识别不出立刻打回 ---------- */

test('GEO㉙ geo-needs：占位词识别与需求收集过滤（占位值不进需求）', () => {
  for (const t of ['疾病名称', '疾病名', '待补充', 'Disease Name', '疾病', '表型', '', '   ', '这是占位描述', '请输入疾病']) {
    assert.equal(isPlaceholderTerm(t), true, `应判占位：${t}`);
  }
  for (const t of ['脓毒症', '2 型糖尿病', 'diabetes mellitus', '复发', '结直肠癌', 'Sarcoidosis']) {
    assert.equal(isPlaceholderTerm(t), false, `不应误判真实病名：${t}`);
  }
  assert.deepEqual(
    realNeedsOf({ 疾病: '   ', 表型: '待补充', 药物: '疾病名称', 疾病2: '疾病', 肿瘤: '肺腺癌', 备注: '' }),
    { 肿瘤: '肺腺癌' },
    '空串/占位文案/值=字段名 一律不进需求收集'
  );
  assert.deepEqual(realNeedsOf({ 疾病: '脓毒症' }), { 疾病: '脓毒症' });
  assert.deepEqual(realNeedsOf(null), {});
  assert.equal(hasRealNeed({ 疾病: '', 表型: '待补充' }), false, '纯占位 = 无需求');
  assert.equal(hasRealNeed({ 表型: '免疫浸润' }), true);
  assert.equal(hasRealNeed(null), false);
  assert.deepEqual(placeholderTermsOf(['糖尿病', '疾病名称', 'disease name']), ['疾病名称', 'disease name']);
  assert.deepEqual(placeholderTermsOf(['脓毒症']), []);
});

test('GEO㉚ 空需求 → 入口立刻打回（SURVEY_NO_REQUIREMENT），零 LLM 零检索', async () => {
  const llm = fakeLlm(['{"intent":"disease","keywords":["疾病名称"],"reason":"表单为空"}']);
  const missingPath = fileURLToPath(new URL('./fixtures/no-such-geo.jsonl', import.meta.url)); // 若误发检索会 GEO_MISSING
  await assert.rejects(
    () =>
      runGeoSurvey({
        values: { 疾病: '', 表型: '待补充', 药物: '疾病名称' },
        geoPath: missingPath,
        llmFactory: llm.factory,
      }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT' && e.message.includes('请先填写疾病或研究需求')
  );
  assert.equal(llm.calls.length, 0, 'LLM 一次都不许调');
});

test('GEO㉛ 哨兵一：策略关键词是占位词 → 立即终止打回，严禁降级泛词续搜（零检索）', async () => {
  const llm = fakeLlm([
    '{"intent":"disease","keywords":["疾病名称","disease name"],"reason":"表单为空"}',
    '{"action":"search","terms":["patient","clinical"],"reason":"换泛词续搜"}', // 若误入续搜/降级会走到这
  ]);
  const missingPath = fileURLToPath(new URL('./fixtures/no-such-geo.jsonl', import.meta.url)); // 若误发检索会 GEO_MISSING
  await assert.rejects(
    () => runGeoSurvey({ values: { 疾病: '脓毒症' }, geoPath: missingPath, llmFactory: llm.factory }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT' && e.message.includes('占位词'),
    '打回且错误信息点明占位词'
  );
  assert.equal(llm.calls.length, 1, '只打了策略调用：无自评、无续搜、无降级');
});

test('GEO㉜ 哨兵二：自评补词是占位词 → 第 2 轮扫描前立即打回（第 1 轮真实词照常）', async () => {
  const llm = fakeLlm([
    STRATEGY_DIABETES,
    '{"action":"search","terms":["待补充"],"reason":"补词"}',
  ]);
  await assert.rejects(
    () => runGeoSurvey({ values: { 疾病: '糖尿病' }, geoPath: FIXTURE, llmFactory: llm.factory }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT' && e.message.includes('待补充')
  );
  assert.equal(llm.calls.length, 2, '策略 + 1 次自评；占位补词不发扫描');
});

test('GEO㉝ 真实需求 → 循环不受哨兵误伤（回归）', async () => {
  const llm = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const out = await runGeoSurvey({
    values: { 疾病: '2 型糖尿病', 表型: '免疫浸润' },
    geoPath: FIXTURE,
    llmFactory: llm.factory,
  });
  assert.equal(out.mode, 'ai');
  assert.deepEqual(out.keywords, ['糖尿病']);
  assert.equal(out.results.length, 3);
  assert.ok(out.results.every((r) => !placeholderTermsOf([r.gse]).length));
});

/* ---------- 增补（终验后 UI 改版）：结果区表格化 ---------- */

test('GEO㉞ 结果表投影：字段→列（长文本全文不再截断、seqTech 并入提示、徽章、链接白名单）', () => {
  assert.deepEqual(
    GEO_SURVEY_COLUMNS.map((c) => c.label),
    ['编号', '疾病', '物种', '组织', '测序类型', '分组描述', '标记', '外链'],
    '列顺序与用户增补口径一致'
  );
  const c = surveyRowCells({
    gse: 'GSE1',
    disease: '甲'.repeat(100),
    species: '人',
    tissue: '全血',
    seqType: '转录组',
    seqTech: '芯片',
    groups: '乙'.repeat(120),
    hasClinical: true,
    hasPrognosis: false,
    geoLink: 'https://a.example/',
    geo2rLink: 'javascript:bad',
    pubmedLink: 'https://b.example/',
  });
  assert.equal(c.gse, 'GSE1');
  assert.equal(c.disease.text.length, 100, '疾病列展示全文（2026-11-25 裁定不再截断）');
  assert.ok(!c.disease.text.endsWith('…'), '正文无省略号');
  assert.equal(c.disease.full.length, 100, '悬停全文与正文一致');
  assert.equal(c.species, '人');
  assert.equal(c.tissue, '全血');
  assert.equal(c.seqType.text, '转录组');
  assert.equal(c.seqType.full, '转录组 / 芯片', 'seqTech 并入悬停提示');
  assert.equal(c.groups.text.length, 120, '分组列展示全文（2026-11-25 裁定不再截断，超旧上限 100）');
  assert.ok(!c.groups.text.endsWith('…'), '分组正文无省略号');
  assert.equal(c.groups.full.length, 120, '悬停全文与正文一致');
  assert.deepEqual(c.flags, [{ label: '临床', on: true }, { label: '预后', on: false }]);
  assert.deepEqual(
    c.links,
    [
      { href: 'https://a.example/', label: 'GEO' },
      { href: 'https://b.example/', label: 'PubMed' },
    ],
    '坏协议链接不出列'
  );
  const empty = surveyRowCells({});
  assert.equal(empty.gse, '');
  assert.equal(empty.disease.text, '');
  assert.deepEqual(empty.flags, [{ label: '临床', on: false }, { label: '预后', on: false }]);
  assert.deepEqual(empty.links, []);
  const short = surveyRowCells({ gse: 'GSE2', disease: '短病名', groups: '5例试验', seqType: '单细胞' });
  assert.equal(short.disease.text, '短病名', '短字段不截断');
  assert.equal(short.groups.text, '5例试验');
});

test('GEO㉟ 三态默认一律未选 + 确认严格按用户点选计数回填（拼装文本）', () => {
  assert.equal(DEFAULT_SURVEY_PICK, 'none', '默认值契约：任何自动代选/预选都不允许');
  const picks = [
    { gse: 'A', pick: 'train', species: '人' },
    { gse: 'B', pick: 'train' },
    { gse: 'C', pick: 'val' },
    { gse: 'D', pick: 'none' },
    { gse: 'E', pick: 'none' },
  ];
  const plan = planSurveyFill(picks, { groups: { train: '[训练集]', val: '[验证集]' } });
  assert.deepEqual(
    plan,
    { '[训练集]': ['A（人）', 'B'], '[验证集]': ['C'] },
    '选两条训练集就回填两条、验证集同理，未选行零回填（无元数据 → 拼装=编号）'
  );
  assert.deepEqual(
    planSurveyFill(
      picks.map((p) => ({ ...p, pick: 'none' })),
      { groups: { train: '[训练集]', val: '[验证集]' } }
    ),
    {},
    '全不选 → 零回填'
  );
  const single = planSurveyFill(
    [
      { gse: 'X', pick: 'in' },
      { gse: 'Y', pick: 'none' },
    ],
    { groups: { all: '[数据集]' } }
  );
  assert.deepEqual(single['[数据集]'], ['X'], '[数据集] 独块入选同理严格按点选计');
});

/* ---------- 布局定稿：唯一入口区块（需求框主需求源 + 回填目标路由） ---------- */

test('GEO㊱ isPlaceholderText：需求框长句放行、短占位文案判占位', () => {
  assert.equal(isPlaceholderText(''), true);
  assert.equal(isPlaceholderText('   '), true);
  assert.equal(isPlaceholderText('待补充'), true, '短占位文案判占位');
  assert.equal(isPlaceholderText('疾病名称'), true);
  assert.equal(
    isPlaceholderText('脓毒症，要复发 vs 未复发的对比分组，最好有临床信息和预后随访'),
    false,
    '长句含占位短语子串也不误伤'
  );
  assert.equal(isPlaceholderText('研究结直肠癌复发队列'), false);
});

test('GEO㊲ buildStrategyPrompt：需求框文字为主需求源（最高优先），表单值作补充上下文', () => {
  const p1 = buildStrategyPrompt(
    { 疾病: '脓毒症', 表型: '免疫浸润' },
    '脓毒症，要复发 vs 未复发的对比分组，最好有临床信息和预后随访'
  );
  assert.ok(p1.includes('调研需求（用户原文，最高优先）：脓毒症，要复发 vs 未复发的对比分组'), '需求原文置顶');
  assert.ok(p1.includes('表单已填字段（补充上下文）'), '表单值降级为补充');
  assert.ok(p1.includes('- 疾病：脓毒症') && p1.includes('- 表型：免疫浸润'));
  // 无需求文字 → 保持表单值形态；两者皆空 → 暂无
  const p2 = buildStrategyPrompt({ 疾病: '痛风' }, '   ');
  assert.ok(!p2.includes('调研需求（用户原文'), '空白需求文字不进提示词');
  assert.ok(p2.includes('- 疾病：痛风'));
  assert.ok(buildStrategyPrompt({}, '').includes('（暂无已填需求）'));
  // 占位表单值不进提示词
  const p3 = buildStrategyPrompt({ 疾病: '待补充', 药物: '疾病名称' }, '研究结直肠癌复发');
  assert.ok(!p3.includes('待补充') && !p3.includes('疾病名称'), '占位/字段名回显过滤');
  assert.ok(p3.includes('研究结直肠癌复发'));
  // 长需求截断 500
  assert.ok(!buildStrategyPrompt({}, '长'.repeat(600)).includes('长'.repeat(501)));
});

test('GEO㊳ surveyDefaultTarget：回填目标默认取第一块（双疾病即疾病 1 侧，下拉已取消）', () => {
  const dual = [
    { key: '[疾病1]', kind: 'pair', label: '疾病1 · 训练集/验证集' },
    { key: '[疾病2]', kind: 'pair', label: '疾病2 · 训练集/验证集' },
  ];
  assert.equal(surveyDefaultTarget(dual), dual[0], '多块模板默认第一块（manifest 参数顺序=疾病 1 侧）');
  const single = [{ key: '[训练集/验证集]', label: '训练集 / 验证集' }];
  assert.equal(surveyDefaultTarget(single), single[0], '单块模板直填本块');
  assert.equal(surveyDefaultTarget([]), null, '无块 → null（区块本就不会渲染）');
  assert.equal(surveyDefaultTarget(null), null);
});

test('GEO㊴ 需求框文字驱动循环 + 全空/纯占位打回 + 短需求降级兜底', async () => {
  // 需求框文字为主需求源（表单全空也能走通），LLM 收到的提示词含原文
  const llm1 = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const out1 = await runGeoSurvey({
    values: {},
    needText: '研究 2 型糖尿病的免疫浸润，要人源转录组数据集',
    geoPath: FIXTURE,
    llmFactory: llm1.factory,
  });
  assert.equal(out1.mode, 'ai', '需求框文字是有效需求源');
  assert.deepEqual(out1.results.map(row => row.gse), ['GSE900001', 'GSE900002'], '普通转录组排除单细胞');
  assert.ok(llm1.calls[0].includes('研究 2 型糖尿病的免疫浸润'), '需求原文进策略提示词');
  // 需求框与表单值全空 → 入口打回
  await assert.rejects(
    () => runGeoSurvey({ values: {}, needText: '   ', geoPath: FIXTURE, llmFactory: llm1.factory }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT'
  );
  // 需求框只填了占位文案（表单也空）→ 同样打回
  await assert.rejects(
    () => runGeoSurvey({ values: {}, needText: '待补充', geoPath: FIXTURE, llmFactory: llm1.factory }),
    (e) => e.code === 'SURVEY_NO_REQUIREMENT'
  );
  // LLM 坏 + 无疾病字段值但有短需求框文字（≤20 字像病名词）→ 降级用需求原文检索
  const boom = fakeLlm([new Error('密钥未配置')]);
  const out2 = await runGeoSurvey({
    values: {},
    needText: '糖尿病',
    geoPath: FIXTURE,
    llmFactory: boom.factory,
  });
  assert.equal(out2.mode, 'fallback');
  assert.deepEqual(out2.keywords, ['糖尿病'], '降级兜底：短需求原文作检索词');
  assert.equal(out2.results.length, 3);
  // LLM 坏 + 长句需求（不像病名词）+ 无疾病字段值 → 明确报错不硬扫
  await assert.rejects(
    () =>
      runGeoSurvey({
        values: {},
        needText: '研究脓毒症的免疫浸润机制并要对比分组队列',
        geoPath: FIXTURE,
        llmFactory: boom.factory,
      }),
    (e) => e.code === 'SURVEY_NO_QUERY'
  );
});

/* ---------- 工单 DS-GEO-CURATED-001：精选库优先 + 调研结果缓存 ---------- */

test('CUR① 精选库路径解析：CURATED_LIBRARY_PATH 优先、trim、缺省回落默认', () => {
  assert.equal(resolveCuratedLibraryPath({ CURATED_LIBRARY_PATH: '/data/c.jsonl' }), '/data/c.jsonl');
  assert.equal(resolveCuratedLibraryPath({ CURATED_LIBRARY_PATH: '  /data/c.jsonl  ' }), '/data/c.jsonl', '首尾空白剥掉');
  assert.equal(resolveCuratedLibraryPath({ CURATED_LIBRARY_PATH: '   ' }), CURATED_LOCAL_DEFAULT_PATH, '空白视同未配置');
  assert.equal(resolveCuratedLibraryPath({}), CURATED_LOCAL_DEFAULT_PATH);
  assert.ok(CURATED_LOCAL_DEFAULT_PATH.endsWith('curated-library.jsonl'), '默认即正库契约路径');
});

test('CUR② 入库行门禁：verified 严格 true + gse + 非空疾病数组；其余字段容错规整', () => {
  assert.equal(normalizeCuratedRecord(null), null);
  assert.equal(normalizeCuratedRecord('str'), null);
  assert.equal(normalizeCuratedRecord([]), null);
  assert.equal(normalizeCuratedRecord({ gse: 'G', diseases: ['x'], verified: 'true' }), null, '字符串 true 不算');
  assert.equal(normalizeCuratedRecord({ gse: 'G', diseases: ['x'] }), null, '缺 verified 不算');
  assert.equal(normalizeCuratedRecord({ diseases: ['x'], verified: true }), null, '缺 gse 不算');
  assert.equal(normalizeCuratedRecord({ gse: '  ', diseases: ['x'], verified: true }), null, '空白 gse 不算');
  assert.equal(normalizeCuratedRecord({ gse: 'G', verified: true }), null, '缺 diseases 不算');
  assert.equal(normalizeCuratedRecord({ gse: 'G', diseases: [], verified: true }), null, '空疾病数组不算');
  assert.equal(normalizeCuratedRecord({ gse: 'G', diseases: ['  ', ''], verified: true }), null, '纯空白疾病不算');
  const ok = normalizeCuratedRecord({
    gse: 'GSE1',
    diseases: [' 糖尿病 ', ''],
    species: ['人', '小鼠'],
    tissue: ' 全血 ',
    groups: '30例',
    seqType: ['转录组'],
    seqTech: '芯片',
    links: { geo: 'https://a/', geo2r: 'x', pubmed: '' },
    curated: true,
    verified: true,
    fieldSource: ' index ',
    warnings: ['w'],
  });
  assert.deepEqual(
    ok,
    {
      gse: 'GSE1',
      diseases: ['糖尿病'],
      species: '人、小鼠',
      tissue: '全血',
      groups: '30例',
      seqType: '转录组',
      seqTech: '芯片',
      links: { geo: 'https://a/', geo2r: 'x', pubmed: '' },
      fieldSource: 'index',
      warnings: ['w'],
    },
    '数组拼接、trim、缺字段容错（五件套待补行不误杀）'
  );
});

test('CUR③ loadCuratedLibrary：逐行校验（坏行跳过计数）、缺文件降级不崩', () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  assert.equal(lib.exists, true);
  assert.deepEqual(
    lib.entries.map((e) => e.gse),
    ['GSE100001', 'GSE100002', 'GSE100003', 'GSE100004', 'GSE100005'],
    '5 条有效按文件序'
  );
  assert.equal(lib.skipped, 3, 'verified:false + 缺 gse + 坏 JSON 三行跳过并计数');
  const missing = loadCuratedLibrary(fileURLToPath(new URL('./fixtures/no-such-curated.jsonl', import.meta.url)));
  assert.equal(missing.exists, false, '缺文件如实标注（降级无精选模式）');
  assert.deepEqual(missing.entries, []);
  assert.equal(missing.skipped, 0);
  assert.equal(loadCuratedLibrary('').exists, false, '空路径不炸');
});

test('CUR④ 精选匹配：关键词对 diseases[] 大小写不敏感包含；完全相等（更相关）排前；非疾病字段不参与', () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  assert.deepEqual(
    matchCuratedEntries(lib.entries, '糖尿病').map((e) => e.gse),
    ['GSE100001', 'GSE100005'],
    '包含命中按库内原序'
  );
  assert.deepEqual(matchCuratedEntries(lib.entries, 'breast cancer').map((e) => e.gse), ['GSE100004'], '大小写不敏感');
  assert.deepEqual(matchCuratedEntries(lib.entries, 'BREAST CANCER').map((e) => e.gse), ['GSE100004']);
  assert.deepEqual(
    matchCuratedEntries(lib.entries, '脓毒症').map((e) => e.gse),
    ['GSE100002', 'GSE100003'],
    '完全相等（相关度 2）排前于包含（相关度 1）'
  );
  assert.deepEqual(matchCuratedEntries(lib.entries, '人'), [], '物种等非疾病字段不参与匹配');
  assert.deepEqual(matchCuratedEntries(lib.entries, ''), [], '空词不匹配');
  assert.deepEqual(matchCuratedEntries(null, 'x'), []);
  assert.deepEqual(matchCuratedEntries(lib.entries, '糖尿病', 1).map((e) => e.gse), ['GSE100001'], 'limit 生效');
});

test('CUR⑤ 精选投影：与全量结果同构 + curated:true；疾病数组合并展示；链接过白名单', () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  const p = projectCuratedRecord(lib.entries.find((e) => e.gse === 'GSE100001'));
  for (const k of ['gse', 'disease', 'seqType', 'seqTech', 'species', 'tissue', 'tumorType', 'hasClinical', 'hasPrognosis', 'groups', 'geoLink', 'geo2rLink', 'pubmedLink']) {
    assert.ok(k in p, `与 searchGeoLibrary 结果同构应含 ${k}`);
  }
  assert.equal(p.curated, true, '精选标记随条目出接口');
  assert.equal(p.disease, '2型糖尿病、T2DM', '疾病数组合并展示');
  assert.equal(p.geoLink, 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE100001');
  assert.equal(p.pubmedLink, '', '空链接置空');
  const bad = projectCuratedRecord(lib.entries.find((e) => e.gse === 'GSE100003'));
  assert.equal(bad.pubmedLink, '', 'javascript: 协议不出接口');
  assert.equal(bad.fieldSource, undefined, '内部溯源字段不外泄');
  assert.equal(projectCuratedRecord(null).curated, true, '空记录也按精选投影（防御）');
});

test('CUR⑥ 合并去重：精选在前优先保留，全量同 gse 不重复，limit 钳制', () => {
  const curated = [{ gse: 'A', curated: true }, { gse: 'B', curated: true }];
  const full = [{ gse: 'B' }, { gse: 'C' }, { gse: 'D' }];
  assert.deepEqual(
    mergeCuratedAndFull(curated, full, 20).map((r) => r.gse),
    ['A', 'B', 'C', 'D'],
    '同 gse 保留精选版本（B 不被全量覆盖）'
  );
  assert.deepEqual(mergeCuratedAndFull(curated, full, 3).map((r) => r.gse), ['A', 'B', 'C'], 'limit 生效');
  assert.deepEqual(mergeCuratedAndFull(null, full, 20).map((r) => r.gse), ['B', 'C', 'D']);
  assert.deepEqual(mergeCuratedAndFull(curated, null, 20).map((r) => r.gse), ['A', 'B']);
  assert.deepEqual(mergeCuratedAndFull(null, null, 20), []);
});

test('CUR⑦ 服务端终排序：精选稳定排前（对比倾向排序之后），无精选条目原样', () => {
  const rows = [{ gse: 'A' }, { gse: 'B', curated: true }, { gse: 'C' }];
  assert.deepEqual(applyCuratedFirst(rows).map((r) => r.gse), ['B', 'A', 'C']);
  assert.deepEqual(applyCuratedFirst([{ gse: 'A' }]).map((r) => r.gse), ['A']);
  assert.deepEqual(applyCuratedFirst(null), []);
});

test('CUR⑧ 调研循环接精选：精选条目排前带 curated:true，全量补齐且去重', async () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  const llm = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const out = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    geoPath: FIXTURE,
    curatedEntries: lib.entries,
    llmFactory: llm.factory,
  });
  assert.equal(out.mode, 'ai');
  assert.deepEqual(
    out.results.map((r) => r.gse),
    ['GSE100001', 'GSE100005', 'GSE900001', 'GSE900002', 'GSE900003'],
    '精选在前，全量命中随后'
  );
  assert.equal(out.results[0].curated, true);
  assert.equal(out.results[1].curated, true);
  assert.equal(out.results[2].curated, undefined, '全量条目不带精选标记');
});

test('CUR⑨ 精选够配额 → 秒回不扫全量（喂缺失索引路径不报错即为证）', async () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  const llm = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const missing = fileURLToPath(new URL('./fixtures/no-such-geo.jsonl', import.meta.url));
  const out = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    geoPath: missing,
    curatedEntries: lib.entries,
    perTermLimit: 2,
    llmFactory: llm.factory,
  });
  assert.equal(out.mode, 'ai');
  assert.deepEqual(out.results.map((r) => r.gse), ['GSE100001', 'GSE100005'], '配额 2 全由精选满足');
  assert.ok(out.results.every((r) => r.curated === true));
});

test('CUR⑩ 降级路径也接精选：完全相等排前，全量补扫无命中则仅精选', async () => {
  const lib = loadCuratedLibrary(CURATED_FIXTURE);
  const boom = fakeLlm([new Error('密钥未配置')]);
  const out = await runGeoSurvey({
    values: { 疾病: '脓毒症' },
    geoPath: FIXTURE,
    curatedEntries: lib.entries,
    llmFactory: boom.factory,
  });
  assert.equal(out.mode, 'fallback');
  assert.deepEqual(
    out.results.map((r) => r.gse),
    ['GSE100002', 'GSE100003'],
    '完全相等（脓毒症）排前于包含（脓毒症休克）'
  );
  assert.equal(out.results[0].curated, true);
});

test('CUR⑪ POST /api/geo-survey 接精选：精选排前带徽章标记；缺精选库文件降级不崩', async () => {
  const good = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const appA = createApp({ geoLibraryPath: FIXTURE, curatedLibraryPath: CURATED_FIXTURE, llmFactory: good.factory });
  await new Promise((resolve) => appA.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${appA.address().port}/api/geo-survey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: { 疾病: '糖尿病' } }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.results[0].gse, 'GSE100001', '精选排最前');
    assert.equal(body.results[0].curated, true, '前端据 curated 出「精选」徽章');
    assert.ok(body.results.some((r) => r.gse === 'GSE900001'), '全量命中仍在');
  } finally {
    await new Promise((resolve) => appA.close(resolve));
  }
  const good2 = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"够用"}']);
  const appB = createApp({
    geoLibraryPath: FIXTURE,
    curatedLibraryPath: fileURLToPath(new URL('./fixtures/no-such-curated.jsonl', import.meta.url)),
    llmFactory: good2.factory,
  });
  await new Promise((resolve) => appB.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${appB.address().port}/api/geo-survey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: { 疾病: '糖尿病' } }),
    });
    assert.equal(res.status, 200, '精选库缺失 → 降级无精选模式，不崩');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.results.map((r) => r.gse), ['GSE900001', 'GSE900002', 'GSE900003'], '仅全量索引结果');
    assert.ok(body.results.every((r) => !r.curated));
  } finally {
    await new Promise((resolve) => appB.close(resolve));
  }
});

test('脓毒症单细胞回填 GSE167363 后重开沿用结果和勾选，不再请求', async () => {
  let calls = 0;
  const controller = surveyApp.createSurveyController(async () => {
    calls++;
    return { results: [{ gse: 'GSE167363' }], meta: { mode: 'ai' } };
  });
  const query = { needText: '脓毒症 单细胞', sampleType: 'singlecell', values: { 疾病: '脓毒症' }, selectionKey: 'template-A' };
  const first = await controller.open(query);
  assert.equal(calls, 1);
  controller.savePicks(query, { GSE167363: '[单细胞数据集]' });
  const reopened = await controller.open({ ...query, needText: ' 脓毒症  单细胞 ', values: { 疾病: '脓毒症', 单细胞数据集: 'GSE167363', 英文名: 'sepsis' } });
  assert.equal(calls, 1);
  assert.deepEqual(reopened.results, first.results);
  assert.deepEqual(reopened.picks, { GSE167363: '[单细胞数据集]' });
  assert.equal(reopened.meta.mode, 'ai');
  assert.equal(reopened.ageLabel, '刚刚');
  const other = await controller.open({ ...query, selectionKey: 'template-B' });
  assert.equal(calls, 1);
  assert.equal(other.picks, null);
  await controller.open({ ...query, needText: '脓毒症', sampleType: 'bulk' });
  await controller.open({ ...query, needText: '糖尿病' });
  assert.equal(calls, 3);
  await controller.open(query, true);
  assert.equal(calls, 4);
});

test('调研在途共用、空结果缓存、失败可重试', async () => {
  let calls = 0;
  let finish;
  const controller = surveyApp.createSurveyController(() => {
    calls++;
    return new Promise((resolve) => { finish = resolve; });
  });
  const query = { needText: '脓毒症', sampleType: 'bulk', values: {}, selectionKey: 'A' };
  const first = controller.open(query);
  const reopened = controller.open(query);
  assert.equal(calls, 1);
  finish({ results: [], meta: {} });
  await Promise.all([first, reopened]);
  assert.deepEqual((await controller.open(query)).results, []);
  assert.equal(calls, 1);
  let attempts = 0;
  const retry = surveyApp.createSurveyController(async () => {
    if (++attempts === 1) throw new Error('offline');
    return { results: [], meta: {} };
  });
  await assert.rejects(retry.open(query), /offline/);
  await retry.open(query);
  assert.equal(attempts, 2);
});

test('类型关键词保留疾病条件，输出字段变化复用，临床条件变化重新检索', async () => {
  const requests = [];
  const controller = surveyApp.createSurveyController(async (request) => {
    requests.push(request);
    return { results: [{ gse: `GSE${requests.length}` }], meta: {} };
  });
  const query = { needText: '单细胞', sampleType: 'singlecell', selectionKey: 'A', values: { 疾病: '脓毒症', 表型: '免疫', 药物: '黄芪', 中药: '丹参', 毒物: '砷', 组织: '肺', 某一组织: '肝' } };
  await controller.open(query);
  assert.deepEqual(requests[0], { needText: '单细胞', sampleType: 'singlecell', values: { 疾病: '脓毒症', 表型: '免疫', 药物: '黄芪', 中药: '丹参', 毒物: '砷', 组织: '肺', 某一组织: '肝' } });
  await controller.open({ ...query, values: { ...query.values, 单细胞数据集: 'GSE167363', 英文名: 'sepsis', 文件名: 'test.docx' } });
  assert.equal(requests.length, 1);
  await controller.open({ ...query, values: { ...query.values, 疾病: '糖尿病' } });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].values.疾病, '糖尿病');
  await controller.open({ ...query, values: { ...query.values, 表型: '炎症' } });
  assert.equal(requests.length, 3);
});

test('空需求使用疾病和表型作为上下文，排除数据集输出', async () => {
  let calls = 0;
  const controller = surveyApp.createSurveyController(async () => ({ results: [{ gse: String(++calls) }], meta: {} }));
  const q = { needText: '', sampleType: 'bulk', selectionKey: 'A', values: { 疾病: '脓毒症', 表型: '免疫' } };
  assert.equal((await controller.open(q)).results[0].gse, '1');
  assert.equal((await controller.open({ ...q, values: { ...q.values, 训练集: 'GSE1', 英文名: 'sepsis' } })).results[0].gse, '1');
  assert.equal((await controller.open({ ...q, values: { ...q.values, 疾病: '糖尿病' } })).results[0].gse, '2');
  assert.equal((await controller.open({ ...q, values: { ...q.values, 表型: '炎症' } })).results[0].gse, '3');
});

test('CUR⑬ 调研缓存仓：秒显命中+龄标签、异键不串、重新调研覆盖、勾选随关随存', () => {
  const store = createSurveyCacheStore();
  const t0 = 1_700_000_000_000;
  store.save('k', { results: [{ gse: 'A' }], meta: { mode: 'ai' } }, t0);
  const hit = store.get('k', t0 + 30_000);
  assert.equal(hit.ageLabel, '刚刚', '30 秒 → 刚刚');
  assert.deepEqual(hit.results, [{ gse: 'A' }]);
  assert.deepEqual(hit.meta, { mode: 'ai' });
  assert.deepEqual(store.get('k', t0 + 5 * 60_000).ageLabel, '5 分钟前');
  assert.deepEqual(store.get('k', t0 + 61 * 60_000).ageLabel, '61 分钟前');
  assert.equal(store.get('other', t0), null, '异键不串');
  store.savePicks('k', { A: 'train' });
  assert.deepEqual(store.get('k', t0).picks, { A: 'train' }, '三态勾选随关随存、可恢复');
  // 重新调研覆盖：新结果+新时间戳，旧勾选不再套用
  store.save('k', { results: [{ gse: 'B' }], meta: { mode: 'fallback' } }, t0 + 10 * 60_000);
  const hit2 = store.get('k', t0 + 10 * 60_000);
  assert.deepEqual(hit2.results, [{ gse: 'B' }]);
  assert.equal(hit2.picks, null, '覆盖后旧勾选不再套用');
  assert.equal(hit2.ageLabel, '刚刚');
  store.clear('k');
  assert.equal(store.get('k', t0), null, '清除即未命中');
  assert.equal(formatCacheAge(t0, t0), '刚刚', '零龄');
});

test('CUR⑭ 在途请求仓：同键复用同一请求（不重复烧 LLM）、落定即清、异键独立、失败也清', async () => {
  const store = createSurveyInflightStore();
  let calls = 0;
  const p1 = store.run('k1', () => {
    calls += 1;
    return new Promise((r) => setTimeout(() => r('a'), 10));
  });
  const p2 = store.run('k1', () => {
    calls += 1;
    return Promise.resolve('b');
  });
  assert.equal(p1, p2, '同键并发拿同一 promise（复用在途请求）');
  assert.equal(await p2, 'a');
  assert.equal(calls, 1, 'starter 只跑一次');
  assert.equal(store.has('k1'), false, '落定即清：重开/重新调研发新请求');
  assert.equal(await store.run('k1', () => Promise.resolve('c')), 'c', '清后再跑为新请求');
  const pa = store.run('ka', () => Promise.resolve(1));
  const pb = store.run('kb', () => Promise.resolve(2));
  assert.notEqual(pa, pb, '异键独立');
  assert.deepEqual([await pa, await pb], [1, 2]);
  const bad = store.run('ke', () => Promise.reject(new Error('后台失败')));
  await assert.rejects(() => bad, /后台失败/, '异常照常冒出（后台静默由调用层负责）');
  assert.equal(store.has('ke'), false, '拒绝后同样清槽');
  const sync = store.run('ks', () => {
    throw new Error('sync boom');
  });
  await assert.rejects(() => sync, /sync boom/, '同步抛错包装成拒绝');
  assert.equal(store.has('ks'), false);
});

test('CUR⑮ 行序：精选稳定排前（各自保持原相对顺序），空值安全', () => {
  const rows = [{ gse: 'A' }, { gse: 'B', curated: true }, { gse: 'C', curated: false }, { gse: 'D', curated: true }];
  assert.deepEqual(orderSurveyRows(rows).map((r) => r.gse), ['B', 'D', 'A', 'C']);
  assert.deepEqual(orderSurveyRows([]), []);
  assert.deepEqual(orderSurveyRows(null), []);
  assert.deepEqual(orderSurveyRows([{ gse: 'X' }]).map((r) => r.gse), ['X']);
});

test('CUR⑯ 结果行投影带 curated 标记（编号列「精选」徽章依据），缺省 false', () => {
  assert.equal(surveyRowCells({ gse: 'G', curated: true }).curated, true);
  assert.equal(surveyRowCells({ gse: 'G' }).curated, false, '全量条目缺省无精选标记');
  assert.equal(surveyRowCells({ gse: 'G', curated: 'yes' }).curated, false, '非严格 true 一律按 false');
});

/* ---------- 用户反馈（2026-11-23）：弹窗放大 2/3 + 删右栏「调研预览」占位卡 ---------- */

test('UI① 右栏结构：调研预览卡已删（方案预览独占右栏），编辑器骨架=阉割版 Word（DS-EDITOR-001 升级）', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('方案预览'), '方案预览卡保留');
  assert.ok(!html.includes('调研预览'), '「调研预览」占位卡应整体删除');
  assert.ok(!html.includes('调研过程与结论'), '占位文案一并清除');
  // DS-EDITOR-001（2026-11-23）：编辑器从 WordCraft iframe 升级为阉割版 Word
  // （contenteditable+工具栏），骨架 id 按新形态重写——editorFrame 骨架退役。
  for (const id of [
    'editorHost',
    'editorToolbar',
    'editorDoc',
    'editorWordCount',
    'editorFont',
    'editorSaveBtn',
    'editorBadge',
    'editorStatus',
    'planEmpty',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `编辑器骨架 id 保留：${id}`);
  }
  assert.ok(html.includes('contenteditable="true"'), '文档区可编辑');
  assert.ok(html.includes('data-cmd="bold"'), '工具栏 B/I/U 组在线');
  assert.ok(html.includes('data-ins="formula"'), '插入组（引用/图录/表格/脚注/尾注/公式）在线');
  assert.ok(!html.includes('editorFrame'), 'WordCraft iframe 骨架应退役');
});

test('UI③ 导航归位：文献计量学调研条目位于左侧导航「调研」组内（用户打回 2026-11-23 防回归）', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  // DOM 层级断言（源序即渲染序）：aside.side 内、调研组头之后、方案组头之前
  const sidePos = html.indexOf('<aside class="side">');
  const surveyGroupPos = html.indexOf('<div class="group">调研</div>');
  const litPos = html.indexOf('data-nav="文献计量学调研"');
  const schemeGroupPos = html.indexOf('<div class="group">方案</div>');
  assert.ok(sidePos >= 0, '左侧导航 aside 存在');
  assert.ok(surveyGroupPos > sidePos, '「调研」组头在导航内');
  assert.ok(
    litPos > surveyGroupPos && litPos < schemeGroupPos,
    `文献计量学调研条目必须在「调研」组内（调研组头 ${surveyGroupPos} < 条目 ${litPos} < 方案组头 ${schemeGroupPos}）——用户打回：入口不得出现在下方或组外`
  );
  // 层级锚定：条目与调研组头同属 aside.side 的直接子节点链（条目前最近的 group 头即调研组）
  const afterGroup = html.slice(surveyGroupPos + '<div class="group">调研</div>'.length, litPos);
  assert.ok(!afterGroup.includes('class="group"'), '调研组头与条目之间不得插入其他组头');
  assert.ok(afterGroup.includes('data-nav="数据调研"'), '同组既有条目（数据调研）在前、文献计量学调研紧随其后');
});

test('UI② 布局契约：调研弹窗近满屏尺寸+长文本完整换行的 CSS 在线上（防回归误删）', async () => {
  const res = await fetch(base + '/styles.css');
  assert.equal(res.status, 200);
  const css = await res.text();
  // 2026-11-25 放大改版（业主裁定）：.geo-panel 修饰类承载尺寸，基类与表型弹窗解耦
  assert.ok(css.includes('.dlg-panel.geo-panel'), '调研弹窗独立修饰类（不共用基类尺寸）');
  assert.ok(css.includes('width:min(96vw,1760px)'), '弹窗宽 = 96vw 封顶 1760px');
  assert.ok(css.includes('height:min(90vh,1000px)'), '弹窗高 = 90vh 封顶 1000px');
  assert.ok(css.includes('max-height:92vh'), '超高视口仍留关闭余量');
  assert.ok(css.includes('min-width:min(680px,94vw)'), '窄屏宽度保底');
  assert.ok(css.includes('min-height:340px'), '矮窗高度保底');
  assert.ok(css.includes('table-layout:fixed'), '结果表格固定布局（列比例稳定）');
  const tdRule = (css.match(/\.geo-table td\{[^}]*\}/) || [''])[0];
  assert.ok(tdRule.includes('white-space:normal'), '单元格完整换行');
  assert.ok(tdRule.includes('overflow-wrap:anywhere'), '长英文 token 可断行');
  assert.ok(
    !tdRule.includes('text-overflow') && !tdRule.includes('max-width'),
    '结果表格单元格不再省略号截断/360px 上限（其它板块同名值不在本断言范围）'
  );
  assert.ok(css.includes('#editorHost[hidden]{display:none}'), 'editorHost 的 [hidden] 显式还原（display:flex 陷阱）');
  assert.ok(css.includes('.app .right>.card{flex:1'), '方案预览卡撑满右栏（吃掉原调研预览空间）');
});

test('GEO㊵ 样本类型纯函数：单细胞记录判定、按类型过滤、手动类型词识别（工单 item 37）', () => {
  assert.deepEqual(SAMPLE_TYPE_LABELS, { singlecell: '单细胞', bulk: 'bulk 转录组' });
  const sc = { seqType: ['单细胞转录组'], seqTech: '高通量测序' };
  const bulk = { seqType: ['转录组'], seqTech: '芯片' };
  assert.equal(isSingleCellRecord(sc), true);
  assert.equal(isSingleCellRecord(bulk), false);
  assert.equal(isSingleCellRecord({ seqTech: 'scRNA-seq' }), true, 'seqTech 英文写法也判单细胞');
  const rows = [sc, bulk, sc, bulk];
  assert.deepEqual(filterBySampleType(rows, 'singlecell').length, 2, '单细胞组只留单细胞');
  assert.deepEqual(filterBySampleType(rows, 'bulk').length, 2, 'bulk 组排除单细胞');
  assert.deepEqual(filterBySampleType(rows, null).length, 4, 'null 不过滤（降级老路）');
  assert.equal(sampleTypeOfText('脓毒症；单细胞'), 'singlecell', '手动类型词识别');
  assert.equal(sampleTypeOfText('脓毒症'), null, '无类型词 → null');
});

test('GEO㊶ surveySampleTypeOf：检索类型跟数据集组走（组键/组标签含「单细胞」→ singlecell）', () => {
  assert.equal(surveySampleTypeOf({ key: '[单细胞数据集]', label: '单细胞数据集' }), 'singlecell');
  assert.equal(surveySampleTypeOf({ key: '[数据集]', label: '数据集' }), null, '中性组键交类型词裁决（标靶通讯：正文标签单细胞但组键 [数据集]）');
  assert.equal(surveySampleTypeOf({ key: '[转录组数据集]', label: '转录组数据集' }), 'bulk');
  assert.equal(surveySampleTypeOf({ key: '[验证集]', label: '训练集 / 验证集' }), 'bulk');
});

test('GEO㊷ runGeoSurvey sampleType：单细胞组只出单细胞、bulk 组排除单细胞、类型词进查询池', async () => {
  // 单细胞组：类型词「单细胞」强制进查询池；策略词「肾病」命中单细胞记录 GSE900003
  const llmSc = fakeLlm([
    '{"intent":"disease","keywords":["肾病"],"reason":"疾病调研"}',
    '{"action":"stop","reason":"覆盖足够"}',
  ]);
  const outSc = await runGeoSurvey({
    values: { 疾病: '肾病' },
    needText: '肾病；单细胞',
    sampleType: 'singlecell',
    geoPath: FIXTURE,
    llmFactory: llmSc.factory,
  });
  assert.equal(outSc.ok, true);
  assert.equal(outSc.sampleType, 'singlecell');
  assert.deepEqual(outSc.keywords, ['肾病'], '类型不作为独立疾病检索词');
  assert.ok(outSc.results.every((r) => isSingleCellRecord(r)), '单细胞组结果全部单细胞（30 条全转录组的情况不得再现）');
  assert.equal(outSc.total, 1, 'fixture 中单细胞记录恰 1 条（GSE900003）');
  // bulk 组：糖尿病命中 3 条中排除单细胞 1 条 → 2 条
  const llmBulk = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"覆盖足够"}']);
  const outBulk = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    sampleType: 'bulk',
    geoPath: FIXTURE,
    llmFactory: llmBulk.factory,
  });
  assert.equal(outBulk.sampleType, 'bulk');
  assert.ok(outBulk.results.every((r) => !isSingleCellRecord(r)), 'bulk 组结果零单细胞');
  assert.equal(outBulk.total, 2, '糖尿病 3 条命中排除单细胞 GSE900003 → 2 条');
  // 无类型 → 不过滤（降级老路不变）
  const llmNone = fakeLlm([STRATEGY_DIABETES, '{"action":"stop","reason":"覆盖足够"}']);
  const outNone = await runGeoSurvey({
    values: { 疾病: '糖尿病' },
    geoPath: FIXTURE,
    llmFactory: llmNone.factory,
  });
  assert.equal(outNone.sampleType, null);
  assert.equal(outNone.total, 3, '无类型过滤：全量命中（含单细胞 1 条）');
});

test('GEO몌 buildStrategyPrompt：样本类型硬约束进提示词（意图识别必须含样本类型）', () => {
  const p1 = buildStrategyPrompt({ 疾病: '脓毒症' }, '脓毒症；单细胞', 'singlecell');
  assert.ok(p1.includes('只检索单细胞转录组数据集'), '单细胞硬约束指令');
  assert.ok(p1.includes('类型条件由系统独立过滤'), '类型和疾病分别约束');
  const p2 = buildStrategyPrompt({ 疾病: '脓毒症' }, '脓毒症', 'bulk');
  assert.ok(p2.includes('排除单细胞数据集'), 'bulk 硬约束指令');
  const p3 = buildStrategyPrompt({ 疾病: '脓毒症' }, '脓毒症', null);
  assert.ok(!p3.includes('样本类型（硬约束）'), '无类型不加约束（降级老路）');
});
