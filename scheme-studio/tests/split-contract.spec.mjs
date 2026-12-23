// 六个占位符契约 + 拆 key 回归（工单 2026-11-26）
// 契约：[疾病英文名]/[表型英文名]/[目标基因]/[目标细胞类型]/[毒物]/[毒物缩写]
// 全链路可识别——表单有格、请求透传、docx 各自替换、空值各自保留、互不借用。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseZip, generateDocx, buildZip, datasetParamGroup } from '../generate.mjs';
import {
  paramCellsOf,
  gateState,
  companionPairsOf,
  companionPlanForMarker,
  companionPlansOfDocText,
  ENGLISH_MARKER_HOSTS,
} from '../app.js';
import { createApp } from '../serve.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8'));
const templatePath = (t) => new URL(`../../assets/scheme/templates/${t.relativePath}`, import.meta.url);
const docTextOf = (buf) => {
  const doc = parseZip(buf).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  const out = [];
  for (const m of doc.matchAll(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g)) {
    const openEnd = m.index + m[0].indexOf('>') + 1;
    out.push(doc.slice(openEnd, m.index + m[0].length - '</w:t>'.length));
  }
  return out.join('');
};

/* ---------- 复现模板：疾病英文与表型英文分别填充 ---------- */

const REPRO_ID = '单细胞/4+单细胞标靶通讯';
const reproMeta = manifest.find((t) => t.id === REPRO_ID);

test('复现模板①：疾病英文与表型英文分别替换，表型位不得出现疾病英文', () => {
  const buf = readFileSync(templatePath(reproMeta));
  const out = generateDocx(buf, reproMeta, {
    疾病: '乳腺癌',
    表型: 'DNA损伤和修复',
    '[疾病英文名]': 'breast ca',
    '[表型英文名]': 'DNA damage and repair',
    '[数据集]': 'GSE161529（人，组织，分组，测序类型）',
  });
  const text = docTextOf(out);
  assert.ok(text.includes('疾病：乳腺癌（breast ca）'), '疾病位替换为疾病英文');
  assert.ok(text.includes('表型：DNA损伤和修复（DNA damage and repair）'), '表型位替换为表型英文');
  assert.ok(!/表型：[^\n]*breast ca/.test(text), '表型位绝不得出现疾病英文（复现缺陷①的精确反断言）');
  assert.ok(!text.includes('[疾病英文名]') && !text.includes('[表型英文名]'), '两标记均不残留');
});

test('复现模板②：空值各自保留，绝不借用其它格的值', () => {
  const buf = readFileSync(templatePath(reproMeta));
  const onlyDisease = docTextOf(
    generateDocx(buf, reproMeta, { 疾病: '乳腺癌', '[疾病英文名]': 'breast ca' })
  );
  assert.ok(onlyDisease.includes('（breast ca）'), '疾病位已填');
  assert.ok(onlyDisease.includes('[表型英文名]'), '表型位空值保留自己的标记原文');
  assert.ok(!/表型：[^\n]*breast ca/.test(onlyDisease), '表型位不借用疾病英文值');
  const none = docTextOf(generateDocx(buf, reproMeta, { 疾病: '乳腺癌' }));
  assert.ok(none.includes('[疾病英文名]') && none.includes('[表型英文名]'), '两空位各自保留');
});

test('复现模板③：旧请求兼容——旧 values 无新 key，新位置保留各自标记，[英文名] 旧值不串位', () => {
  const buf = readFileSync(templatePath(reproMeta));
  const text = docTextOf(generateDocx(buf, reproMeta, { 疾病: '乳腺癌', '[英文名]': 'breast cancer' }));
  assert.ok(text.includes('[疾病英文名]'), '旧请求：疾病英文位保留新标记原文');
  assert.ok(text.includes('[表型英文名]'), '旧请求：表型英文位保留新标记原文');
  assert.ok(!text.includes('breast cancer'), '旧 [英文名] 值不得被填进任何新位置');
});

test('复现模板④：数据集组槽行文本有值逐字替换、无值保留标记（旧请求零变化）', () => {
  const buf = readFileSync(templatePath(reproMeta));
  const filled = docTextOf(generateDocx(buf, reproMeta, { '[数据集]': 'GSE161529（人，组织，分组，测序类型）' }));
  assert.ok(filled.includes('单细胞数据集：GSE161529（人，组织，分组，测序类型）'), '组槽行文本逐字替换');
  assert.ok(!filled.includes('[数据集]'), '组槽标记不残留');
  const empty = docTextOf(generateDocx(buf, reproMeta, {}));
  assert.ok(empty.includes('[数据集]'), '组槽空值保留标记（旧请求零变化）');
});

/* ---------- 六契约登记：表单格 / 门槛 / 伴随配对 / 透传 ---------- */

const SIX = {
  curlyVars: ['疾病', '表型'],
  userMarkers: [],
  aiMarkers: ['[疾病英文名]', '[表型英文名]', '[目标基因]', '[目标细胞类型]', '[毒物]', '[毒物缩写]'],
};

test('契约①：六个占位符全部成格，两个英文名位是 AI 起草格', () => {
  const cells = paramCellsOf(SIX);
  assert.deepEqual(
    cells.map((c) => c.param),
    ['疾病', '表型', '[疾病英文名]', '[表型英文名]', '[目标基因]', '[目标细胞类型]', '[毒物]', '[毒物缩写]'],
    '宿主格 + 六契约逐一成格（顺序=登记序）'
  );
  assert.deepEqual(
    cells.slice(2).map((c) => c.aiDraft),
    [true, true, true, true, true, true],
    '方括号非数据集类=AI 项（手动输入+可留空，不留空则保留标记）'
  );
});

test('契约②：六个占位符全链路替换——各自填入、互不借用、空值保留', () => {
  // 合成最小 docx（零依赖 buildZip）：六契约各一个语义位
  const docXml =
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    `<w:p><w:r><w:t>疾病：{{疾病}}（[疾病英文名]）表型：{{表型}}（[表型英文名]）</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t>目标基因：[目标基因]；目标细胞类型：[目标细胞类型]</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t>毒物：[毒物]（缩写 [毒物缩写]）</w:t></w:r></w:p>` +
    `</w:body></w:document>`;
  const buf = buildZip([{ name: 'word/document.xml', data: Buffer.from(docXml, 'utf8') }]);
  const meta = {
    id: 'fixture/六契约',
    curlyVars: ['疾病', '表型'],
    userMarkers: [],
    aiMarkers: SIX.aiMarkers,
  };
  const all = docTextOf(
    generateDocx(buf, meta, {
      疾病: '乳腺癌',
      '[疾病英文名]': 'breast cancer',
      '[表型英文名]': 'DNA damage and repair',
      '[目标基因]': 'BRCA1',
      '[目标细胞类型]': 'tumor cells',
      '[毒物]': 'cisplatin',
      '[毒物缩写]': 'DDP',
    })
  );
  assert.ok(all.includes('breast cancer') && all.includes('DNA damage and repair'), '两个英文名各自替换');
  assert.ok(all.includes('BRCA1') && all.includes('tumor cells') && all.includes('cisplatin') && all.includes('DDP'), '四个新契约各自替换');
  const empty = docTextOf(generateDocx(buf, meta, { '[疾病英文名]': 'breast cancer' }));
  assert.ok(empty.includes('[表型英文名]') && empty.includes('[目标基因]') && empty.includes('[毒物缩写]'), '空位保留各自标记');
  const afterPhenotype = empty.slice(empty.indexOf('表型：'));
  assert.ok(!afterPhenotype.includes('breast cancer'), '表型位不借用已填值（疾病位的合法值不算数）');
});

test('契约③：伴随配对——疾病英文名挂疾病行、表型英文名挂表型行，计划互不串', () => {
  assert.deepEqual(ENGLISH_MARKER_HOSTS['[疾病英文名]'], '疾病');
  assert.deepEqual(ENGLISH_MARKER_HOSTS['[表型英文名]'], '表型');
  const plan1 = companionPlanForMarker('[疾病英文名]', 1);
  assert.deepEqual(plan1, { marker: '[疾病英文名]', host: '疾病', hosts: ['疾病'], spots: 1 });
  const plan2 = companionPlanForMarker('[表型英文名]', 1);
  assert.deepEqual(plan2, { marker: '[表型英文名]', host: '表型', hosts: ['表型'], spots: 1 });
  const cells = paramCellsOf(SIX);
  const pairs = companionPairsOf(cells, [plan1, plan2]);
  assert.equal(pairs.length, 2, '两条计划各自配对');
  assert.equal(pairs[0].hostCell.param, '疾病');
  assert.equal(pairs[0].markerCell.param, '[疾病英文名]');
  assert.equal(pairs[1].hostCell.param, '表型');
  assert.equal(pairs[1].markerCell.param, '[表型英文名]');
  // 登记簿宿主未登记（双疾病 {{疾病1}}）→ 回退正文推导
  const plans = companionPlansOfDocText('疾病：{{疾病1}}（[疾病英文名]）', ['[疾病英文名]'], ['疾病1']);
  assert.deepEqual(plans[0].host, '疾病1', '登记簿宿主未登记时回退正文推导宿主');
});

test('契约④：AI 起草按宿主行取值——/api/ai-draft kind 随宿主参数名（表型起草表型英文）', async () => {
  const app = createApp({ llmFactory: () => ({ chat: async () => 'DNA damage and repair' }) });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    // kind=表型（表型行 AI 按钮）→ 起草值只应写进表型英文名格（前端只写自己的格；端点只回草稿）
    const res = await fetch(base + '/api/ai-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'DNA损伤和修复', kind: '表型' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.match(body.draft, /^[\x20-\x7e]+$/, '草稿必须是纯英文（parseDraft 已拒中文）');
    // kind 缺失 400：宿主参数名必传（防「无宿主上下文」的草稿串位）
    const bad = await fetch(base + '/api/ai-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'DNA损伤和修复' }),
    });
    assert.equal(bad.status, 400);
  } finally {
    app.close();
  }
});

/* ---------- 数据集五项回归：命名数据集主标记 + 旧形状 ---------- */

test('数据集①：[单细胞数据集]/[转录组数据集] 与 [数据集] 同权（组键=自身、子字段随主）', () => {
  assert.equal(datasetParamGroup('[单细胞数据集]'), '[单细胞数据集]');
  assert.equal(datasetParamGroup('[转录组数据集]'), '[转录组数据集]');
  assert.equal(datasetParamGroup('[数据集]'), '[数据集]');
  // 子字段机制已废除（工单 item 37）：组主标记即槽位，无子字段概念
});

test('数据集②：命名主标记按各自组独立展开——单细胞条目不串进转录组位', () => {
  const t = manifest.find((x) => x.id.includes('8+ 转录组单细胞MR'));
  const buf = readFileSync(templatePath(t));
  const entry = (gse, species) => ({ gse, species, tissue: '', groups: '', seqType: '', confirmed: true });
  const out = generateDocx(
    buf,
    t,
    {},
    undefined,
    {
      '[单细胞数据集]': [entry('GSE111111', 'Homo sapiens')],
      '[转录组数据集]': [entry('GSE222222', 'Mus musculus'), entry('GSE333333', 'Homo sapiens')],
    }
  );
  const text = docTextOf(out);
  assert.ok(text.includes('GSE111111'), '单细胞位印单细胞条目');
  assert.ok(text.includes('GSE222222') && text.includes('GSE333333'), '转录组位印转录组条目');
  // 精确独立性：单细胞段与转录组段互不串条目（拆 key 前同 key 同值是缺陷）
  const scIdx = text.indexOf('GSE111111');
  const txIdx = text.indexOf('GSE222222');
  assert.ok(scIdx >= 0 && txIdx >= 0 && scIdx < txIdx, '单细胞条目先于转录组条目（文档序）');
  const between = text.slice(scIdx, txIdx);
  assert.ok(!between.includes('GSE222222') && !between.includes('GSE333333'), '单细胞段与转录组段互不串条目');
});

/* ---------- 生成门槛不变量（工单不变量收口） ---------- */

test('门槛不变量：待替换语义槽缺失 → 禁生成并列缺项；AI 项留空放行（保留各自标记）', () => {
  const cells = paramCellsOf({ id: 'fixture/门槛', curlyVars: ['疾病'], userMarkers: ['[数据集]'], aiMarkers: ['[疾病英文名]'] });
  const g = gateState(cells, ['乳腺癌', 'GSE1（人，组织，分组，测序类型）', '']);
  assert.equal(g.canGenerate, true, '必填（疾病+数据集组）齐、AI 项留空 → 可生成（AI 空值保留标记）');
  const g2 = gateState(cells, ['', 'GSE1（人，组织，分组，测序类型）', 'x']);
  assert.equal(g2.canGenerate, false, '必填缺失 → 禁生成');
  assert.deepEqual(g2.missing, ['疾病'], '必填缺失列缺项');
  const g3 = gateState(cells, ['乳腺癌', '', 'x']);
  assert.equal(g3.canGenerate, false, '数据集组（用户必填格）缺失 → 禁生成');
  assert.deepEqual(g3.missing, ['数据集（整行拼装）'], '组槽缺失列缺项（不变量：不得原样漏进文档）');
});
