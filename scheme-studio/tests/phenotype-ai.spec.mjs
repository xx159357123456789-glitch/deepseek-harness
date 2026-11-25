// 售前方案台 · 表型槽 AI 生成 —— 初筛纯函数 + /api/phenotype-candidates 接口测试
// （node:test，零依赖；服务由本文件自行起停，随机端口，不留常驻进程。）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import {
  normalize,
  screenPhenotypes,
  countExclusions,
  composeFill,
  canGeneratePhenotype,
  fetchJsonWithTimeout,
  PHENOTYPE_REQUEST_TIMEOUT_MS,
  englishTermOf,
  recheckQueryOf,
  recheckSignatureOf,
  phenotypeFillGate,
  PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS,
  PHENOTYPE_RECHECK_MAX_ITEMS,
} from '../phenotype-screen.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(HERE, '..', '..', 'assets', 'taolu', 'phenotypes', 'manifest.json');
const realManifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

/* ---------- 真清单上的初筛（断言候选数与排除计数，两表合计必须等于整表行数） ---------- */

const SINGLE_ROWS = realManifest.single.length;
const MULTI_ROWS = realManifest.multi.length;

/* 桌面版排序口径的本地复刻：单表按等级 A→E→空，再按名称代码单元升序；多表只按名称。 */
const GRADE_RANK = { A: 0, B: 1, C: 2, D: 3, E: 4 };
function isSortedSingle(list) {
  for (let i = 1; i < list.length; i += 1) {
    const a = list[i - 1];
    const b = list[i];
    const ra = GRADE_RANK[a.grade] === undefined ? 5 : GRADE_RANK[a.grade];
    const rb = GRADE_RANK[b.grade] === undefined ? 5 : GRADE_RANK[b.grade];
    if (ra !== rb) {
      if (ra > rb) return false;
    } else if (!(a.name <= b.name)) {
      return false;
    }
  }
  return true;
}
function isSortedByName(list) {
  for (let i = 1; i < list.length; i += 1) {
    if (!(list[i - 1].name <= list[i].name)) return false;
  }
  return true;
}

test('初筛① 七个疾病命中 + 一个不存在：候选数与排除计数逐项对上', () => {
  const cases = [
    { disease: '肺鳞癌', single: [268, 5, 0], multi: [204, 6, 0] },
    { disease: '2 型糖尿病', single: [210, 50, 13], multi: [181, 29, 0] },
    { disease: '乳腺癌', single: [196, 77, 0], multi: [150, 60, 0] },
    { disease: '脓毒症', single: [190, 72, 11], multi: [165, 45, 0] },
    { disease: '阿尔茨海默病', single: [196, 64, 13], multi: [192, 18, 0] },
    { disease: '胃癌', single: [222, 51, 0], multi: [171, 39, 0] },
    { disease: '结直肠癌', single: [197, 76, 0], multi: [160, 50, 0] },
  ];
  for (const c of cases) {
    for (const [sheet, rows, expected] of [
      ['single', SINGLE_ROWS, c.single],
      ['multi', MULTI_ROWS, c.multi],
    ]) {
      const counts = countExclusions(c.disease, sheet, realManifest);
      const candidates = screenPhenotypes({ query: c.disease, sheet, manifest: realManifest });
      assert.equal(counts.matched, true, `${c.disease}/${sheet} 应命中疾病列`);
      assert.deepEqual(
        [candidates.length, counts.excludedDone, counts.excludedTumor],
        expected,
        `${c.disease}/${sheet} 候选/已做/肿瘤方向计数`
      );
      assert.equal(
        candidates.length + counts.excludedDone + counts.excludedTumor,
        rows,
        `${c.disease}/${sheet} 三条数合计必须等于整表行数（无行被漏算或多算）`
      );
    }
  }
  // 不存在的疾病：两表都不命中、候选为空、不把整表算成被排除
  for (const sheet of ['single', 'multi']) {
    assert.deepEqual(countExclusions('不存在的疾病XYZ', sheet, realManifest), {
      matched: false,
      excludedDone: 0,
      excludedTumor: 0,
    });
    assert.deepEqual(screenPhenotypes({ query: '不存在的疾病XYZ', sheet, manifest: realManifest }), []);
  }
});

test('初筛② 候选排序与桌面版一致（单表等级→名称，多表按名称）', () => {
  const single = screenPhenotypes({ query: '肺鳞癌', sheet: 'single', manifest: realManifest });
  const multi = screenPhenotypes({ query: '肺鳞癌', sheet: 'multi', manifest: realManifest });
  assert.equal(single[0].name, 'DNA损伤和修复（DNA damage and repair）', '单表首条应为 A 级里名称最小者');
  assert.equal(multi[0].name, 'AKT', '多表首条应为名称代码单元最小者');
  assert.ok(isSortedSingle(single), '单表排序必须符合等级 A→E→空、再按名称');
  assert.ok(isSortedByName(multi), '多表排序必须按名称');
});

test('初筛③ 肿瘤方向语义：非肿瘤疾病的肿瘤专属行被排除，肿瘤疾病不排除', () => {
  const sepsisCandidates = screenPhenotypes({ query: '脓毒症', sheet: 'single', manifest: realManifest });
  assert.ok(sepsisCandidates.length > 0);
  assert.ok(sepsisCandidates.every((c) => c.tumorOnly === false), '脓毒症（非肿瘤方向）不得混入肿瘤专属表型');
  assert.ok(countExclusions('脓毒症', 'single', realManifest).excludedTumor > 0, '非肿瘤方向应有肿瘤专属排除计数');

  const breastCandidates = screenPhenotypes({ query: '乳腺癌', sheet: 'single', manifest: realManifest });
  assert.equal(countExclusions('乳腺癌', 'single', realManifest).excludedTumor, 0, '肿瘤方向不按肿瘤专属规则排除');
  assert.ok(breastCandidates.some((c) => c.tumorOnly === true), '肿瘤方向应能列出肿瘤专属表型');
});

test('初筛④ 关键词归一化：空白与大小写不影响命中（别名同样可命中）', () => {
  assert.equal(normalize(' 2 型 糖尿病 '), '2型糖尿病');
  assert.equal(normalize('AKT'), 'akt');
  const spaced = screenPhenotypes({ query: ' 肺 鳞 癌 ', sheet: 'single', manifest: realManifest });
  const plain = screenPhenotypes({ query: '肺鳞癌', sheet: 'single', manifest: realManifest });
  assert.equal(spaced.length, plain.length, '空白不影响命中');
  assert.equal(screenPhenotypes({ query: '   ', sheet: 'single', manifest: realManifest }).length, 0, '空关键词不出候选');
});

/* ---------- 合成清单：把规则钉死（不依赖真数据分布） ---------- */

const synthetic = {
  diseases: {
    single: {
      1: { name: '测试病', aliases: ['别名病'], tumor: false },
      2: { name: '肿瘤病', aliases: [], tumor: true },
    },
    multi: { 1: { name: '测试病', aliases: [], tumor: false } },
  },
  single: [
    { name: 'B级', grade: 'B', tumorOnly: false, doneAt: [] },
    { name: 'A级', grade: 'A', tumorOnly: false, doneAt: [1] },
    { name: '肿瘤专属', grade: null, tumorOnly: true, doneAt: [] },
    { name: '空级', grade: null, tumorOnly: false, doneAt: [] },
  ],
  multi: [
    { name: '乙', grade: null, tumorOnly: false, doneAt: [1] },
    { name: '甲', grade: null, tumorOnly: false, doneAt: [] },
  ],
};

test('初筛⑤ 合成清单：done 优先于肿瘤方向、一列只计一次；tumorOnly 开关', () => {
  // 非肿瘤方向：A级被 doneAt 排除；肿瘤专属被肿瘤方向规则排除
  assert.deepEqual(
    screenPhenotypes({ query: '测试病', sheet: 'single', manifest: synthetic }).map((c) => c.name),
    ['B级', '空级']
  );
  assert.deepEqual(countExclusions('测试病', 'single', synthetic), {
    matched: true,
    excludedDone: 1,
    excludedTumor: 1,
  });
  // 别名命中同一条目标列
  assert.equal(screenPhenotypes({ query: '别名', sheet: 'single', manifest: synthetic }).length, 2);
  // 肿瘤方向：doneAt 不含该列 → 不排除任何行，肿瘤专属表型可见
  assert.equal(countExclusions('肿瘤病', 'single', synthetic).excludedDone, 0);
  assert.equal(screenPhenotypes({ query: '肿瘤病', sheet: 'single', manifest: synthetic }).length, 4);
  // tumorOnly 开关只列肿瘤专属（桌面版开关语义）
  assert.deepEqual(
    screenPhenotypes({ query: '肿瘤病', sheet: 'single', tumorOnly: true, manifest: synthetic }).map((c) => c.name),
    ['肿瘤专属']
  );
  // 多表：done 排除一条，名称升序
  assert.deepEqual(
    screenPhenotypes({ query: '测试病', sheet: 'multi', manifest: synthetic }).map((c) => c.name),
    ['甲']
  );
  assert.equal(countExclusions('测试病', 'multi', synthetic).excludedDone, 1);
});

/* ---------- 组合回填与可点判断 ---------- */

test('composeFill：单个原名 / 交集组合 / 并集分号；空选为空串', () => {
  assert.equal(composeFill(['DNA修复'], 'intersection'), 'DNA修复');
  assert.equal(composeFill(['A', 'B'], 'intersection'), 'A 合并 B（组合表型）');
  assert.equal(composeFill(['A', 'B'], 'union'), 'A；B');
  assert.equal(composeFill(['A', 'B', 'C'], 'union'), 'A；B；C');
  assert.equal(composeFill(['A', 'B']), 'A 合并 B（组合表型）', '模式缺省=交集');
  assert.equal(composeFill([], 'union'), '');
  assert.equal(composeFill(null), '');
});

test('canGeneratePhenotype：去空白后非空才可点', () => {
  assert.equal(canGeneratePhenotype(''), false);
  assert.equal(canGeneratePhenotype('   '), false);
  assert.equal(canGeneratePhenotype(null), false);
  assert.equal(canGeneratePhenotype(undefined), false);
  assert.equal(canGeneratePhenotype(' 2 型糖尿病 '), true);
});

/* ---------- /api/phenotype-candidates ---------- */

let server;
let base;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function postCandidates(targetBase, body) {
  const res = await fetch(`${targetBase}/api/phenotype-candidates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

test('接口① 200：命中疾病返回两表候选与排除计数，候选字段只有 name/grade/tumorOnly', async () => {
  const { status, data } = await postCandidates(base, { disease: '肺鳞癌' });
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.matched, true);
  assert.deepEqual(Object.keys(data.sheets).sort(), ['multi', 'single']);
  assert.deepEqual(
    [data.sheets.single.candidates.length, data.sheets.single.excludedDone, data.sheets.single.excludedTumor],
    [268, 5, 0]
  );
  assert.deepEqual(
    [data.sheets.multi.candidates.length, data.sheets.multi.excludedDone, data.sheets.multi.excludedTumor],
    [204, 6, 0]
  );
  for (const sheet of ['single', 'multi']) {
    for (const cand of data.sheets[sheet].candidates) {
      assert.deepEqual(Object.keys(cand).sort(), ['grade', 'name', 'tumorOnly'], '候选对象字段必须恰为 name/grade/tumorOnly');
      assert.equal(typeof cand.name, 'string');
      assert.ok(cand.grade === null || typeof cand.grade === 'string');
      assert.equal(typeof cand.tumorOnly, 'boolean');
    }
  }
});

test('接口② 400：空疾病（空串/纯空白/缺字段）直接打回', async () => {
  for (const body of [{ disease: '' }, { disease: '   ' }, {}]) {
    const { status, data } = await postCandidates(base, body);
    assert.equal(status, 400, `${JSON.stringify(body)} 应 400`);
    assert.equal(data.ok, false);
    assert.match(data.error, /疾病/);
  }
});

test('接口③ 无匹配：matched=false，两表候选为空，不编造', async () => {
  const { status, data } = await postCandidates(base, { disease: '不存在的疾病XYZ' });
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.matched, false);
  for (const sheet of ['single', 'multi']) {
    assert.deepEqual(data.sheets[sheet].candidates, []);
    assert.equal(data.sheets[sheet].excludedDone, 0);
    assert.equal(data.sheets[sheet].excludedTumor, 0);
  }
});

test('接口④ 502：清单读不到 → 诚实失败并说明原因（不返回空候选冒充无匹配）', async () => {
  const app = createApp({ phenotypeManifestPath: path.join(tmpdir(), 'no-such-phenotype-manifest-20261124.json') });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const badBase = `http://127.0.0.1:${app.address().port}`;
    const { status, data } = await postCandidates(badBase, { disease: '肺鳞癌' });
    assert.equal(status, 502);
    assert.equal(data.ok, false);
    assert.equal(data.code, 'PHENOTYPE_MANIFEST_FAILED');
    assert.match(data.error, /表型快照清单读取失败/);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('接口⑤ 502：清单结构异常（合法 JSON 但缺两表/字典）同样诚实失败', async () => {
  const badPath = path.join(tmpdir(), `phenotype-manifest-broken-${process.pid}.json`);
  writeFileSync(badPath, JSON.stringify({ diseases: { single: {} } }), 'utf8');
  const app = createApp({ phenotypeManifestPath: badPath });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const badBase = `http://127.0.0.1:${app.address().port}`;
    const { status, data } = await postCandidates(badBase, { disease: '肺鳞癌' });
    assert.equal(status, 502);
    assert.equal(data.code, 'PHENOTYPE_MANIFEST_FAILED');
    assert.match(data.error, /single\/multi/);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    unlinkSync(badPath);
  }
});

/* ---------- 带时限的请求（fetchJsonWithTimeout） ---------- */

test('请求① 永不返回的 fetch + 50ms 时限 → 有限时间内以 TIMEOUT 拒绝（文案含“超时”）', async () => {
  const started = Date.now();
  const hangFetch = () => new Promise(() => {}); // 永不 settle，且不理会 abort
  await assert.rejects(
    fetchJsonWithTimeout('/api/phenotype-candidates', {
      body: { disease: '肺鳞癌' },
      timeoutMs: 50,
      fetchImpl: hangFetch,
    }),
    (err) => {
      assert.equal(err.code, 'TIMEOUT');
      assert.match(err.message, /超时/);
      return true;
    }
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2000, `必须在有限时间内拒绝（实际 ${elapsed}ms）`);
});

test('请求② 正常路径：POST JSON 体、解析并返回响应体', async () => {
  let seen = null;
  const okFetch = async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200, json: async () => ({ ok: true, matched: true, sheets: { single: {}, multi: {} } }) };
  };
  const data = await fetchJsonWithTimeout('/api/phenotype-candidates', {
    body: { disease: '肺鳞癌' },
    timeoutMs: 1000,
    fetchImpl: okFetch,
  });
  assert.equal(data.ok, true);
  assert.equal(data.matched, true);
  assert.equal(seen.url, '/api/phenotype-candidates');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.body, JSON.stringify({ disease: '肺鳞癌' }));
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  assert.equal(PHENOTYPE_REQUEST_TIMEOUT_MS, 30000, '缺省时限与服务端 AI 起草同为 30 秒口径');
});

test('请求③ 非 2xx：仍按既有错误路径拒绝（优先响应体 error，否则 HTTP 状态码）', async () => {
  const failFetch = async () => ({
    ok: false,
    status: 502,
    json: async () => ({ ok: false, error: '表型快照清单读取失败：测试注入——本次未初筛，不编造候选' }),
  });
  await assert.rejects(
    fetchJsonWithTimeout('/api/phenotype-candidates', { body: { disease: '肺鳞癌' }, timeoutMs: 1000, fetchImpl: failFetch }),
    (err) => {
      assert.equal(err.code, 'HTTP_ERROR');
      assert.equal(err.status, 502);
      assert.match(err.message, /表型快照清单读取失败/);
      return true;
    }
  );
  const bareFetch = async () => ({ ok: false, status: 500, json: async () => null });
  await assert.rejects(
    fetchJsonWithTimeout('/api/phenotype-candidates', { body: { disease: '肺鳞癌' }, timeoutMs: 1000, fetchImpl: bareFetch }),
    (err) => {
      assert.equal(err.code, 'HTTP_ERROR');
      assert.equal(err.message, 'HTTP 500');
      return true;
    }
  );
});

test('请求④ 调用方取消（弹窗关闭）：以 ABORTED 拒绝，且 fetch 收到已中止信号', async () => {
  const controller = new AbortController();
  let seenSignal = null;
  const hangFetch = (url, init) => {
    seenSignal = init.signal;
    return new Promise(() => {});
  };
  const pending = fetchJsonWithTimeout('/api/phenotype-candidates', {
    body: { disease: '肺鳞癌' },
    timeoutMs: 5000, // 远大于取消时间：确保拒绝来自取消而非超时
    fetchImpl: hangFetch,
    signal: controller.signal,
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort();
  await assert.rejects(pending, (err) => {
    assert.equal(err.code, 'ABORTED');
    return true;
  });
  assert.equal(seenSignal.aborted, true, '取消必须传导到 fetch 的 signal');
});

/* ---------- 在线查重：纯函数（英文名 / 检索式 / 签名 / 填入闸口） ---------- */

test('查重① 英文名提取：括号英文优先；混合名抓拉丁词元；全中文名返回空串', () => {
  assert.equal(englishTermOf('DNA损伤和修复（DNA damage and repair）'), 'DNA damage and repair');
  assert.equal(englishTermOf('BDNF-TrkB信号通路'), 'BDNF-TrkB');
  assert.equal(englishTermOf('组蛋白乙酰化Histone Acetylation'), 'Histone Acetylation');
  assert.equal(englishTermOf('m6A、m6A 甲基化修饰'), 'm6A m6A');
  assert.equal(englishTermOf('R-loop'), 'R-loop');
  assert.equal(englishTermOf('18种细胞死亡'), '');
  assert.equal(englishTermOf('2型糖尿病'), '');
  assert.equal(englishTermOf(''), '');
  assert.equal(englishTermOf(null), '');
});

test('查重② 检索式：疾病英文 AND 表型英文，均限定 Title/Abstract；空词不生成检索式', () => {
  assert.equal(
    recheckQueryOf('type 2 diabetes', 'Mitochondrial dysfunction'),
    '"type 2 diabetes"[Title/Abstract] AND "Mitochondrial dysfunction"[Title/Abstract]'
  );
  assert.equal(recheckQueryOf('a"b', 'c'), '"ab"[Title/Abstract] AND "c"[Title/Abstract]', '双引号必须剥除，防检索式注入');
  assert.equal(recheckQueryOf('', 'AKT'), '', '缺疾病英文不得生成检索式');
  assert.equal(recheckQueryOf('type 2 diabetes', ''), '', '缺表型英文不得生成检索式');
});

test('查重③ 签名：与勾选顺序无关，疾病或任一候选变化即失效', () => {
  const a = recheckSignatureOf('2 型糖尿病', ['B', 'A']);
  const b = recheckSignatureOf('2 型糖尿病', ['A', 'B']);
  assert.equal(a, b, '同一集合不同顺序必须同签名');
  assert.notEqual(a, recheckSignatureOf('2 型糖尿病', ['A']), '增删候选必须换签名');
  assert.notEqual(a, recheckSignatureOf('1 型糖尿病', ['A', 'B']), '疾病变化必须换签名');
});

test('查重④ 填入闸口：未勾选 / 未查重 / 查重中 / 选择已变 / 失败 / 未跑完 都不许填入', () => {
  const signature = recheckSignatureOf('2 型糖尿病', ['A', 'B']);
  const base = { selectedCount: 2, signature };
  assert.deepEqual(phenotypeFillGate({ selectedCount: 0, signature: '' }), { ok: false, reason: '先勾选候选' });
  assert.equal(phenotypeFillGate({ ...base, recheck: { status: 'idle', signature: '' } }).reason, '需先在线查重');
  assert.equal(phenotypeFillGate({ ...base, recheck: { status: 'running', signature } }).reason, '查重进行中');
  assert.equal(
    phenotypeFillGate({ ...base, recheck: { status: 'done', signature: 'stale' } }).reason,
    '选择已变，需重新查重'
  );
  assert.equal(
    phenotypeFillGate({ ...base, recheck: { status: 'failed', signature, error: '请求超时' } }).reason,
    '查重失败：请求超时'
  );
  assert.equal(
    phenotypeFillGate({ ...base, recheck: { status: 'done', signature, pending: 2 } }).reason,
    '还有 2 项未查完'
  );
  assert.equal(
    phenotypeFillGate({ ...base, recheck: { status: 'done', signature, failures: 1 } }).reason,
    '1 项查询失败，不能填入'
  );
  assert.deepEqual(phenotypeFillGate({ ...base, recheck: { status: 'done', signature } }), { ok: true, reason: '' });
  assert.equal(PHENOTYPE_RECHECK_BATCH_TIMEOUT_MS, 30000);
  assert.equal(PHENOTYPE_RECHECK_MAX_ITEMS, 50);
});

/* ---------- /api/phenotype-recheck：成功 / 超时 / 失败 三态 ---------- */

async function withApp(opts, fn) {
  const app = createApp(opts);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    await fn(`http://127.0.0.1:${app.address().port}`);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

async function postRecheck(targetBase, body) {
  const res = await fetch(`${targetBase}/api/phenotype-recheck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

/** eutils 替身：返回固定 count/idlist；url 收集到 seen 里供检索式断言。 */
function fakeEutils({ count = '12', pmids = ['1', '2', '3', '4'], status = 200, delayMs = 0, seen } = {}) {
  return async (url) => {
    if (seen) seen.push(String(url));
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return {
      status,
      text: async () => JSON.stringify({ esearchresult: { count: String(count), idlist: pmids } }),
    };
  };
}

test('查重接口① 成功：逐项实查，检索式=疾病英文 AND 表型英文，pmids 只留前 3', async () => {
  const seen = [];
  await withApp(
    { pubmedFetchImpl: fakeEutils({ seen }), pubmedRateLimitMs: 1 },
    async (base) => {
      const { status, data } = await postRecheck(base, {
        disease: '2 型糖尿病',
        diseaseEn: 'type 2 diabetes',
        items: [{ name: 'DNA损伤和修复（DNA damage and repair）' }, { name: 'AKT', en: 'AKT' }],
      });
      assert.equal(status, 200);
      assert.equal(data.ok, true);
      assert.equal(data.diseaseEn, 'type 2 diabetes');
      assert.equal(data.items.length, 2);
      for (const item of data.items) {
        assert.equal(item.hits, 12);
        assert.deepEqual(item.pmids, ['1', '2', '3'], 'pmids 只留前 3');
        assert.equal(item.error, undefined);
      }
      assert.equal(
        data.items[0].query,
        '"type 2 diabetes"[Title/Abstract] AND "DNA damage and repair"[Title/Abstract]'
      );
      assert.equal(seen.length, 2);
      assert.equal(
        new URL(seen[0]).searchParams.get('term'),
        '"type 2 diabetes"[Title/Abstract] AND "DNA damage and repair"[Title/Abstract]',
        '真正发往 PubMed 的 term 必须与回包检索式一致'
      );
      assert.equal(new URL(seen[0]).searchParams.get('retmax'), '3');
    }
  );
});

test('查重接口② 超时：单条预算可注入，超时回 error 且 hits=null（绝不报 0 命中）', async () => {
  const hangFetch = () => new Promise(() => {}); // 永不返回，也不理会 abort
  await withApp(
    { pubmedFetchImpl: hangFetch, phenotypeRecheckTimeoutMs: 60, pubmedRateLimitMs: 1 },
    async (base) => {
      const { status, data } = await postRecheck(base, {
        disease: '2 型糖尿病',
        diseaseEn: 'type 2 diabetes',
        items: [{ name: 'AKT', en: 'AKT' }],
      });
      assert.equal(status, 200);
      assert.equal(data.items[0].hits, null, '失败必须是 null，不能伪装成 0');
      assert.notEqual(data.items[0].hits, 0);
      assert.match(data.items[0].error, /超时/);
      assert.equal(
        data.items[0].query,
        '"type 2 diabetes"[Title/Abstract] AND "AKT"[Title/Abstract]',
        '失败也要回实际检索式，便于复核'
      );
    }
  );
});

test('查重接口③ 失败与缺英文名：都回 error + hits=null，不混成 0', async () => {
  const seen = [];
  await withApp({ pubmedFetchImpl: fakeEutils({ status: 500, seen }), pubmedRateLimitMs: 1 }, async (base) => {
    const { status, data } = await postRecheck(base, {
      disease: '2 型糖尿病',
      diseaseEn: 'type 2 diabetes',
      items: [{ name: '18种细胞死亡' }, { name: 'AKT', en: 'AKT' }],
    });
    assert.equal(status, 200);
    const missing = data.items.find((item) => item.name === '18种细胞死亡');
    assert.equal(missing.hits, null);
    assert.match(missing.error, /英文名/, '缺英文名必须显式报错');
    assert.equal(missing.query, '', '缺英文名不得生成中文检索式');
    const failed = data.items.find((item) => item.name === 'AKT');
    assert.equal(failed.hits, null);
    assert.match(failed.error, /服务端错误/);
    assert.equal(seen.length, 1, '缺英文名的项不发请求');
  });
});

test('查重接口④ 400：空疾病 / 空 items / 超上限 / 缺疾病英文名', async () => {
  await withApp({ pubmedFetchImpl: fakeEutils(), pubmedRateLimitMs: 1 }, async (base) => {
    const emptyDisease = await postRecheck(base, { disease: '  ', diseaseEn: 'x', items: [{ name: 'AKT' }] });
    assert.equal(emptyDisease.status, 400);
    assert.match(emptyDisease.data.error, /疾病/);
    const emptyItems = await postRecheck(base, { disease: '2 型糖尿病', diseaseEn: 'type 2 diabetes', items: [] });
    assert.equal(emptyItems.status, 400);
    assert.match(emptyItems.data.error, /勾选/);
    const missingEn = await postRecheck(base, {
      disease: '2 型糖尿病',
      items: [{ name: 'AKT' }],
    });
    assert.equal(missingEn.status, 400);
    assert.equal(missingEn.data.code, 'DISEASE_EN_REQUIRED');
    assert.match(missingEn.data.error, /英文名/);
    const tooMany = await postRecheck(base, {
      disease: '2 型糖尿病',
      diseaseEn: 'type 2 diabetes',
      items: Array.from({ length: 51 }, (_, i) => ({ name: `P${i}`, en: `P${i}` })),
    });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.data.error, /50/);
  });
});

test('查重接口⑤ 并发不超过 3；疾病名括号里的英文可兜底 diseaseEn', async () => {
  let active = 0;
  let maxActive = 0;
  const slowFetch = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 40));
    active -= 1;
    return {
      status: 200,
      text: async () => JSON.stringify({ esearchresult: { count: '1', idlist: ['1'] } }),
    };
  };
  await withApp({ pubmedFetchImpl: slowFetch, pubmedRateLimitMs: 5 }, async (base) => {
    const { status, data } = await postRecheck(base, {
      disease: '2 型糖尿病（type 2 diabetes）',
      items: Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, en: `P${i}` })),
    });
    assert.equal(status, 200);
    assert.equal(data.diseaseEn, 'type 2 diabetes', '未传 diseaseEn 时必须从疾病名括号英文兜底');
    assert.equal(data.items.length, 7);
    assert.ok(maxActive <= 3, `同时最多 3 条在飞（实际 ${maxActive}）`);
  });
});
