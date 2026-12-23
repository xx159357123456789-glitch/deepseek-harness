/* 工单（英文名同行 + 活动标签筛选）——测试
   覆盖：英文名宿主配对纯函数（用全量勘察的真实 docx 语句）、伴随计划/配对、
   /api/companion-fields 实扫、台账加载/降级、/api/activity-tags 计数对齐、
   filterTemplates 标签归属模式、optionLabels 计数直显。 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, loadFeishuLedger, ledgerTagMap, scanCompanions, normalizeSchemeName, buildAdmission, draftPrompt, parseDraft, AI_DRAFT_TIMEOUT_MS, FAERS_QUERY_TIMEOUT_MS } from '../serve.mjs';
import { QaConfigError } from '../qa-engine/llm.mjs';
import {
  COMPANION_MARKER,
  yingwenHostsOfDocText,
  companionPlanOf,
  companionPairOf,
  filterTemplates,
  optionLabels,
  paramCellsOf,
} from '../app.js';

const manifest = JSON.parse(
  readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
);
// 台账资产锚定 import.meta.url（cwd 无关，防跨目录运行误判）
const LEDGER = fileURLToPath(new URL('../../assets/scheme/feishu-ledger.json', import.meta.url));

/* ---------- 一、英文名宿主配对（纯函数，语料取自 2026-11-23 全量勘察实文） ---------- */

test('①① yingwenHostsOfDocText：六类真实形态的宿主推导', () => {
  assert.deepEqual(
    yingwenHostsOfDocText('疾病：{{疾病1}}（[英文名]）与{{疾病2}}（[英文名]）GEO数据集'),
    ['疾病1', '疾病2'],
    '双疾病方案：两处各跟各的疾病'
  );
  assert.deepEqual(
    yingwenHostsOfDocText('2、研究人群：{{疾病}}（[英文名]）3、纳入标准'),
    ['疾病'],
    'MIMIC：括注形态'
  );
  assert.deepEqual(
    yingwenHostsOfDocText('疾病：{{疾病}}[英文名]药物：{{中药}}[英文名]注意'),
    ['疾病', '中药'],
    '网药-中药：无括号直跟形态'
  );
  assert.deepEqual(
    yingwenHostsOfDocText(
      '药物：{{药物}}[英文名]参考文献：PMID:39793999数据来源FAERS数据库去重处理按照建议去除重复报告药物筛选使用商品名[英文名]和通用名[英文名]检索'
    ),
    ['药物', null, null],
    'FAERS：首处有宿主，商品名/通用名两处无宿主'
  );
  assert.deepEqual(
    yingwenHostsOfDocText('{{疾病}}[英文名]：[数据集]OpenGWAS：{{疾病}}[英文名][id][id]'),
    ['疾病', '疾病'],
    '双疾病MR：同一宿主多处出现'
  );
  assert.deepEqual(yingwenHostsOfDocText('商品名[英文名]'), [null], '无宿主出现点');
  assert.deepEqual(
    yingwenHostsOfDocText('{{疾病}}间隔文字过长——'.padEnd(80, '长') + '[英文名]'),
    [null],
    '宿主超出 60 字符窗口 → 无宿主'
  );
  assert.deepEqual(
    yingwenHostsOfDocText('{{疾病}}abc[英文名]'),
    [null],
    '宿主与标记之间有普通文字 → 不配'
  );
  assert.equal(COMPANION_MARKER, '[英文名]');
});

test('①② companionPlanOf：首宿主/去重宿主/出现点数如实披露；全空 → null', () => {
  assert.deepEqual(companionPlanOf(['疾病1', '疾病2']), {
    marker: '[英文名]',
    host: '疾病1',
    hosts: ['疾病1', '疾病2'],
    spots: 2,
  });
  assert.deepEqual(companionPlanOf(['疾病', '疾病', '疾病']), {
    marker: '[英文名]',
    host: '疾病',
    hosts: ['疾病'],
    spots: 3,
  });
  assert.deepEqual(companionPlanOf(['药物', null, null]), {
    marker: '[英文名]',
    host: '药物',
    hosts: ['药物'],
    spots: 3,
  });
  assert.equal(companionPlanOf([]), null);
  assert.equal(companionPlanOf([null, null]), null);
  assert.equal(companionPlanOf(undefined), null);
});

test('①③ companionPairOf：宿主格与标记格配成对；宿主格缺失 → null（独立行兜底）', () => {
  const cells = [
    { key: 'p0.疾病', param: '疾病' },
    { key: 'p1.[英文名]', param: '[英文名]' },
  ];
  const pair = companionPairOf(cells, companionPlanOf(['疾病']));
  assert.equal(pair.hostCell.key, 'p0.疾病');
  assert.equal(pair.markerCell.key, 'p1.[英文名]');
  assert.equal(companionPairOf([{ key: 'a', param: '疾病' }], companionPlanOf(['疾病'])), null, '缺标记格');
  assert.equal(companionPairOf(cells, companionPlanOf([null])), null, '无宿主计划');
  assert.equal(companionPairOf(cells, null), null);
});

/* ---------- 二、/api/companion-fields 实扫 ---------- */

let server;
let base;
before(async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('②① /api/companion-fields：实扫配到宿主；代表模板的多计划形状与全量宿主∈curlyVars 不变式', async () => {
  const res = await fetch(base + '/api/companion-fields');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  const c = body.companions;
  assert.ok(Object.keys(c).length >= 40, `49 份含英文标记模板应几乎全部配到宿主：实配 ${Object.keys(c).length}`);
  // 拆 key（工单 2026-11-26）：形状 {plans:[…]}；旧名 [英文名] 按正文推导，语义标记按登记簿
  assert.deepEqual(c['MIMIC/4+MIMIC回顾性研究'], {
    plans: [{ marker: '[英文名]', host: '疾病', hosts: ['疾病'], spots: 1 }],
  });
  // 双疾病已拆 key：疾病 1/2 位各用独立语义标记，各自一格一值（不再同值填两处）；
  // 登记簿宿主「疾病」在该模板未登记 → 回退正文推导宿主 疾病1（保证表单有宿主格可挂）
  assert.deepEqual(c['转录组/非肿瘤/3+双疾病方案'], {
    plans: [
      { marker: '[疾病英文名]', host: '疾病1', hosts: ['疾病1'], spots: 1 },
      { marker: '[疾病2英文名]', host: '疾病2', hosts: ['疾病2'], spots: 1 },
    ],
  });
  assert.deepEqual(c['14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY'], {
    plans: [{ marker: '[药物英文名]', host: '药物', hosts: ['药物'], spots: 1 }],
  });
  // 不变式一：每条计划的宿主必须是该模板登记的 curlyVar 之一（form 里必有宿主格可挂）
  for (const [tid, entry] of Object.entries(c)) {
    const t = manifest.find((x) => x.id === tid);
    assert.ok(t, `伴随计划模板应存在：${tid}`);
    for (const plan of entry.plans) {
      assert.ok((t.curlyVars || []).includes(plan.host), `宿主应在 curlyVars 内：${tid} → ${plan.host}`);
    }
  }
  // 不变式二：语义标记的宿主必须与登记簿一致；登记簿宿主未在该模板登记时（双疾病
  // 模板疾病位实为 {{疾病1}}）按正文推导宿主，宿主仍必须是已登记 curlyVar
  const REGISTRY = {
    '[疾病英文名]': '疾病',
    '[疾病2英文名]': '疾病2',
    '[表型英文名]': '表型',
    '[肿瘤英文名]': '肿瘤',
    '[毒物英文名]': '毒物',
    '[中药英文名]': '中药',
    '[药物英文名]': '药物',
  };
  for (const [tid, entry] of Object.entries(c)) {
    const t = manifest.find((x) => x.id === tid);
    for (const plan of entry.plans) {
      if (!REGISTRY[plan.marker]) continue;
      const registryDeclared = (t.curlyVars || []).includes(REGISTRY[plan.marker]);
      if (registryDeclared) {
        assert.equal(plan.host, REGISTRY[plan.marker], `语义标记宿主应与登记簿一致：${tid} → ${plan.marker}`);
      } else {
        assert.ok(
          (t.curlyVars || []).includes(plan.host),
          `回退宿主应是已登记 curlyVar：${tid} → ${plan.marker} → ${plan.host}`
        );
      }
      assert.equal(plan.spots >= 1, true, `spots 至少 1：${tid} → ${plan.marker}`);
    }
  }
});

test('②② scanCompanions 与 paramCellsOf 同口径：宿主格在清单里确实成格', () => {
  const { map } = scanCompanions(manifest);
  for (const [tid, entry] of Object.entries(map)) {
    const t = manifest.find((x) => x.id === tid);
    const cells = paramCellsOf(t);
    for (const plan of entry.plans) {
      assert.ok(
        cells.some((c) => c.param === plan.host) && cells.some((c) => c.param === plan.marker),
        `宿主与标记格都应存在：${tid} → ${plan.marker}`
      );
    }
  }
});

/* ---------- 三、飞书台账加载与 /api/activity-tags ---------- */

test('③① loadFeishuLedger：真台账可用（行数/可用行数从台账快照现算，不随快照漂移）；缺失/坏 JSON 降级不崩', () => {
  // 2026-12-02 去快照锚（同 ③③ 工单 2026-11-25 模式）：真台账合法增长（207→237）不再打红测试，
  // 期望值按台账快照现算；>=1 钉住「真台账非空可用」的合法状态。
  const raw = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const snapshotRows = Array.isArray(raw.rows) ? raw.rows : [];
  const usableRows = snapshotRows.filter(
    (r) => r && typeof r.fileName === 'string' && Array.isArray(r.activityTags)
  );
  const real = loadFeishuLedger(LEDGER);
  assert.equal(real.exists, true);
  assert.equal(real.rowCount, raw.rowCount || snapshotRows.length, '台账总行数=快照记录（现算）');
  assert.equal(real.rows.length, usableRows.length, '可用行=有文件名且有标签数组的行（现算）');
  assert.ok(real.rows.length >= 1, `真台账至少 1 行可用（现算 ${real.rows.length}）`);
  assert.ok(real.fetchedAt);
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-test-'));
  try {
    const missing = loadFeishuLedger(path.join(tmp, 'no.json'));
    assert.equal(missing.exists, false);
    assert.ok(missing.reason.includes('文件缺失'));
    const badPath = path.join(tmp, 'bad.json');
    writeFileSync(badPath, '{oops');
    assert.equal(loadFeishuLedger(badPath).exists, false);
    const emptyPath = path.join(tmp, 'empty.json');
    writeFileSync(emptyPath, '{"rows": []}');
    assert.equal(loadFeishuLedger(emptyPath).exists, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('③② ledgerTagMap 纯函数：归一匹配（[]后缀/扩展名归一），未对上行不计入，计数=模板数', () => {
  const rows = [
    // 验收锚点：台账 [] 后缀形态 ↔ 清单 .docx 形态，归一后同套路
    { fileName: '4+MIMIC回顾性研究[28DAY][v11月]', activityTags: ['双十一', '常驻-分类目录'], categories: ['MIMIC数据库'] },
    { fileName: '4+MIMIC回顾性研究.docx', activityTags: ['双十一'], categories: [] }, // 精确名归一到同键
    { fileName: '不在清单里的方案-0901活动.docx', activityTags: ['0901'], categories: ['单细胞'] }, // 台账独有行：跳过
    {
      fileName: '20250625-5+肿瘤-网络药理学+WGCNA+机器学习.docx',
      activityTags: [],
      categories: ['网络药理学', 'AI'],
    },
  ];
  const { tags, tagsById, matchedTemplates } = ledgerTagMap(rows, manifest);
  // 并列计数按码点序（locale 无关）：双十一(U+53CC) < 常驻-分类目录(U+5E38)；同一模板两行标签去重合并
  assert.deepEqual(tags, [
    { label: '双十一', count: 1 },
    { label: '常驻-分类目录', count: 1 },
  ]);
  assert.deepEqual(tagsById['MIMIC/4+MIMIC回顾性研究'], ['双十一', '常驻-分类目录']);
  // 工单补充：套路大类列同口径（field 可选）
  const cats = ledgerTagMap(rows, manifest, 'categories');
  assert.deepEqual(
    cats.tags.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)),
    [
      { label: 'AI', count: 1 },
      { label: 'MIMIC数据库', count: 1 },
      { label: '网络药理学', count: 1 },
    ]
  );
  assert.deepEqual(
    cats.tagsById['14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习'],
    ['网络药理学', 'AI']
  );
  assert.equal(
    matchedTemplates,
    1,
    'activityTags 视角：有标签的模板=MIMIC 一个（网络药理学行 activityTags 为空不入计）'
  );
  assert.equal(cats.matchedTemplates, 2, 'categories 视角：MIMIC + 网络药理学两个模板');
});

/* 台账派生期望（工单 2026-11-25：真台账测试去快照锚）——期望值从台账快照现算，台账更新不再打红测试；
   下限 >=2 钉住「至少两条标准化行在库」的合法状态。准入口径与 serve.mjs buildAdmission 同一规则：
   仅 standardized=true 的行、归一匹配清单文件名、同名多登记按同键全部准入。 */
function deriveAdmissionFromLedger(rows) {
  const byNorm = new Map();
  for (const t of manifest) {
    const k = normalizeSchemeName(t.fileName);
    if (!k) continue;
    if (!byNorm.has(k)) byNorm.set(k, []);
    byNorm.get(k).push(t.id);
  }
  const admitted = new Set();
  let standardizedRows = 0;
  for (const r of rows || []) {
    if (!r.standardized) continue;
    standardizedRows += 1;
    for (const tid of byNorm.get(normalizeSchemeName(r.fileName)) || []) admitted.add(tid);
  }
  return { standardizedRows, admittedIds: [...admitted].sort() };
}

test('③③ /api/activity-tags：真台账——准入门禁只放行标准化行（期望值从台账快照现算，不随快照漂移）', async () => {
  const ledger = loadFeishuLedger(LEDGER);
  const derived = deriveAdmissionFromLedger(ledger.rows);
  assert.ok(derived.standardizedRows >= 2, `台账至少 2 行标准化（现算 ${derived.standardizedRows}）`);
  const res = await fetch(base + '/api/activity-tags');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.available, true);
  assert.equal(body.source, 'feishu-ledger');
  assert.equal(body.ledgerRows, ledger.rowCount, '行数=台账快照实际行数（不硬编码）');
  // 用户裁定（2026-11-23）：仅台账标准化行可进 STEP1 → standardizedRows = 台账 standardized=true 实际条数
  // （工单 2026-11-25 去快照锚：不再写死「2」，台账更新不再打红测试；>=2 钉住合法状态）
  assert.equal(body.standardizedRows, derived.standardizedRows);
  assert.deepEqual(body.admittedIds, derived.admittedIds, 'STEP1 准入=标准化行归一命中的清单模板（从台账现算）');
  const manifestIds = new Set(manifest.map((x) => x.id));
  for (const tid of body.admittedIds) assert.ok(manifestIds.has(tid), `准入模板应在清单内：${tid}`);

  // 选项=台账全量值域（并入指令 2026-11-23：不随准入收窄）；计数=当前显示（准入）模板含该值数量；
  // 排序=次数降序+并列码点序。期望值经 ledgerTagMap+台账值域现算（去快照锚），不硬编码标签个数与具体计数。
  const admittedManifest = manifest.filter((t) => derived.admittedIds.includes(t.id));
  const expTags = ledgerTagMap(ledger.rows, admittedManifest, 'activityTags');
  const expCats = ledgerTagMap(ledger.rows, admittedManifest, 'categories');
  const expectedDomainView = (countMap, field) => {
    const domain = new Set();
    for (const r of ledger.rows) {
      for (const v of r[field] || []) {
        const s = String(v || '').trim();
        if (s) domain.add(s);
      }
    }
    return [...domain]
      .map((label) => ({ label, count: countMap.get(label) || 0 }))
      .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  };
  assert.deepEqual(
    body.tags,
    expectedDomainView(new Map(expTags.tags.map((x) => [x.label, x.count])), 'activityTags'),
    '标签=台账全量值域+准入计数+降序码点序（现算）'
  );
  assert.deepEqual(
    body.categories,
    expectedDomainView(new Map(expCats.tags.map((x) => [x.label, x.count])), 'categories'),
    '套路大类=台账全量值域+准入计数（现算）'
  );
  assert.deepEqual(body.tagsById, expTags.tagsById, '标签归属=准入模板×台账行（现算）');
  assert.equal(body.matchedTemplates, expTags.matchedTemplates, '匹配模板数=归一命中的准入模板数（现算）');
  assert.ok(body.matchedTemplates >= 1, '标准化行至少命中 1 个清单模板');
});

test('③④ /api/activity-tags 降级：台账不可用 → available:false（前端维持数据方向）', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-degrade-'));
  try {
    const app = createApp({ feishuLedgerPath: path.join(tmp, 'no-ledger.json') });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${app.address().port}/api/activity-tags`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.available, false);
      assert.equal(body.source, 'fallback');
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('③⑤ /api/activity-tags 注入小台账：计数只数对上的清单模板；未标准化行→准入空', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-fixture-'));
  try {
    const fp = path.join(tmp, 'ledger.json');
    writeFileSync(
      fp,
      JSON.stringify({
        fetchedAt: '2026-11-23T00:00:00Z',
        rowCount: 2,
        rows: [
          {
            fileName: '4+MIMIC回顾性研究.docx',
            activityTags: ['双十一'],
            standardized: true,
            customer: '张三',
            workload: '4',
            productName: 'MIMIC回顾性研究',
          },
          { fileName: '不存在.docx', activityTags: ['双十一', '双十一', '国庆套路'] },
        ],
      })
    );
    const app = createApp({ feishuLedgerPath: fp });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${app.address().port}/api/activity-tags`);
      const body = await res.json();
      assert.equal(body.available, true);
      // 选项=台账全量值域（双十一+国庆套路），计数按准入模板：双十一(1)、国庆套路(0) 可选但零命中
      assert.deepEqual(body.tags, [
        { label: '双十一', count: 1 },
        { label: '国庆套路', count: 0 },
      ]);
      assert.deepEqual(body.tagsById, { 'MIMIC/4+MIMIC回顾性研究': ['双十一'] });
      assert.deepEqual(body.admittedIds, ['MIMIC/4+MIMIC回顾性研究'], '标准化行才准入');
      // STEP3 文件名默认值数据源（并入指令 2026-11-23）：归一匹配行的客户/工作量/产品名
      assert.deepEqual(body.ledgerMatches, {
        'MIMIC/4+MIMIC回顾性研究': {
          customer: '张三',
          workload: '4',
          productName: 'MIMIC回顾性研究',
          matchedFile: '4+MIMIC回顾性研究.docx',
        },
      });
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('③⑥ /api/activity-tags 注入全未标准化台账：准入空 → 计数与准入双空（如实执行裁定）', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-nostd-'));
  try {
    const fp = path.join(tmp, 'ledger.json');
    writeFileSync(
      fp,
      JSON.stringify({
        fetchedAt: '2026-11-23T00:00:00Z',
        rowCount: 1,
        rows: [{ fileName: '4+MIMIC回顾性研究[28DAY][v11月]', activityTags: ['28DAY'], standardized: false }],
      })
    );
    const app = createApp({ feishuLedgerPath: fp });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${app.address().port}/api/activity-tags`);
      const body = await res.json();
      assert.equal(body.available, true);
      assert.deepEqual(body.admittedIds, [], '未标准化 → 不准入');
      assert.deepEqual(body.tags, [{ label: '28DAY', count: 0 }], '选项仍在（全量值域），0 计数如实');
      assert.deepEqual(body.categories, []);
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------- 三·补、归一匹配与准入（纯函数，台账真实形态抽例） ---------- */

test('③⑦ normalizeSchemeName：台账销售变体形态全谱归一', () => {
  const n = normalizeSchemeName;
  // 验收锚点（MIMIC 行）
  assert.equal(n('4+MIMIC回顾性研究[28DAY][v11月]'), '4+MIMIC回顾性研究');
  assert.equal(n('4+MIMIC回顾性研究.docx'), '4+MIMIC回顾性研究');
  // 618 价格前缀
  assert.equal(
    n('618-3.8w（活动价2.8w）-MIMIC数据库挖掘-回顾性关联研究-二级人群分层.docx'),
    'MIMIC数据库挖掘-回顾性关联研究-二级人群分层'
  );
  assert.equal(n('(618活动5.8w)6.8W-套路1.docx'), '套路1');
  // 日期-客户名-前缀
  assert.equal(n('20250912-Shine-骨关节炎的10+孟德尔多组学方案-0901活动.docx'), '骨关节炎的10+孟德尔多组学方案');
  assert.equal(n('20250910-生煎包-未分化甲状腺癌10+AI 药物设计方案.docx'), '未分化甲状腺癌10+AI 药物设计方案');
  assert.equal(n('20251024-Lcccccc-AD+PD+双疾病+MR+毒理学-5+方案.docx'), 'AD+PD+双疾病+MR+毒理学-5+方案');
  // 裸日期前缀 / 活动尾缀 / 版本尾缀
  assert.equal(n('20250506缺血性卒中-MR 5+毒理学方案.docx'), '缺血性卒中-MR 5+毒理学方案');
  assert.equal(n('6+肿瘤转录组+单细胞+药物预测+分子对接-0901直播间套路.docx'), '6+肿瘤转录组+单细胞+药物预测+分子对接');
  assert.equal(n('非肿瘤4+方案24.11.6.docx'), '非肿瘤4+方案');
  // 幂等：清单标准化名归一不变
  assert.equal(n('14天文献计量学1档2.8w.docx'), '14天文献计量学1档2.8w');
  assert.equal(n(''), '');
});

test('③⑧ buildAdmission：真台账+真清单 → 准入=标准化行归一命中（期望从台账现算，不随快照漂移）', () => {
  const ledger = loadFeishuLedger(LEDGER);
  const admission = buildAdmission(ledger.rows, manifest);
  const derived = deriveAdmissionFromLedger(ledger.rows);
  // 工单 2026-11-25 去快照锚：标准化行数=台账 standardized=true 实际条数（不写死「2」），下限 >=2
  assert.equal(admission.standardizedRows, derived.standardizedRows, '标准化行数=台账实际条数');
  assert.ok(derived.standardizedRows >= 2, `至少 2 行标准化（现算 ${derived.standardizedRows}）`);
  assert.deepEqual(admission.admittedIds, derived.admittedIds, '准入=标准化行归一命中的模板（从台账现算）');
  assert.equal(admission.total, manifest.length);
  // 对齐统计（归一口径，供回执）：全部台账行 vs 清单（含 4 对同名登记；键数动态口径不硬编码）
  const byNorm = new Map();
  for (const t of manifest) {
    const k = normalizeSchemeName(t.fileName);
    if (!byNorm.has(k)) byNorm.set(k, []);
    byNorm.get(k).push(t.id);
  }
  // 归一键数=清单条数-同名登记重复数（动态口径，不硬编码——清单随转正/新增演进）
  const dupGroups = [...byNorm.values()].filter((ids) => ids.length > 1);
  const dupExtra = dupGroups.reduce((s, ids) => s + ids.length - 1, 0);
  assert.equal(
    byNorm.size + dupExtra,
    manifest.length,
    `每条清单都应归一到键：键 ${byNorm.size} + 重复 ${dupExtra} = 条数 ${manifest.length}`
  );
  assert.ok(dupGroups.every((ids) => ids.every((id) => id.startsWith('单细胞/'))), '同名重复仅出现在单细胞肿瘤/非肿瘤成对登记');
  assert.deepEqual(byNorm.get('4+MIMIC回顾性研究'), ['MIMIC/4+MIMIC回顾性研究'], 'MIMIC 键无碰撞');
  const matchedRows = ledger.rows.filter((r) => byNorm.has(normalizeSchemeName(r.fileName)));
  assert.ok(
    matchedRows.length > 9,
    `归一口径对齐应优于文件名精确口径的 9 行（实况 ${matchedRows.length} 行）`
  );
  // 未标准化/无台账行命中的模板一律不在准入集（全量遍历清单，替代旧的单点断言）
  const stdNorms = new Set(
    ledger.rows.filter((r) => r.standardized).map((r) => normalizeSchemeName(r.fileName))
  );
  for (const t of manifest) {
    if (!stdNorms.has(normalizeSchemeName(t.fileName))) {
      assert.ok(
        !admission.admittedIds.includes(t.id),
        `无标准化行命中的模板不得准入：${t.id}`
      );
    }
  }
});

/* ---------- ③⑨ 网页「刷新台账」按钮的后端（2026-11-24 业主裁定 A+B） ---------- */

function ledgerRowOf(fileName, standardized) {
  return {
    recordId: 'r-' + fileName,
    templateId: null,
    fileName,
    posterName: null,
    categories: ['MIMIC数据库'],
    activityTags: ['28DAY'],
    saleStatus: null,
    standardized,
    workload: null,
    productName: null,
    customer: null,
  };
}

test('③⑨ POST /api/sync-ledger：注入假拉取 → 落盘快照并重建准入（不重启即生效）', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-sync-'));
  try {
    const out = path.join(tmp, 'ledger.json');
    // 起始快照：该行未标准化 → 准入空
    writeFileSync(
      out,
      JSON.stringify({
        fetchedAt: '2026-01-01T00:00:00.000Z',
        rowCount: 1,
        rows: [ledgerRowOf('4+MIMIC回顾性研究[28DAY][v11月]', false)],
      }),
      'utf8'
    );
    let calls = 0;
    const app = createApp({
      feishuLedgerPath: out,
      outputDir: mkdtempSync(path.join(tmpdir(), 'ledger-sync-out-')),
      ledgerSync: async ({ outPath }) => {
        calls += 1;
        const ledger = {
          fetchedAt: '2026-11-24T00:00:00.000Z',
          rowCount: 1,
          rows: [ledgerRowOf('4+MIMIC回顾性研究[28DAY][v11月]', true)],
        };
        writeFileSync(outPath, JSON.stringify(ledger), 'utf8');
        return ledger;
      },
    });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const b = `http://127.0.0.1:${app.address().port}`;
    try {
      const before = await fetch(b + '/api/activity-tags').then((r) => r.json());
      assert.deepEqual(before.admittedIds, [], '刷新前：未标准化 → 准入空');

      const res = await fetch(b + '/api/sync-ledger', { method: 'POST' });
      assert.equal(res.status, 200, '刷新应 200');
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.rowCount, 1);
      assert.equal(body.standardizedRows, 1, '刷新后标准化行 = 1');
      assert.deepEqual(body.admittedIds, ['MIMIC/4+MIMIC回顾性研究']);
      assert.equal(calls, 1, '假拉取被调用恰好 1 次');

      const afterTags = await fetch(b + '/api/activity-tags').then((r) => r.json());
      assert.deepEqual(afterTags.admittedIds, ['MIMIC/4+MIMIC回顾性研究'], '新口径立刻生效，无需重启');
      assert.equal(afterTags.fetchedAt, '2026-11-24T00:00:00.000Z', '时间戳取新快照');

      // 冷却：紧接着再点 → 429
      const again = await fetch(b + '/api/sync-ledger', { method: 'POST' });
      assert.equal(again.status, 429, '3 秒冷却内重复刷新应被拒');
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('③⑩ POST /api/sync-ledger：拉取失败 → 502 且旧口径保留（不清空、不假装成功）', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ledger-sync-fail-'));
  try {
    const out = path.join(tmp, 'ledger.json');
    writeFileSync(
      out,
      JSON.stringify({
        fetchedAt: '2026-01-01T00:00:00.000Z',
        rowCount: 1,
        rows: [ledgerRowOf('4+MIMIC回顾性研究[28DAY][v11月]', true)],
      }),
      'utf8'
    );
    const app = createApp({
      feishuLedgerPath: out,
      outputDir: mkdtempSync(path.join(tmpdir(), 'ledger-sync-fail-out-')),
      ledgerSync: async () => {
        throw new Error('凭证文件不可读：模拟');
      },
    });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const b = `http://127.0.0.1:${app.address().port}`;
    try {
      const res = await fetch(b + '/api/sync-ledger', { method: 'POST' });
      assert.equal(res.status, 502);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /凭证文件不可读/);
      const tags = await fetch(b + '/api/activity-tags').then((r) => r.json());
      assert.deepEqual(tags.admittedIds, ['MIMIC/4+MIMIC回顾性研究'], '失败后旧口径保留');
      assert.equal(tags.fetchedAt, '2026-01-01T00:00:00.000Z', '旧快照时间戳不变');
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------- 四、前端纯函数：标签过滤与计数直显 ---------- */

test('④① filterTemplates：标签/大类/准入三重过滤；不传时老语义逐字节不变', () => {
  const list = [
    { id: 'a', fileName: '甲.docx', curlyVars: [], userMarkers: [], aiMarkers: [] },
    { id: 'b', fileName: '乙MIMIC.docx', curlyVars: [], userMarkers: [], aiMarkers: [] },
  ];
  const tagged = filterTemplates(list, { source: '双十一', tagsById: { a: ['双十一'] } });
  assert.deepEqual(tagged.map((t) => t.id), ['a'], '标签归属：b 文本含 MIMIC 但无标签 → 不命中');
  const legacy = filterTemplates(list, { source: 'MIMIC' });
  assert.deepEqual(legacy.map((t) => t.id), ['b'], '老语义：文本包含照旧');
  assert.equal(filterTemplates(list, { source: 'all', tagsById: { a: ['双十一'] } }).length, 2);
  // 工单补充：研究类型=套路大类归属模式；老关键词语义（matchCategory）不传时照旧
  const catted = filterTemplates(list, { type: '单细胞', categoriesById: { b: ['单细胞'] } });
  assert.deepEqual(catted.map((t) => t.id), ['b'], '大类归属：按 categoriesById 精确命中');
  const kwType = filterTemplates(
    [
      { id: 'b', fileName: '乙.docx', curlyVars: ['孟德尔'], userMarkers: [], aiMarkers: [] },
    ],
    { type: 'mr' }
  );
  assert.deepEqual(kwType.map((t) => t.id), ['b'], '老关键词语义不回退');
  // 准入门禁（用户裁定）：admittedIds 之外的模板一律不显示，且与标签/大类过滤取交集
  const gated = filterTemplates(list, { admittedIds: ['a'] });
  assert.deepEqual(gated.map((t) => t.id), ['a'], '门禁：b 不在准入集 → 不显示（即便文本命中）');
  const gatedCombo = filterTemplates(list, {
    admittedIds: ['a'],
    source: '双十一',
    tagsById: { a: ['双十一'], b: ['双十一'] },
    type: '单细胞',
    categoriesById: { a: ['单细胞'], b: ['单细胞'] },
  });
  assert.deepEqual(gatedCombo.map((t) => t.id), ['a'], '门禁 ∩ 标签 ∩ 大类');
  assert.equal(
    filterTemplates(list, {
      admittedIds: ['a', 'b'],
      source: '双十一',
      tagsById: { a: ['双十一'], b: ['双十一'] },
    }).length,
    2,
    '双准入双标签 → 都显示'
  );
  assert.equal(filterTemplates(list, { type: 'all', categoriesById: { b: ['单细胞'] } }).length, 2);
  // 并入指令：0 计数标签仍可选，选中无匹配 → 空结果（诚实行为，不隐藏选项）
  assert.deepEqual(
    filterTemplates(list, { source: '国庆套路', tagsById: { a: ['双十一'] } }),
    [],
    '无模板携带该标签 → 空结果'
  );
});

test('④② optionLabels：带 count 的选项直显 N（标签口径）；无 count 的老选项不变', () => {
  assert.deepEqual(optionLabels([{ key: '双十一', label: '双十一', count: 6 }], []), ['双十一(6)']);
  assert.deepEqual(optionLabels([{ key: 'x', label: '零计数', count: 0 }], []), ['零计数(0)']);
  assert.deepEqual(optionLabels([{ key: 'all', label: '全部', count: 99 }], []), ['全部']);
  const legacy = optionLabels([{ key: 'MIMIC', label: 'MIMIC' }], [
    { id: 'x', fileName: 'MIMIC方案.docx', curlyVars: [], userMarkers: [], aiMarkers: [] },
  ]);
  assert.deepEqual(legacy, ['MIMIC']);
});

/* ---------- 五、英文名 AI 起草（工单：伴随行接通 AI） ---------- */

test('⑤① draftPrompt：系统约束「只输出英文」+ 用户消息带宿主值与字段名', () => {
  const msgs = draftPrompt('脓毒症', '疾病');
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.ok(msgs[0].content.includes('只输出英文'), '系统提示必须约束只输出英文');
  assert.ok(msgs[0].content.includes('医学标准命名'));
  assert.equal(msgs[1].role, 'user');
  assert.ok(msgs[1].content.includes('脓毒症'), '用户消息含宿主值');
  assert.ok(msgs[1].content.includes('疾病'), '用户消息含宿主参数名');
  // kind 缺省兜底「术语」
  assert.ok(draftPrompt('阿司匹林', '').at(-1).content.includes('术语'));
  assert.ok(draftPrompt('阿司匹林', undefined).at(-1).content.includes('阿司匹林'));
});

test('⑤② parseDraft 矩阵：合格英文放行；引号/标签/句号剥净；含中文/空/超长拒绝', () => {
  assert.deepEqual(parseDraft('Sepsis'), { ok: true, draft: 'Sepsis' });
  assert.deepEqual(parseDraft('"Sepsis"'), { ok: true, draft: 'Sepsis' }, '引号剥净');
  assert.deepEqual(parseDraft('“Sepsis”\n（注：以上为翻译）'), { ok: true, draft: 'Sepsis' }, '多行取首行+引号剥净');
  assert.deepEqual(parseDraft('英文名：Sepsis'), { ok: true, draft: 'Sepsis' }, '标签前缀剥净');
  assert.deepEqual(parseDraft('English name: Sepsis.'), { ok: true, draft: 'Sepsis' }, '英文标签+句尾句号剥净');
  assert.deepEqual(parseDraft('〔Sepsis〕'), { ok: true, draft: 'Sepsis' }, '全角括号剥净');
  assert.equal(parseDraft('脓毒症').ok, false, '含中文 → 拒绝');
  assert.match(parseDraft('脓毒症（Sepsis）').reason || '', /含中文/, '中文开头的混合输出 → 拒绝');
  assert.equal(parseDraft('').ok, false);
  assert.equal(parseDraft('   ').ok, false);
  assert.equal(parseDraft(null).ok, false);
  assert.equal(parseDraft('S'.repeat(201)).ok, false, '超长拒绝');
  assert.deepEqual(parseDraft('S'.repeat(200)), { ok: true, draft: 'S'.repeat(200) }, '恰 200 放行');
});

test('⑤③ POST /api/ai-draft：注入替身 LLM——提示词贯通、草稿返回', async () => {
  let captured = null;
  const app = createApp({
    llmFactory: () => ({
      chat: async (messages) => {
        captured = messages;
        return 'Sepsis';
      },
    }),
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/ai-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '脓毒症', kind: '疾病' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { ok: true, draft: 'Sepsis' });
    assert.ok(captured, 'LLM 收到提示词');
    assert.ok(captured[0].content.includes('只输出英文'));
    assert.ok(captured[1].content.includes('脓毒症'));
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤④ /api/ai-draft 失败矩阵：未配置密钥→503、输出含中文→502、超时→504、空宿主→400', async () => {
  const mk = (llm, timeoutMs) =>
    createApp({ llmFactory: () => llm, aiDraftTimeoutMs: timeoutMs || 15000 });
  const post = (port, body) =>
    fetch(`http://127.0.0.1:${port}/api/ai-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const cases = [
    [
      '未配置密钥（QaConfigError）→ 503',
      {
        chat: async () => {
          throw new QaConfigError('未配置密钥：缺少 qa-engine/config.local.json');
        },
      },
      { text: '脓毒症', kind: '疾病' },
      503,
      /未配置密钥/,
    ],
    [
      '输出含中文 → 502 不填值',
      { chat: async () => '脓毒症（Sepsis）' },
      { text: '脓毒症', kind: '疾病' },
      502,
      /含中文/,
    ],
    [
      'LLM 抛普通错误 → 500',
      {
        chat: async () => {
          throw new Error('上游断连');
        },
      },
      { text: '脓毒症', kind: '疾病' },
      500,
      /上游断连/,
    ],
  ];
  for (const [name, llm, body, status, errRe] of cases) {
    const app = mk(llm);
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    try {
      const res = await post(app.address().port, body);
      assert.equal(res.status, status, name);
      const data = await res.json();
      assert.equal(data.ok, false, name);
      assert.match(data.error, errRe, name);
      assert.equal(data.draft, undefined, `${name}：失败绝不产出草稿`);
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  }
  // 超时（注入 50ms 预算 + 永挂 LLM）
  const app = mk({ chat: () => new Promise(() => {}) }, 50);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await post(app.address().port, { text: '脓毒症', kind: '疾病' });
    assert.equal(res.status, 504, '超时 → 504');
    const data = await res.json();
    assert.match(data.error, /超时/);
    assert.equal(data.draft, undefined);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
  // 空宿主/缺 kind → 400
  const app2 = mk({ chat: async () => 'X' });
  await new Promise((resolve) => app2.listen(0, '127.0.0.1', resolve));
  try {
    for (const [name, body] of [
      ['空宿主', { text: '   ', kind: '疾病' }],
      ['缺 kind', { text: '脓毒症' }],
    ]) {
      const res = await post(app2.address().port, body);
      assert.equal(res.status, 400, name);
      const data = await res.json();
      assert.equal(data.ok, false, name);
    }
  } finally {
    await new Promise((resolve) => app2.close(resolve));
  }
});

test('⑤⑤ 起草超时预算默认 30s（管家裁定 2026-11-23：15s→30s，长复合术语首试不白丢）', () => {
  assert.equal(AI_DRAFT_TIMEOUT_MS, 30000);
});

/* ---------- 六、测试期准入放宽开关（管家裁定：ADMISSION_STRICT） ---------- */

test('⑥① buildAdmission 放宽口径：strict=false → 全部模板准入（标准化行数如实保留）', () => {
  const ledger = loadFeishuLedger(LEDGER);
  const relaxed = buildAdmission(ledger.rows, manifest, false);
  assert.equal(relaxed.admittedIds.length, manifest.length, '放宽=全部模板可见');
  assert.deepEqual(relaxed.admittedIds, manifest.map((t) => t.id).sort());
  // 工单 2026-11-25 去快照锚：标准化行数如实保留=台账 standardized=true 实际条数（不写死）
  const derived = deriveAdmissionFromLedger(ledger.rows);
  assert.equal(relaxed.standardizedRows, derived.standardizedRows, '标准化行数如实保留=台账实际条数');
  assert.ok(derived.standardizedRows >= 2, `至少 2 行标准化（现算 ${derived.standardizedRows}）`);
  const strict = buildAdmission(ledger.rows, manifest, true);
  assert.deepEqual(
    strict.admittedIds,
    derived.admittedIds,
    '严格口径不受放宽影响（同函数参数切换；期望从台账现算）'
  );
});

test('⑥② ADMISSION_STRICT=0（env）→ /api/activity-tags 放宽：52 个全部可见 + admissionStrict:false', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'admission-relaxed-'));
  try {
    process.env.ADMISSION_STRICT = '0';
    const app = createApp({
      feishuLedgerPath: LEDGER,
      outputDir: mkdtempSync(path.join(tmpdir(), 'admission-out-')),
    });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${app.address().port}/api/activity-tags`);
      const body = await res.json();
      assert.equal(body.available, true);
      assert.equal(body.admissionStrict, false, '响应携带放宽标记');
      assert.equal(body.admittedIds.length, manifest.length, '放宽=全部模板可见');
      // 计数口径按显示全集重算（真数据，不假造）：放宽后各标签计数≥严格口径
      const strictApp = createApp({ feishuLedgerPath: LEDGER, outputDir: path.join(tmp, 'strict') });
      await new Promise((resolve) => strictApp.listen(0, '127.0.0.1', resolve));
      const strictBody = await (await fetch(`http://127.0.0.1:${strictApp.address().port}/api/activity-tags`)).json();
      for (const t of body.tags) {
        const strictCount = (strictBody.tags.find((x) => x.label === t.label) || { count: 0 }).count;
        assert.ok(t.count >= strictCount, `放宽计数≥严格：${t.label} ${t.count}>=${strictCount}`);
      }
      await new Promise((resolve) => strictApp.close(resolve));
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    delete process.env.ADMISSION_STRICT;
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------- 七、FAERS 真数据转发端点（DS-FAERS 真数据接入 + 预算放宽 2026-11-24） ---------- */

test('⑦① 预算常量：FAERS_QUERY_TIMEOUT_MS=120000（15s→120s 放宽）+ 成功贯通（URL/body/source:real）', async () => {
  assert.equal(FAERS_QUERY_TIMEOUT_MS, 120000, '转发预算放宽为 120s');
  let captured = null;
  const app = createApp({
    faersAdapterBase: 'http://adapter.test',
    faersForwardFetchImpl: async (url, opts) => {
      captured = { url, body: opts.body };
      return { status: 200, text: async () => JSON.stringify({ rows: [{ soc_name: 'X', patient_count: '9' }], total: 1 }) };
    },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/faers-query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'soc', params: { searchTerms: ['metformin'] } }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.source, 'real');
    assert.equal(data.type, 'soc');
    assert.equal(data.rows.length, 1);
    assert.equal(captured.url, 'http://adapter.test/api/faers/query/reactions-soc', '转发目标=适配器基址+网关路径');
    assert.deepEqual(JSON.parse(captured.body), { searchTerms: ['metformin'] }, 'params 原样透传');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑦② 超时路径（注入短预算，不打真库）：504 + 预算文案；不可达：502 诚实文案', async () => {
  // 超时：never-resolving 上游 + 50ms 注入预算
  const hangApp = createApp({ faersTimeoutMs: 50, faersForwardFetchImpl: () => new Promise(() => {}) });
  await new Promise((resolve) => hangApp.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${hangApp.address().port}/api/faers-query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'soc', params: {} }),
    });
    assert.equal(res.status, 504);
    const data = await res.json();
    assert.match(data.error, /预算/);
    assert.match(data.error, /查询未完成/);
  } finally {
    await new Promise((resolve) => hangApp.close(resolve));
  }
  // 不可达：fetch 抛错
  const downApp = createApp({
    faersForwardFetchImpl: async () => {
      throw new Error('fetch failed');
    },
  });
  await new Promise((resolve) => downApp.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${downApp.address().port}/api/faers-query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'soc', params: {} }),
    });
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.match(data.error, /内网后端不可达/);
    assert.match(data.error, /绝不编造/);
  } finally {
    await new Promise((resolve) => downApp.close(resolve));
  }
});

test('⑦③ 上游 500 透传 + 白名单拒绝矩阵：未知类型 400 / pt 缺陷端点 400', async () => {
  const app500 = createApp({
    faersForwardFetchImpl: async () => ({ status: 500, text: async () => 'boom' }),
  });
  await new Promise((resolve) => app500.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${app500.address().port}/api/faers-query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'indications', params: {} }),
    });
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.equal(data.upstreamStatus, 500);
    assert.match(data.error, /不是零结果/);
    for (const [type, re] of [
      ['pt', /缺陷/],
      ['not-a-type', /未知查询类型/],
    ]) {
      const r = await fetch(`http://127.0.0.1:${app500.address().port}/api/faers-query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, params: {} }),
      });
      assert.equal(r.status, 400, `${type} 应 400`);
      const d = await r.json();
      assert.match(d.error, re);
    }
  } finally {
    await new Promise((resolve) => app500.close(resolve));
  }
});
