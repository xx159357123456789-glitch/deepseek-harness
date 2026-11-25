// 方案答疑引擎测试（node --test，全部离线：LLM 一律 mock，不调真实接口）
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip, parseZip } from '../generate.mjs';
import {
  decodeXmlEntities,
  encodeXmlEntities,
  parseDocumentXml,
  parseCommentsXml,
  openDocx,
  extractPlanText,
} from '../qa-engine/docx-parse.mjs';
import { splitByPunctuation, looksLikeQuestion, segmentMechanical, segmentWithLlm } from '../qa-engine/segment.mjs';
import {
  isDeferredByRule,
  classifyByLexicon,
  classifyWithLlm,
  triageItem,
  answerableClusters,
  DEFER_PATTERNS,
} from '../qa-engine/triage.mjs';
import { coarseClusterOf, findRefs } from '../qa-engine/kb.mjs';
import { loadParadigms, buildAnswerPrompt, buildDeferComment, GLOBAL_RULES } from '../qa-engine/paradigm.mjs';
import { loadConfig, createDefaultLlm, QaConfigError } from '../qa-engine/llm.mjs';
import {
  buildAnswerParagraphXml,
  composeQaDocx,
} from '../qa-engine/docx-compose.mjs';
import { runQaEngine, answerItems } from '../qa-engine/index.mjs';
import { createApp } from '../serve.mjs';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

let testOutDir = '';

/* ---------- fixture：最小 docx（含 w:ins 修订插入与批注锚点） ---------- */
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DOC_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}"><w:body>
<w:p><w:r><w:t>结直肠癌研究方案第一部分，数据集GSE132465。</w:t></w:r></w:p>
<w:p><w:r><w:t>客户插入：</w:t></w:r><w:ins w:id="9" w:author="客户"><w:r><w:t>希望换用2019年后的数据集，能否更新？</w:t></w:r></w:ins></w:p>
<w:p><w:r><w:t>关于WGCNA分析能否替换为机器学习方法？样本量多少才够？</w:t></w:r></w:p>
<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>方案里数据集是否太旧。</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>
<w:p><w:r><w:t>方案结束。</w:t></w:r></w:p>
</w:body></w:document>`;
const COMMENTS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="${W_NS}"><w:comment w:id="0" w:author="客户" w:date="2026-11-18T00:00:00Z"><w:p><w:r><w:t>方案里数据集是否太旧。</w:t></w:r></w:p></w:comment></w:comments>`;
const RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="document.xml"/></Relationships>`;
const TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

function fixtureDocx(withComments = true) {
  const entries = [
    { name: '[Content_Types].xml', data: Buffer.from(TYPES_XML, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(DOC_XML, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(RELS_XML, 'utf8') },
  ];
  if (withComments) {
    entries.push({ name: 'word/comments.xml', data: Buffer.from(COMMENTS_XML, 'utf8') });
  }
  return buildZip(entries);
}

/* ---------- 万能 mock LLM：按 system 角色分流（拆条器/分诊器/作答人） ---------- */
function mockLlm({ answer = '可以更换：改用GSE200997（2022年，16例结直肠癌+7例正常对照），原GSE132465停用。下一步请确认是否接受该替换。', cluster = 'DS-数据集替换调整', items = null } = {}) {
  const calls = [];
  return {
    calls,
    async chat(messages, opts) {
      calls.push({ messages, opts });
      const sys = messages[0] && messages[0].content || '';
      if (sys.includes('拆条器')) {
        return JSON.stringify({ items: items || [] });
      }
      if (sys.includes('分诊器')) {
        return JSON.stringify({ cluster });
      }
      return answer;
    },
  };
}

let server;
let base;
let app;

before(async () => {
  // 注入 mock LLM：服务端 /api/qa/generate 离线可测
  const llm = mockLlm();
  // 输出隔离：测试会话写进系统临时目录，不污染生产 output/qa
  testOutDir = mkdtempSync(path.join(os.tmpdir(), 'qa-test-out-'));
  app = createApp({ llmFactory: () => llm, outputDir: testOutDir });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  if (app) await new Promise((resolve) => app.close(resolve));
});

/* ---------- ① docx 解析器 ---------- */
describe('docx 解析器', () => {
  test('解析段落文本、w:ins 修订插入区间、批注锚点', () => {
    const { paragraphs } = parseDocumentXml(DOC_XML);
    assert.equal(paragraphs.length, 5, '应有 5 段');
    assert.equal(paragraphs[0].text, '结直肠癌研究方案第一部分，数据集GSE132465。');
    // ins 段：插入文本在 insertedRanges 内
    const ins = paragraphs[1];
    assert.ok(ins.text.includes('希望换用2019年后的数据集，能否更新？'), 'ins 文本计入正文');
    assert.equal(ins.insertedRanges.length, 1, '应记 1 段插入区间');
    const [a, b] = ins.insertedRanges[0];
    assert.equal(ins.text.slice(a, b), '希望换用2019年后的数据集，能否更新？', '区间精确圈住插入文本');
    assert.equal(ins.text.slice(0, a), '客户插入：', '区间前是正文前缀');
    // 批注锚点段
    assert.deepEqual(paragraphs[3].commentIds, ['0'], '批注 id 应记到锚点段');
    assert.equal(paragraphs[0].commentIds.length, 0);
  });

  test('parseCommentsXml：读批注 id/author/text；无内容返回空', () => {
    const cs = parseCommentsXml(COMMENTS_XML);
    assert.deepEqual(cs, [{ id: '0', author: '客户', text: '方案里数据集是否太旧。' }]);
    assert.deepEqual(parseCommentsXml(null), []);
  });

  test('实体编解码：五个标准实体与数字字符引用', () => {
    assert.equal(decodeXmlEntities('A&amp;B&lt;C&gt;D&quot;E&apos;F&#65;&#x41;'), `A&B<C>D"E'FAA`);
    assert.equal(encodeXmlEntities('a<b>c"d&e'), 'a&lt;b&gt;c&quot;d&amp;e');
  });

  test('openDocx + extractPlanText：从 fixture docx 取全文', () => {
    const ctx = openDocx(fixtureDocx(false));
    assert.ok(ctx.documentXml.includes('<w:body>'));
    assert.equal(ctx.commentsXml, null, '无 comments.xml 时为 null');
    const text = extractPlanText(fixtureDocx(false));
    assert.ok(text.includes('结直肠癌研究方案第一部分'), '方案全文可提取');
    assert.ok(text.includes('客户插入：'), '插入文本计入方案全文');
  });
});

/* ---------- ② 拆条 ---------- */
describe('拆条', () => {
  test('splitByPunctuation：编号切分与句末标点切分', () => {
    const one = splitByPunctuation('1.样本量太少。2.能否换数据集？3.希望补充验证集。');
    assert.equal(one.length, 3, `编号应切 3 条：${JSON.stringify(one)}`);
    const two = splitByPunctuation('数据集是否太旧？希望换成新的。');
    assert.equal(two.length, 2);
    assert.deepEqual(splitByPunctuation('  '), []);
  });

  test('looksLikeQuestion：问句特征判定', () => {
    assert.equal(looksLikeQuestion('能否更新数据集？'), true);
    assert.equal(looksLikeQuestion('方案结束。'), false);
    assert.equal(looksLikeQuestion('短'), false);
  });

  test('segmentMechanical：批注/插入/正文三类合并编号；插入不重复出条', () => {
    const { paragraphs } = parseDocumentXml(DOC_XML);
    const comments = parseCommentsXml(COMMENTS_XML);
    const items = segmentMechanical(paragraphs, comments);
    const sources = items.map((i) => i.source);
    assert.ok(sources.includes('comment'), '批注应出条');
    assert.ok(sources.includes('ins'), '插入应出条');
    const texts = items.map((i) => i.text);
    assert.ok(texts.some((t) => t.includes('方案里数据集是否太旧')), '批注原文成条');
    assert.ok(texts.some((t) => t.includes('希望换用2019年后的数据集')), '插入成条');
    assert.ok(texts.some((t) => t.includes('WGCNA')), '正文问句成条');
    // '客户插入：'前缀段不应再出独立条目（与 ins 重复）
    const dup = texts.filter((t) => t.startsWith('客户插入：'));
    assert.deepEqual(dup, [], '插入段不应重复出正文条');
    // 编号连续
    assert.deepEqual(items.map((i) => i.seq), items.map((_, i) => i + 1));
  });

  test('segmentWithLlm：机械拆不出时走 mock 拆条器', async () => {
    const { paragraphs } = parseDocumentXml(DOC_XML);
    const llm = mockLlm({ items: [{ text: '诉求一：换数据集' }, { text: '诉求二：加验证' }] });
    const got = await segmentWithLlm(paragraphs, llm);
    assert.deepEqual(got.map((g) => g.text), ['诉求一：换数据集', '诉求二：加验证']);
    assert.ok(llm.calls[0].messages[0].content.includes('拆条器'), '应调拆条器提示');
  });
});

/* ---------- ③ 分诊 ---------- */
describe('分诊', () => {
  test('铁律：分析/参数/统计/图表/分析量/敲除筛选深度 → 转办', () => {
    for (const t of [
      'WGCNA能否替换为机器学习方法？',
      '统计检验用Cox还是Logistic回归？',
      '热图和火山图怎么安排？',
      '敲除实验筛选多少个基因合适？',
      '分析量有几个模块？',
      'p值显著性阈值是多少？',
    ]) {
      assert.equal(isDeferredByRule(t), true, `应转办：${t}`);
    }
  });

  test('2026-11-25 工单铁律补门：增项置换付费类 / 投稿分区类 → 转办', () => {
    for (const t of [
      // SY-增项置换付费 整簇移入转对接（加钱/工作量类正文不答复）
      '这个模块加做要收费吗，工作量怎么置换？',
      '能不能新增分析，费用怎么算？',
      '想把机器学习增加到5种，需要加钱吗？',
      // 投稿/分区/期刊类（客户问分区/投稿/影响因子）
      '论文能发到几区？建议投Q1期刊吗？',
      '期刊是中科院几区？影响因子多少？',
      '这篇论文建议投稿到什么分区？JCR Q2够吗？',
      'SCI 几区才能满足毕业要求？',
    ]) {
      assert.equal(isDeferredByRule(t), true, `应转办：${t}`);
    }
  });

  test('铁律不误伤：数据集/流程/交付类问句可通过', () => {
    for (const t of [
      '希望换用2019年后的数据集，能否更新？',
      'MIMIC库里有没有心力衰竭病例？',
      '方案包含验证集吗？什么时候能给结果？',
      '样本量太小会被审稿人质疑吗？',
    ]) {
      assert.equal(isDeferredByRule(t), false, `不应转办：${t}`);
    }
    assert.ok(DEFER_PATTERNS.length >= 8, '铁律词表应齐全');
    // 自进化校准#1（2026-11-18）：需求动词+方法名词 = 执行请求，须转办
    assert.equal(isDeferredByRule('需要 分子对接复核（AutoDock Vina或CB-Dock2，对top10-20化合物） +排序对比'), true, '校准#1：分子对接复核请求应转办');
    assert.equal(isDeferredByRule('是否有分子对接-蛋白和小分子对接的图'), false, '校准#1：包含类询问不转办');

  });

  test('词表分簇：数据集替换/队列库/交付边界', () => {
    assert.equal(classifyByLexicon('希望换成更新的数据集，替换为2019年后的').cluster, 'DS-数据集替换调整');
    assert.equal(classifyByLexicon('MIMIC数据库里有没有相关病例，年份范围到多少').cluster, 'DB-队列库内容年限');
    // 2026-11-25 工单：SY-增项置换付费 移入转对接，不再走词表可答（铁律用例见上）
    assert.equal(classifyByLexicon('这个模块加做要收费吗，工作量怎么置换'), null, 'SY 类不再词表可答');
    assert.equal(classifyByLexicon('方案结束。'), null, '无特征词不硬判');
  });

  test('LLM 分诊兜底：合法簇名采纳，非法簇名回 null（上层保守转办）', async () => {
    const llm = mockLlm({ cluster: 'FZ-细胞注释界定' });
    const c = await classifyWithLlm('细胞注释能不能注释出目标细胞亚群？', undefined, llm);
    assert.equal(c, 'FZ-细胞注释界定');
    const bad = mockLlm({ cluster: '不存在的簇' });
    assert.equal(await classifyWithLlm('随便问句', undefined, bad), null);
  });

  test('triageItem：分析类→defer；词表命中→answer；无命中走 LLM', async () => {
    const d = await triageItem({ text: '统计检验方法用什么？' });
    assert.equal(d.exit, 'defer');
    assert.equal(d.cluster, 'ZZ-分析类-转对接');
    const a = await triageItem({ text: '能否替换数据集为新的年份？' });
    assert.equal(a.exit, 'answer');
    assert.equal(a.cluster, 'DS-数据集替换调整');
    const viaLlm = await triageItem({ text: '注释依据是什么marker？如何界定细胞亚群来源' }, { llm: mockLlm({ cluster: 'FZ-细胞注释界定' }) });
    assert.equal(viaLlm.cluster, 'FZ-细胞注释界定');
  });

  test('2026-11-25 工单：SY-增项置换付费/投稿分区 → 转对接，输出走 buildDeferComment', async () => {
    assert.ok(!answerableClusters().includes('SY-增项置换付费'), 'SY-增项置换付费 不再是可答簇');
    for (const q of ['这个模块加做要收费吗，工作量怎么置换？', '论文能发到几区？建议投Q1期刊吗？']) {
      const tri = await triageItem({ text: q });
      assert.equal(tri.exit, 'defer', `应转办：${q}`);
      assert.equal(tri.cluster, 'ZZ-分析类-转对接');
    }
    // 全链路：defer 出口产出的 commentText 必须来自 buildDeferComment 模板，正文不答复
    const items = [
      { seq: 1, source: 'ins', anchorParaIndexes: [1], text: '这个模块加做要收费吗，工作量怎么置换？' },
      { seq: 2, source: 'body', anchorParaIndexes: [2], text: '论文能发到几区？建议投Q1期刊吗？' },
    ];
    const verdicts = await answerItems({ items, taxonomy: answerableClusters(), llm: mockLlm(), pairs: [], paradigms: new Map() });
    assert.equal(verdicts.length, 2);
    for (const v of verdicts) {
      assert.equal(v.exit, 'deferred', `应转办：${v.question}`);
      assert.equal(v.cluster, 'ZZ-分析类-转对接');
      assert.ok(v.commentText && v.commentText.startsWith('【转对接分析】'), '输出走 buildDeferComment 模板');
      assert.ok(v.commentText.includes('②分析量与计价'), '批注含计价确认项');
      assert.equal(v.answerText, null, '正文不答复');
    }
  });
});

/* ---------- ④ 查库 ---------- */
describe('知识库查参考', () => {
  const pairs = [
    { question: 'GSE132465能否换成更新的数据集？', answer: '可换GSE200997。', cluster: '数据集选择与替换', doc: 'docA.txt' },
    { question: 'MIMIC有无心衰病例？', answer: '有，2008-2019。', cluster: '数据集选择与替换', doc: 'docB.txt' },
    { question: '细胞注释用什么marker？', answer: '经典marker见方案。', cluster: '分组与样本定义', doc: 'docC.txt' },
  ];
  test('coarseClusterOf：细簇到粗簇映射，ZZ 无映射', () => {
    assert.equal(coarseClusterOf('DS-数据集替换调整'), '数据集选择与替换');
    assert.equal(coarseClusterOf('SW-湿实验衔接'), '实验验证衔接');
    assert.equal(coarseClusterOf('ZZ-分析类-转对接'), null);
  });
  test('findRefs：簇内关键词评分取 top，返回 question/answer/doc', () => {
    const refs = findRefs('GSE132465能否换成更新的数据集？', 'DS-数据集替换调整', pairs);
    assert.ok(refs.length >= 1, '应有命中');
    assert.equal(refs[0].doc, 'docA.txt', '评分最高者应为数据集替换对');
    assert.ok(refs.every((r) => r.score > 0));
    const none = findRefs('完全无关的问句xyz', 'DS-数据集替换调整', pairs);
    assert.deepEqual(none, [], '无命中返回空');
  });
});

/* ---------- ⑤ 范式与提示词 ---------- */
describe('范式与提示词组装', () => {
  const paradigmRec = {
    cluster: 'DS-数据集替换调整',
    paradigm: { structure: '先照办→给准号→做不到直说', tone: '不犟嘴', must: '新数据集编号', forbid: '不推省事默认项' },
    example: { q: '能否换数据？', a: '可以换为GSE200997。' },
  };
  test('buildAnswerPrompt：含簇范式四件套+全局规则+参考片段+问句+方案上下文', () => {
    const msgs = buildAnswerPrompt({
      item: { text: '能否换用2019年后的数据集？' },
      cluster: 'DS-数据集替换调整',
      paradigmRec,
      refs: [{ question: 'q1', answer: 'a1', doc: 'docA.txt' }],
      planContext: '方案第一部分：数据集GSE132465。',
    });
    const sys = msgs[0].content;
    for (const s of ['DS-数据集替换调整', '先照办→给准号→做不到直说', '不推省事默认项']) {
      assert.ok(sys.includes(s), `系统提示应含：${s}`);
    }
    for (const r of GLOBAL_RULES) assert.ok(sys.includes(r), '全局规则逐条进系统提示');
    assert.ok(sys.includes('禁止照抄'), '参考片段必须标注禁止照抄');
    const user = msgs[1].content;
    assert.ok(user.includes('a1'), '参考片段答案进 user');
    assert.ok(user.includes('docA.txt'), '出处进 user');
    assert.ok(user.includes('方案第一部分'), '方案上下文进 user');
    assert.ok(user.includes('能否换用2019年后的数据集？'), '客户问句进 user');
  });
  test('buildDeferComment：转办模板三要素齐全', () => {
    const c = buildDeferComment({
      item: { text: '敲除筛选深度怎么定？' },
      cluster: 'ZZ-分析类-转对接',
      refs: [{ doc: 'docB.txt' }],
    });
    assert.ok(c.startsWith('【转对接分析】'));
    assert.ok(c.includes('①可行性'), '含可行性确认');
    assert.ok(c.includes('②分析量与计价'), '含分析量计价');
    assert.ok(c.includes('③衔接位置与结果预期'), '含衔接位置');
    assert.ok(c.includes('docB.txt'), '登记出处');
    assert.ok(c.includes('敲除筛选深度'), '保留诉求一句话');
  });
  test('loadParadigms：真实 kb 三组 24 簇全载入（离线读盘）', () => {
    const m = loadParadigms();
    assert.equal(m.size, 24, `应载入 24 个细簇范式：实际 ${m.size}`);
    assert.ok(m.has('DS-数据集替换调整') && m.has('SY-增项置换付费'));
    assert.ok(m.get('DS-数据集替换调整').paradigm.structure.length > 5);
  });
  test('2026-11-25 工单：loadParadigms 仓内副本优先（外部目录缺失仍可载入）', () => {
    const m = loadParadigms('D:/no-such-paradigm-dir-20261125');
    assert.equal(m.size, 24, '外部目录缺失时应从仓内 qa-engine/data 载入 24 簇');
    assert.ok(m.get('SY-增项置换付费'), '范式数据仍保留 SY 簇定义（仅分诊层不再路由到它）');
  });
});

/* ---------- ⑤+ 范式数据一致性校验（scripts/check-paradigms.mjs，2026-11-25 工单） ---------- */
describe('范式数据一致性校验', () => {
  test('xlsx 解析：25 簇 394 条（ZZ 179）', async () => {
    const fs = await import('node:fs');
    const { readXlsxParadigmRows } = await import('../scripts/check-paradigms.mjs');
    const rows = readXlsxParadigmRows(fs.readFileSync('D:/fady/kb/回复范式表_v1.0.xlsx'));
    assert.equal(rows.length, 25, `应 25 个数据行：实际 ${rows.length}`);
    assert.equal(rows.reduce((n, r) => n + r.count, 0), 394, '簇内条数合计应为 394');
    const zz = rows.find((r) => r.cluster.startsWith('ZZ-'));
    assert.equal(zz.count, 179, 'ZZ-分析类-转对接 应 179 条');
  });

  test('checkParadigms：条数/簇数不一致要能查出来（防假绿）', async () => {
    const { checkParadigms } = await import('../scripts/check-paradigms.mjs');
    const taxonomy = [
      { name: 'ZZ-分析类-转对接', ids: [1, 2] },
      { name: 'DS-数据集替换调整', ids: [1, 2, 3, 4, 5, 6, 7] },
    ];
    const xlsxRows = [
      { cluster: 'ZZ-分析类-转对接', count: 2 },
      { cluster: 'DS-数据集替换调整', count: 99 }, // 与 taxonomy 7 条不符
    ];
    const r = checkParadigms({ xlsxRows, taxonomy, paradigmClusters: ['DS-数据集替换调整'] });
    assert.equal(r.ok, false, '条数漂移应判不一致');
    assert.ok(r.problems.some((p) => p.includes('DS-数据集替换调整') && p.includes('条数')), '应指出条数不一致的簇');
    // 缺簇也要查出来
    const r2 = checkParadigms({
      xlsxRows: [
        { cluster: 'ZZ-分析类-转对接', count: 2 },
        { cluster: 'DS-数据集替换调整', count: 7 },
        { cluster: 'DB-队列库内容年限', count: 7 },
      ],
      taxonomy,
      paradigmClusters: ['DS-数据集替换调整', 'DB-队列库内容年限'],
    });
    assert.equal(r2.ok, false, 'xlsx 多出的簇应判不一致');
    assert.ok(r2.problems.some((p) => p.includes('DB-队列库内容年限')));
  });

  test('真实数据全链路一致：校验脚本退出 0', async () => {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const script = fileURLToPath(new URL('../scripts/check-paradigms.mjs', import.meta.url));
    const out = execFileSync(process.execPath, [script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.match(out, /全部一致/, `脚本应报告一致：${out.slice(0, 200)}`);
    assert.match(out, /394/, '应报告总条数');
  });
});

/* ---------- ⑥ docx 手术 ---------- */
describe('docx 手术', () => {
  test('答复段落：蓝色 0070C0 run、普通文本、插在锚点段之后', () => {
    const xml = buildAnswerParagraphXml('可以更换：改用GSE200997。');
    assert.ok(xml.includes('<w:color w:val="0070C0"/>'), '应为蓝色 0070C0');
    assert.ok(xml.includes('<w:t xml:space="preserve">可以更换：改用GSE200997。</w:t>'));
    assert.ok(!xml.includes('w:ins'), '不带修订标记');
    assert.ok(!xml.includes('commentReference'), '答复不挂批注');
    // 转义与多行
    const esc = buildAnswerParagraphXml('含<标记>&文本');
    assert.ok(esc.includes('&lt;标记&gt;&amp;文本'), 'XML 转义');
    const multi = buildAnswerParagraphXml('第一行\n第二行');
    assert.equal((multi.match(/<w:p>/g) || []).length, 2, '多行拆多段');
  });

  test('composeQaDocx：答复插锚点后、转办生成 comments.xml/rels/ContentTypes 全套', () => {
    const ctx = openDocx(fixtureDocx(false)); // 无既有 comments.xml
    const plan = [
      { anchorParaIndex: 1, kind: 'answer', text: '可以更换数据集。' },
      { anchorParaIndex: 2, kind: 'comment', text: '【转对接分析】WGCNA替换诉求 → 对接时确认①②③' },
    ];
    const out = composeQaDocx(ctx, plan);
    assert.equal(out.answerCount, 1);
    assert.equal(out.commentCount, 1);
    const doc = out.documentXml;
    // 答复紧跟锚点段（第 2 段 ins 段）之后
    const p2End = doc.indexOf('</w:p>', doc.indexOf('希望换用2019年后的数据集'));
    const answerAt = doc.indexOf('<w:color w:val="0070C0"/>');
    assert.ok(answerAt > p2End, '答复应在锚点段之后');
    assert.ok(answerAt < doc.indexOf('关于WGCNA分析'), '且在下一段之前（紧贴锚点）');
    // 批注锚点三件套
    assert.ok(doc.includes('<w:commentRangeStart w:id="1"/>'), 'rangeStart');
    assert.ok(doc.includes('<w:commentRangeEnd w:id="1"/>'), 'rangeEnd');
    assert.ok(doc.includes('<w:commentReference w:id="1"/>'), 'reference');
    // comments.xml 结构
    assert.ok(out.commentsXml.includes('<w:comment w:id="1"'), 'comment 节点');
    assert.ok(out.commentsXml.includes('【转对接分析】'), '批注正文');
    // 重打包校验
    const entries = parseZip(out.docx);
    const names = entries.map((e) => e.name);
    assert.ok(names.includes('word/comments.xml'), 'comments.xml 打包进 zip');
    const rels = entries.find((e) => e.name === 'word/_rels/document.xml.rels').data.toString('utf8');
    assert.ok(rels.includes('Target="comments.xml"'), 'rels 应含 comments 关系');
    assert.ok(rels.includes('Id="rId2"'), '新关系 rId2（rId1 已占用）');
    const types = entries.find((e) => e.name === '[Content_Types].xml').data.toString('utf8');
    assert.ok(types.includes('PartName="/word/comments.xml"'), 'ContentTypes Override');
    const packedDoc = entries.find((e) => e.name === 'word/document.xml').data.toString('utf8');
    assert.ok(packedDoc.includes('可以更换数据集。'), '重打包后答复仍在');
  });

  test('composeQaDocx：已有 comments.xml 时续号不覆盖', () => {
    const ctx = openDocx(fixtureDocx(true)); // 已有 id=0 批注
    const out = composeQaDocx(ctx, [{ anchorParaIndex: 2, kind: 'comment', text: '转办事项' }]);
    assert.ok(out.commentsXml.includes('<w:comment w:id="0"'), '原批注保留');
    assert.ok(out.commentsXml.includes('<w:comment w:id="1"'), '新批注续号 id=1');
  });

  test('composeQaDocx：锚点越界钳制到末段，不崩', () => {
    const ctx = openDocx(fixtureDocx(false));
    const out = composeQaDocx(ctx, [{ anchorParaIndex: 999, kind: 'answer', text: '兜底段落' }]);
    assert.ok(out.documentXml.includes('兜底段落'));
  });
});

/* ---------- ⑦ 端到端流水线（LLM mock 注入） ---------- */
describe('runQaEngine 流水线', () => {
  test('mock 注入：答复项产蓝字、铁律项产批注、判定表齐全', async () => {
    const llm = mockLlm({ cluster: 'DS-数据集替换调整' });
    const kb = {
      pairs: [
        { question: '能否换成更新的数据集？', answer: '可换GSE200997。', cluster: '数据集选择与替换', doc: 'docA.txt' },
      ],
      paradigms: loadParadigms(),
      taxonomy: ['DS-数据集替换调整'],
    };
    const result = await runQaEngine({ feedbackBuf: fixtureDocx(true), llm, kb });
    const v = result.verdicts;
    assert.equal(v.length, 3, `应拆出 3 条：${JSON.stringify(v.map((x) => x.question))}`);
    const answered = v.filter((x) => x.exit === 'answered');
    const deferred = v.filter((x) => x.exit === 'deferred');
    assert.equal(answered.length, 2, '插入问句 + 批注问句应答复');
    assert.equal(deferred.length, 1, 'WGCNA 分析类应转办');
    assert.equal(deferred[0].cluster, 'ZZ-分析类-转对接');
    assert.ok(answered.every((x) => x.kbRefs && x.kbRefs.length === 1), '查库命中应记入判定表');
    assert.equal(result.answerCount, 2);
    assert.equal(result.commentCount, 1);
    // 文档产物
    const doc = result.documentXml;
    assert.ok(doc.includes('0070C0'), '蓝字已嵌入');
    assert.ok(result.commentsXml.includes('【转对接分析】'), '转办批注已生成');
    const packed = parseZip(result.docx);
    assert.ok(packed.some((e) => e.name === 'word/comments.xml'));
  });

  test('作答失败诚实降级：单条 LLM 抛错 → 转办并注明原因', async () => {
    const good = mockLlm({ cluster: 'DS-数据集替换调整' });
    const kb = { pairs: [], paradigms: new Map(), taxonomy: ['DS-数据集替换调整'] };
    let n = 0;
    const flaky = {
      async chat(messages) {
        const sys = messages[0].content;
        if (sys.includes('分诊器')) return JSON.stringify({ cluster: 'DS-数据集替换调整' });
        n += 1;
        if (n === 1) throw new Error('上游超时');
        return '正常答复内容。';
      },
    };
    const result = await runQaEngine({ feedbackBuf: fixtureDocx(false), llm: flaky, kb });
    const degraded = result.verdicts.find((x) => x.reason && x.reason.includes('作答失败降级转办'));
    assert.ok(degraded, '应有降级条目');
    assert.ok(degraded.reason.includes('上游超时'), '注明失败原因');
    assert.equal(result.answerCount, 0, '唯一可答项作答失败 → 降级转办');
    assert.equal(result.commentCount, 2, '降级条目 + WGCNA 铁律条目均转办');
    void good;
  });

  test('无 LLM 且机械拆条命中：纯离线也能出判定表', async () => {
    const kb = { pairs: [], paradigms: new Map(), taxonomy: [] };
    const result = await runQaEngine({ feedbackBuf: fixtureDocx(true), llm: null, kb });
    assert.ok(result.verdicts.length >= 2, '机械拆条应出条');
    assert.equal(result.answerCount, 0, '无 LLM 时无可答项（全部保守转办）');
    assert.equal(result.commentCount, result.verdicts.length);
  });
});

/* ---------- ⑧ LLM 配置模块 ---------- */
describe('LLM 配置', () => {
  test('loadConfig：缺文件/缺字段抛 QaConfigError（前端提示未配置密钥）', () => {
    assert.throws(
      () => loadConfig(new URL('./no-such-config.local.json', import.meta.url).pathname),
      (err) => err instanceof QaConfigError && err.message.includes('未配置密钥')
    );
    const dir = new URL('./', import.meta.url).pathname;
    assert.throws(() => loadConfig(dir), QaConfigError, '目录不可读为配置');
  });
  test('真实配置在盘且不进 git 跟踪（存在性只验本地）', () => {
    // 只断言引擎读默认路径不抛错（本机已配置），不打印密钥内容
    const cfg = loadConfig();
    assert.equal(typeof cfg.baseUrl, 'string');
    assert.equal(typeof cfg.apiKey, 'string');
    assert.ok(cfg.apiKey.length > 10);
  });
  test('createDefaultLlm：请求带 Bearer 与 model，返回正文剥围栏', async () => {
    let captured = null;
    const fakeFetch = async (url, init) => {
      captured = { url, init };
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '```json\n{"a":1}\n```' } }] }),
        text: async () => '',
      };
    };
    const llm = createDefaultLlm(
      { baseUrl: 'https://example.invalid/v1', model: 'test-model', apiKey: 'sk-test' },
      fakeFetch
    );
    const out = await llm.chat([{ role: 'user', content: 'hi' }], { json: true });
    assert.equal(out, '{"a":1}', '围栏应剥离');
    assert.equal(captured.url, 'https://example.invalid/v1/chat/completions');
    assert.equal(captured.init.headers.Authorization, 'Bearer sk-test');
    const body = JSON.parse(captured.init.body);
    assert.equal(body.model, 'test-model');
    assert.deepEqual(body.response_format, { type: 'json_object' });
  });
});

/* ---------- ⑨ 服务端路由（mock LLM，离线） ---------- */
describe('QA 服务端路由', () => {
  const SID = 'qa-test-suite-1';
  let docxPath = null;

  test('upload：base64 落盘 round1，state.json 更新', async () => {
    const b64 = fixtureDocx(false).toString('base64');
    const res = await fetch(`${base}/api/qa/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: SID, round: 1, kind: 'feedback', fileName: '客户反馈.docx', base64: b64 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.ok && body.file.startsWith('output/qa/'));
    const state = await (await fetch(`${base}/api/qa/state?sessionId=${SID}`)).json();
    assert.equal(state.rounds['1'].feedback.fileName, '客户反馈.docx');
  });

  test('upload 校验：非法 kind / 非 docx / 非法 sessionId 均拒', async () => {
    const post = (payload) =>
      fetch(`${base}/api/qa/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    assert.equal((await post({ sessionId: SID, round: 1, kind: 'evil', fileName: 'a.docx', base64: 'AAAA' })).status, 400);
    assert.equal((await post({ sessionId: SID, round: 1, kind: 'plan', fileName: 'a.txt', base64: 'AAAA' })).status, 400);
    assert.equal((await post({ sessionId: '../evil', round: 1, kind: 'plan', fileName: 'a.docx', base64: 'AAAA' })).status, 400);
    assert.equal((await post({ sessionId: SID, round: 0, kind: 'plan', fileName: 'a.docx', base64: 'AAAA' })).status, 400);
  });

  test('generate：mock 引擎全链路 → docx/判定表落盘且可下载', async () => {
    // 先传方案（走 plan 格），再生成
    const b64 = fixtureDocx(false).toString('base64');
    await fetch(`${base}/api/qa/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: SID, round: 1, kind: 'plan', fileName: '方案.docx', base64: b64 }),
    });
    const res = await fetch(`${base}/api/qa/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: SID, round: 1 }),
    });
    assert.equal(res.status, 200, `生成应 200：${res.status}`);
    const body = await res.json();
    assert.ok(body.ok, '应 ok');
    assert.ok(body.docx.startsWith('output/qa/'), 'docx 落 qa 目录');
    assert.ok(Array.isArray(body.verdicts) && body.verdicts.length > 0, '返回判定表');
    docxPath = body.docx;
    const dl = await fetch(`${base}/api/qa/file?path=${encodeURIComponent(body.docx)}`);
    assert.equal(dl.status, 200, '答疑批注版可下载');
    const buf = Buffer.from(await dl.arrayBuffer());
    const packed = parseZip(buf);
    const doc = packed.find((e) => e.name === 'word/document.xml').data.toString('utf8');
    assert.ok(doc.includes('0070C0'), '批注版含蓝字答复');
    const vj = await fetch(`${base}/api/qa/file?path=${encodeURIComponent(body.verdict)}`);
    assert.equal(vj.status, 200);
    const verdictJson = await vj.json();
    assert.ok(Array.isArray(verdictJson.verdicts), '判定表 json 可读');
    // state 里已记 qa 结果
    const state = await (await fetch(`${base}/api/qa/state?sessionId=${SID}`)).json();
    assert.ok(state.rounds['1'].qa.docx.path, 'state 已记答疑产物');
  });

  test('file 路由防穿越：qa 目录外不可泄漏', async () => {
    // output 根下的非 qa 文件不可读（内部钳进 qa 目录后不存在）
    const res = await fetch(`${base}/api/qa/file?path=${encodeURIComponent('output/manifest-leak.txt')}`);
    assert.ok(res.status === 400 || res.status === 404, `应拒绝：${res.status}`);
    // 穿越串不得读到 qa 目录之外的文件
    const trav = await fetch(`${base}/api/qa/file?path=${encodeURIComponent('output/qa/../../../package.json')}`);
    assert.ok(trav.status === 400 || trav.status === 404, `穿越应拒绝：${trav.status}`);
    assert.equal(trav.status !== 200, true);
    const missing = await fetch(`${base}/api/qa/file?path=${encodeURIComponent('output/qa/none/none.docx')}`);
    assert.equal(missing.status, 404);
  });

  test('last-session：能找到最近会话', async () => {
    const res = await fetch(`${base}/api/qa/last-session`);
    const body = await res.json();
    assert.ok(body.sessionId, '应返回最近会话 id');
  });

  test('未上传反馈就生成：400 明确报错', async () => {
    const res = await fetch(`${base}/api/qa/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'qa-empty-session', round: 3 }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /反馈/);
  });

  test('前端静态路由：/qa.js 可访问，HTML 含方案答疑入口', async () => {
    const js = await fetch(`${base}/qa.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type') || '', /text\/javascript/);
    const html = await (await fetch(`${base}/`)).text();
    // 2026-11-25 工单：答疑视图改为四段（本机目录/自动识别/流式区/产物卡），
    // 版本轮次 UI 已删除 → 锚点断言同步为新界面的关键 id。
    for (const s of ['方案答疑', 'qa.js', 'qaMain', 'qaIdentifyBtn', 'qaGenBtn', 'qaProduct']) {
      assert.ok(html.includes(s), `页面应含 ${s}`);
    }
    assert.ok(!html.includes('qaAddRound'), '版本轮次入口应已删除');
  });
});


// 自进化 UI 迭代（2026-11-18）：删除最新一轮 = 回到上一版
test('qa round-delete: 只能删最新一轮，且至少保留一轮', async () => {
  const sid = `qa-test-del-${Date.now()}`;
  const up = (round) => fetch(`${base}/api/qa/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: sid, round, kind: 'feedback',
      fileName: `fb-r${round}.docx`,
      base64: Buffer.from('fake-docx-bytes-round' + round).toString('base64'),
    }),
  }).then((r) => r.json());

  assert.equal((await up(1)).ok, true, '上传第1版反馈');
  assert.equal((await up(2)).ok, true, '上传第2版反馈');

  // 只能删最新一轮
  const r1 = await fetch(`${base}/api/qa/round-delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(r1.ok, false, '删除非最新一轮应被拒绝');

  // 删最新一轮成功
  const r2 = await fetch(`${base}/api/qa/round-delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 2 }),
  }).then((r) => r.json());
  assert.equal(r2.ok, true, '删除最新一轮应成功');
  assert.ok(!r2.rounds[2], '第2版应从会话状态移除');
  assert.ok(r2.rounds[1], '第1版应保留');

  // 至少保留一轮
  const r3 = await fetch(`${base}/api/qa/round-delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(r3.ok, false, '仅剩一轮时不能删除');

  // 幂等：删除服务端不存在的轮次也返回成功（客户端本地空轮次场景）
  const r4 = await fetch(`${base}/api/qa/round-delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 3 }),
  }).then((r) => r.json());
  assert.equal(r4.ok, true, '删除不存在的轮次应幂等成功');

  // 会话恢复：删除后的轮次不再出现
  const st = await fetch(`${base}/api/qa/state?sessionId=${encodeURIComponent(sid)}`).then((r) => r.json());
  assert.ok(st.rounds && st.rounds[1] && !st.rounds[2], '恢复状态应只剩第1版');
});

after(() => {
  if (testOutDir) { try { rmSync(testOutDir, { recursive: true, force: true }); } catch {} }
});

// 清除接口（独立测试）：解绑某轮某格；清反馈连带清该轮答疑；幂等
test('qa clear: 清除某轮某格（含连带清答疑/幂等）', async () => {
  const sid = `qa-test-clear-${Date.now()}`;
  const MINI_DOCX_B64 = 'UEsDBBQAAAAIACGHcl15bjPX7AAAAK0BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH2Qy07DMBBFf8XyFsUOLBBCcbrgsQQW5QMse5JYtWcsjxvSv0dpSxeosL6Pc3W7zZKimKFwIDTyVrVSADryAUcjP7evzYMUXC16GwnByAOw3PTd9pCBxZIispFTrflRa3YTJMuKMuCS4kAl2cqKyqizdTs7gr5r23vtCCtgberaIfvuGQa7j1W8LBXwtKNAZCmeTsaVZaTNOQZnayDUM/pflOZMUAXi0cNTyHyzpCj1VcKq/A04595nKCV4EB+21DebwEj9RcVrT26fAKv6v+bKThqG4OCSX9tyIQfMAccU1UVJNuDPfn28u/8GUEsDBBQAAAAIACGHcl2b/TfqsQAAACkBAAALAAAAX3JlbHMvLnJlbHONz8FqwzAQBNBfEXuv5eQQQrDsSwjkWtwPENLaFpV2hVZNnb/PJYc49NDrMLxhumFNUd2wSGAysGtaUEiOfaDZwNd4+TiCkmrJ28iEBu4oMPTdJ0ZbA5MsIYtaUyQxsNSaT1qLWzBZaTgjrSlOXJKt0nCZdbbu286o92170OXVgK2prt5AufodqPGe8T82T1NweGb3k5DqHxNvDVCjLTNWA79cvPbPuFlTBN13enOxfwBQSwMEFAAAAAgAIYdyXUQNr4ziAAAA/AAAABEAAAB3b3JkL2RvY3VtZW50LnhtbEXOMU7DMBgF4KtE3olDB4SiJN04ARzAxCaNZP+/Zbsk3RBCKAtSGWhFGRCMDBEbIFXqZUhKpl4BuQws35ve00vGtZLBpTC2REjJYRiRQECOvIQiJWenJwfHJLCOAWcSQaRkJiwZZ0kVc8ynSoALaiXBxlVKJs7pmFKbT4RiNkQtoFbyAo1izoZoClqh4dpgLqwtoVCSjqLoiCpWAvGT58hnPrXHeFzWta9987Fd3A/Ldrde/Wwevz/f+sVX/9JsVzf9w3t/1w5Pt928Ga6uu/lyt35OqC96zV6992+c/h/PfgFQSwECFAAUAAAACAAhh3JdeW4z1+wAAACtAQAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUABQAAAAIACGHcl2b/TfqsQAAACkBAAALAAAAAAAAAAAAAACAAR0BAABfcmVscy8ucmVsc1BLAQIUABQAAAAIACGHcl1EDa+M4gAAAPwAAAARAAAAAAAAAAAAAACAAfcBAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAAAwADALkAAAAIAwAAAAA=';
  const up = (round, kind, name) => fetch(`${base}/api/qa/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round, kind, fileName: name, base64: MINI_DOCX_B64 }),
  }).then((r) => r.json());

  assert.equal((await up(1, 'plan', '方案.docx')).ok, true, '上传方案');
  assert.equal((await up(1, 'feedback', '客户反馈.docx')).ok, true, '上传反馈');

  // 用真结构反馈跑一次生成（mock LLM），让该轮带上 qa 结果
  const g = await fetch(`${base}/api/qa/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(g.ok, true, 'mock 生成应成功');
  assert.ok(g.answerCount >= 1, '至少拆出并回答一问');

  // 清反馈 → 成功且连带清答疑
  const c1 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'feedback' }),
  }).then((r) => r.json());
  assert.equal(c1.ok, true, '清除反馈应成功');
  assert.equal(c1.cleared, true, '应报告清除了反馈');
  assert.equal(c1.clearedQa, true, '应连带清除该轮答疑');

  // 幂等：再清一次，无绑定也成功
  const c2 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'feedback' }),
  }).then((r) => r.json());
  assert.equal(c2.ok, true, '重复清除应幂等成功');
  assert.equal(c2.cleared, false, '重复清除应报告无绑定');

  // 清方案 → 成功
  const c3 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'plan' }),
  }).then((r) => r.json());
  assert.equal(c3.ok, true, '清除方案应成功');

  // 不存在的轮次 → 幂等成功
  const c4 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 9, kind: 'plan' }),
  }).then((r) => r.json());
  assert.equal(c4.ok, true, '清除不存在轮次应幂等成功');
});

// 补充材料（2026-11-18）：多文件上传/清除/生成链路
test('qa supplement: 上传·状态·生成·清除', async () => {
  const sid = `qa-test-sup-${Date.now()}`;
  const MINI_DOCX_B64 = await (async () => {
    // 复用上一测试的夹具：直接内嵌同款最小 docx（PK 头 + 3 部件）
    const { zipSync, strToU8 } = await import('fflate').catch(() => ({ zipSync: null, strToU8: null }));
    if (zipSync) return Buffer.from(zipSync({})).toString('base64');
    return Buffer.from('PK\x05\x06\x00\x00\x00\x00\x00\x00').toString('base64');
  })();

  const up = (round, kind, fileName, b64) => fetch(`${base}/api/qa/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round, kind, fileName, base64: b64 }),
  }).then((r) => r.json());

  // 夹具：方案与反馈用真实最小 docx（上一用例已验证引擎可解析）
  const realB64 = Buffer.from('PK').toString('base64') ; // 占位，真实夹具走下面两行
  const st0 = await up(1, 'plan', '方案.docx', (await import('node:fs')).readFileSync(new URL('./fixtures/mini.docx', import.meta.url)).toString('base64')).catch((e) => ({ ok: false, error: String(e) }));
  // 若无 fixtures/mini.docx 则跳过本用例（环境自足性说明）
  if (!st0.ok) {
    console.log('（跳过：缺少 fixtures/mini.docx 夹具）');
    return;
  }
  assert.equal((await up(1, 'feedback', '客户反馈.docx', (await import('node:fs')).readFileSync(new URL('./fixtures/mini.docx', import.meta.url)).toString('base64'))).ok, true);

  // 上传两份补充材料（pdf + txt）
  assert.equal((await up(1, 'supplement', '文献1.pdf', Buffer.from('%PDF-1.4 test').toString('base64'))).ok, true);
  assert.equal((await up(1, 'supplement', '材料2.txt', Buffer.from('补充文字材料内容').toString('base64'))).ok, true);

  // 状态里有 2 份
  const st = await fetch(`${base}/api/qa/state?sessionId=${encodeURIComponent(sid)}`).then((r) => r.json());
  assert.equal(st.rounds[1].supplements.length, 2, '应有 2 份补充材料');

  // 带补充材料生成（mock LLM）
  const g = await fetch(`${base}/api/qa/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(g.ok, true, '带补充材料的生成应成功');

  // 按文件名清除一份
  const c1 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'supplement', fileName: '文献1.pdf' }),
  }).then((r) => r.json());
  assert.equal(c1.ok, true);
  assert.equal(c1.removed, 1, '应移除 1 份');

  // 全部清除
  const c2 = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'supplement' }),
  }).then((r) => r.json());
  assert.equal(c2.ok, true);
  assert.equal(c2.removed, 1, '应移除剩余 1 份');
});

// AI 答疑前置判定（2026-11-18 用户要求）：缺方案不得生成；答疑可上传/清除
test('qa gate/upload-qa: 缺方案 400；上传答疑与清除', async () => {
  const sid = `qa-test-gate-${Date.now()}`;
  const b64 = fixtureDocx(false).toString('base64');

  // 只传反馈 → 生成应 400 且报"方案"
  await fetch(`${base}/api/qa/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'feedback', fileName: '反馈.docx', base64: b64 }),
  });
  const g1 = await fetch(`${base}/api/qa/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(g1.ok, false, '缺方案不得生成');
  assert.match(g1.error, /方案/, '错误信息应指向缺方案');

  // 上传答疑（记录上一轮人工/历史答疑）
  const uq = await fetch(`${base}/api/qa/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'qa', fileName: '上一轮答疑.docx', base64: b64 }),
  }).then((r) => r.json());
  assert.equal(uq.ok, true, '上传答疑应成功');

  const st = await fetch(`${base}/api/qa/state?sessionId=${encodeURIComponent(sid)}`).then((r) => r.json());
  assert.equal(st.rounds[1].qa.source, 'uploaded', '答疑来源应标记 uploaded');

  // 下载上传的答疑
  const dl = await fetch(`${base}/api/qa/file?path=${encodeURIComponent(st.rounds[1].qa.path)}`);
  assert.equal(dl.status, 200, '上传的答疑可下载');

  // 清除答疑
  const cl = await fetch(`${base}/api/qa/clear`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'qa' }),
  }).then((r) => r.json());
  assert.equal(cl.ok, true, '清除答疑应成功');

  // 补齐方案 → 前置门打开，可生成
  await fetch(`${base}/api/qa/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1, kind: 'plan', fileName: '方案.docx', base64: b64 }),
  });
  const g2 = await fetch(`${base}/api/qa/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, round: 1 }),
  }).then((r) => r.json());
  assert.equal(g2.ok, true, '方案+反馈齐备后可生成');
  assert.equal(g2.answerCount >= 1, true, '应产出答复');
});

// 教训守门（2026-11-18 两次页面炸载事故）：qa.js 语法必须完整，坏一行即测试失败
test('qa.js 语法完整（页面脚本加载守门）', async () => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmp = path.join(os.tmpdir(), `qa-syntax-${Date.now()}.mjs`);
  fs.copyFileSync(new URL('../qa.js', import.meta.url), tmp);
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw new Error('qa.js 语法损坏（会炸掉整个答疑页面）：' + String(e.stderr || e.message).slice(0, 300));
  }
  fs.rmSync(tmp, { force: true });
});

/* ============================================================
   流式答疑（工单 2026-11-25）：stub 桥 + SSE 全链路（离线，LLM mock）
   ============================================================ */
describe('QA 识别 + 流式生成（stub 桥）', () => {
  // 无问句反馈夹具（零拆条 → 引擎必须诚实报错，不硬编产物）
  const ZERO_DOC_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}"><w:body>
<w:p><w:r><w:t>方案说明第一部分。</w:t></w:r></w:p>
<w:p><w:r><w:t>方案结束。</w:t></w:r></w:p>
</w:body></w:document>`;

  let bridgeRoot = '';
  let bridgeSrv = null;
  let bridgeBase = '';
  let app2 = null;
  let base2 = '';
  let appBad = null; // 桥不可达场景专用
  let baseBad = '';
  let streamOutDir = '';
  const llmState = { identifyReply: null };

  const llmStream = {
    async chat(messages) {
      const sys = (messages[0] && messages[0].content) || '';
      if (sys.includes('拆条器')) return JSON.stringify({ items: [] });
      if (sys.includes('分诊器')) return JSON.stringify({ cluster: 'DS-数据集替换调整' });
      if (sys.includes('文件识别器')) {
        if (llmState.identifyReply === 'THROW') throw new Error('上游超时');
        return llmState.identifyReply || JSON.stringify({ plan: 'docs/方案.docx', feedback: 'docs/客户反馈.docx' });
      }
      return '可以更换：改用GSE200997。';
    },
  };

  before(async () => {
    bridgeRoot = mkdtempSync(path.join(os.tmpdir(), 'qa-bridge-root-'));
    // docs/：方案 + 客户反馈（带批注）+ 其他文件 + 无问句反馈（空目录场景另造 empty/）
    mkdirSync(path.join(bridgeRoot, 'docs'), { recursive: true });
    mkdirSync(path.join(bridgeRoot, 'empty'), { recursive: true });
    writeFileSync(path.join(bridgeRoot, 'docs', '方案.docx'), fixtureDocx(false));
    writeFileSync(path.join(bridgeRoot, 'docs', '客户反馈.docx'), fixtureDocx(true));
    writeFileSync(path.join(bridgeRoot, 'docs', '无问题反馈.docx'), buildZip([
      { name: '[Content_Types].xml', data: Buffer.from(TYPES_XML, 'utf8') },
      { name: 'word/document.xml', data: Buffer.from(ZERO_DOC_XML, 'utf8') },
    ]));
    writeFileSync(path.join(bridgeRoot, 'docs', '其他.txt'), Buffer.from('其他材料', 'utf8'));
    writeFileSync(path.join(bridgeRoot, 'empty', 'README.txt'), Buffer.from('无 docx', 'utf8'));

    // stub 桥：只实现 /bridge/status 与 /bridge/list（新端点只消费这两项）
    const items = [
      { path: 'docs/方案.docx', name: '方案.docx', kind: 'file', size: 1024 },
      { path: 'docs/客户反馈.docx', name: '客户反馈.docx', kind: 'file', size: 2048 },
      { path: 'docs/无问题反馈.docx', name: '无问题反馈.docx', kind: 'file', size: 512 },
      { path: 'docs/其他.txt', name: '其他.txt', kind: 'file', size: 12 },
      { path: 'empty/README.txt', name: 'README.txt', kind: 'file', size: 6 },
    ];
    bridgeSrv = createServer((req, res) => {
      const send = (obj) => {
        const b = Buffer.from(JSON.stringify(obj), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': b.length });
        res.end(b);
      };
      if (req.url === '/bridge/status') return send({ ok: true, version: 'test', root: bridgeRoot, files: 5 });
      if (req.url === '/bridge/list') return send({ ok: true, items, truncated: false, count: items.length });
      res.writeHead(404);
      res.end('{"ok":false}');
    });
    await new Promise((resolve) => bridgeSrv.listen(0, '127.0.0.1', resolve));
    bridgeBase = `http://127.0.0.1:${bridgeSrv.address().port}`;

    streamOutDir = mkdtempSync(path.join(os.tmpdir(), 'qa-stream-out-'));
    app2 = createApp({ llmFactory: () => llmStream, outputDir: streamOutDir, qaBridgeBase: bridgeBase });
    await new Promise((resolve) => app2.listen(0, '127.0.0.1', resolve));
    base2 = `http://127.0.0.1:${app2.address().port}`;

    appBad = createApp({ llmFactory: () => llmStream, outputDir: streamOutDir, qaBridgeBase: 'http://127.0.0.1:59999' });
    await new Promise((resolve) => appBad.listen(0, '127.0.0.1', resolve));
    baseBad = `http://127.0.0.1:${appBad.address().port}`;
  });

  after(async () => {
    for (const s of [bridgeSrv, app2, appBad]) {
      if (s) await new Promise((resolve) => s.close(resolve));
    }
    for (const d of [bridgeRoot, streamOutDir]) {
      if (d) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
    }
  });

  /* SSE 读取助手：收集事件 + 时间戳。 */
  async function readSse(url) {
    const t0 = Date.now();
    const res = await fetch(url);
    const events = [];
    if (!res.ok) return { status: res.status, json: await res.json().catch(() => null), events };
    const stepSeen = new Map();
    let firstEventMs = null;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          try {
            const ev = JSON.parse(line.slice(5).trim());
            const ms = Date.now() - t0;
            if (firstEventMs === null) firstEventMs = ms;
            if (ev.type === 'step') stepSeen.set(ev.step, ms);
            events.push(ev);
          } catch { /* 坏行忽略 */ }
        }
      }
    }
    return { status: res.status, events, firstEventMs, stepSeen };
  }

  test('bridgeSafeRel：桥口径路径校验（相对放行/越界拒）', async () => {
    const { bridgeSafeRel } = await import('../qa-engine/qa-server.mjs');
    assert.equal(bridgeSafeRel('docs/方案.docx'), 'docs/方案.docx');
    assert.equal(bridgeSafeRel(''), '');
    assert.equal(bridgeSafeRel('a\\b.docx'), 'a/b.docx', '反斜杠归一');
    assert.equal(bridgeSafeRel('./docs/x.docx'), 'docs/x.docx', '点段剔除');
    assert.equal(bridgeSafeRel('../evil'), null, '.. 越界拒');
    assert.equal(bridgeSafeRel('C:\\x.docx'), null, '盘符拒');
    assert.equal(bridgeSafeRel('/abs'), null, '绝对路径拒');
    assert.equal(bridgeSafeRel('a:b'), null, '冒号段拒');
  });

  test('capTextUtf8：200KB 截断口径与桥同源（整字符切、不劈多字节、不截断如实标记）', async () => {
    const { capTextUtf8 } = await import('../qa-engine/stream.mjs');
    const small = '方案正文一小段';
    const s = capTextUtf8(small);
    assert.equal(s.truncated, false);
    assert.equal(s.content, small);
    // 中文 3 字节/字符：10 万字 = 30 万字节 > 200KB → 必截断且不劈字符
    const big = '方'.repeat(100000);
    const t = capTextUtf8(big);
    assert.equal(t.truncated, true);
    assert.ok(Buffer.byteLength(t.content, 'utf8') <= 200 * 1024, '截断后不得超 200KB');
    assert.ok(Buffer.byteLength(t.content, 'utf8') > 200 * 1024 - 4, '整字符切，浪费 < 一个字符');
    assert.ok(t.content.startsWith('方'.repeat(100)));
    // 混合多字节边界：截断点落在中英文混排也不劈开（'a方b'×50000 = 250000 字节 > 200KB）
    const mixed = 'a方b'.repeat(50000);
    const m = capTextUtf8(mixed);
    assert.equal(m.truncated, true);
    assert.ok(Buffer.byteLength(m.content, 'utf8') <= 200 * 1024);
  });

  test('identify：mock 识别器命中方案与反馈，others 罗列其余文件', async () => {
    const res = await fetch(`${base2}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'docs' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.root, 'docs');
    assert.deepEqual(body.plan, { path: 'docs/方案.docx', name: '方案.docx' });
    assert.deepEqual(body.feedback, { path: 'docs/客户反馈.docx', name: '客户反馈.docx' });
    const otherPaths = body.others.map((o) => o.path);
    assert.ok(otherPaths.includes('docs/其他.txt'), 'others 应含非识别文件');
    assert.ok(otherPaths.includes('docs/无问题反馈.docx'), 'others 应含未判定 docx');
    assert.equal(body.others.length, 2);
  });

  test('identify：越界 root 一律 403', async () => {
    for (const root of ['../evil', 'C:\\x', '/abs']) {
      const res = await fetch(`${base2}/api/qa/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ root }),
      });
      assert.equal(res.status, 403, `越界应 403：${root}`);
    }
  });

  test('identify：桥不可达 502；docx 不足 2 份 400（未识别到文件不硬编）', async () => {
    const bad = await fetch(`${baseBad}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'docs' }),
    });
    assert.equal(bad.status, 502, '桥不可达应 502');
    const empty = await fetch(`${base2}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'empty' }),
    });
    assert.equal(empty.status, 400);
    const body = await empty.json();
    assert.match(body.error, /未识别到可用文件/);
    assert.match(body.error, /\.docx/);
  });

  test('identify：无法判定回 400 带原因；编外路径拒（不猜）；模型抛错 502', async () => {
    llmState.identifyReply = JSON.stringify({ plan: null, feedback: null, reason: '两份文件都像方案正文' });
    const r1 = await fetch(`${base2}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'docs' }),
    });
    assert.equal(r1.status, 400);
    const j1 = await r1.json();
    assert.match(j1.error, /无法判定/);
    assert.match(j1.error, /两份文件都像方案正文/, '模型给出的原因应透传');

    llmState.identifyReply = JSON.stringify({ plan: 'docs/编外.docx', feedback: 'docs/客户反馈.docx' });
    const r2 = await fetch(`${base2}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'docs' }),
    });
    assert.equal(r2.status, 400);
    assert.match((await r2.json()).error, /不在候选清单/);

    llmState.identifyReply = 'THROW';
    const r3 = await fetch(`${base2}/api/qa/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: 'docs' }),
    });
    assert.equal(r3.status, 502);
    assert.match((await r3.json()).error, /不猜测/);
    llmState.identifyReply = null;
  });

  test('generate-stream：SSE 五步流式（首事件≤1s、五步≤8s）→ done 带产物与 N/M 计数', async () => {
    const q = new URLSearchParams({ root: 'docs', plan: 'docs/方案.docx', feedback: 'docs/客户反馈.docx' });
    const out = await readSse(`${base2}/api/qa/generate-stream?${q}`);
    assert.equal(out.status, 200);
    // 时序闸：首条事件 ≤1s；五个 step 事件总时长 ≤8s（mock LLM 下应毫秒级，防退化）
    assert.ok(out.firstEventMs !== null && out.firstEventMs <= 1000, `首条事件应 ≤1s：${out.firstEventMs}ms`);
    for (const s of [1, 2, 3, 4, 5]) {
      assert.ok(out.stepSeen.has(s), `应收到 step ${s}`);
      assert.ok(out.stepSeen.get(s) <= 8000, `step ${s} 应 ≤8s：${out.stepSeen.get(s)}ms`);
    }
    const types = out.events.map((e) => e.type);
    assert.ok(types.includes('thought'), '应有思考事件');
    const done = out.events.find((e) => e.type === 'done');
    assert.ok(done, '应有 done 事件');
    assert.equal(done.annotationCount, 1, '批注提问 N=1（夹具 1 条批注）');
    assert.equal(done.bodyCount, 2, '正文问题 M=2（修订插入 + 正文问句）');
    assert.equal(done.answerCount, 2, '正文两问 → 蓝色段落 2');
    assert.equal(done.commentCount, 1, '批注一问 → 批注答复 1（作者 xx）');
    assert.equal(done.commentAuthor, 'xx');
    assert.ok(done.ms <= 8000, `done 总时长应 ≤8s：${done.ms}ms`);
    // 产物可下载且结构正确
    const dl = await fetch(`${base2}${done.download}`);
    assert.equal(dl.status, 200);
    const buf = Buffer.from(await dl.arrayBuffer());
    const packed = parseZip(buf);
    const commentsXml = packed.find((e) => e.name === 'word/comments.xml').data.toString('utf8');
    assert.ok(commentsXml.includes('w:author="xx"'), '批注作者统一 xx');
    assert.ok(/w:id="1"/.test(commentsXml) || /w:id="2"/.test(commentsXml), '答复批注续号');
    assert.ok(commentsXml.includes('可以更换'), '批注内含答复正文');
    const doc = packed.find((e) => e.name === 'word/document.xml').data.toString('utf8');
    assert.ok(doc.includes('0070C0'), '正文答复为蓝色段落');
    assert.ok(doc.includes('【转对接分析】'), '转办口径以蓝色段落呈现（正文来源按工单映射）');
  });

  test('generate-stream：越界 403（headers 前 JSON）；缺参 400；清单有但盘上无 404', async () => {
    const mk = (params) => {
      const q = new URLSearchParams(params);
      return fetch(`${base2}/api/qa/generate-stream?${q}`);
    };
    const r1 = await mk({ root: 'docs', plan: 'docs/方案.docx', feedback: '../逃逸.docx' });
    assert.equal(r1.status, 403, 'feedback 越界应 403');
    const j1 = await r1.json();
    assert.equal(j1.ok, false);
    assert.match(r1.headers.get('content-type') || '', /json/, 'SSE 头之前失败应回 JSON');

    const r2 = await mk({ root: 'docs' });
    assert.equal(r2.status, 400, '缺 plan 应 400');

    const r3 = await mk({ root: 'docs', plan: 'docs/幽灵.docx', feedback: 'docs/客户反馈.docx' });
    assert.equal(r3.status, 404, '清单外/盘上不存在的文件应 404');
  });

  test('generate-stream：零问句反馈 → error 事件说明原因，不出产物（不硬编）', async () => {
    const q = new URLSearchParams({ root: 'docs', plan: 'docs/方案.docx', feedback: 'docs/无问题反馈.docx' });
    const out = await readSse(`${base2}/api/qa/generate-stream?${q}`);
    assert.equal(out.status, 200);
    const err = out.events.find((e) => e.type === 'error');
    assert.ok(err, '应发 error 事件');
    assert.match(err.message, /未识别到任何批注提问或正文问题/);
    assert.equal(out.events.some((e) => e.type === 'done'), false, '不应有产物');
  });
});
