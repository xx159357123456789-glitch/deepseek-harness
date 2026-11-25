// 售前方案台 · /api/phenotype-recheck 路由守卫测试（2026-11-25 回归修复工单）
// 背景：qa 流式改造重写 serve.mjs 时误删该路由（前端「在线查重」404），且该路由
// 历史上从未进过 git——防再丢守卫就落在这里：路由再被删，本文件必红。
// 契约（按 2026-11-24 首版实测复原，不许改口径）：
//   入参 {disease, diseaseEn?, items:[{name, en?}]}；缺 diseaseEn / items 空 / 超 50 → 400；
//   200 回 {ok, disease, diseaseEn, checkedAt, items:[{name, query, hits, pmids(≤3), error?}]}；
//   检索式 = recheckQueryOf(diseaseEn, en)；单条失败 hits=null + error，绝不报 0 命中。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../serve.mjs';

const SERVE_SOURCE = readFileSync(new URL('../serve.mjs', import.meta.url), 'utf8');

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
function fakeEutils({ count = '12', pmids = ['1', '2', '3', '4'], seen } = {}) {
  return async (url) => {
    if (seen) seen.push(String(url));
    return {
      status: 200,
      text: async () => JSON.stringify({ esearchresult: { count: String(count), idlist: pmids } }),
    };
  };
}

test('守卫⑤ serve.mjs 必须注册 POST /api/phenotype-recheck（路由再被删即红）', () => {
  assert.match(
    SERVE_SOURCE,
    /url === '\/api\/phenotype-recheck' && req\.method === 'POST'/,
    'serve.mjs 丢了 /api/phenotype-recheck 路由——在线查重会 404，禁止再删'
  );
});

test('① 缺 diseaseEn（疾病名也无英文可兜底）→ 400 DISEASE_EN_REQUIRED', async () => {
  await withApp({ pubmedFetchImpl: fakeEutils(), pubmedRateLimitMs: 1 }, async (base) => {
    const missing = await postRecheck(base, { disease: '2 型糖尿病', items: [{ name: 'AKT' }] });
    assert.equal(missing.status, 400);
    assert.equal(missing.data.code, 'DISEASE_EN_REQUIRED');
    assert.match(missing.data.error, /英文名/);
  });
});

test('② items 空 → 400', async () => {
  await withApp({ pubmedFetchImpl: fakeEutils(), pubmedRateLimitMs: 1 }, async (base) => {
    const empty = await postRecheck(base, {
      disease: '2 型糖尿病',
      diseaseEn: 'type 2 diabetes',
      items: [],
    });
    assert.equal(empty.status, 400);
    assert.match(empty.data.error, /勾选/);
  });
});

test('③ items 超 50 → 400', async () => {
  await withApp({ pubmedFetchImpl: fakeEutils(), pubmedRateLimitMs: 1 }, async (base) => {
    const tooMany = await postRecheck(base, {
      disease: '2 型糖尿病',
      diseaseEn: 'type 2 diabetes',
      items: Array.from({ length: 51 }, (_, i) => ({ name: `P${i}`, en: `P${i}` })),
    });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.data.error, /50/);
  });
});

test('④ mock fetch 下 200 且字段齐全：逐项实查、检索式正确、pmids 最多 3、无 error 键', async () => {
  const seen = [];
  await withApp({ pubmedFetchImpl: fakeEutils({ seen }), pubmedRateLimitMs: 1 }, async (base) => {
    const { status, data } = await postRecheck(base, {
      disease: '2 型糖尿病',
      diseaseEn: 'type 2 diabetes',
      items: [
        { name: '线粒体功能紊乱（Mitochondrial dysfunction）' },
        { name: 'AKT', en: 'AKT' },
        { name: 'X', en: 'X' },
        { name: 'Y', en: 'Y' },
      ],
    });
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.disease, '2 型糖尿病');
    assert.equal(data.diseaseEn, 'type 2 diabetes');
    assert.match(data.checkedAt, /^\d{4}-\d{2}-\d{2}T/, 'checkedAt 必须是 ISO 时间戳');
    assert.equal(data.items.length, 4);
    for (const item of data.items) {
      assert.equal(typeof item.name, 'string');
      assert.equal(item.hits, 12);
      assert.ok(Array.isArray(item.pmids) && item.pmids.length <= 3, 'pmids 最多 3 条');
      assert.equal(item.error, undefined, '成功项不得带 error 键');
    }
    assert.deepEqual(data.items[0].pmids, ['1', '2', '3']);
    // 候选名括号英文兜底：检索式 = "疾病英文"[Title/Abstract] AND "表型英文"[Title/Abstract]
    assert.equal(
      data.items[0].query,
      '"type 2 diabetes"[Title/Abstract] AND "Mitochondrial dysfunction"[Title/Abstract]'
    );
    assert.equal(data.items[1].query, '"type 2 diabetes"[Title/Abstract] AND "AKT"[Title/Abstract]');
    // 真正发往 PubMed 的检索式必须与回包一致
    assert.equal(seen.length, 4);
    assert.equal(new URL(seen[0]).searchParams.get('term'), data.items[0].query);
    assert.equal(new URL(seen[0]).searchParams.get('retmax'), '3');
  });
});
