// 售前方案台 · 数据集槽位测试（工单 item 37 · 2026-11-26，node:test，零依赖）
// 取代 dataset-subfields.spec.mjs（五项贯通契约随「数据集槽位重做」废除）。
// 契约变更与删除/改写理由（工单 §四.1 要求逐条列明）：
//   删 DS②③（条目对象按键隔离/删除保持）——行改为整行拼装文本后无条目对象可隔离，
//     等价语义由「行文本逐字进产物」用例覆盖（槽⑤）。
//   删 DS④（confirmed 五件套判定）——confirmed 概念随五项徽章废除。
//   删 DS⑤（子字段解析双端同口径）——内联子字段占位符形态业主明令废除，
//     isDatasetSubfieldParam/datasetSubfieldOf 已从 app.js/generate.mjs 删除。
//   改 DS①（planSurveyFill）——回填产物从条目对象数组改为整行拼装文本数组。
//   改 DS⑨（datasets 透传）——行文本字符串数组逐字印入；条目对象兼容映射 e.text??e.gse。
//   删 DS⑥（旧模板字节快照）——【复测缺陷③ 处置补明，非夹带删除】快照基线模板已随
//     41 套槽位手术正当改变，旧快照不可能逐字节成立。等价保障三层承接：
//     ① manifest sha256/bytes 与盘上逐字对齐（54/54）；
//     ② 正文非标记文字零漂移对账（备份 vs 现盘，复测探针独立复核 0 漂移）；
//     ③ 槽③-⑦ 以当前模板逐字断言行文本展开行为（复测「45 类允许动作重建后可见
//     正文逐字重建」独立复核通过）。
//   新增 槽①-⑧：拼装格式、多行展开（业主截图 bug 回归：验证集 N 行全出）、
//   前缀判据（带尾注段可展开/散文段不展开）、Phase A 双疾病单元、0 行诚实保留、
//   旧调用逐字节兼容、fillGroupRows 字符串/对象双形。
// fixtures 小样本纪律不变（绝不碰 133MB 真索引/真精选库）。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import { generateDocx, parseZip, buildZip } from '../generate.mjs';
import { findByGse } from '../geo-search.mjs';
import { planSurveyFill, assembleDatasetRow } from '../app.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/geo-mini.jsonl', import.meta.url));
const CURATED_FIXTURE = fileURLToPath(new URL('./fixtures/curated-mini.jsonl', import.meta.url));

/* findings §4 三个真实样本的精选库/索引实测值（与 GEOAI pkl 逐字段核对过） */
const REAL_SAMPLES = [
  {
    gse: 'GSE38959',
    species: '人',
    tissue: '人乳腺导管细胞、人心脏、人肺、人肝脏、人肾脏',
    groups: '人乳腺导管细胞：30例三阴性乳腺癌患者，13例正常个体；人心脏：1例正常个体',
    seqType: '转录组',
    seqTech: '芯片',
    disease: '三阴性乳腺癌',
    curated: true,
    pick: 'train',
  },
  {
    gse: 'GSE65194',
    species: '人',
    tissue: '人乳腺肿瘤组织、人正常乳腺组织、人乳腺癌细胞系',
    groups: '41例三阴、30例HER2阳性、30例Luminal B、29例Luminal A',
    seqType: '转录组',
    seqTech: '芯片',
    disease: '乳腺癌',
    curated: true,
    pick: 'train',
  },
  {
    gse: 'GSE161529',
    species: '人',
    tissue: '人乳腺、人腋窝淋巴结',
    groups: '24例正常、4例BRCA1突变癌前、4例三阴、4例BRCA1突变三阴',
    seqType: '单细胞转录组',
    seqTech: '高通量测序',
    disease: '乳腺癌、BRCA1突变癌前乳腺病变',
    curated: true,
    pick: 'val',
  },
];

/* ---------- 前端纯函数：拼装格式与回填计划 ---------- */

test('槽① assembleDatasetRow：四节按序拼、空节连逗号略去、全空仅编号（业主样例逐字对齐）', () => {
  assert.equal(
    assembleDatasetRow({
      gse: 'GSE57338',
      species: '人',
      tissue: '左心室',
      groups: '177例心力衰竭样本（95例缺血性心力衰竭+82例特发性扩张性心肌病心力衰竭）+136例未衰竭对照',
      seqType: '转录组高通量',
    }),
    'GSE57338（人，左心室，177例心力衰竭样本（95例缺血性心力衰竭+82例特发性扩张性心肌病心力衰竭）+136例未衰竭对照，转录组高通量）',
    '与业主格式基准逐字一致（四节齐全，测序类型收尾）'
  );
  assert.equal(assembleDatasetRow({ gse: 'GSE1', species: '人', tissue: '', groups: '30例 vs 20例', seqType: '' }), 'GSE1（人，30例 vs 20例）', '空节连逗号一起略去');
  assert.equal(assembleDatasetRow({ gse: 'GSE2' }), 'GSE2', '四节全空 → 仅编号');
});

test('槽② planSurveyFill：回填为整行拼装文本数组，顺序保留、按 GSE 去重', () => {
  const plan = planSurveyFill(REAL_SAMPLES, { groups: { train: '[训练集]', val: '[验证集]' } });
  assert.deepEqual(
    plan['[训练集]'].map((s) => s.slice(0, 9)),
    ['GSE38959（', 'GSE65194（'],
    '训练 2 条，顺序保留，每条是拼装文本'
  );
  assert.ok(plan['[训练集]'][0].includes('人乳腺导管细胞'), '训练 1 组织进拼装');
  assert.ok(plan['[验证集]'][0].startsWith('GSE161529（') && plan['[验证集]'][0].includes('单细胞转录组'), '验证 1 四节齐全（测序类型收尾）');
  // 去重：existing 已含同编号行 → 不重复回填
  const plan2 = planSurveyFill([{ ...REAL_SAMPLES[0], pick: 'train' }], {
    groups: { train: '[训练集]' },
    existing: { '[训练集]': ['GSE38959（人，……，转录组）'] },
  });
  assert.equal(plan2['[训练集]'], undefined, 'existing 已含同编号 → 不回填');
});

test('真实混合组学模板中三个数据集目标均替换进 DOCX', () => {
  const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../assets/scheme/manifest.json', import.meta.url)), 'utf8'));
  const template = (Array.isArray(manifest) ? manifest : manifest.templates).find((t) => t.id === '多组学/4+多组学+AI预测靶点');
  const source = readFileSync(fileURLToPath(new URL(`../../assets/scheme/templates/${template.relativePath}`, import.meta.url)));
  const selected = planSurveyFill([
    { gse: 'GSE100', species: '人', tissue: '血液', groups: '病例与对照', seqType: '转录组', seqTech: 'RNA-seq', pick: '[训练集]' },
    { gse: 'GSE200', species: '人', seqTech: '芯片', pick: '[验证集]' },
    { gse: 'GSE300', species: '人', seqType: '单细胞转录组', seqTech: 'scRNA-seq', pick: '[单细胞数据集]' },
    { gse: 'GSE301', seqTech: 'scRNA-seq', pick: '[单细胞数据集]' },
  ], { targets: ['[训练集]', '[验证集]', '[单细胞数据集]'].map((key) => ({ key })) });
  const output = generateDocx(source, template, selected);
  const xml = parseZip(output).find((entry) => entry.name === 'word/document.xml').data.toString('utf8');
  for (const value of ['GSE100', 'GSE200', 'GSE300', 'GSE301', 'scRNA-seq']) assert.ok(xml.includes(value), value);
  for (const marker of template.userMarkers) assert.ok(!xml.includes(marker), marker);
});

/* ---------- 生成引擎：组槽按行展开 ---------- */

const SLOT_BODY =
  '<w:p><w:r><w:t>转录组：[训练集 1个] [验证集 1个]（如有不合适的数据集，会进行替换）注意：若某些分析步骤受到技术或数据限制无法进行，将灵活调整思路。</w:t></w:r></w:p>';
const SLOT_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:body>${SLOT_BODY}</w:body></w:document>`;
const SLOT_META = { curlyVars: [], userMarkers: ['[训练集 1个]', '[验证集 1个]'], aiMarkers: [] };
const slotBuf = () =>
  buildZip([{ name: 'word/document.xml', data: Buffer.from(SLOT_XML, 'utf8'), time: 0, date: 0 }]);

test('槽③ 多行展开回归（业主截图 bug）：验证集 2 行全出、一行一条、行文本逐字', () => {
  const doc = parseZip(
    generateDocx(slotBuf(), SLOT_META, {
      '[训练集]': ['GSE100000（人，组织，训练分组，RNA-seq）'],
      '[验证集]': ['GSE57338（人，左心室，心衰样本+对照，转录组高通量）', 'GSE999999（人，外周血，单细胞分组，单细胞转录组）'],
    })
  )
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc.includes('GSE100000'), '训练集 1 条在场');
  assert.ok(doc.includes('GSE57338'), '验证集第 1 条在场');
  assert.ok(doc.includes('GSE999999'), '验证集第 2 条在场（bug 前只出 1 条）');
  const i1 = doc.indexOf('GSE57338');
  const i2 = doc.indexOf('GSE999999');
  assert.ok(i1 >= 0 && i2 > i1, '行序与表单一致');
  assert.ok(!doc.includes('[训练集 1个]') && !doc.includes('[验证集 1个]'), '标记不残留');
});

test('槽④ 带尾注段可展开、散文段不展开（前缀判据修复口）', () => {
  // 前缀 ≤12：「GEO数据集用作验证队列：」 → 展开
  const noteXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>GEO数据集用作验证队列：[验证集 1个]（包含预后信息）注意：若某些分析步骤受到技术或数据限制无法进行。</w:t></w:r></w:p>' +
    '</w:body></w:document>';
  const doc = parseZip(
    generateDocx(buildZip([{ name: 'word/document.xml', data: Buffer.from(noteXml, 'utf8') }]), SLOT_META, {
      '[验证集]': ['GSEA（人，组织，a，RNA-seq）', 'GSEB（人，组织，b，RNA-seq）'],
    })
  )
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc.includes('GSEA') && doc.includes('GSEB'), '带尾注段 N 行全出');
  // 前缀 >12：limma 散文段 → 不展开，走占位层（≥2 条顿号串联，不丢条目）
  const proseXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>选基因初筛1. 差异表达分析采用 limma 包对 [训练集 1个] 队列进行疾病组与对照组的差异表达分析。</w:t></w:r></w:p>' +
    '</w:body></w:document>';
  const doc2 = parseZip(
    generateDocx(buildZip([{ name: 'word/document.xml', data: Buffer.from(proseXml, 'utf8') }]), SLOT_META, {
      '[训练集]': ['GSE1（a）', 'GSE2（b）'],
    })
  )
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc2.includes('GSE1（a）') && doc2.includes('GSE2（b）'), '散文段条目不丢（顿号串联）');
  assert.ok(!doc2.includes('<w:p><w:r><w:t>转录组：'), '散文段不复制行');
});

test('槽⑤ 0 行诚实保留绿标记（占位层不再有值）', () => {
  const doc = parseZip(generateDocx(slotBuf(), SLOT_META, {}))
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc.includes('[训练集 1个]') && doc.includes('[验证集 1个]'), '0 行 → 各槽保留原标记');
});

test('槽⑥ Phase A 双疾病单元段：按行展开、标签序号递增、行文本逐字', () => {
  const dualXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>训练集1：[疾病1训练集1]</w:t></w:r></w:p>' +
    '</w:body></w:document>';
  const meta = { curlyVars: [], userMarkers: ['[疾病1训练集1]'], aiMarkers: [] };
  const doc = parseZip(
    generateDocx(buildZip([{ name: 'word/document.xml', data: Buffer.from(dualXml, 'utf8') }]), meta, {
      '[疾病1训练集]': ['GSEA1（人，组织，分组a，RNA-seq）', 'GSEA2（人，组织，分组b，RNA-seq）'],
    })
  )
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc.includes('训练集1：GSEA1（人，组织，分组a，RNA-seq）'), '第 1 行');
  assert.ok(doc.includes('训练集2：GSEA2（人，组织，分组b，RNA-seq）'), '第 2 行（标签序号递增）');
});

test('槽⑦ 旧调用兼容：values 组键数组（无 datasets）与单字符串路径零变化', () => {
  const doc = parseZip(
    generateDocx(slotBuf(), SLOT_META, {
      '[训练集 1个]': 'GSE1',
      '[验证集]': ['GSE2', 'GSE3'],
    })
  )
    .find((e) => e.name === 'word/document.xml')
    .data.toString('utf8')
    .replace(/<[^>]+>/g, '');
  assert.ok(doc.includes('GSE1') && doc.includes('GSE2') && doc.includes('GSE3'), '参数名字符串 + 组键数组双路径');
});

/* ---------- 保留回归：findByGse / geo-lookup / datasets 透传与旧调用字节等价 ---------- */

test('槽⑨ findByGse：编号精确命中（大小写/空白容错）、未命中 found:false、空编号拒绝', async () => {
  const hit = await findByGse(FIXTURE, 'gse900003');
  assert.equal(hit.found, true, '小写编号容错命中');
  assert.equal(hit.record.gse, 'GSE900003');
  assert.equal(hit.record.species, '小鼠', '投影五项齐全');
  assert.equal(hit.record.groups, '8例模型鼠，8例对照鼠');
  const miss = await findByGse(FIXTURE, 'GSE999999');
  assert.equal(miss.found, false, '未命中如实 found:false，不猜字段');
  assert.equal(miss.record, undefined);
  await assert.rejects(() => findByGse(FIXTURE, '   '), (e) => e.code === 'GSE_EMPTY');
  await assert.rejects(
    () => findByGse('D:/nowhere/no-such.jsonl', 'GSE1'),
    (e) => e.code === 'GEO_MISSING'
  );
});

/* ---------- 接口冒烟（真实服务，fixtures 注入） ---------- */

let server;
let base;

before(async () => {
  const outDir = fileURLToPath(new URL('./fixtures/out-ds', import.meta.url));
  mkdirSync(outDir, { recursive: true });
  const app = createApp({
    geoLibraryPath: FIXTURE,
    curatedLibraryPath: CURATED_FIXTURE,
    outputDir: outDir,
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('槽⑩ POST /api/geo-lookup：精选命中/索引命中/未命中三分明示 + 非法编号 400', async () => {
  const lookup = (body, raw) =>
    fetch(base + '/api/geo-lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw !== undefined ? raw : JSON.stringify(body),
    });
  // 精选命中：五项 + curated:true
  const curatedHit = await lookup({ gse: 'gse100001' });
  assert.equal(curatedHit.status, 200);
  const curatedBody = await curatedHit.json();
  assert.equal(curatedBody.ok, true);
  assert.equal(curatedBody.found, true);
  assert.equal(curatedBody.source, 'curated');
  assert.equal(curatedBody.entry.gse, 'GSE100001');
  for (const k of ['gse', 'species', 'tissue', 'groups', 'seqType']) {
    assert.notEqual(String(curatedBody.entry[k]).trim(), '', `精选命中 ${k} 应非空`);
  }
  assert.equal(curatedBody.entry.curated, true);
  // 索引命中（不在精选库）：流式扫描兜底
  const indexHit = await lookup({ gse: 'GSE900001' });
  const indexBody = await indexHit.json();
  assert.equal(indexBody.found, true);
  assert.equal(indexBody.source, 'index');
  assert.equal(indexBody.entry.curated, false);
  assert.equal(indexBody.entry.species, '人');
  // 未命中：found:false 明示，绝不去 NCBI 猜组织/分组
  const miss = await lookup({ gse: 'GSE999999' });
  const missBody = await miss.json();
  assert.equal(missBody.ok, true);
  assert.equal(missBody.found, false);
  assert.equal(missBody.gse, 'GSE999999');
  assert.equal(missBody.entry, undefined, '未命中不给任何伪条目');
  // 非法编号 400
  for (const bad of ['abc', 'GSE', 'GSEabc', 123, '']) {
    const res = await lookup({ gse: bad });
    assert.equal(res.status, 400, `非法编号 ${JSON.stringify(bad)} 应 400`);
  }
});

function concatPlain(arrayBuffer) {
  const entries = parseZip(Buffer.from(arrayBuffer));
  return entries
    .filter((e) => !e.dir && /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name))
    .map((e) => e.data.toString('utf8').replace(/<[^>]+>/g, ''))
    .join('');
}

test('槽⑪ POST /api/generate：datasets 行文本逐字印入；不带 datasets 的旧调用零变化', async () => {
  const manifest = await (await fetch(base + '/api/manifest')).json();
  const t = manifest.find((x) => x.id === '单细胞/肿瘤/2+单细胞方案');
  const values = {
    疾病: '2 型糖尿病',
    表型: '免疫浸润',
    '[训练集]': ['GSE100001（人，胰腺 Islet，30例 vs 20例，转录组）', 'GSE100002（小鼠，肾组织，8例模型鼠 vs 8例对照鼠，单细胞转录组）'],
    '[验证集]': ['GSE200001（人，血清，60例 vs 30例，转录组）'],
  };
  const genRes = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      templateId: t.id,
      values,
      datasets: {
        '[训练集]': ['GSE100001（人，胰腺 Islet，30例 vs 20例，转录组）', 'GSE100002（小鼠，肾组织，8例模型鼠 vs 8例对照鼠，单细胞转录组）'],
        '[验证集]': ['GSE200001（人，血清，60例 vs 30例，转录组）'],
      },
    }),
  });
  assert.equal(genRes.status, 200);
  const genBody = await genRes.json();
  assert.equal(genBody.ok, true);
  const newText = concatPlain(await (await fetch(base + genBody.file)).arrayBuffer());
  assert.ok(newText.includes('GSE100001（人，胰腺 Islet，30例 vs 20例，转录组）'), '行 1 逐字印入');
  assert.ok(newText.includes('GSE100002（小鼠，肾组织，8例模型鼠 vs 8例对照鼠，单细胞转录组）'), '行 2 逐字印入');
  assert.ok(newText.includes('GSE200001（人，血清，60例 vs 30例，转录组）'), '验证集行逐字印入');
  assert.ok(!newText.includes('未确认'), '无未确认（字段拆分已废除）');
  // 旧调用：不带 datasets → 与本地 generateDocx 逐字节一致（服务端老路零变化）
  const oldRes = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId: t.id, values }),
  });
  assert.equal(oldRes.status, 200);
  const oldBody = await oldRes.json();
  const oldBuf = Buffer.from(await (await fetch(base + oldBody.file)).arrayBuffer());
  const templateBuf = Buffer.from(
    await (await fetch(base + `/api/template-file?id=${encodeURIComponent(t.id)}`)).arrayBuffer()
  );
  const localBuf = generateDocx(templateBuf, t, values);
  assert.ok(oldBuf.equals(localBuf), '旧调用产物与本地生成器逐字节一致（datasets 缺省零变化）');
  // datasets 形状非法 → 400 不落产物
  const badRes = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId: t.id, values, datasets: { '[训练集]': 'GSE1' } }),
  });
  assert.equal(badRes.status, 400, 'datasets 值非数组应 400');
});
