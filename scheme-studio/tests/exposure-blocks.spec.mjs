/* 工单：MIMIC 双暴露下拉 + 标准件拼接 —— 测试
   覆盖：标准件库加载/坏文件降级、GET /api/exposure-blocks、/api/generate exposures 400 矩阵、
   ⟦槽:暴露因素N⟧ 整段替换（样式随件/去高亮/未选留绿）、前端纯函数（槽位映射/选项标签/
   互斥排除/门槛选填）。既有四套用例零触碰。 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseZip, buildZip, generateDocx, replaceExposureSlots } from '../generate.mjs';
import { createApp, loadExposureBlocks, resolveExposureBlocksPath } from '../serve.mjs';
import {
  EXPOSURE_SLOT_PARAMS,
  exposureSlotOf,
  exposureOptionLabel,
  exposureOptionsFor,
  gateState,
} from '../app.js';

// 资产锚定 import.meta.url（cwd 无关，防跨目录运行误判）
const EXPOSURE_ASSET_DEFAULT = fileURLToPath(
  new URL('../../assets/scheme/exposure-blocks.json', import.meta.url)
);
const EXPOSURE_ASSET_STAGING = fileURLToPath(
  new URL('../../assets/scheme/_staging/pipeline/blocklib.json', import.meta.url)
);
const manifest = JSON.parse(
  readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
);
const mimic = manifest.find((x) => x.id === 'MIMIC/4+MIMIC回顾性研究');
const templateBuf = readFileSync(
  new URL(`../../assets/scheme/templates/${mimic.relativePath}`, import.meta.url)
);
const TEMPLATE_GREEN_HL = 7; // v6 模板侧共 7 处绿（模板文件不动，绿是模板侧审查信号）
// 生成产物零绿（验收打回 2026-11-23）：无论绿藏在有字运行/空运行/段落标记 rPr，一律剥离——
// 未填标记与未选槽段的诚实信号由标记文本本身承担，不再依赖绿色。
const OUTPUT_GREEN_HL = 0;

const lib = loadExposureBlocks(EXPOSURE_ASSET_DEFAULT);
const blockOf = (id) => {
  const b = lib.blocks.find((x) => x.id === id);
  if (!b) throw new Error(`标准件不存在：${id}`);
  return { name: b.inline, paras: b.paras };
};

function docText(docxBuffer) {
  return parseZip(docxBuffer)
    .filter((e) => /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name))
    .map((e) => e.data.toString('utf8').replace(/<[^>]+>/g, ''))
    .join('');
}

function docPartXml(docxBuffer, name = 'word/document.xml') {
  return parseZip(docxBuffer).find((e) => e.name === name).data.toString('utf8');
}

function greenHlCount(xml) {
  return (xml.match(/<w:highlight w:val="green"\/>/g) || []).length;
}

// 零依赖 XML 合法性检查（与 studio.spec 同口径）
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
    if (m[1]) assert.equal(stack.pop(), m[2], `XML 标签不配对 ${label}`);
    else if (!m[4]) stack.push(m[2]);
  }
  textRanges.push([last, x.length]);
  assert.equal(stack.length, 0, `XML 标签未闭合 ${label}: ${stack.join(',')}`);
}

function makeTmpDir() {
  return mkdtempSync(path.join(tmpdir(), 'exposure-blocks-test-'));
}

/* ---------- 一、资产与加载 ---------- */

test('①① 正式资产 exposure-blocks.json 与 staging blocklib.json 内容逐字一致且 12 件', () => {
  const formal = readFileSync(EXPOSURE_ASSET_DEFAULT);
  const staging = readFileSync(EXPOSURE_ASSET_STAGING);
  assert.ok(formal.equals(staging), '正式资产应为 staging 标准件库的原样拷贝');
  const parsed = JSON.parse(formal.toString('utf8'));
  assert.equal(parsed.blocks.length, 12);
});

test('①② resolveExposureBlocksPath：默认资产路径；EXPOSURE_BLOCKS_PATH 环境变量覆盖', () => {
  const def = resolveExposureBlocksPath({});
  assert.ok(def.endsWith(path.join('assets', 'scheme', 'exposure-blocks.json')), def);
  const custom = resolveExposureBlocksPath({ EXPOSURE_BLOCKS_PATH: 'D:/somewhere/lib.json' });
  assert.equal(custom, path.resolve('D:/somewhere/lib.json'));
});

test('①③ loadExposureBlocks 真库：12 件、字段齐全、id 唯一、paras 均为非空 rawXml', () => {
  assert.equal(lib.exists, true);
  assert.equal(lib.blocks.length, 12);
  assert.equal(lib.skipped, 0);
  const ids = lib.blocks.map((b) => b.id);
  assert.equal(new Set(ids).size, 12, `id 应唯一：${ids.join(',')}`);
  for (const b of lib.blocks) {
    assert.ok(b.id && b.inline, `id/inline 非空：${b.id}`);
    assert.ok(Array.isArray(b.paras) && b.paras.length >= 2, `至少 2 段：${b.id}`);
    for (const p of b.paras) {
      assert.ok(typeof p === 'string' && p.startsWith('<w:p'), `rawXml 段落形态：${b.id}`);
      // 标准件自带段落可有 <w:highlight w:val="none"/>（显式无色，SHR/PWR/TYGACAG 实测存在），
      // 但绝不允许绿色（绿=未替换，审查语义）；生成层 sanitize 会把两者都剥净。
      assert.ok(!p.includes('<w:highlight w:val="green"'), `标准件不得自带绿高亮：${b.id}`);
    }
  }
});

test('①④ 坏文件降级矩阵：缺失/坏 JSON/结构不符/空库/残缺件跳过——不崩、exists:false', () => {
  const tmp = makeTmpDir();
  try {
    const missing = loadExposureBlocks(path.join(tmp, 'no-such.json'));
    assert.equal(missing.exists, false);
    assert.ok(missing.reason.includes('文件缺失'));

    const badJsonPath = path.join(tmp, 'bad.json');
    writeFileSync(badJsonPath, '{not json');
    const bad = loadExposureBlocks(badJsonPath);
    assert.equal(bad.exists, false);
    assert.ok(bad.reason.includes('JSON 解析失败'));

    const badStructPath = path.join(tmp, 'struct.json');
    writeFileSync(badStructPath, '{"foo": 1}');
    const badStruct = loadExposureBlocks(badStructPath);
    assert.equal(badStruct.exists, false);
    assert.ok(badStruct.reason.includes('结构不符'));

    const emptyPath = path.join(tmp, 'empty.json');
    writeFileSync(emptyPath, '{"blocks": []}');
    assert.equal(loadExposureBlocks(emptyPath).exists, false);

    // 残缺件（缺 id/缺 paras）与重 id 跳过计数，好件照常入库
    const mixedPath = path.join(tmp, 'mixed.json');
    const good = { id: 'X1', inline: '好件', paras: [{ rawXml: '<w:p><w:r><w:t>a</w:t></w:r></w:p>' }] };
    writeFileSync(
      mixedPath,
      JSON.stringify({
        blocks: [good, { id: '', inline: '没id' }, { id: 'X2', inline: '没段落' }, good],
      })
    );
    const mixed = loadExposureBlocks(mixedPath);
    assert.equal(mixed.exists, true);
    assert.deepEqual(mixed.blocks.map((b) => b.id), ['X1']);
    assert.equal(mixed.skipped, 3);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------- 二、HTTP API ---------- */

let server;
let base;
let outDir;

before(async () => {
  outDir = makeTmpDir();
  const app = createApp({ outputDir: outDir, exposureBlocksPath: EXPOSURE_ASSET_DEFAULT });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  server = app;
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  rmSync(outDir, { recursive: true, force: true });
});

const outCount = () => readdirSync(outDir).filter((f) => f.endsWith('.docx')).length;

test('②① GET /api/exposure-blocks：available:true、12 件、暴露 id/inline/lines 三字段（不外泄 rawXml）', async () => {
  const res = await fetch(base + '/api/exposure-blocks');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.available, true);
  assert.equal(body.count, 12);
  assert.equal(body.blocks.length, 12);
  for (const b of body.blocks) {
    assert.ok(b.id && b.inline);
    // DS-EDITOR 联动并入（2026-11-23）：增 lines 全文行（编辑器槽段实时预览用）；rawXml 仍不外泄
    assert.deepEqual(Object.keys(b).sort(), ['id', 'inline', 'lines'], '下拉数据源只暴露 id/inline/lines');
    assert.ok(Array.isArray(b.lines) && b.lines.length >= 2, `lines 全文行：${b.id}`);
    assert.ok(b.lines.every((x) => typeof x === 'string' && !x.includes('<')), 'lines 为纯文本行');
  }
  const gpr = body.blocks.find((b) => b.id === 'GPR');
  assert.ok(gpr.lines.some((x) => x.includes('葡萄糖钾比值')), '首行=指标名');
  assert.ok(gpr.lines.some((x) => x.includes('PMID')), '含文献号行');
});

test('②② 400 矩阵：非对象/未知槽/非字符串/未知件——一律 400 且不落任何产物', async () => {
  const before0 = outCount();
  const cases = [
    ['exposures 为字符串', { templateId: mimic.id, values: {}, exposures: 'GPR' }],
    ['exposures 为数组', { templateId: mimic.id, values: {}, exposures: ['GPR'] }],
    ['未知槽 slot3', { templateId: mimic.id, values: {}, exposures: { slot3: 'GPR' } }],
    ['非字符串件名', { templateId: mimic.id, values: {}, exposures: { slot1: 123 } }],
    ['未知标准件', { templateId: mimic.id, values: {}, exposures: { slot1: 'NOT_EXIST' } }],
  ];
  for (const [name, body] of cases) {
    const res = await fetch(base + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, `应 400：${name}`);
    const data = await res.json();
    assert.equal(data.ok, false, name);
    assert.ok(data.error, `应有错误说明：${name}`);
  }
  assert.equal(outCount(), before0, '400 路径不落产物');
});

test('②③ 200：exposures 单选槽1——亮点句自动补指标名、槽1整段替换、槽2保留绿色', async () => {
  const res = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      templateId: mimic.id,
      values: { 疾病: '脓毒症' }, // 暴露因素1 留空：由一致性守卫以标准件指标名补上
      exposures: { slot1: 'GPR' },
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  const xml = docPartXml(await (await fetch(base + data.file)).arrayBuffer());
  const plain = xml.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('葡萄糖钾比值（Glucose-to-potassium ratio，GPR）'), '槽1指标名段落');
  assert.ok(plain.includes('GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）'), '槽1公式段落');
  assert.ok(plain.includes('PMID： 41507796'), '槽1文献号段落');
  assert.ok(plain.includes('脓毒症'), '亮点句疾病照常填充');
  assert.ok(!plain.includes('⟦槽:暴露因素1⟧'), '槽1标记消失');
  assert.ok(plain.includes('⟦槽:暴露因素2⟧'), '槽2未选：保留原样待审');
  assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, '生成产物零绿（未选槽段的绿也剥，诚实信号=标记文本）');
  assertXmlWellFormed(xml, 'slot1-only');
});

test('②④ 200：双槽各选一件且同件互不拦（服务端不管组合，互斥是前端联动职责）', async () => {
  const res = await fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      templateId: mimic.id,
      values: { 暴露因素1: '葡萄糖钾比值', 暴露因素2: '血尿素氮（BUN）', 疾病: '脓毒症' },
      exposures: { slot1: 'GPR', slot2: 'BUN' },
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  const xml = docPartXml(await (await fetch(base + data.file)).arrayBuffer());
  const plain = xml.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）'));
  assert.ok(plain.includes('血尿素氮（blood urea nitrogen,BUN）'), '槽2指标名段落');
  assert.ok(plain.includes('PMID：41693315'), '槽2文献号段落');
  assert.ok(!plain.includes('⟦槽'), '双槽全部替换：⟦ 零残留');
  assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, '生成产物零绿：双槽替换后无任何绿残留');
});

test('②⑤ 200：不带 exposures / exposures 空对象 / 槽位空串——老路径两槽留绿', async () => {
  const bodies = [
    { templateId: mimic.id, values: {} },
    { templateId: mimic.id, values: {}, exposures: {} },
    { templateId: mimic.id, values: {}, exposures: { slot1: '', slot2: '' } },
  ];
  for (const [i, body] of bodies.entries()) {
    const res = await fetch(base + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 200, `case ${i}`);
    const data = await res.json();
    assert.equal(data.ok, true);
    const xml = docPartXml(await (await fetch(base + data.file)).arrayBuffer());
    const plain = xml.replace(/<[^>]+>/g, '');
    assert.ok(plain.includes('⟦槽:暴露因素1⟧') && plain.includes('⟦槽:暴露因素2⟧'), `case ${i} 两槽留绿`);
    assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, `case ${i} 生成产物零绿（两槽留标但去绿）`);
  }
});

test('②⑥ 坏文件降级：库不可用时服务器照常起、available:false、带 exposures 生成仍被 400 拦下', async () => {
  const tmp = makeTmpDir();
  try {
    const app = createApp({
      outputDir: makeTmpDir(),
      exposureBlocksPath: path.join(tmp, 'no-such-exposure-blocks.json'),
    });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const b2 = `http://127.0.0.1:${app.address().port}`;
    try {
      const res = await fetch(b2 + '/api/exposure-blocks');
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.available, false, '缺库降级为不可用');
      assert.deepEqual(body.blocks, []);
      const gen = await fetch(b2 + '/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: mimic.id, values: {}, exposures: { slot1: 'GPR' } }),
      });
      assert.equal(gen.status, 400, '库不可用时任何件名都算未知件 → 400');
      const genBody = await gen.json();
      assert.match(genBody.error, /未知标准件/);
      // 降级服务器其余能力不受影响：无 exposures 的生成照常 200
      const plain = await fetch(b2 + '/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: mimic.id, values: {} }),
      });
      assert.equal(plain.status, 200);
    } finally {
      await new Promise((resolve) => app.close(resolve));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------- 三、generateDocx 槽段替换 ---------- */

test('③① 双槽整段替换：两件全文（指标名+公式+文献号）入文、⟦槽 零残留、绿高亮只少 2、XML 合法', () => {
  const values = { 暴露因素1: '葡萄糖钾比值', 暴露因素2: '血尿素氮（BUN）', 疾病: '脓毒症' };
  const out = generateDocx(templateBuf, mimic, values, {
    exposure1: blockOf('GPR'),
    exposure2: blockOf('BUN'),
  });
  const xml = docPartXml(out);
  const plain = xml.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('葡萄糖钾比值（Glucose-to-potassium ratio，GPR）'));
  assert.ok(plain.includes('GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）'));
  assert.ok(plain.includes('PMID： 41507796'));
  assert.ok(plain.includes('血尿素氮（blood urea nitrogen,BUN）'));
  assert.ok(plain.includes('PMID：41693315'));
  assert.ok(!plain.includes('⟦槽'), '两槽全部替换');
  assert.ok(plain.includes('脓毒症'), '{{疾病}} 照常替换');
  assert.ok(plain.includes('[英文名]'), 'AI 标记留空保留');
  assert.ok(!plain.includes('{{'), '已填 curly 零残留');
  assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, '生成产物零绿');
  assertXmlWellFormed(xml, 'dual-slot');
  for (const e of parseZip(out)) {
    if (/^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) {
      assertXmlWellFormed(e.data.toString('utf8'), e.name);
    }
  }
});

test('③② 只选槽2：槽1段落结构原样保留（标记留存、零绿），槽2整段替换', () => {
  const out = generateDocx(
    templateBuf,
    mimic,
    { 疾病: '脓毒症' },
    { exposure2: blockOf('LCR') }
  );
  const xml = docPartXml(out);
  const plain = xml.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('⟦槽:暴露因素1⟧'), '槽1未选：标记保留（诚实信号=标记文本）');
  assert.ok(!plain.includes('⟦槽:暴露因素2⟧'), '槽2已替换');
  assert.ok(plain.includes('乳酸肌酐比（lactate to creatinine ratio,LCR）'));
  assert.ok(plain.includes('LCR = 乳酸（mg/dl）/血清肌酐（mg/dl）'));
  assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, '生成产物零绿（未选槽1的绿同样剥除）');
  // 槽1段落仍在（结构与模板一致，仅绿被最终消毒剥除——审查信号由标记文本承担）
  const slot1Para = xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?⟦槽:暴露因素1⟧[\s\S]*?<\/w:p>/);
  assert.ok(slot1Para, '槽1段落仍在');
  assert.ok(!slot1Para[0].includes('<w:highlight'), '槽1段落亦零绿（验收打回 2026-11-23）');
});

test('③③ 替换产出纵深防御：注入带绿高亮与 w14:paraId 的假件 → 高亮剥净、paraId 剥净', () => {
  const fakePara =
    '<w:p w14:paraId="AAAA1111" w14:textId="BBBB2222"><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>注入件文本</w:t></w:r></w:p>';
  const out = generateDocx(
    templateBuf,
    mimic,
    { 疾病: '脓毒症' },
    { exposure1: { name: '注入件', paras: [fakePara] } }
  );
  const xml = docPartXml(out);
  const plain = xml.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('注入件文本'), '注入段落已入文');
  assert.ok(!plain.includes('⟦槽:暴露因素1⟧'), '槽1已替换');
  assert.equal(greenHlCount(xml), OUTPUT_GREEN_HL, '注入高亮被剥净，产物零绿');
  assert.ok(!xml.includes('w14:paraId="AAAA1111"'), 'paraId 已剥（同件双槽不产生重复 ID）');
  assert.ok(!xml.includes('w14:textId="BBBB2222"'), 'textId 已剥');
  assertXmlWellFormed(xml, 'sanitized');
});

test('③⑤ 生成产物零绿（验收打回 2026-11-23）：段落标记 rPr/空运行块/有字运行的绿一律剥离，他色不受影响', () => {
  // 真模板没有 pPr rPr 藏绿与空运行藏绿（管家的 =1 残留样本推测经编辑器保存路径产生），
  // 用合成 docx 把三类藏匿位置全部覆盖，锁死「生成产物零绿」不变量。
  const hidden = [
    '<w:p><w:pPr><w:rPr><w:highlight w:val="green"/></w:rPr></w:pPr><w:r><w:t>段落标记rPr藏绿</w:t></w:r></w:p>',
    '<w:p><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t></w:t></w:r><w:r><w:t>空运行块藏绿</w:t></w:r></w:p>',
    '<w:p><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>普通有字绿运行</w:t></w:r></w:p>',
    '<w:p><w:r><w:rPr><w:highlight w:val="cyan"/></w:rPr><w:t>其他色不受影响</w:t></w:r></w:p>',
  ].join('');
  const synthetic = {
    name: 'word/document.xml',
    data: Buffer.from(`<w:document><w:body>${hidden}</w:body></w:document>`, 'utf8'),
  };
  const out = generateDocx(buildZip([synthetic]), {}, {});
  const xml = docPartXml(out);
  assert.equal(greenHlCount(xml), 0, '三类藏匿位置的绿全部剥离');
  assert.equal((xml.match(/<w:highlight w:val="cyan"\/>/g) || []).length, 1, '只剥 green，他色保留');
  const plain = xml.replace(/<[^>]+>/g, '');
  for (const text of ['段落标记rPr藏绿', '空运行块藏绿', '普通有字绿运行', '其他色不受影响']) {
    assert.ok(plain.includes(text), `文字内容不丢失：${text}`);
  }
  assertXmlWellFormed(xml, 'hidden-green');
});

test('③④ replaceExposureSlots 纯函数：只动命中槽段、其余逐字节原样；无块输入原样返回', () => {
  const keep = '<w:p><w:r><w:t>保持段</w:t></w:r></w:p>';
  const s1 = '<w:p><w:r><w:t>⟦槽:暴露因素1⟧</w:t></w:r></w:p>';
  const s2 = '<w:p><w:r><w:t>⟦槽:暴露因素2⟧</w:t></w:r></w:p>';
  const xml = s1 + keep + s2;
  const newPara = '<w:p><w:r><w:t>新段</w:t></w:r></w:p>';
  const out = replaceExposureSlots(xml, { exposure1: { name: 'X', paras: [newPara] } });
  assert.equal(out, newPara + keep + s2);
  assert.equal(replaceExposureSlots(xml, null), xml, '无块输入原样返回');
  assert.equal(replaceExposureSlots(xml, {}), xml);
  assert.equal(replaceExposureSlots(xml, { exposure1: { name: 'X', paras: [] } }), xml, '空段落集=未替换');
  assert.equal(
    replaceExposureSlots(xml, { exposure1: { name: 'X', paras: ['', '  '] } }),
    xml,
    '空白段落被滤掉后等价未替换'
  );
});

/* ---------- 四、前端纯函数与门槛 ---------- */

test('④① exposureSlotOf：暴露因素1→slot1、暴露因素2→slot2、其余 null', () => {
  assert.deepEqual(EXPOSURE_SLOT_PARAMS, { 暴露因素1: 'slot1', 暴露因素2: 'slot2' });
  assert.equal(exposureSlotOf('暴露因素1'), 'slot1');
  assert.equal(exposureSlotOf('暴露因素2'), 'slot2');
  assert.equal(exposureSlotOf('疾病'), null);
  assert.equal(exposureSlotOf('[英文名]'), null);
  assert.equal(exposureSlotOf(undefined), null);
});

test('④② exposureOptionLabel：缺缩写补括注、已含缩写不重复、无 inline 回落 id', () => {
  assert.equal(exposureOptionLabel({ id: 'GPR', inline: '葡萄糖钾比值' }), '葡萄糖钾比值（GPR）');
  assert.equal(exposureOptionLabel({ id: 'CWR', inline: '肌酐体重比（CWR）' }), '肌酐体重比（CWR）');
  // TYGACAG 的 id 不是 inline 子串（inline 写作 TyG-ACAG）→ 按规则补括注
  assert.equal(exposureOptionLabel({ id: 'TYGACAG', inline: 'TyG-ACAG指数' }), 'TyG-ACAG指数（TYGACAG）');
  assert.equal(exposureOptionLabel({ id: 'BUN/Cr', inline: '血尿素氮/肌酐比值' }), '血尿素氮/肌酐比值（BUN/Cr）');
  assert.equal(exposureOptionLabel({ id: 'X', inline: '' }), 'X');
  // 12 件全量过一遍：标签非空且含中文名
  for (const b of lib.blocks) {
    const label = exposureOptionLabel(b);
    assert.ok(label.length > 0);
    assert.ok(label.includes(b.inline.slice(0, 2)), `标签应含中文名开头：${b.id} → ${label}`);
  }
});

test('④③ exposureOptionsFor：排除对方已选件（互斥联动数据源），空排除=全集', () => {
  const blocks = [
    { id: 'GPR', inline: '葡萄糖钾比值' },
    { id: 'BUN', inline: '血尿素氮（BUN）' },
    { id: 'CWR', inline: '肌酐体重比（CWR）' },
  ];
  assert.deepEqual(exposureOptionsFor(blocks, 'GPR').map((b) => b.id), ['BUN', 'CWR']);
  assert.deepEqual(exposureOptionsFor(blocks, '').map((b) => b.id), ['GPR', 'BUN', 'CWR']);
  assert.deepEqual(exposureOptionsFor(blocks, null).map((b) => b.id), ['GPR', 'BUN', 'CWR']);
  assert.deepEqual(exposureOptionsFor(null, 'GPR'), []);
});

test('④④ gateState：暴露格标记 optional 后可留空仍可生成；无标记时与旧口径一致', () => {
  const cells = [
    { key: 'a', name: '疾病', aiDraft: false },
    { key: 'b', name: '暴露因素1', aiDraft: false, optional: true },
    { key: 'c', name: '暴露因素2', aiDraft: false, optional: true },
    { key: 'd', name: '英文名', aiDraft: true },
  ];
  const gEmpty = gateState(cells, ['脓毒症', '', '', '']);
  assert.equal(gEmpty.canGenerate, true, '暴露留空不阻塞生成');
  assert.equal(gEmpty.requiredTotal, 1);
  assert.equal(gEmpty.optionalTotal, 2);
  assert.equal(gEmpty.optionalFilled, 0);
  assert.equal(gEmpty.aiCount, 1);
  const gHalf = gateState(cells, ['脓毒症', '葡萄糖钾比值', '', '']);
  assert.equal(gHalf.optionalFilled, 1);
  // 旧口径回归：无 optional 标记时空必填格照样打回
  const legacy = [{ key: 'a', name: '疾病', aiDraft: false }];
  assert.equal(gateState(legacy, ['']).canGenerate, false);
  assert.equal(gateState(legacy, ['x']).canGenerate, true);
});

test('④⑤ MIMIC 模板参数逐格：暴露因素1/2 可被识别为暴露槽（下拉渲染与选填判据）', () => {
  const cells = mimic.curlyVars; // ['暴露因素1','暴露因素2','疾病']
  assert.ok(cells.includes('暴露因素1') && cells.includes('暴露因素2'));
  const slotParams = cells.filter((p) => exposureSlotOf(p));
  assert.deepEqual(slotParams, ['暴露因素1', '暴露因素2']);
});
