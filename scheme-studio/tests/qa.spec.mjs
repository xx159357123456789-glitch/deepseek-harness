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
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';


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
