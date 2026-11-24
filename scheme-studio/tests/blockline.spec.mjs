// 标准件生产线机制测试（node --test，全部离线，不依赖家族数据）
// 夹具来源：2026-11-18 用户抓出的三起交付事故 → 每起一个永久回归测试
//   ① v1 样例空段（槽文本替换把段 XML 嵌进 w:t）→ nestedInTextNodes/gateBlock 拦截
//   ② 来源标签拆在多个 run（「2、结局变量：」）→ applyStripRaw 跨 run 剥离
//   ③ 来源计量写法丢上标（109/L 应为 10⁹/L）→ lintSuspicious 计量写法规则
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../generate.mjs';
import {
  paraUnits, joinUnits, docEntryOf,
  harvestLine, gateBlock, lintSuspicious,
  xmlWellformed, nestedInTextNodes,
  validateSelection, assembleDocument, assembleXml,
  ladder1, ladder2, makeReviewDocx, SLOT,
} from '../blockline.mjs';
import { familyReport } from '../family-report.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/* ---------- fixture 工厂 ---------- */
const para = (text, rpr = '') => `<w:p><w:r><w:rPr>${rpr}</w:rPr><w:t>${text}</w:t></w:r></w:p>`;
const SOURCE_XML = `<w:body>
${para('1）葡萄糖钾比值（Glucose-to-potassium ratio，GPR）', '<w:sz w:val="21"/>')}
${para('GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）')}
${para('PMID： 41507796')}
${para('2、结局变量：ICU 死亡率')}
${para('1、暴露变量：应激高血糖比值（stress hyperglycemia ratio,SHR)')}
</w:body>`;

const mkPara = (rawXml, transforms = []) => ({ rawXml, text: rawXml.replace(/<[^>]+>/g, '').trim(), transforms });
const blockOf = (paras, transformLog = [], sourceParas = paras.map(() => undefined)) =>
  ({ id: 'T', paras, transformLog, sourceParas });

/* ---------- 单元切分 ---------- */
describe('paraUnits / joinUnits', () => {
  test('段落切分保真：join 还原原文', () => {
    const units = paraUnits(SOURCE_XML);
    assert.equal(joinUnits(units), SOURCE_XML);
    assert.equal(units.filter(u => u.kind === 'p').length, 5);
  });
  test('自闭合空段也能切出', () => {
    const units = paraUnits('<w:body><w:p/></w:body>');
    assert.equal(units.filter(u => u.kind === 'p').length, 1);
  });
});

/* ---------- 结构检查（v1 空段事故回归） ---------- */
describe('xmlWellformed / nestedInTextNodes', () => {
  test('合法 XML 通过', () => {
    assert.deepEqual(xmlWellformed(SOURCE_XML), []);
  });
  test('标签不配对被拒', () => {
    assert.ok(xmlWellformed('<w:p><w:r></w:p>').length > 0);
  });
  test('v1 事故夹具：文本节点内嵌段 XML 必须被拦', () => {
    const bad = para('指标：<w:p><w:r><w:t>乳酸肌酐比</w:t></w:r></w:p>');
    assert.ok(nestedInTextNodes(bad).length === 1, '嵌套必须被检出');
    const g = gateBlock(blockOf([mkPara(bad)]));
    assert.equal(g.ok, false, '门禁必须拒绝');
  });
});

/* ---------- P1 收割 ---------- */
describe('harvestLine', () => {
  test('无变换行：整段原文搬运，文本与 run 格式保真', () => {
    const r = harvestLine(SOURCE_XML, { match: 'GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）' });
    assert.equal(r.ok, true);
    assert.equal(r.para.rawXml, para('GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）'));
    assert.equal(r.para.transforms.length, 0);
  });
  test('编号前缀剥离：去「1）」且登记台账', () => {
    const r = harvestLine(SOURCE_XML, { match: '葡萄糖钾比值（Glucose-to-potassium ratio，GPR）', stripPrefix: '1）' });
    assert.equal(r.ok, true);
    assert.ok(!r.para.text.startsWith('1）'));
    assert.ok(r.para.text.startsWith('葡萄糖钾比值'));
    assert.deepEqual(r.para.transforms, ['stripPrefix']);
  });
  test('跨 run 标签剥离（②事故回归）：标签拆两个 run 也能剥净', () => {
    const r = harvestLine(SOURCE_XML, { match: '结局变量：ICU 死亡率', stripLabels: ['2、结局变量：'] });
    assert.equal(r.ok, true, r.error || '');
    assert.equal(r.para.text, 'ICU 死亡率');
    assert.deepEqual(r.para.transforms, ['stripLabel']);
  });
  test('定位串可省略标签（归一化对齐）', () => {
    const r = harvestLine(SOURCE_XML, { match: '应激高血糖比值（stress hyperglycemia ratio,SHR)', stripLabels: ['1、暴露变量：', '暴露变量：'] });
    assert.equal(r.ok, true, r.error || '');
    assert.ok(r.para.text.startsWith('应激高血糖比值'));
  });
  test('纠错：跨 run 合并替换并登记', () => {
    const xml = `<w:body>${para('PAR=血小板（109/L）/白蛋白（g/L）')}</w:body>`;
    const r = harvestLine(xml, { match: 'PAR=血小板（109/L）/白蛋白（g/L）', correct: { from: '血小板（109/L）', to: '血小板（10⁹/L）', reason: '测试' } });
    assert.equal(r.ok, true);
    assert.ok(r.para.text.includes('10⁹/L'));
    assert.equal(r.transformLog[0].type, 'correct');
  });
  test('保真断言：行不存在即失败', () => {
    const r = harvestLine(SOURCE_XML, { match: '不存在的行内容' });
    assert.equal(r.ok, false);
    assert.ok(r.error.includes('来源行未找到'));
  });
  test('纠错目标出现多次即拒绝（禁止歧义替换）', () => {
    const xml = `<w:body>${para('血小板（109/L）与血小板（109/L）')}</w:body>`;
    const r = harvestLine(xml, { match: '血小板（109/L）与血小板（109/L）', correct: { from: '血小板（109/L）', to: 'X', reason: '测试' } });
    assert.equal(r.ok, false);
    assert.ok(r.error.includes('出现 2 次'));
  });
});

/* ---------- P2 门禁 ---------- */
describe('gateBlock', () => {
  test('全等行：文字或格式任一变化都拒', () => {
    const src = para('乳酸肌酐比（lactate to creatinine ratio,LCR）', '<w:sz w:val="21"/>');
    const g1 = gateBlock(blockOf([mkPara(src)], [], [{ raw: src }]));
    assert.equal(g1.ok, true);
    // 文字被改（无变换声明）→ 拒
    const tampered = para('乳酸肌酐比（lactate to creatinine ratio,LCR）改', '<w:sz w:val="21"/>');
    assert.equal(gateBlock(blockOf([mkPara(tampered)], [], [{ raw: src }])).ok, false);
    // 格式属性被改（sz 换值）→ 拒
    const reformatted = para('乳酸肌酐比（lactate to creatinine ratio,LCR）', '<w:sz w:val="24"/>');
    assert.equal(gateBlock(blockOf([mkPara(reformatted)], [], [{ raw: src }])).ok, false);
  });
  test('声明剥离行：文字变化放行，格式属性变化仍拒', () => {
    const src = para('1）乳酸肌酐比', '<w:sz w:val="21"/>');
    const stripped = para('乳酸肌酐比', '<w:sz w:val="21"/>');
    const ok = gateBlock(blockOf([mkPara(stripped, ['stripPrefix'])], [{ type: 'stripPrefix', detail: '"1）"' }], [{ raw: src }]));
    assert.equal(ok.ok, true);
    const badFmt = gateBlock(blockOf([mkPara(para('乳酸肌酐比', '<w:sz w:val="28"/>'), ['stripPrefix'])], [{ type: 'stripPrefix', detail: '"1）"' }], [{ raw: src }]));
    assert.equal(badFmt.ok, false);
  });
  test('纠错行豁免格式签名（合并减 run）', () => {
    const src = `<w:p><w:r><w:t>血小板（</w:t></w:r><w:r><w:t>109/L）</w:t></w:r></w:p>`;
    const merged = para('血小板（10⁹/L）');
    const g = gateBlock(blockOf([mkPara(merged, ['correct'])], [{ type: 'correct', from: '血小板（109/L）', to: '血小板（10⁹/L）' }], [{ raw: src }]));
    assert.ok(g.checks.some(c => c.name === '格式保真(纠错豁免)' && c.ok));
    assert.equal(g.ok, true);
  });
  test('残留占位符拒入块库', () => {
    const g = gateBlock(blockOf([mkPara(para('残留{{暴露因素1}}'))]));
    assert.equal(g.ok, false);
  });
});

/* ---------- 疑点提示线（③事故回归） ---------- */
describe('lintSuspicious', () => {
  test('109/L 缺上标必须被抓', () => {
    const f = lintSuspicious([{ text: 'PAR=血小板（109/L）/白蛋白（g/L）', block: 'PAR' }]);
    assert.equal(f.length, 1);
    assert.equal(f[0].rule, '计量写法');
  });
  test('正确写法 10⁹/L 不触发', () => {
    assert.equal(lintSuspicious([{ text: 'PWR = 血小板计数（×10⁹/L） ÷ 白细胞计数（×10⁹/L）', block: 'PWR' }]).length, 0);
  });
  test('PMID 行互比豁免（各自引文献是设计使然）', () => {
    const f = lintSuspicious([
      { text: 'PMID：40775690', block: 'A' },
      { text: 'PMID：41559581', block: 'B' },
    ]);
    assert.equal(f.length, 0);
  });
  test('同块内相似行豁免（名字行与公式行共用缩写）', () => {
    const f = lintSuspicious([
      { text: 'TyG-ACAG指数 PMID：41840601', block: 'TYGACAG' },
      { text: 'TyG-ACAG = TyG × ACAG', block: 'TYGACAG' },
    ]);
    assert.equal(f.length, 0);
  });
  test('跨块相似行差异仍上报', () => {
    const f = lintSuspicious([
      { text: '总胆红素单位为 mg/dL', block: 'TBIL' },
      { text: '总胆红素单位改成 umol/L', block: 'OTHER' },
    ]);
    assert.equal(f.length, 1);
    assert.equal(f[0].rule, '跨源相似行差异');
  });
});

/* ---------- P3 拼接 ---------- */
describe('validateSelection / assemble', () => {
  const block = (id, inline, text) => ({
    id, inline, kind: '主暴露', sourceDoc: 'x.docx',
    paras: [mkPara(para(text || `${inline} 正文`))],
  });
  const lib = () => ({
    blocks: [block('LCR', '乳酸肌酐比', '乳酸肌酐比（lactate to creatinine ratio,LCR）'),
             block('PAR', '血小板白蛋白比值', '血小板白蛋白比值（Platelet-albumin ratio,PAR）')],
    outcomes: [{ id: 'icu28', label: 'ICU死亡率及28天死亡率', phrase: 'ICU死亡率及28天死亡率', goalParas: [mkPara(para('聚焦生存分析结局'))], sectionParas: [mkPara(para('主要结局：ICU死亡率'))] }],
  });
  const templateXml = () => `<w:body>
${para('脓毒症（[英文名]） {{疾病}} 方案')}
${para(SLOT.exp1)}
${para(SLOT.exp2)}
${para('暴露一为{{暴露因素1}}，暴露二为{{暴露因素2}}，结局为{{结局短语}}')}
${para(SLOT.goal)}
${para(SLOT.outcome)}
</w:body>`;

  const mkTemplateBuf = () => Buffer.from(buildZip([
    { name: '[Content_Types].xml', data: Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    { name: '_rels/.rels', data: Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>') },
    { name: 'word/document.xml', data: Buffer.from(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${templateXml()}</w:document>`, 'utf8') },
  ]));

  test('选择校验：必填/未知/同块/结局', () => {
    assert.equal(validateSelection(lib(), { disease: '', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'icu28' }).ok, false);
    assert.equal(validateSelection(lib(), { disease: 'X', exp1Id: 'NOPE', exp2Id: 'PAR', outcomeId: 'icu28' }).ok, false);
    assert.equal(validateSelection(lib(), { disease: 'X', exp1Id: 'LCR', exp2Id: 'LCR', outcomeId: 'icu28' }).ok, false);
    assert.equal(validateSelection(lib(), { disease: 'X', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'bad' }).ok, false);
    assert.equal(validateSelection(lib(), { disease: 'X', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'icu28' }).ok, true);
  });

  test('四槽全替换 + 内联合并 + 英文名填入（交付态）', () => {
    const { buf, xml } = assembleDocument({
      templateBuf: mkTemplateBuf(), blocklib: lib(),
      selection: { disease: '脓毒症', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'icu28', englishName: 'Sepsis' },
    });
    const l1 = ladder1(buf);
    assert.equal(l1.ok, true, l1.errs.join('; '));
    const text = xml.replace(/<[^>]+>/g, '');
    for (const s of ['脓毒症（Sepsis）', '乳酸肌酐比（lactate to creatinine ratio,LCR）', '血小板白蛋白比值（Platelet-albumin ratio,PAR）', 'ICU死亡率及28天死亡率', '主要结局：ICU死亡率', '聚焦生存分析结局']) {
      assert.ok(text.includes(s), `成品必须含: ${s}`);
    }
    assert.ok(!text.includes('{{'), '内联占位必须清零');
    assert.ok(!text.includes('⟦槽'), '槽标记必须清零');
    const l2 = ladder2(xml, []);
    assert.equal(l2.ok, true, JSON.stringify(l2));
  });

  test('槽位重复出现即拒绝（同一槽标记出现两次）', () => {
    const dupXml = `<w:body>${para(SLOT.exp1)}${para(SLOT.exp1)}${para(SLOT.exp2)}${para(SLOT.goal)}${para(SLOT.outcome)}</w:body>`;
    assert.throws(() => assembleXml(dupXml, lib(), { disease: 'X', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'icu28' }), /槽替换数异常/);
  });

  test('缺槽即拒绝并报出缺哪个', () => {
    const missingXml = `<w:body>${para(SLOT.exp1)}${para(SLOT.exp2)}</w:body>`;
    assert.throws(() => assembleXml(missingXml, lib(), { disease: 'X', exp1Id: 'LCR', exp2Id: 'PAR', outcomeId: 'icu28' }), /模板缺少槽标记/);
  });
});

/* ---------- 校验梯与审查包 ---------- */
describe('ladder1 / ladder2 / makeReviewDocx', () => {
  test('梯②：方括号标记在名单外必须报', () => {
    const r = ladder2(para('见 [注1] 与 [英文名]'), ['[英文名]']);
    assert.equal(r.ok, false);
    assert.deepEqual(r.stray, ['[注1]']);
  });
  test('审查包 docx：产物可被本线解析且结构合法', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blockline-spec-'));
    const p = path.join(dir, 'review.docx');
    makeReviewDocx([{ kind: 'h1', text: '标题' }, { kind: 'li', text: '条目<含转义>' }], p);
    const l1 = ladder1(fs.readFileSync(p));
    assert.equal(l1.ok, true, l1.errs.join('; '));
    const { xml } = docEntryOf(fs.readFileSync(p));
    assert.ok(xml.includes('条目&lt;含转义&gt;'), '文本必须经 XML 转义');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

/* ---------- P5 家族稳定性报告 ---------- */
describe('familyReport', () => {
  const libFixture = (blocks, lintFindings, transformLedger = []) => ({
    blocks, outcomes: [], lintFindings, transformLedger, count: { blocks: blocks.length, outcomes: 0 },
  });

  test('一致性：疑点清单重跑与登记一致→通过；不一致→报线问题', () => {
    const lines = [{ text: 'PAR=血小板（109/L）/白蛋白（g/L）', block: 'PAR' }];
    const findings = lintSuspicious(lines);
    const lib = libFixture([{ id: 'PAR', inline: 'PAR', sourceDoc: 'x.docx', paras: [mkPara(para('PAR=血小板（109/L）/白蛋白（g/L）'))] }], findings);
    const good = familyReport(lib);
    assert.equal(good.consistent, true);
    const bad = familyReport({ ...lib, lintFindings: [] });
    assert.equal(bad.consistent, false);
    assert.ok(bad.problems.some((p) => p.includes('疑点清单不一致')));
  });

  test('台账完整性：纠错缺理由必须报', () => {
    const lib = libFixture([{ id: 'A', inline: 'a', sourceDoc: 'x.docx', paras: [mkPara(para('内容'))] }], [], [{ type: 'correct', from: '甲', to: '乙', block: 'A' }]);
    const r = familyReport(lib);
    assert.ok(r.problems.some((p) => p.includes('纠错缺理由')));
    const lib2 = { ...lib, transformLedger: [{ type: 'correct', from: '甲', to: '乙', reason: '上标丢失', block: 'A' }] };
    assert.ok(!familyReport(lib2).problems.some((p) => p.includes('纠错缺理由')));
  });

  test('来源覆盖图：块按来源文档归组', () => {
    const lib = libFixture([
      { id: 'A', inline: 'a', sourceDoc: 'doc1.docx', paras: [mkPara(para('甲'))] },
      { id: 'B', inline: 'b', sourceDoc: 'doc1.docx', paras: [mkPara(para('乙'))] },
      { id: 'C', inline: 'c', sourceDoc: 'doc2.docx', paras: [mkPara(para('丙'))] },
    ], []);
    const r = familyReport(lib);
    assert.deepEqual(r.byDoc['doc1.docx'], ['A', 'B']);
    assert.deepEqual(r.byDoc['doc2.docx'], ['C']);
  });
});
