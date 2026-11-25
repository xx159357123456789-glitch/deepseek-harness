// 售前方案台 · 方案设计 —— 独立前端测试（node:test，零依赖）
// 服务由测试自行起停：随机端口（listen(0)），测完关闭，不留常驻进程。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import { parseZip, buildZip, mergePlaceholdersInXml, generateDocx, expandDatasetUnits, datasetParamGroup } from '../generate.mjs';
import {
  filterTemplates,
  parsePrice,
  countFilled,
  parseTier,
  optionLabels,
  markersOf,
  markerMatches,
  computeFillCount,
  paramCellsOf,
  datasetCellGroup,
  DATASET_COUNT_PARAMS,
  computeParamCount,
  gateState,
  clampSplitRatio,
  saveSplitRatio,
  loadSplitRatio,
  resolvePreview,
  canSavePreview,
  formatLocalDateTime,
  DEFAULT_SPLIT_RATIO,
  SPLIT_STORAGE_KEY,
  TYPE_CATEGORIES,
  SOURCE_OPTIONS,
} from '../app.js';

/* localStorage 行为的最小替身（测试不碰真实浏览器存储） */
function mockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

let server;
let base;
let manifest;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
  manifest = await (await fetch(base + '/api/manifest')).json();
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('① GET / 返回 200 且 HTML 含导航与标题文案', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200, '首页应返回 200');
  const html = await res.text();
  for (const s of ['售前方案台', '方案设计', '数据调研', '文献计量学调研', 'AI 自由问']) {
    assert.ok(html.includes(s), `页面应包含「${s}」`);
  }
});

test('② GET /api/manifest 返回 200 且为 54 条真实清单', async () => {
  const res = await fetch(base + '/api/manifest');
  assert.equal(res.status, 200, '/api/manifest 应返回 200');
  const list = await res.json();
  assert.ok(Array.isArray(list), '应为 JSON 数组');
  assert.equal(list.length, 54, '清单应为 54 条（46 存量 + 2026-11 批次 6 份 + v11月 批次 2 份）');
  for (const item of list) {
    assert.ok(item.id, '每条应含 id');
    assert.ok(Array.isArray(item.curlyVars), '每条应含 curlyVars 数组');
  }
});

test('③ GET /styles.css 与 /app.js 均返回 200', async () => {
  for (const p of ['/styles.css', '/app.js']) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, `${p} 应返回 200`);
  }
});

test('④ HTML 引用了 styles.css 与 app.js', async () => {
  const res = await fetch(base + '/');
  const html = await res.text();
  assert.ok(html.includes('styles.css'), '应引用 styles.css');
  assert.ok(html.includes('app.js'), '应引用 app.js');
});

/* ---------- D2 纯函数（不依赖浏览器，清单用 /api/manifest 的 52 条真实数据） ---------- */

test('⑤ filterTemplates：按「单细胞」过滤 >0 且每条 id 含该词', () => {
  const rows = filterTemplates(manifest, { type: 'all', source: 'all', query: '单细胞' });
  assert.ok(rows.length > 0, '命中数应 > 0');
  for (const t of rows) {
    assert.ok(t.id.includes('单细胞'), `id 应含「单细胞」：${t.id}`);
  }
});

test('⑤ filterTemplates：不存在的词过滤得 0；无条件返回全部 54 条', () => {
  assert.equal(
    filterTemplates(manifest, { type: 'all', source: 'all', query: '不存在词xyz' }).length,
    0,
    '不存在词应得 0 条'
  );
  assert.equal(filterTemplates(manifest, {}).length, 54, '空条件应返回全部 54 条');
});

test('⑤ filterTemplates：研究类型/数据方向分类与真实清单对得上', () => {
  const faers = filterTemplates(manifest, { type: 'faers' });
  assert.ok(faers.length === 1 && faers[0].id.includes('FAERS'), 'FAERS 应恰好命中 1 条');
  const tcga = filterTemplates(manifest, { source: 'TCGA' });
  assert.ok(tcga.length === 2, 'TCGA 经 aiMarkers 应命中 2 条');
  const sc = filterTemplates(manifest, { type: 'singlecell' });
  assert.ok(sc.length === 12 && sc.every((t) => t.id.includes('单细胞')), '单细胞应命中 12 条（10 存量 + 2026-11 通讯拟时序 1 份 + v11月 标靶通讯 1 份）');
});

test('⑥ 下拉每个选项：命中 ≥1，或标注 (0)；标注与命中数一致', () => {
  for (const [opts, kind] of [
    [TYPE_CATEGORIES, 'type'],
    [SOURCE_OPTIONS, 'source'],
  ]) {
    for (const opt of opts) {
      if (opt.key === 'all') continue;
      const n = filterTemplates(manifest, { [kind]: opt.key }).length;
      const label = optionLabels([opt], manifest)[0];
      if (n === 0) {
        assert.match(label, /\(0\)$/, `命中 0 的选项应标注 (0)：${opt.label}`);
      } else {
        assert.ok(n > 0);
        assert.doesNotMatch(label, /\(0\)$/, `命中 ${n} 的选项不应标 (0)：${opt.label}`);
      }
    }
  }
  // 研究类型全部 ≥1（按真实清单推导的分类不允许空类）
  for (const opt of TYPE_CATEGORIES) {
    if (opt.key === 'all') continue;
    assert.ok(
      filterTemplates(manifest, { type: opt.key }).length > 0,
      `研究类型「${opt.label}」应至少命中 1 条`
    );
  }
});

test('⑦ parsePrice：从文件名解析价格；无价格返回 null', () => {
  assert.equal(parsePrice('14天文献计量学1档2.8w.docx'), 2.8);
  assert.equal(parsePrice('14天文献计量学2档4.8w.docx'), 4.8);
  assert.equal(parsePrice('肿瘤 2+方案.docx'), null);
  assert.equal(parsePrice(''), null);
});

test('⑦ parseTier：档位从文件名解析（N档 / N+）', () => {
  assert.equal(parseTier('14天文献计量学1档2.8w.docx'), '1档');
  assert.equal(parseTier('20250625-5+肿瘤-网络药理学+WGCNA+机器学习.docx'), '5+');
  assert.equal(parseTier('肿瘤 2+方案.docx'), '2+');
  assert.equal(parseTier('肿瘤10+方案.docx'), '10+');
  // 真实清单 52 条全部可解析出档位
  for (const t of manifest) {
    assert.ok(parseTier(t.fileName), `应能解析档位：${t.fileName}`);
  }
});

test('⑧ countFilled：非空值计数', () => {
  assert.equal(countFilled(['a', '', '  ', 'b']), 2);
  assert.equal(countFilled([]), 0);
  assert.equal(countFilled([null, undefined]), 0);
  assert.equal(countFilled([' 2 型糖尿病 ', 'NHANES', '血清25-羟维生素D']), 3);
});

/* ---------- 打回修补：STEP 2 模板待填明细与联动计数 ---------- */

test('⑨ markersOf：待填标记 = curlyVars + userMarkers 逐条', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const ms = markersOf(sc);
  assert.equal(ms.length, 5, '2+单细胞方案应有 5 个待填标记');
  assert.deepEqual(
    ms.map((m) => m.name),
    ['疾病', '表型', '[1个]', '[训练集 1个]', '[验证集 1个]']
  );
  for (const t of manifest) {
    assert.equal(
      markersOf(t).length,
      t.curlyVars.length + t.userMarkers.length,
      `标记数应等于 curly+user 总数：${t.id}`
    );
  }
  assert.deepEqual(markersOf(manifest[0]).map((m) => m.name), ['研究对象']);
});

test('⑨ markerMatches：疾病/表型/数据集字段与标记名对应（剥 [] 后比对）', () => {
  assert.equal(markerMatches('疾病', '疾病'), true);
  assert.equal(markerMatches('表型', '表型'), true);
  assert.equal(markerMatches('[数据集]', '数据集'), true);
  assert.equal(markerMatches('[1个]', '数据集'), false);
  assert.equal(markerMatches('药物', '疾病'), false);
});

test('⑨ computeFillCount：三格联动写入后计数，手动全填可达 M/M', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const ms = markersOf(sc);
  // 实测场景：疾病+表型两格填写并联动写入对应标记行，其余标记行为空
  const values = ms.map((m) =>
    markerMatches(m.name, '疾病')
      ? '2 型糖尿病'
      : markerMatches(m.name, '表型')
        ? '血清25-羟维生素D水平'
        : ''
  );
  assert.deepEqual(computeFillCount(sc, values), { filled: 2, total: 5 });
  assert.deepEqual(computeFillCount(sc, ms.map(() => 'x')), { filled: 5, total: 5 });
  // 无数据集标记的模板：数据集下拉不计入；疾病格无对应标记也不写行
  const bib = manifest[0]; // 14天文献计量学1档2.8w
  const bm = markersOf(bib);
  assert.equal(bm.some((m) => markerMatches(m.name, '数据集')), false);
  assert.equal(bm.some((m) => markerMatches(m.name, '疾病')), false);
  assert.deepEqual(computeFillCount(bib, bm.map(() => '')), { filled: 0, total: 1 });
  // 全部标记手动填满 → M/M
  assert.deepEqual(computeFillCount(bib, bm.map(() => '心血管疾病')), { filled: 1, total: 1 });
});

/* ---------- 迭代 3：模板是唯一出题人（参数逐一成格） ---------- */

test('⑪ paramCellsOf：FAERS 恰好一格「药物名称」，其余为 AI 起草格', () => {
  const faers = manifest.find((t) => t.id.includes('FAERS'));
  const cells = paramCellsOf(faers);
  assert.equal(cells.filter((c) => c.name === '药物名称').length, 1, '药物名称格恰好 1 个');
  assert.deepEqual(cells.map((c) => c.name), ['药物名称', '英文名']);
  assert.deepEqual(cells.map((c) => c.aiDraft), [false, true]);
});

test('⑪ paramCellsOf：单细胞模板无自创格，参数一一对应成格（数据集个数键除外）', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const cells = paramCellsOf(sc);
  // STEP 2 工单（2026-11-25）：数据集个数键 [1个] 从表单参数集排除（不再成格），
  // 其余 5 格在列；[英文名] AI 格照旧（工单映射表明确要求）
  assert.deepEqual(
    cells.map((c) => c.name),
    ['疾病', '表型/研究焦点', '训练集', '验证集', '英文名']
  );
  assert.equal(cells.some((c) => c.name === '单细胞数据集来源'), false, '自创格必须消失');
  assert.equal(cells.some((c) => c.name === '数据集个数'), false, '数据集个数格已按工单摘除');
  assert.deepEqual(
    cells.map((c) => c.param),
    ['疾病', '表型', '[训练集 1个]', '[验证集 1个]', '[英文名]']
  );
  assert.deepEqual(
    cells.map((c) => c.groupKey),
    ['generic', 'generic', 'singlecell', 'singlecell', 'singlecell']
  );
});

test('⑪ paramCellsOf：双疾病模板出「疾病 1」「疾病 2」两格', () => {
  const dual = manifest.find((t) => t.id.includes('双疾病网毒'));
  const cells = paramCellsOf(dual);
  assert.deepEqual(
    cells.map((c) => c.name),
    ['疾病', '疾病 1', '疾病 2', '毒物来源', '英文名']
  );
  assert.deepEqual(
    cells.map((c) => c.groupKey),
    ['generic', 'generic', 'generic', 'tox', 'transcriptome']
  );
});

test('⑪ paramCellsOf：文献计量学 = 研究对象 + 英文检索式（AI 起草）', () => {
  const cells = paramCellsOf(manifest[0]);
  assert.deepEqual(cells.map((c) => c.name), ['研究对象', '英文检索式']);
  assert.equal(cells[1].aiDraft, true);
  assert.equal(cells[1].param, '[英文检索式]');
});

test('⑪ paramCellsOf：52 条逐条格子数=参数数（扣除数据集个数键）；未知参数原名兜底', () => {
  for (const t of manifest) {
    const paramCount =
      (t.curlyVars || []).length + (t.userMarkers || []).length + (t.aiMarkers || []).length;
    const excluded = [
      ...(t.curlyVars || []),
      ...(t.userMarkers || []),
      ...(t.aiMarkers || []),
    ].filter((p) => DATASET_COUNT_PARAMS.includes(p)).length;
    const cells = paramCellsOf(t);
    assert.equal(
      cells.length,
      paramCount - excluded,
      `格子数应=参数数−数据集个数键（${t.id}）`
    );
    for (const c of cells) {
      assert.ok(c.param, `每格应带参数原名：${t.id}`);
      assert.ok(c.groupKey, `每格应有分组：${t.id}`);
      assert.equal(
        DATASET_COUNT_PARAMS.includes(c.param),
        false,
        `数据集个数键不得成格：${t.id} → ${c.param}`
      );
    }
  }
  const unknown = paramCellsOf({
    id: '示例/未知参数模板',
    curlyVars: ['奇怪参数'],
    userMarkers: [],
    aiMarkers: [],
  });
  assert.deepEqual(unknown.map((c) => c.name), ['奇怪参数'], '未知参数按原名出格');
});

test('⑪ computeParamCount：手动可填满 M/M（数据集个数键除外）', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const total = paramCellsOf(sc).length;
  assert.deepEqual(
    computeParamCount(sc, ['2 型糖尿病', '免疫浸润', 'GSE1', 'GSE2', 'diabetes mellitus']),
    { filled: 5, total }
  );
  assert.deepEqual(computeParamCount(sc, Array(total).fill('')), { filled: 0, total });
});

/* ---------- 迭代 5：生成链路（零 AI）+ WordCraft 集成 ---------- */

// 真实模板：网药-中药（curlyVars [疾病,中药]，aiMarkers [英文名]）
const realDocx = readFileSync(
  new URL('../../assets/scheme/templates/网络药理学/2+网药方案-中药.docx', import.meta.url)
);
// 顶层代码先于 before() 执行，清单直接从盘上读（同一份 52 条）
const manifestOnDisk = JSON.parse(
  readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
);
const wangyaoMeta = manifestOnDisk.find((t) => t.id === '网络药理学/2+网药方案-中药');

test('⑫① zip 解包→重打包→再解包：条目与内容与原文档一致', () => {
  const entries = parseZip(realDocx);
  assert.ok(entries.length > 0, '真实 docx 应解出条目');
  assert.ok(entries.some((e) => e.name === 'word/document.xml'), '应含 word/document.xml');
  const rebuilt = buildZip(entries);
  const reparsed = parseZip(rebuilt);
  assert.equal(reparsed.length, entries.length, '重打包条目数一致');
  for (let i = 0; i < entries.length; i++) {
    assert.equal(reparsed[i].name, entries[i].name, `条目名一致：${entries[i].name}`);
    assert.ok(
      reparsed[i].data.equals(entries[i].data),
      `条目内容一致：${entries[i].name}`
    );
  }
  // 迭代保持：再解包的内容与原文档解包一致（word/document.xml 应完全相同）
  const origDoc = entries.find((e) => e.name === 'word/document.xml');
  const newDoc = reparsed.find((e) => e.name === 'word/document.xml');
  assert.ok(newDoc.data.equals(origDoc.data));
});

test('⑫② 跨片段占位符合并：句中碎片 / 跨样式 / 连续多个三 fixture', () => {
  // fixture A：碎片在句中
  const fa =
    '<w:p><w:r><w:t>本研究纳入{{疾</w:t></w:r><w:r><w:t>病}}患者共</w:t></w:r><w:r><w:t>120 例</w:t></w:r></w:p>';
  const ra = mergePlaceholdersInXml(fa, ['{{疾病}}', '{{药物}}'], (mk) =>
    mk === '{{疾病}}' ? '2 型糖尿病' : null
  );
  assert.ok(ra.includes('<w:t>本研究纳入2 型糖尿病</w:t>'), `首段保留前缀并填值：${ra}`);
  assert.ok(ra.includes('<w:t>患者共</w:t>'), `后续片段保留后缀：${ra}`);
  assert.ok(ra.includes('<w:t>120 例</w:t>'), `未涉及片段不动：${ra}`);
  assert.ok(!ra.includes('{{疾'), '碎片不应残留');
  assert.ok(
    ra.includes('</w:t></w:r><w:r>'),
    `片段间 run 标记必须原样保留（不得吞并结构）：${ra}`
  );
  assert.equal(
    (ra.match(/<w:t>/g) || []).length,
    3,
    `w:t 数量不变（不得嵌套/合并）：${ra}`
  );

  // fixture B：跨样式（不同 rPr 的两个 run）
  const fb =
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>对象：</w:t></w:r>'
    + '<w:r><w:rPr><w:i/></w:rPr><w:t>{{药</w:t></w:r>'
    + '<w:r><w:rPr><w:i/></w:rPr><w:t>物}}</w:t></w:r></w:p>';
  const rb = mergePlaceholdersInXml(fb, ['{{药物}}'], () => '黄芪');
  assert.ok(rb.includes('<w:t>黄芪</w:t>'), `跨样式合并后首段填值：${rb}`);
  assert.ok(!rb.includes('{{药'), '跨样式碎片不应残留');

  // fixture C：连续多个占位符
  const fc = '<w:p><w:r><w:t>{{疾</w:t></w:r><w:r><w:t>病}}与{{药</w:t></w:r><w:r><w:t>物}}</w:t></w:r></w:p>';
  const rc = mergePlaceholdersInXml(fc, ['{{疾病}}', '{{药物}}'], (mk) =>
    mk === '{{疾病}}' ? '脂肪肝' : '决明子'
  );
  assert.ok(rc.includes('脂肪肝') && rc.includes('决明子'), `连续多个均替换：${rc}`);
  assert.ok(!rc.includes('{{'), '不应残留任何占位符');
});

test('⑫③ AI 项：无值保留原样、有值替换（真实模板 generateDocx）', () => {
  const values = { 疾病: '2 型糖尿病', 中药: '黄芪' };
  const origDoc = parseZip(realDocx).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  const kept = generateDocx(realDocx, wangyaoMeta, values);
  const doc = parseZip(kept).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  assert.ok(doc.includes('2 型糖尿病'), '必填项已替换');
  assert.ok(doc.includes('黄芪'), '必填项已替换');
  assert.ok(doc.includes('[英文名]'), 'AI 项无值应保留原样标记');
  // 结构完整性回归：替换不得吞并片段间的 run/段落标记
  assert.ok(!doc.includes('<w:t><w:t'), '不得出现嵌套 w:t');
  assert.ok(doc.length > origDoc.length * 0.9, `文档长度不得塌缩：原 ${origDoc.length} → 新 ${doc.length}`);

  const filled = generateDocx(realDocx, wangyaoMeta, { ...values, '[英文名]': 'Aspirin' });
  const doc2 = parseZip(filled).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  assert.ok(doc2.includes('Aspirin'), 'AI 项有值应替换');
  assert.ok(!doc2.includes('[英文名]'), 'AI 项有值后标记不残留');
});

test('⑫④ 只替换清单登记标记：普通方括号文字不误伤', () => {
  const xml = '<w:p><w:r><w:t>详见[见附录]说明，数据来自[数据集]；另注[未登记项]。</w:t></w:r></w:p>';
  const out = mergePlaceholdersInXml(xml, ['[数据集]'], () => 'GSE123456');
  assert.ok(out.includes('[见附录]'), '普通方括号文字不误伤');
  assert.ok(out.includes('[未登记项]'), '未登记标记不误伤');
  assert.ok(out.includes('GSE123456'), '登记标记已替换');
  assert.ok(!out.includes('[数据集]'), '登记标记不残留');
});

test('⑫⑤ POST /api/generate 端到端：真实模板生成→解包验证含填入值', async () => {
  const res = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      templateId: '网络药理学/2+网药方案-中药',
      values: { 疾病: '2 型糖尿病', 中药: '黄芪' },
    }),
  });
  assert.equal(res.status, 200, `生成接口应 200：${res.status}`);
  const body = await res.json();
  assert.ok(body.ok, '应返回 ok');
  assert.match(body.file, /^\/output\//, '应返回 /output/ 文件路径');
  const dl = await fetch(base + body.file);
  assert.equal(dl.status, 200, '产物应可下载');
  const buf = Buffer.from(await dl.arrayBuffer());
  const doc = parseZip(buf).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  assert.ok(doc.includes('2 型糖尿病') && doc.includes('黄芪'), '端到端文档含填入值');
  assert.ok(doc.includes('[英文名]'), 'AI 项保留');
});

test('⑫⑥ 生成门槛：AI 格留空可亮、必填缺失禁用', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const cells = paramCellsOf(sc); // 4 必填 + 1 AI（英文名）；数据集个数键已不成格（工单 2026-11-25）
  const g = gateState(cells, ['2 型糖尿病', '免疫浸润', 'GSE1', 'GSE2', '']);
  assert.equal(g.aiCount, 1);
  assert.deepEqual([g.requiredFilled, g.requiredTotal], [4, 4]);
  assert.equal(g.canGenerate, true, '必填满、AI 留空 → 可生成');
  const g2 = gateState(cells, ['2 型糖尿病', '', 'GSE1', 'GSE2', '']);
  assert.equal(g2.canGenerate, false, '必填缺失 → 禁用');
  assert.deepEqual(g2.missing, ['表型/研究焦点'], '缺失项提示');
});

test('⑫⑦ /wordcraft/ 静态路由与 wasm/字体 MIME（产物名按目录枚举，不写死构建哈希）', async () => {
  const index = await fetch(base + '/wordcraft/');
  assert.equal(index.status, 200, '/wordcraft/ 应 200');
  const html = await index.text();
  assert.ok(html.includes('wordcraft'), '应返回 WordCraft index');

  // 构建产物名带内容哈希，每次重建都会变，且产物不入库——写死哈希会在下次构建后误报 404
  //（2026-11-19 构建后本用例即因此长期红：断言 bc9cdbc0，仓内实际 b0af216b）。
  // 改为枚举目录里的真实产物：逐个断言 200 + MIME，重建后无需改测试。
  const wcDir = fileURLToPath(new URL('../wordcraft/', import.meta.url));
  const wasms = readdirSync(wcDir).filter((n) => n.endsWith('.wasm'));
  const scripts = readdirSync(wcDir).filter((n) => n.endsWith('.js'));
  assert.ok(wasms.length > 0, 'wordcraft 目录应至少有一个 .wasm 产物');
  assert.ok(scripts.length > 0, 'wordcraft 目录应至少有一个 .js 产物');
  for (const name of wasms) {
    const r = await fetch(base + `/wordcraft/${encodeURIComponent(name)}`);
    assert.equal(r.status, 200, `wasm 应 200：${name}`);
    assert.match(r.headers.get('content-type') || '', /application\/wasm/, `wasm MIME 必须：${name}`);
  }
  for (const name of scripts) {
    const r = await fetch(base + `/wordcraft/${encodeURIComponent(name)}`);
    assert.equal(r.status, 200, `js 应 200：${name}`);
    assert.match(r.headers.get('content-type') || '', /text\/javascript/, `js MIME 必须：${name}`);
  }

  const font = await fetch(base + '/fonts/simsun.ttc');
  assert.equal(font.status, 200, '字体应 200');
  assert.match(font.headers.get('content-type') || '', /font/, '字体 MIME');
});

/* ---------- 迭代 6：铺满布局 + 中右栏可拖动分隔（纯函数） ---------- */

test('⑬① clampSplitRatio：上下钳制、窄视口取上限、非法回落默认', () => {
  // 中间值原样
  assert.equal(clampSplitRatio(0.5, 1920), 0.5);
  assert.equal(clampSplitRatio(0.44, 1366), 0.44);
  // 低于下限 → 钳到最小宽/视口宽（360px）
  assert.equal(clampSplitRatio(0.05, 1920), 0.1875, '360/1920=0.1875');
  // 高于上限 → 视口 70%
  assert.equal(clampSplitRatio(0.99, 1920), 0.7);
  // 窄视口：下限(360/400=0.9)超过上限 0.7 → 取上限
  assert.equal(clampSplitRatio(0.05, 400), 0.7);
  // 非法输入回落默认比例
  assert.equal(clampSplitRatio(Number.NaN, 1920), DEFAULT_SPLIT_RATIO);
  assert.equal(clampSplitRatio(0.5, 0), DEFAULT_SPLIT_RATIO);
  assert.equal(clampSplitRatio('abc', 1920), DEFAULT_SPLIT_RATIO);
  // 结果保留 4 位小数（存储整洁）
  assert.equal(clampSplitRatio(0.33333333, 1920), 0.3333);
});

test('⑬② save/loadSplitRatio：写入键值对、非法不写、读出非法回落 null', () => {
  const store = mockStorage();
  // 读缺失 → null
  assert.equal(loadSplitRatio(store), null, '无记录应 null');
  // 写入合法值
  assert.equal(saveSplitRatio(store, 0.62), true, '合法写入返回 true');
  assert.equal(store.getItem(SPLIT_STORAGE_KEY), '0.62', '应按字符串写入约定键');
  // 读回
  assert.equal(loadSplitRatio(store), 0.62);
  // 非法值不写入
  assert.equal(saveSplitRatio(store, Number.NaN), false, 'NaN 不写');
  assert.equal(saveSplitRatio(store, undefined), false, 'undefined 不写');
  assert.equal(store.getItem(SPLIT_STORAGE_KEY), '0.62', '原值不被破坏');
  // 读到非法内容 → null（调用方回落默认）
  store.setItem(SPLIT_STORAGE_KEY, 'not-a-number');
  assert.equal(loadSplitRatio(store), null, '非数值应 null');
  store.setItem(SPLIT_STORAGE_KEY, '7');
  assert.equal(loadSplitRatio(store), null, '超界值应 null');
  // 双击恢复默认 = 清记录
  store.removeItem(SPLIT_STORAGE_KEY);
  assert.equal(loadSplitRatio(store), null);
});

/* ---------- 迭代 7：点选即达 + 模板原文预览 + 滚动到底修复 ---------- */

test('⑭① resolvePreview：模板原文预览的地址/文档名/预览态', () => {
  const t = manifest.find((x) => x.id === '网络药理学/2+网药方案-中药');
  const p = resolvePreview(t);
  assert.equal(p.mode, 'template', '预览态应为 template');
  assert.ok(p.file.startsWith('/api/template-file?id='), '应指向模板文件路由');
  const parsed = new URL('http://x' + p.file);
  assert.equal(parsed.searchParams.get('id'), '网络药理学/2+网药方案-中药', 'id 应经 URI 编码且可还原');
  assert.equal(p.name, '2+网药方案-中药.docx', '编辑器内文档名 = 模板名.docx');
});

test('⑭② canSavePreview：模板预览态拒绝保存，生成态放行', () => {
  assert.equal(canSavePreview('template'), false, '模板预览不保存');
  assert.equal(canSavePreview('generated'), true, '生成态可保存回传');
  assert.equal(canSavePreview(null), true, '无预览态保守放行（由 outputFile 判空兜底）');
});

test('⑭③ GET /api/template-file：真实模板返回原字节，非法 id 报错', async () => {
  const missing = await fetch(base + '/api/template-file');
  assert.equal(missing.status, 400, '缺 id 应 400');
  const bad = await fetch(base + '/api/template-file?id=不存在/模板');
  assert.equal(bad.status, 404, '查无模板应 404');
  const id = encodeURIComponent('网络药理学/2+网药方案-中药');
  const res = await fetch(base + `/api/template-file?id=${id}`);
  assert.equal(res.status, 200, '真实模板应 200');
  assert.match(res.headers.get('content-type') || '', /wordprocessingml/, '应为 docx MIME');
  const buf = Buffer.from(await res.arrayBuffer());
  const onDisk = readFileSync(new URL('../../assets/scheme/templates/网络药理学/2+网药方案-中药.docx', import.meta.url));
  assert.ok(buf.equals(onDisk), `字节应与模板原文件一致（${buf.length} vs ${onDisk.length}）`);
});

/* ---------- 2026-11 批次：6 份标准化模板入库（MIMIC/三重虚拟筛选/双疾病/单细胞通讯拟时序/多组学×2） ---------- */

const NEW_IDS = [
  'MIMIC/4+MIMIC回顾性研究',
  '转录组/非肿瘤/6+三重虚拟筛选',
  '转录组/非肿瘤/3+双疾病方案',
  '单细胞/非肿瘤/4+单细胞通讯+拟时序方案',
  '多组学/4+多组学+AI虚拟筛选',
  '多组学/5+多组学虚拟敲除靶点药物发现',
  // v11月批次（2026-11-24）：飞书台账四条原件的标准化产物
  '单细胞/4+单细胞标靶通讯',
  '多组学/4+多组学+AI预测靶点',
];

// 与 generate.mjs 同口径的可见文本拼接（document + header*/footer* 的 w:t）
function concatDocText(entries) {
  let text = '';
  for (const e of entries) {
    if (e.dir || !/^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) continue;
    const xml = e.data.toString('utf8');
    const re = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g;
    let m;
    while ((m = re.exec(xml))) {
      const openEnd = m.index + m[0].indexOf('>') + 1;
      text += xml
        .slice(openEnd, m.index + m[0].length - '</w:t>'.length)
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
    }
  }
  return text;
}

// 零依赖 XML 合法性检查：标签配对 + 文本无裸 < / 裸 &
function assertXmlWellFormed(xml, label) {
  const x = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  const re = /<(\/?)([A-Za-z_][\w.:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let last = 0;
  let m;
  const textRanges = [];
  while ((m = re.exec(x))) {
    textRanges.push([last, m.index]);
    last = re.lastIndex;
    if (m[1]) {
      assert.equal(stack.pop(), m[2], `XML 标签不配对 ${label}`);
    } else if (!m[4]) {
      stack.push(m[2]);
    }
  }
  textRanges.push([last, x.length]);
  assert.equal(stack.length, 0, `XML 标签未闭合 ${label}: ${stack.join(',')}`);
  for (const [a, b] of textRanges) {
    const t = x.slice(a, b);
    assert.ok(!t.includes('<'), `文本含裸 < ${label}`);
    assert.ok(
      !t.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, '').includes('&'),
      `文本含裸 & ${label}`
    );
  }
}

function templatePath(t) {
  return new URL(`../../assets/scheme/templates/${t.relativePath}`, import.meta.url);
}

test('⑮① 清单登记：54 条；原 46 条存量按 ID 锚定逐字零改动；新件套全部登记', () => {
  const onDisk = JSON.parse(
    readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
  );
  assert.equal(onDisk.length, 54, '盘上清单应为 54 条');
  const before = JSON.parse(
    readFileSync(new URL('./fixture-manifest-first46.json', import.meta.url), 'utf8')
  );
  // 依据：2026-11-23 跟进小单核实——新六件套在清单中穿插于前列（实测位置 13/21/23/24/45），
  // 旧断言「前 46 位切片=存量」的前提不成立（切片切到新件套上误报）；改为按 ID 锚定
  // 逐条深比较，编码新合法状态：46 条存量逐字零改动（实测全部一致），新件套另行登记断言。
  const onDiskById = new Map(onDisk.map((t) => [t.id, t]));
  for (const b of before) {
    const n = onDiskById.get(b.id);
    assert.ok(n, `存量条目应仍在：${b.id}`);
    assert.deepEqual(n, b, `存量条目零改动：${b.id}`);
  }
  for (const id of NEW_IDS) {
    const t = manifest.find((x) => x.id === id);
    assert.ok(t, `新模板应已登记：${id}`);
    assert.ok(Array.isArray(t.curlyVars), 'curlyVars 应为数组');
    assert.ok(Array.isArray(t.userMarkers), 'userMarkers 应为数组');
    assert.ok(Array.isArray(t.aiMarkers), 'aiMarkers 应为数组');
  }
});

test('⑮② 新条目 bytes/sha256 与盘上模板文件逐字一致', () => {
  for (const id of NEW_IDS) {
    const t = manifest.find((x) => x.id === id);
    const buf = readFileSync(templatePath(t));
    assert.equal(buf.length, t.bytes, `bytes 应一致：${id}（${buf.length} vs ${t.bytes}）`);
    assert.equal(
      createHash('sha256').update(buf).digest('hex'),
      t.sha256,
      `sha256 应一致：${id}`
    );
  }
});

test('⑮③ 三清单从文件程序化提取后与登记逐字一致；无未登记方括号', () => {
  for (const id of NEW_IDS) {
    const t = manifest.find((x) => x.id === id);
    const text = concatDocText(parseZip(readFileSync(templatePath(t))));
    const curly = [...new Set([...text.matchAll(/\{\{([^{}\s]+)\}\}/g)].map((m) => m[1]))];
    const brackets = [...new Set([...text.matchAll(/\[[^\][\n]{1,30}\]/g)].map((m) => m[0]))];
    assert.deepEqual(
      [...curly].sort(),
      [...t.curlyVars].sort(),
      `curlyVars 应与文件提取一致：${id}（文件=${curly} 登记=${t.curlyVars}）`
    );
    const registered = [...t.userMarkers, ...t.aiMarkers];
    const unknown = brackets.filter((b) => !registered.includes(b));
    assert.deepEqual(unknown, [], `不得有未登记方括号：${id} → ${unknown.join(' | ')}`);
    for (const mk of registered) {
      assert.ok(brackets.includes(mk), `登记标记必须真实存在于文件：${id} → ${mk}`);
    }
  }
});

test('⑮④ round-trip：样例参数生成 → 必填已替换、AI 标记留空保留、{{ 零残留、XML 合法', () => {
  for (const id of NEW_IDS) {
    const t = manifest.find((x) => x.id === id);
    const buf = readFileSync(templatePath(t));
    const values = {};
    for (const v of t.curlyVars) values[v] = `样例${v}值`;
    for (const m of t.userMarkers) values[m] = `样例${m}值`;
    const out = generateDocx(buf, t, values);
    const entries = parseZip(out);
    const text = concatDocText(entries);
    for (const v of t.curlyVars) {
      assert.ok(text.includes(`样例${v}值`), `必填参数应替换：${id} → ${v}`);
    }
    for (const m of t.userMarkers) {
      assert.ok(text.includes(`样例${m}值`), `用户槽位应替换：${id} → ${m}`);
    }
    for (const m of t.aiMarkers) {
      assert.ok(text.includes(m), `AI 标记留空应保留原样：${id} → ${m}`);
    }
    assert.ok(!text.includes('{{'), `不得残留 {{：${id}`);
    for (const e of entries) {
      if (!e.dir && /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) {
        assertXmlWellFormed(e.data.toString('utf8'), `${id}:${e.name}`);
      }
    }
    // AI 有值则替换且不残留。
    // 依据：2026-11-23 数据集标记分类规则修正（管家核实，与生成器 USER_MARKER 正则同口径）——
    // 双疾病条目 [疾病1训练集1] 等四个编号类标记由 userMarkers 移入 aiMarkers；旧断言硬编码
    // 只填 [英文名]，对双疾病必残留。out2 改为填充全部 aiMarkers（值不含方括号，防误含标记串）。
    const aiValueOf = (m) => `SampleAI${m.slice(1, -1)}`;
    const out2 = generateDocx(buf, t, {
      ...values,
      ...Object.fromEntries(t.aiMarkers.map((m) => [m, aiValueOf(m)])),
    });
    const text2 = concatDocText(parseZip(out2));
    for (const m of t.aiMarkers) {
      assert.ok(text2.includes(aiValueOf(m)), `AI 有值应替换：${id} → ${m}`);
      assert.ok(!text2.includes(m), `AI 有值后标记不残留：${id} → ${m}`);
    }
    assert.ok(!text2.includes('{{'), `AI 有值路径同样零残留：${id}`);
  }
});

test('⑮⑤ paramCellsOf：新模板分组解析（MIMIC/AI 虚拟筛选新方法组），格子=参数数', () => {
  const mimic = manifest.find((x) => x.id === 'MIMIC/4+MIMIC回顾性研究');
  // 依据：2026-11-23 v6 块化改造版转正（管家核实）——MIMIC 条目随重算，curlyVars=
  // [暴露因素1, 暴露因素2, 疾病]、aiMarkers=[英文名]；格子 2→4：两暴露格与英文名
  // 随 id 命中 MIMIC 方法组，疾病归通用组。
  assert.deepEqual(
    paramCellsOf(mimic).map((c) => c.name),
    ['暴露因素1', '暴露因素2', '疾病', '英文名'],
    'MIMIC 模板四格：暴露因素1/2 + 疾病 + 英文名'
  );
  assert.deepEqual(
    paramCellsOf(mimic).map((c) => c.groupKey),
    ['mimic', 'mimic', 'generic', 'mimic'],
    'MIMIC 模板：两暴露格与英文名归 MIMIC 组，疾病归通用组'
  );
  const ai = manifest.find((x) => x.id === '多组学/4+多组学+AI虚拟筛选');
  const aiKeys = paramCellsOf(ai).map((c) => c.groupKey);
  assert.ok(aiKeys.includes('aiscreen'), `数据槽应归入 AI 虚拟筛选组：${aiKeys.join(',')}`);
  const dual = manifest.find((x) => x.id === '转录组/非肿瘤/3+双疾病方案');
  // 依据：2026-11-23 数据集标记分类规则修正（管家核实）——[疾病1训练集1] 等四个编号类
  // 标记由 userMarkers 移入 aiMarkers，aiMarkers 中 [英文名] 居首，故「英文名」格
  // 排在数据集四格之前（curly 在前、user 已空、ai 按登记序）。
  assert.deepEqual(
    paramCellsOf(dual).map((c) => c.name),
    ['疾病 1', '疾病 2', '英文名', '疾病1 · 训练集', '疾病1 · 验证集', '疾病2 · 训练集', '疾病2 · 验证集'],
    '双疾病模板：疾病 1/2 + 英文名（现居 aiMarkers 首位）+ 按疾病分开的数据集组各两格'
  );
  assert.deepEqual(
    paramCellsOf(dual).filter((c) => datasetCellGroup(c.param)).map((c) => datasetCellGroup(c.param)),
    ['[疾病1训练集]', '[疾病1验证集]', '[疾病2训练集]', '[疾病2验证集]'],
    '四个数据集格分别归入按疾病分组的可重复组'
  );
});

/* ---------- 迭代10：数据集可重复组 ---------- */

test('⑯① 可重复组多条展开：按条数出编号行、编号连续、标记清零、结构合法', () => {
  const t = manifest.find((x) => x.id === '转录组/非肿瘤/3+双疾病方案');
  const buf = readFileSync(templatePath(t));
  const values = {
    疾病1: '脓毒症',
    疾病2: '创伤性脑损伤',
    '[疾病1训练集]': ['GSE100001', 'GSE100002', 'GSE100003'],
    '[疾病1验证集]': ['GSE200001'],
    '[疾病2训练集]': ['GSE300001'],
    '[疾病2验证集]': ['GSE400001', 'GSE400002'],
  };
  const out = generateDocx(buf, t, values);
  const entries = parseZip(out);
  const text = concatDocText(entries);
  const wantLines = [
    '训练集1：GSE100001', '训练集2：GSE100002', '训练集3：GSE100003', '验证集1：GSE200001',
    '训练集1：GSE300001', '验证集1：GSE400001', '验证集2：GSE400002',
  ];
  for (const s of wantLines) {
    assert.ok(text.includes(s), `成品应含编号行「${s}」`);
  }
  assert.ok(!text.includes('训练集2：GSE300001'), '疾病2 只 1 条不得误出第二条');
  for (const mk of t.userMarkers) {
    assert.ok(!text.includes(mk), `展开后标记应清零：${mk}`);
  }
  assert.ok(!text.includes('训练集：[训练集 1个]'), '旧占位形态不得残留');
  for (const e of entries) {
    if (!e.dir && /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) {
      assertXmlWellFormed(e.data.toString('utf8'), `${t.id}:${e.name}`);
    }
  }
});

test('⑯② 单条字符串值回退旧路径：不展开、行为与旧版一致；空数组则保留原标记（诚实）', () => {
  const t = manifest.find((x) => x.id === '转录组/非肿瘤/3+双疾病方案');
  const buf = readFileSync(templatePath(t));
  const values = {
    疾病1: '脓毒症', 疾病2: '创伤性脑损伤',
    '[疾病1训练集1]': 'GSE111111',
    '[疾病1验证集1]': 'GSE222222',
    '[疾病2训练集1]': 'GSE333333',
    '[疾病2验证集1]': 'GSE444444',
  };
  const text = concatDocText(parseZip(generateDocx(buf, t, values)));
  assert.ok(text.includes('训练集1：GSE111111'), '字符串值应走占位替换');
  assert.ok(!text.includes('训练集2：'), '单条不得展开出第二条');
  const empty = concatDocText(parseZip(generateDocx(buf, t, { 疾病1: 'A', 疾病2: 'B', '[疾病1训练集]': [] })));
  assert.ok(empty.includes('[疾病1训练集1]'), '空数组应保留原标记（诚实原则）');
});

/* ---------- 迭代12（DS-FLEX-DATASET-001）：普通数据集类字段全面可加减 ----------
   产品口径（用户 2026-11-20 裁定）：模板里的数据集数量只是建议值，实际条数由表单自由加减。
   表单侧：datasetCellGroup 识别全部数据集类参数（数量词剥掉只留组语义），渲染/归拢复用迭代10。
   生成侧：0/1 条与老用法逐字节一致；≥2 条按「数据集信息行」一条一行展开，散文句不展开。 */

test('⑰① 组键识别：普通数据集类出组键，双疾病与非数据集不回退（app/generate 双侧同口径）', () => {
  assert.equal(datasetCellGroup('[数据集]'), '[数据集]');
  assert.equal(datasetCellGroup('[训练集 1个]'), '[训练集]', '数量词剥掉只留组语义');
  assert.equal(datasetCellGroup('[验证集 1个]'), '[验证集]');
  assert.equal(datasetCellGroup('[训练集 2个]'), '[训练集]', '任意数量词都剥掉');
  assert.equal(datasetCellGroup('[疾病1训练集1]'), '[疾病1训练集]', '迭代10 组键不回退');
  assert.equal(datasetCellGroup('[疾病2验证集3]'), '[疾病2验证集]');
  assert.equal(datasetCellGroup('[1个]'), null, '个数提示不是数据集列表');
  assert.equal(datasetCellGroup('[2个]'), null);
  assert.equal(datasetCellGroup('[英文名]'), null);
  assert.equal(datasetCellGroup('疾病'), null);
  assert.equal(datasetCellGroup(''), null);
  assert.equal(datasetCellGroup(null), null);
  // 生成层镜像（Phase B 用）：只认新数据集类，双疾病类归 Phase A
  assert.equal(datasetParamGroup('[数据集]'), '[数据集]');
  assert.equal(datasetParamGroup('[训练集 1个]'), '[训练集]');
  assert.equal(datasetParamGroup('[验证集 3个]'), '[验证集]');
  assert.equal(datasetParamGroup('[疾病1训练集1]'), null, '双疾病类不入新组');
  assert.equal(datasetParamGroup('[1个]'), null);
});

/* ---------- 文献计量学工单（业主 2026-11-25）：邻近主题候选整块下线 + 插入按钮删除 +
   检索时间本地化 + 「命中文献列表」更名「查重判断」 ----------
   删块不修算法：bibliometrics.js 的种子导出保留但生产不再调用（工单 D 条）；
   页面与接口两侧都要证明「消失」；时间一律本机时区 YYYY-MM-DD HH:mm:ss。 */

test('⑱① 检索时间本地化：ISO → 本机时区「YYYY-MM-DD HH:mm:ss」，往返同刻；空/非法原样不编造', () => {
  const iso = '2026-11-25T02:34:56.000Z';
  const out = formatLocalDateTime(iso);
  assert.match(out, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u, `输出必须是本地格式（实测 ${out}）`);
  // 往返保真：输出按本机时区解析回去 == 原时刻（证明是真时区换算，不只是换格式）
  assert.equal(new Date(out.replace(' ', 'T')).getTime(), new Date(iso).getTime(), '往返应同一时刻');
  // 本机为 UTC+8 时，UTC 02:34 的本地钟点是 10:34——非零偏移下必须不同于 UTC 原文
  if (new Date(iso).getTimezoneOffset() !== 0) {
    assert.notEqual(out, iso.slice(0, 19).replace('T', ' '), '非 UTC 时区下不得原样吐出 UTC 钟点');
  }
  assert.equal(formatLocalDateTime(''), '', '空输入 → 空串');
  assert.equal(formatLocalDateTime(null), '');
  assert.equal(formatLocalDateTime('not-a-time'), 'not-a-time', '非法输入原样返回（不编造时间）');
});

test('⑱② 删块证明：邻近主题候选与「插入编辑器」在页面/前端/接口三侧都不再有入口与调用点', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const gone of ['邻近主题候选', 'litRSeeds', 'litInsertBtn', '把结论插入右侧编辑器', '命中文献列表']) {
    assert.ok(!html.includes(gone), `index.html 不得再含「${gone}」`);
  }
  assert.ok(html.includes('查重判断'), '结果区标题应已是「查重判断」');
  assert.ok(html.includes('litRAt'), '检索时间行保留（本地时区显示）');
  const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  for (const gone of ['litInsertResult', 'litRSeeds', 'seedUnresolved', 'candidateTopics']) {
    assert.ok(!appSrc.includes(gone), `app.js 不得再引用「${gone}」`);
  }
  const serveSrc = readFileSync(new URL('../serve.mjs', import.meta.url), 'utf8');
  for (const gone of ['buildCandidateSeeds', 'resolvePrimaryTerm', 'candidateTopics', 'seedUnresolved', 'candidateNote']) {
    assert.ok(!serveSrc.includes(gone), `serve.mjs 不得再引用「${gone}」`);
  }
  // bibliometrics.js 的导出本体按工单 D 条保留（可保留但不再被生产调用）
  const bmSrc = readFileSync(new URL('../bibliometrics.js', import.meta.url), 'utf8');
  assert.ok(bmSrc.includes('export function buildCandidateSeeds'), 'bibliometrics.js 导出保留（工单 D 条）');
});

test('⑰② paramCellsOf：单细胞/14DAY 模板的数据集格经组键映射（表单据此出＋），格子名不变', () => {
  const sc = manifest.find((t) => t.id === '单细胞/肿瘤/2+单细胞方案');
  const scDs = paramCellsOf(sc).filter((c) => datasetCellGroup(c.param));
  assert.deepEqual(scDs.map((c) => c.param), ['[训练集 1个]', '[验证集 1个]']);
  assert.deepEqual(scDs.map((c) => datasetCellGroup(c.param)), ['[训练集]', '[验证集]']);
  assert.deepEqual(scDs.map((c) => c.name), ['训练集', '验证集'], '格子名不变（首行必填语义不变）');
  const wy = manifest.find((t) => t.id === '14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习');
  assert.deepEqual(
    paramCellsOf(wy).filter((c) => datasetCellGroup(c.param)).map((c) => c.param),
    ['[数据集]']
  );
  const bib = manifest[0]; // 14天文献计量学：无数据集参数，不出组
  assert.equal(paramCellsOf(bib).some((c) => datasetCellGroup(c.param)), false);
});

test('⑰③ 生成-多条：单细胞训练集 2 条 → 转录组行两条展开，验证集单条不复制', () => {
  const t = manifest.find((x) => x.id === '单细胞/肿瘤/2+单细胞方案');
  const buf = readFileSync(templatePath(t));
  const values = {
    疾病: '2 型糖尿病', 表型: '免疫浸润', '[1个]': '2',
    '[训练集]': ['GSE100001', 'GSE100002'], '[训练集 1个]': 'GSE100001',
    '[验证集]': ['GSE200001'], '[验证集 1个]': 'GSE200001',
    '[英文名]': '',
  };
  const out = generateDocx(buf, t, values);
  const entries = parseZip(out);
  const text = concatDocText(entries);
  assert.ok(text.includes('转录组：GSE100001 GSE200001'), `第 1 行 = 训练集第 1 条 + 验证集单条：${text}`);
  assert.ok(text.includes('转录组：GSE100002'), '第 2 行 = 训练集第 2 条（一条一行）');
  assert.equal((text.match(/转录组：GSE/g) || []).length, 2, '展开行数 = 填写条数');
  for (const mk of ['[训练集 1个]', '[验证集 1个]']) {
    assert.ok(!text.includes(mk), `展开后标记清零：${mk}`);
  }
  for (const e of entries) {
    if (!e.dir && /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) {
      assertXmlWellFormed(e.data.toString('utf8'), `${t.id}:${e.name}`);
    }
  }
});

test('⑰④ 生成-单条/0 条零变化：表单数组单条与老字符串路径逐字节一致；0 条标记诚实保留', () => {
  const t = manifest.find((x) => x.id === '单细胞/肿瘤/2+单细胞方案');
  const buf = readFileSync(templatePath(t));
  const docOf = (values) =>
    parseZip(generateDocx(buf, t, values)).find((e) => e.name === 'word/document.xml').data;
  const base = { 疾病: '2 型糖尿病', 表型: '免疫浸润', '[1个]': '1', '[英文名]': '' };
  const strPath = docOf({ ...base, '[训练集 1个]': 'GSE1', '[验证集 1个]': 'GSE2' });
  const arrPath = docOf({
    ...base,
    '[训练集]': ['GSE1'], '[训练集 1个]': 'GSE1',
    '[验证集]': ['GSE2'], '[验证集 1个]': 'GSE2',
  });
  assert.ok(strPath.equals(arrPath), '单条数组路径（表单(+)未追加）必须与老字符串路径逐字节一致');
  const zero = concatDocText(parseZip(generateDocx(buf, t, { ...base, '[训练集]': [], '[验证集]': [] })));
  assert.ok(zero.includes('[训练集 1个]') && zero.includes('[验证集 1个]'), '0 条：标记诚实保留');
  assert.equal((zero.match(/转录组：/g) || []).length, 1, '0 条不展开出新行');
});

test('⑰⑤ 生成-[数据集] 单印格模板：0/1/3 条三形态（多行一条一行、单条不展开）', () => {
  const t = manifest.find((x) => x.id === '14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习');
  const buf = readFileSync(templatePath(t));
  const textOf = (ds) =>
    concatDocText(parseZip(generateDocx(buf, t, { 疾病: '2 型糖尿病', 药物: '黄芪', '[数据集]': ds, '[英文名]': '' })));
  const zero = textOf([]);
  assert.ok(zero.includes('[数据集]'), '0 条：标记诚实保留');
  const one = textOf(['GSE1']);
  assert.ok(one.includes('GEO数据库：GSE1'), '1 条：等价老占位替换');
  assert.equal((one.match(/GEO数据库：GSE1/g) || []).length, 1, '1 条不展开出新行');
  const many = textOf(['GSE1', 'GSE2', 'GSE3']);
  for (const s of ['GEO数据库：GSE1', 'GEO数据库：GSE2', 'GEO数据库：GSE3']) {
    assert.ok(many.includes(s), `应含展开行「${s}」`);
  }
  assert.ok(!many.includes('[数据集]'), '多条展开后标记清零');
});

test('⑰⑥ 生成-多印格段（[数据集] [数据集]）：段内位置顺填、溢出条目成行', () => {
  const t = manifest.find((x) => x.id === '14DAY/20250711-5+非肿瘤网络毒理学+WGCNA+机器学习');
  const buf = readFileSync(templatePath(t));
  const text = concatDocText(parseZip(generateDocx(buf, t, {
    疾病: 'X', 毒物: 'Y', '[数据集]': ['GSE1', 'GSE2', 'GSE3'], '[英文名]': '',
  })));
  assert.ok(text.includes('GEO数据集：GSE1 GSE2'), `段内 2 个印格位置顺填前 2 条：${text}`);
  assert.ok(text.includes('GEO数据集：GSE3'), '溢出第 3 条单独成行');
  assert.ok(!text.includes('[数据集]'), '标记清零');
});

test('⑰⑦ 生成-散文句不展开：limma 句不复制、标记诚实保留，独立数据集行照常展开', () => {
  const t = manifest.find((x) => x.id === '多组学/4+多组学+AI虚拟筛选');
  const buf = readFileSync(templatePath(t));
  const text = concatDocText(parseZip(generateDocx(buf, t, {
    疾病: 'X', 表型: 'Y', '[1个]': '2',
    '[训练集]': ['T1', 'T2'], '[验证集 1个]': 'V1', '[英文名]': '',
  })));
  assert.ok(text.includes('T1') && text.includes('T2'), '独立数据集行按条数展开');
  assert.equal((text.match(/采用 limma 包对/g) || []).length, 1, '嵌入散文句的分析段不复制');
  assert.ok(text.includes('包对 T1、T2 队列'), '散文句内标记以顿号串联填入（不丢条目）');
  assert.ok(text.includes('V1'), '验证集单条照常填入');
});
