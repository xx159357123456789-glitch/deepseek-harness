/* DS-调研一期 · 文献计量学 SaaS 测试
   覆盖：M 词组/阈值/纪律文案与旧版 constants.ts 逐字校对、检索式装配、三档判定、
   eutils 解析（fixtures 固定响应，不打真 NCBI）、失败矩阵、确认流程（未确认不发查询）、
   LLM 起草提示词/解析、限速器。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import {
  BIBLIOMETRIC_TERMS,
  VOLUME_THRESHOLD,
  SHARE_CLEAR_MIN,
  SHARE_RISK_MIN,
  STANDING_LIMITATION,
  NOT_PERFORMED_LIMITATION,
  NO_RESULT_LIMITATION,
  NCBI_TOOL,
  NCBI_EMAIL,
  normalizeTopic,
  containsCjk,
  quotePubmedTerm,
  groupExpression,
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
  createRateLimiter,
  eutilsFetch,
  litDraftPrompt,
  parseLitDraft,
  resolvePrimaryTerm,
  buildCandidateSeeds,
} from '../bibliometrics.js';

const readFixture = (name) =>
  readFileSync(new URL(`./fixtures/lit/${name}`, import.meta.url), 'utf8');

/* ---------- 一、与旧版 constants.ts 逐字校对（纪律与产品规则不改） ---------- */

test('①① 九个计量词组与旧版 constants.ts 逐字一致', () => {
  const src = readFileSync(
    new URL('../../packages/taolu/tool-literature/src/constants.ts', import.meta.url),
    'utf8'
  );
  const block = src.match(/BIBLIOMETRIC_TERMS: readonly string\[\] = \[([\s\S]*?)\]/);
  assert.ok(block, '旧版源文件应含 BIBLIOMETRIC_TERMS 数组');
  const legacy = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.equal(legacy.length, 9, '旧版清单恰 9 个');
  assert.deepEqual(BIBLIOMETRIC_TERMS, legacy, '逐字一致（顺序也在内）');
});

test('①② 阈值常量与旧版一致：300 / 0.3 / 0.7', () => {
  const src = readFileSync(
    new URL('../../packages/taolu/tool-literature/src/constants.ts', import.meta.url),
    'utf8'
  );
  const num = (name) => {
    const m = src.match(new RegExp(`${name} = ([\\d.]+)`));
    return Number(m[1]);
  };
  assert.equal(num('DUPLICATE_VOLUME_THRESHOLD'), VOLUME_THRESHOLD, '总量阈值 300');
  assert.equal(num('BIBLIOMETRIC_SHARE_CLEAR_MIN'), SHARE_CLEAR_MIN, '清晰覆盖下限 0.7');
  assert.equal(num('BIBLIOMETRIC_SHARE_RISK_MIN'), SHARE_RISK_MIN, '覆盖风险下限 0.3');
  assert.equal(VOLUME_THRESHOLD, 300);
  assert.equal(SHARE_CLEAR_MIN, 0.7);
  assert.equal(SHARE_RISK_MIN, 0.3);
});

test('①③ 纪律文案与旧版逐字一致（三条 limitation）', () => {
  const src = readFileSync(
    new URL('../../packages/taolu/tool-literature/src/constants.ts', import.meta.url),
    'utf8'
  );
  const str = (name) => {
    const m = src.match(new RegExp(`${name}\\s*=\\s*'([^']+)'`));
    return m ? m[1] : null;
  };
  assert.equal(str('STANDING_LIMITATION'), STANDING_LIMITATION);
  assert.equal(str('NOT_PERFORMED_LIMITATION'), NOT_PERFORMED_LIMITATION);
  assert.equal(str('NO_RESULT_LIMITATION'), NO_RESULT_LIMITATION);
  assert.ok(STANDING_LIMITATION.includes('人工阅读'), '纪律文案关键语义在');
});

test('①④ NCBI 调用规范常量：工具标识与联系邮箱为占位常量（不硬编真实邮箱）', () => {
  assert.equal(NCBI_TOOL, 'taolu-bibliometrics');
  assert.equal(NCBI_EMAIL, 'contact@example.org', '占位邮箱（部署时由管家替换）');
});

/* ---------- 二、检索式装配与三档判定（纯函数） ---------- */

test('②① 检索式装配：同槽 OR 成组、词槽 AND 左结合、计量检索式 9 词组并连', () => {
  assert.equal(quotePubmedTerm('sepsis "arms"'), '"sepsis arms"[Title/Abstract]', '短语内引号剥除');
  assert.equal(groupExpression(['Diabetes mellitus', 'diabetes']), '("Diabetes mellitus"[Title/Abstract] OR "diabetes"[Title/Abstract])');
  const q = assembleQuery(
    [
      ['Diabetes Mellitus', 'diabetes'],
      ['deep learning', 'machine learning'],
    ],
    ['AND']
  );
  assert.equal(
    q,
    '(("Diabetes Mellitus"[Title/Abstract] OR "diabetes"[Title/Abstract]) AND ("deep learning"[Title/Abstract] OR "machine learning"[Title/Abstract]))',
    '左结合括号形态（与旧版 assembleQuery 同构：槽组本身已带括号）'
  );
  const b = duplicateQuery(q);
  assert.ok(
    b.startsWith(`(${q}) AND (`) && b.includes('"bibliometrics"') && b.includes('"science mapping"'),
    'B = (Q) AND (九词组 OR)'
  );
  assert.equal(normalizeTopic('  糖尿病\n视网膜  病变 '), '糖尿病 视网膜 病变');
  assert.equal(containsCjk('糖尿病'), true);
  assert.equal(containsCjk('sepsis'), false);
});

test('②② 体量分支与三档判定矩阵（阈值 300/0.3/0.7 为内部启发式）', () => {
  assert.equal(volumeLevel(0), 'no_results');
  assert.equal(volumeLevel(1), 'below_threshold');
  assert.equal(volumeLevel(300), 'below_threshold', 'N=300 不查 B（≤300）');
  assert.equal(volumeLevel(301), 'measure');
  assert.equal(shareOf(0, 0), null, 'N=0 share 不适用');
  assert.deepEqual(shareOf(501, 9), { decimal: 9 / 501, percent: '1.8%' });
  assert.deepEqual(shareOf(501, 0), { decimal: 0, percent: '0.0%' }, '已查询的 B=0 是真 0（如实）');
  assert.equal(evidenceLevel(null), 'indeterminate');
  assert.equal(evidenceLevel(shareOf(100, 70)), 'clear_coverage', 'share≥0.7 覆盖清晰');
  assert.equal(evidenceLevel(shareOf(100, 30)), 'possible_coverage', 'share≥0.3 存在风险');
  assert.equal(evidenceLevel(shareOf(100, 29)), 'no_coverage_found', 'share<0.3 未发现覆盖');
  assert.ok(tierText('clear_coverage').includes('内部启发式'), '三档文案必须注明启发式');
  assert.ok(tierText('below_threshold').includes('300'));
  assert.ok(tierText('no_results').includes('该检索式本次无结果'));
});

/* ---------- 三、eutils 解析（fixtures 固定响应，不打真 NCBI） ---------- */

test('③① esearch 解析：count 字符串/数字两形态 + idlist；错误页拒绝', () => {
  const good = readSearchFields(readFixture('esearch-501.json'));
  assert.deepEqual(good, { totalCount: 501, pmids: ['41000001', '41000002', '41000003', '41000004', '41000005'] });
  assert.deepEqual(readSearchFields(readFixture('esearch-0.json')), { totalCount: 0, pmids: [] });
  assert.deepEqual(readSearchFields('{"esearchresult":{"count":42}}'), { totalCount: 42, pmids: [] }, '数字形态 count');
  assert.throws(() => readSearchFields(readFixture('esearch-error.html')), /不是 JSON|esearchresult/, 'HTML 错误页 → 拒绝解析');
  assert.throws(() => readSearchFields('{"foo":1}'), /esearchresult/);
  assert.throws(() => readSearchFields('{"esearchresult":{"count":"abc"}}'), /count/);
});

test('③② esummary 解析：标题兜底/年份提取/journal null 语义', () => {
  const articles = readSummaryFields(readFixture('esummary-5.json'), [
    '41000001',
    '41000002',
    '41000003',
    '41000004',
    '41000005',
  ]);
  assert.equal(articles.length, 5);
  assert.equal(articles[0].pmid, '41000001');
  assert.match(articles[0].title, /Gut microbiota/);
  assert.equal(articles[0].journal, 'Critical Care');
  assert.equal(articles[0].year, '2024');
  assert.equal(articles[3].title, 'PubMed article 41000004', '无标题 → 占位标题（旧版同语义）');
  assert.equal(articles[3].journal, null, '无期刊 → 显式 null');
  assert.equal(articles[3].year, '2021');
});

test('③③ 请求 URL：db/term/retmode/retmax/sort + tool/email 标识；apiKey 可选', () => {
  const url = searchRequestUrl({ query: '(("sepsis"[Title/Abstract]))', retmax: 5 });
  const u = new URL(url);
  assert.ok(url.startsWith('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi'), 'eutils 基址');
  assert.equal(u.searchParams.get('db'), 'pubmed');
  assert.equal(u.searchParams.get('term'), '(("sepsis"[Title/Abstract]))');
  assert.equal(u.searchParams.get('retmode'), 'json');
  assert.equal(u.searchParams.get('retmax'), '5');
  assert.equal(u.searchParams.get('sort'), 'relevance');
  assert.equal(u.searchParams.get('tool'), NCBI_TOOL, 'NCBI 工具标识');
  assert.equal(u.searchParams.get('email'), NCBI_EMAIL, 'NCBI 联系邮箱');
  assert.equal(u.searchParams.get('api_key'), null, '未配置时无 key');
  const keyed = new URL(searchRequestUrl({ query: 'x', retmax: 0, apiKey: 'secret' })).searchParams.get('api_key');
  assert.equal(keyed, 'secret', '配置了 key 才携带');
  const su = new URL(summaryRequestUrl({ pmids: ['111', '222'] }));
  assert.equal(su.pathname.endsWith('esummary.fcgi'), true);
  assert.equal(su.searchParams.get('id'), '111,222');
});

test('③④ eutilsFetch 失败分类：429 限流/5xx/超时——错误码可溯', async () => {
  const r429 = eutilsFetch({
    url: 'https://x/',
    timeoutMs: 100,
    fetchImpl: async () => ({ status: 429, text: async () => 'rate limited' }),
  });
  await assert.rejects(r429, (e) => e.code === 'RATE_LIMITED' && /429/.test(e.message));
  const r500 = eutilsFetch({
    url: 'https://x/',
    timeoutMs: 100,
    fetchImpl: async () => ({ status: 503, text: async () => '' }),
  });
  await assert.rejects(r500, (e) => e.code === 'SERVER_ERROR');
  const rTo = eutilsFetch({
    url: 'https://x/',
    timeoutMs: 30,
    fetchImpl: () => new Promise(() => {}),
  });
  await assert.rejects(rTo, (e) => e.code === 'TIMEOUT');
  const ok = await eutilsFetch({
    url: 'https://x/',
    timeoutMs: 100,
    fetchImpl: async () => ({ status: 200, text: async () => '{"esearchresult":{"count":"1"}}' }),
  });
  assert.equal(ok.status, 200);
});

test('③⑤ 限速器：同批请求按最小间隔串行放行', async () => {
  const limiter = createRateLimiter(30);
  const t0 = Date.now();
  await limiter.ready();
  const t1 = Date.now();
  await limiter.ready();
  const t2 = Date.now();
  assert.ok(t2 - t1 >= 25, `第二次放行应等最小间隔（实测 ${t2 - t1}ms ≥ 25ms）`);
  assert.ok(t2 - t0 >= 25);
});

/* ---------- 四、LLM 起草提示词与解析 ---------- */

test('④① litDraftPrompt：约束 JSON 形态/词槽界/关系数与同槽 OR', () => {
  const msgs = litDraftPrompt('糖尿病视网膜病变+深度学习');
  assert.equal(msgs[0].role, 'system');
  assert.ok(msgs[0].content.includes('只输出 JSON'));
  assert.ok(msgs[0].content.includes('"relations":["AND"]'));
  assert.ok(msgs[0].content.includes('1 到 4'));
  assert.ok(msgs[1].content.includes('糖尿病视网膜病变+深度学习'));
});

test('④② parseLitDraft 矩阵：合格 JSON/围栏/不合格拒收（含中文 en/关系数/槽数）', () => {
  const good = '{"slots":[{"cn":"糖尿病","en":["Diabetes Mellitus","diabetes"]},{"cn":"深度学习","en":["deep learning"]}],"relations":["AND"]}';
  assert.deepEqual(parseLitDraft(good), {
    ok: true,
    draft: {
      slots: [
        { cn: '糖尿病', en: ['Diabetes Mellitus', 'diabetes'] },
        { cn: '深度学习', en: ['deep learning'] },
      ],
      relations: ['AND'],
    },
  });
  assert.deepEqual(parseLitDraft('```json\n' + good + '\n```'), parseLitDraft(good), '围栏剥净');
  assert.equal(parseLitDraft('{"slots":[{"cn":"糖尿病","en":["糖尿病视网膜病变"]}],"relations":[]}').ok, false, 'en 含中文 → 拒');
  assert.equal(parseLitDraft('{"slots":[{"cn":"","en":["X"]}],"relations":[]}').ok, false, 'cn 空 → 拒');
  assert.equal(parseLitDraft('{"slots":[{"cn":"糖尿病","en":["X"]}],"relations":["AND","OR"]}').ok, false, '关系数不符 → 拒');
  assert.equal(parseLitDraft('{"slots":[],"relations":[]}').ok, false, '零槽 → 拒');
  assert.equal(parseLitDraft('{"slots":[{"cn":"a","en":["X"]},{"cn":"b","en":["Y"]},{"cn":"c","en":["Z"]},{"cn":"d","en":["W"]},{"cn":"e","en":["V"]}],"relations":[]}').ok, false, '超 4 槽 → 拒');
  assert.equal(parseLitDraft('not json').ok, false);
  assert.equal(parseDraftLite('{"slots":[{"cn":"糖尿病","en":["Diabetes Mellitus"]}],"relations":["OR"]}').ok, false, '单槽配 OR → 拒');
  function parseDraftLite(x) {
    return parseLitDraft(x);
  }
});

/* ---------- 五、确认流程与执行（服务端强制纪律；fetch 注入 fixtures，不打真 NCBI） ---------- */

function makePubmedFetch(routes) {
  // routes: [{ match: URL 子串, status?, body }] 按序命中；未命中 → 500（让未预期请求显性失败）
  return async (url) => {
    const hit = routes.find((r) => url.includes(r.match));
    if (!hit) return { status: 500, text: async () => 'unexpected request' };
    const status = hit.status || 200;
    return { status, text: async () => hit.body };
  };
}

const Q42 = '((("糖尿病视网膜病变"[Title/Abstract] OR "diabetic retinopathy"[Title/Abstract])) AND (("deep learning"[Title/Abstract])))';

test('⑤① 确认流程红线：未确认 → 400，且绝不发起任何网络请求', async () => {
  let calls = 0;
  const app = createApp({
    pubmedFetchImpl: async () => {
      calls += 1;
      return { status: 200, text: async () => readFixture('esearch-42.json') };
    },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: false }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /未经确认.*不得执行查询/);
    assert.equal(calls, 0, '未确认：一次网络请求都不发（纪律红线的服务端强制）');
    const noQuery = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, query: '   ' }),
    });
    assert.equal(noQuery.status, 400, '空检索式也拒绝');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤② N≤300 路径：B 未查询（fixtures 固定响应；NOT_PERFORMED 文案随附）', async () => {
  const app = createApp({
    pubmedFetchImpl: makePubmedFetch([{ match: 'esearch.fcgi', body: readFixture('esearch-42.json') }]),
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: true, topic: '糖尿病视网膜病变+深度学习' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.totalResults, 42);
    assert.equal(data.b, null, 'N≤300：B 未查询（绝不让未查询的 B 假装 0）');
    assert.equal(data.share, null);
    assert.equal(data.level, 'below_threshold');
    assert.ok(data.limitations.includes(NOT_PERFORMED_LIMITATION), '未执行文案随附');
    assert.ok(data.limitations.includes(STANDING_LIMITATION), '常设限制随附');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤③ N=0 路径：只说明该检索式本次无结果', async () => {
  const app = createApp({
    pubmedFetchImpl: makePubmedFetch([{ match: 'esearch.fcgi', body: readFixture('esearch-0.json') }]),
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: true }),
    });
    const data = await res.json();
    assert.equal(data.level, 'no_results');
    assert.ok(data.tier.includes('该检索式本次无结果'));
    assert.equal(data.b, null, 'N=0 不查 B');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤④ N>300 路径：B=9 → share 三档 + 查重判断清单（queries 依次 Q→B→esummary）', async () => {
  const calls = [];
  const app = createApp({
    pubmedFetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('esummary.fcgi')) return { status: 200, text: async () => readFixture('esummary-5.json') };
      // 第一次 esearch 是 Q（count 501）；第二次是 B（count 9）
      return calls.filter((u) => u.includes('esearch.fcgi')).length === 1
        ? { status: 200, text: async () => readFixture('esearch-501.json') }
        : { status: 200, text: async () => readFixture('esearch-b-9.json') };
    },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: true, topic: '脓毒症', primaryTerm: 'sepsis' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.totalResults, 501);
    assert.equal(data.b, 9);
    assert.deepEqual(data.share, { decimal: 9 / 501, percent: '1.8%' });
    assert.equal(data.level, 'no_coverage_found', 'share≈0.018 < 0.3 → 未发现覆盖');
    assert.equal(data.topArticles.length, 5, '候选文献 5 篇');
    // 邻近主题候选整块下线（业主裁定 2026-11-25：候选词含泛词乱词，删块不修算法）：
    // 服务端不再产出 candidateTopics/candidateNote/seedUnresolved——字段级消失，不是空数组
    assert.ok(!('candidateTopics' in data), '响应不再携带 candidateTopics');
    assert.ok(!('candidateNote' in data), '响应不再携带 candidateNote');
    assert.ok(!('seedUnresolved' in data), '响应不再携带 seedUnresolved');
    const esearchCalls = calls.filter((u) => u.includes('esearch.fcgi'));
    assert.equal(esearchCalls.length, 2, '恰两次 esearch（Q 与 B）');
    assert.ok(new URL(esearchCalls[0]).searchParams.get('term') === Q42, '第一次查确认稿检索式原文（逐字，不改写）');
    assert.equal(new URL(esearchCalls[1]).searchParams.get('term'), duplicateQuery(Q42), '第二次查 B=(Q) AND (M)');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤⑤ N>300 但 B 检索失败：N 如实保留 + indeterminate + 未读到结果文案（失败≠零命中）', async () => {
  let n = 0;
  const app = createApp({
    pubmedFetchImpl: async () => {
      n += 1;
      return n === 1
        ? { status: 200, text: async () => readFixture('esearch-501.json') }
        : { status: 429, text: async () => 'rate limited' };
    },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: true }),
    });
    assert.equal(res.status, 200, 'B 失败是 settled run 的一种：200 + 如实说明，不是报零');
    const data = await res.json();
    assert.equal(data.totalResults, 501, 'N 保留');
    assert.equal(data.b, null, 'B 未读到 → 不编造');
    assert.equal(data.level, 'indeterminate');
    assert.ok(data.limitations.includes(NO_RESULT_LIMITATION), '未读到结果文案随附');
    assert.match(data.failure.message, /429|限流/);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤⑥ 首步 esearch 失败：502 + 错误消息带「不是零命中」（诚实失败）', async () => {
  const app = createApp({
    pubmedFetchImpl: makePubmedFetch([{ match: 'esearch.fcgi', status: 429, body: 'rate limited' }]),
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/lit-execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q42, confirmed: true }),
    });
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.match(data.error, /不是零命中/, '错误消息必须说明「未完成」而非「无结果」');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

/* ---------- 六、邻近主题种子（旧版 curated 表移植；生产调用点已随候选块下线摘除，
   导出与纯函数本体按工单 D 条保留，测试继续钉住其行为不回归） ---------- */

test('⑥① resolvePrimaryTerm：拉丁自名/中文查精选表/查不到如实无种子', () => {
  assert.equal(resolvePrimaryTerm('sepsis mortality'), 'sepsis mortality', '拉丁主题=自身');
  assert.equal(resolvePrimaryTerm('糖尿病', ''), 'Diabetes Mellitus', '中文查精选表');
  assert.equal(resolvePrimaryTerm('糖尿病', 'Diabetes'), 'Diabetes', '调用方命名的种子优先');
  assert.equal(resolvePrimaryTerm('某个不在表里的中文主题', ''), undefined, '查不到 → undefined（不硬造英文）');
  assert.deepEqual(
    buildCandidateSeeds([
      'Gut microbiota and sepsis biomarkers: a review',
      'Machine learning for mortality prediction in intensive care',
      'Deep learning retinal screening programme',
      'PubMed article 41000004',
      'Sepsis pathways updated analysis of visualization cohorts',
    ]),
    ['Gut', 'Machine', 'Deep', 'PubMed', 'Sepsis'], // bibliometric/analysis/visualization 停用词剔除、去重、5 个封顶
  );
});

/* ---------- 七、调研板块入口归位（用户打回 2026-11-23：入口必须在「调研」组内） ---------- */

test('⑦① 首页导航归位：文献计量学调研条目位于「调研」组内（DOM 层级钉死防回归）', async () => {
  let server;
  let base;
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.address().port}`;
  try {
    const res = await fetch(base + '/');
    assert.equal(res.status, 200);
    const html = await res.text();
    const sidePos = html.indexOf('<aside class="side">');
    const surveyGroupPos = html.indexOf('<div class="group">调研</div>');
    const litPos = html.indexOf('data-nav="文献计量学调研"');
    const schemeGroupPos = html.indexOf('<div class="group">方案</div>');
    // 父节点链：aside.side > div.group「调研」 > a.nav[data-nav=文献计量学调研]（紧随数据调研） > div.group「方案」…
    assert.ok(
      sidePos < surveyGroupPos && surveyGroupPos < litPos && litPos < schemeGroupPos,
      `父节点链应为 aside.side > 调研组头 > 文献计量学调研条目（实测 ${sidePos}/${surveyGroupPos}/${litPos}/${schemeGroupPos}）`
    );
    const afterGroup = html.slice(surveyGroupPos + '<div class="group">调研</div>'.length, litPos);
    assert.ok(!afterGroup.includes('class="group"'), '调研组头与条目之间无其他组头（组内同级同列）');
    assert.ok(afterGroup.includes('data-nav="数据调研"'), '同组既有条目在前、文献计量学调研紧随');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
