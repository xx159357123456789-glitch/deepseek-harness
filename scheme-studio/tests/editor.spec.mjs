/* DS-EDITOR-001 · 阉割版 Word 编辑器内核测试
   覆盖：docx⇄HTML 往返（真模板锚定）、标题判定、绿色审查语义承载（红线）、
   zip 读写往返（零依赖流解压/压缩）、工具栏数据、字数。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  unzipDoc,
  zipDoc,
  crc32,
  docxXmlToEditorHtml,
  editorHtmlToDocxXml,
  docxToEditorHtml,
  editorHtmlToDocx,
  INSERT_SNIPPETS,
  editorWordCount,
  xmlEscape,
} from '../editor.js';

const manifest = JSON.parse(
  readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8')
);
const mimic = manifest.find((x) => x.id === 'MIMIC/4+MIMIC回顾性研究');
const templateBuf = readFileSync(
  new URL(`../../assets/scheme/templates/${mimic.relativePath}`, import.meta.url)
);

/* 零依赖 XML 标签配对检查（与 studio.spec 同口径的简化版） */
function assertTagBalance(xml, label) {
  const stack = [];
  const re = /<(\/?)([A-Za-z_][\w.:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1]) assert.equal(stack.pop(), m[2], `标签不配对 ${label}@${m.index}`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.equal(stack.length, 0, `标签未闭合 ${label}: ${stack.join(',')}`);
}

/* ---------- 一、docx → 编辑器 HTML ---------- */

test('①① 真模板摄取：主标题 h1、章节 h2、绿色字段 .hl 恰 7 处、⟦槽 标记保留', async () => {
  const { html } = await docxToEditorHtml(templateBuf);
  assert.match(html, /<h1>关于MIMIC数据库的 回顾性研究4\+<\/h1>/, '主标题 h1（sz36）');
  assert.match(html, /<h2>一、研究目标<\/h2>/, '章节 h2');
  assert.match(html, /<h2>五、回归模型选择<\/h2>/, '章节 h2 后段');
  assert.match(html, /<h3>1、暴露变量：<\/h3>/, '小节 h3');
  assert.match(html, /⟦槽:暴露因素1⟧/, '槽标记保留');
  assert.match(html, /\{\{暴露因素1\}\}/, '亮点句标记保留');
  const hl = html.match(/<span class="hl">[\s\S]*?<\/span>/g) || [];
  assert.equal(hl.length, 7, `真模板 7 处绿高亮 → 7 个 .hl（实况 ${hl.length}）`);
  assert.ok(!html.includes('<w:'), '产物应为纯 HTML');
});

test('①② 标题判定纯逻辑：sz36→h1、章节→h2、N、短标签：→h3、正文→p', () => {
  const html = docxXmlToEditorHtml(
    '<w:body>' +
      '<w:p><w:r><w:rPr><w:sz w:val="36"/></w:rPr><w:t>大标题</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>三、变量设定</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>1、暴露变量：</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>1、研究目标：利用COX回归模型构建并验证针对生存分析结局的预测模型。</w:t></w:r></w:p>' +
      '</w:body>'
  );
  assert.match(html, /<h1>大标题<\/h1>/);
  assert.match(html, /<h2>三、变量设定<\/h2>/);
  assert.match(html, /<h3>1、暴露变量：<\/h3>/);
  assert.match(html, /<p>1、研究目标：利用COX回归模型构建并验证针对生存分析结局的预测模型。<\/p>/, '长句不误判 h3');
});

/* ---------- 二、编辑器 HTML → docx ---------- */

test('②① HTML→docx：.hl→绿高亮、h1→36bold、rPr 规范序、表格平移、XML 配对', () => {
  const html =
    '<h1>大标题</h1>' +
    '<p>正文<b>粗体</b>与<i>斜体</i><span class="hl">{{疾病}}</span><u>下划线</u><sup>上标</sup></p>' +
    '<table><tr><td>分组</td><td>例数</td></tr></table>';
  const xml = editorHtmlToDocxXml(html);
  assert.ok(xml.startsWith('<?xml'), '应有 XML 声明');
  assert.match(xml, /<w:highlight w:val="green"\/>/, '.hl → 绿高亮（审查语义回写）');
  assert.match(
    xml,
    /<w:rPr><w:b\/><w:sz w:val="36"\/><w:szCs w:val="36"\/><\/w:rPr>/,
    'h1=36bold 且 rPr 子元素规范序（b 在 sz 前）'
  );
  assert.match(xml, /<w:sz w:val="24"\/><w:szCs w:val="24"\/><w:highlight w:val="green"\/>/, '绿高亮在 sz 后（CT_RPr 规范序）');
  assert.match(xml, /<w:b\/>/, '粗体');
  assert.match(xml, /<w:i\/>/, '斜体');
  assert.match(xml, /<w:u\/>/, '下划线');
  assert.match(xml, /<w:vertAlign w:val="superscript"\/>/, '上标');
  assert.match(xml, /<w:tbl>/, '表格平移');
  assert.match(xml, /<w:tc><w:tcPr>[\s\S]*?分组/, '表格单元格');
  assertTagBalance(xml, 'editorHtmlToDocxXml');
});

test('②② 绿色字段红线：含 .hl 的 HTML 往返 docx 后 .hl 与文本逐字保留', () => {
  const html = '<p>聚焦<span class="hl">{{暴露因素1}}</span>与<span class="hl">⟦槽:暴露因素2⟧</span>双暴露</p>';
  const xml = editorHtmlToDocxXml(html);
  assert.match(xml, /<w:t xml:space="preserve">\{\{暴露因素1\}\}<\/w:t>/, '字段文本不丢');
  const back = docxXmlToEditorHtml(xml);
  assert.equal(back, html, '一次往返应逐字还原（含 .hl 结构）');
});

/* ---------- 三、zip 读写往返 ---------- */

test('③① zip 读写往返：editorHtmlToDocx 产物可被 unzipDoc 解出且内容一致', async () => {
  const html = '<h2>一、研究目标</h2><p>正文内容</p>';
  const docx = await editorHtmlToDocx(html);
  const entries = await unzipDoc(docx);
  const names = entries.map((e) => e.name).sort();
  assert.deepEqual(names, ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  const doc = entries.find((e) => e.name === 'word/document.xml');
  const xml = new TextDecoder().decode(doc.data);
  assert.equal(xml, editorHtmlToDocxXml(html), '解出 document.xml 与直出一致');
  assertTagBalance(xml, 'zip-roundtrip');
});

test('③② 真模板包可解：unzipDoc 解出 document.xml（真压缩数据）', async () => {
  const entries = await unzipDoc(templateBuf);
  const doc = entries.find((e) => e.name === 'word/document.xml');
  assert.ok(doc, 'document.xml 存在');
  const xml = new TextDecoder().decode(doc.data);
  assert.ok(xml.includes('⟦槽:暴露因素1⟧'), '解压数据有效（真 deflate 流）');
  assert.ok(entries.some((e) => e.name === '[Content_Types].xml'));
});

test('③③ 端到端往返：真模板 docx → HTML → docx → HTML 应稳定一致', async () => {
  const first = await docxToEditorHtml(templateBuf);
  const docx = await editorHtmlToDocx(first.html);
  const second = await docxToEditorHtml(docx);
  assert.equal(second.html, first.html, '编辑器 HTML 是往返不动点');
});

test('③④ crc32 与已知值一致（0x123456789 链）', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'CRC-32 标准校验值');
});

/* ---------- 四、工具栏数据与字数 ---------- */

test('④① INSERT_SNIPPETS 六件与原型一致', () => {
  assert.deepEqual(Object.keys(INSERT_SNIPPETS).sort(), [
    'cite',
    'endnote',
    'figlist',
    'footnote',
    'formula',
    'table',
  ]);
  assert.match(INSERT_SNIPPETS.cite, /PMID/);
  assert.match(INSERT_SNIPPETS.figlist, /【图录】/);
  assert.match(INSERT_SNIPPETS.formula, /GPR = 葡萄糖/);
  assert.match(INSERT_SNIPPETS.table, /<table>/);
});

test('④② editorWordCount：原型口径（去空白后字符数）', () => {
  assert.equal(editorWordCount('你好 世界 abc'), 7);
  assert.equal(editorWordCount(''), 0);
  assert.equal(editorWordCount('   \n\t '), 0);
  assert.equal(editorWordCount('GPR = 葡萄糖(mg/dL) / 钾(mmol/L)'), 24);
});

test('④③ xmlEscape 基础转义', () => {
  assert.equal(xmlEscape('a<b&"c"'), 'a&lt;b&amp;&quot;c&quot;');
});

/* ---------- 五、表单⇄编辑器实时联动（并入指令 2026-11-23） ---------- */
import {
  markerParamOf,
  paramToMarker,
  slotNoOfMarker,
  slotRegistryKeyOfMarker,
  planMarkerSync,
  planMarkerSyncDecisions,
  applySpanDecision,
  slotParaHtml,
  createDebouncer,
} from '../editor.js';
import { sanitizeFilename } from '../app.js';

test('⑤① 标记↔参数映射纯函数：curly/方括号/槽标记三形态', () => {
  assert.equal(markerParamOf('{{疾病}}'), '疾病');
  assert.equal(markerParamOf('[英文名]'), '[英文名]');
  assert.equal(markerParamOf('⟦槽:暴露因素1⟧'), null, '槽标记不属参数映射');
  assert.equal(markerParamOf('普通文本'), null);
  assert.equal(paramToMarker('疾病'), '{{疾病}}');
  assert.equal(paramToMarker('[英文名]'), '[英文名]', '方括号参数原样为标记');
  assert.equal(slotNoOfMarker('⟦槽:暴露因素1⟧'), 1);
  assert.equal(slotNoOfMarker('⟦槽:暴露因素2⟧'), 2);
  assert.equal(slotNoOfMarker('{{疾病}}'), null);
});

test('⑤② planMarkerSync：填值去绿/清空恢复/零差异跳过/无联动参数跳过', () => {
  const values = { 疾病: '脓毒症', '[英文名]': 'Sepsis', 暴露因素1: '' };
  const items = [
    { param: '疾病', text: '{{疾病}}' }, // 未填 → fill
    { param: '[英文名]', text: '[英文名]' }, // 未填 → fill
    { param: '暴露因素1', text: '{{暴露因素1}}' }, // 空值且已是绿标记 → skip
    { param: '暴露因素2', text: '已填的值', }, // 无该参数联动值（不在 values）→ skip
  ];
  const plan = planMarkerSync(items, values);
  assert.deepEqual(plan, [
    { param: '疾病', action: 'fill', text: '脓毒症' },
    { param: '[英文名]', action: 'fill', text: 'Sepsis' },
  ]);
  // 已填跨度再同步：值未变 → skip（性能口径：不动 DOM）
  const filled = [
    { param: '疾病', text: '脓毒症' },
    { param: '[英文名]', text: 'Sepsis' },
  ];
  assert.deepEqual(planMarkerSync(filled, values), []);
  // 清空 → restore 回绿色标记原文
  const cleared = planMarkerSync(filled, { 疾病: '', '[英文名]': '' });
  assert.deepEqual(cleared, [
    { param: '疾病', action: 'restore', text: '{{疾病}}' },
    { param: '[英文名]', action: 'restore', text: '[英文名]' },
  ]);
  // 值改了 → fill 新值
  const changed = planMarkerSync(filled, { 疾病: '创伤性脑损伤' });
  assert.deepEqual(changed, [
    { param: '疾病', action: 'fill', text: '创伤性脑损伤' },
  ]);
});

test('⑤③ slotParaHtml：标准件全文行 → 去绿段落 HTML；空行滤除', () => {
  assert.equal(
    slotParaHtml(['葡萄糖钾比值（GPR）', 'GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）', 'PMID： 41507796']),
    '<p>葡萄糖钾比值（GPR）</p><p>GPR = （葡萄糖 （mg/dL） / 18） / 钾 （mmol/L）</p><p>PMID： 41507796</p>'
  );
  assert.equal(slotParaHtml(['', '  ', null]), '');
  assert.equal(slotParaHtml([]), '');
  // 含 XML 特殊字符的行要转义
  assert.equal(slotParaHtml(['缺失率>20%']), '<p>缺失率&gt;20%</p>');
});

test('⑤④ createDebouncer：末次生效、flush 手动驱动、cancel 取消', () => {
  const seen = [];
  const d = createDebouncer(300);
  d.schedule(() => seen.push('a'));
  d.schedule(() => seen.push('b'));
  d.schedule(() => seen.push('c')); // 防抖：末次生效
  assert.deepEqual(seen, [], '未到时延不执行');
  d.flush();
  assert.deepEqual(seen, ['c'], 'flush 立即执行末次');
  d.schedule(() => seen.push('d'));
  d.cancel();
  d.flush();
  assert.deepEqual(seen, ['c'], 'cancel 后不执行');
});

test('⑤⑤ sanitizeFilename：非法字符剔除/中文保留/首尾空白/80 截断/空回落', () => {
  assert.equal(sanitizeFilename('张三-脓毒症-MIMIC方案'), '张三-脓毒症-MIMIC方案', '中文保留');
  assert.equal(sanitizeFilename('  客户-方案  '), '客户-方案', '首尾空白');
  assert.equal(sanitizeFilename('a/b\c:d*e?f"g<h>i|j'), 'abcdefghij', '九类非法字符剔除');
  assert.equal(sanitizeFilename('名字\x01\x1b清洗'), '名字清洗', '控制符剔除');
  assert.equal(sanitizeFilename('长'.repeat(100)), '长'.repeat(80), '80 字符截断');
  assert.equal(sanitizeFilename(''), '');
  assert.equal(sanitizeFilename('///'), '', '全非法字符 → 空回落');
  assert.equal(sanitizeFilename(null), '');
});

test('⑤⑥ 去/绿两态导出一致性：去绿跨度导出无高亮、绿跨度导出带高亮（保存=所见）', () => {
  const filledXml = editorHtmlToDocxXml('<p>脓毒症</p>');
  assert.ok(!filledXml.includes('<w:highlight'), '已填（去绿）→ 导出无高亮');
  const greenXml = editorHtmlToDocxXml('<p><span class="hl">{{疾病}}</span></p>');
  assert.match(greenXml, /<w:highlight w:val="green"\/>/, '未填（绿）→ 导出带绿高亮');
});

/* ---------- 六、联动三根因修复（修复工单 2026-11-23） ---------- */

test('⑥① 同名标记多跨度：两处 {{疾病}} 各自独立填值去绿（修复①）', () => {
  const values = { 疾病: '脓毒症' };
  // 真实形态：亮点句 + 研究人群两处 {{疾病}}，登记簿各一条
  const items = [
    { param: '疾病', text: '{{疾病}}' },
    { param: '疾病', text: '{{疾病}}' },
  ];
  const decisions = planMarkerSyncDecisions(items, values);
  assert.equal(decisions.length, 2, '决策与输入一一对应');
  // 逐条应用（DOM 层同款）：两处都填值去绿
  const states = decisions.map((d) => applySpanDecision({ text: '{{疾病}}', hl: true }, d));
  assert.deepEqual(states, [
    { text: '脓毒症', hl: false },
    { text: '脓毒症', hl: false },
  ], '两处都填值且都去绿');
  // 清空 → 两处都恢复绿标记（登记簿口径：跨度当前为已填文本）
  const filledItems = [
    { param: '疾病', text: '脓毒症' },
    { param: '疾病', text: '脓毒症' },
  ];
  const restored = planMarkerSyncDecisions(filledItems, { 疾病: '' }).map((d) =>
    applySpanDecision({ text: '脓毒症', hl: false }, d)
  );
  assert.deepEqual(restored, [
    { text: '{{疾病}}', hl: true },
    { text: '{{疾病}}', hl: true },
  ], '两处都恢复绿色标记原文');
  // 过滤口径（planMarkerSync）对同名两处出两条 fill
  assert.equal(planMarkerSync(items, values).length, 2);
});

test('⑥② 槽登记钥匙统一且容忍空格变体（修复②）：slot1/slot2 与 exposureSlotOf 同源', () => {
  assert.equal(slotRegistryKeyOfMarker('⟦槽:暴露因素1⟧'), 'slot1');
  assert.equal(slotRegistryKeyOfMarker('⟦槽:暴露因素 1⟧'), 'slot1', '空格变体容忍');
  assert.equal(slotRegistryKeyOfMarker(' ⟦槽:暴露因素2⟧ '), 'slot2', '首尾空白容忍');
  assert.equal(slotRegistryKeyOfMarker('{{疾病}}'), null);
  assert.equal(slotRegistryKeyOfMarker('⟦槽:暴露因素3⟧'), null, '仅 1/2 两槽');
});

test('⑥③ 转换器零变形：跨运行块拼接不插空格，槽标记逐字保留（修复②配套）', () => {
  // 槽标记被拆成两个运行块（历史模板/编辑器保存后的常见形态）
  const xml =
    '<w:body><w:p><w:r><w:t>⟦槽:暴</w:t></w:r><w:r><w:t>露因素1⟧</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>⟦槽:暴露因素 2⟧</w:t></w:r></w:p></w:body>';
  const html = docxXmlToEditorHtml(xml);
  assert.ok(html.includes('⟦槽:暴露因素1⟧'), '跨运行块拼接逐字还原（不插空格）');
  assert.ok(html.includes('⟦槽:暴露因素 2⟧'), '源文本自带的空格如实保留（不删不改）');
  // 两种形态都能进槽登记钥匙
  assert.equal(slotRegistryKeyOfMarker('⟦槽:暴露因素1⟧'), 'slot1');
  assert.equal(slotRegistryKeyOfMarker('⟦槽:暴露因素 2⟧'), 'slot2');
});

test('⑥④ 决策语义与跳过原因：fill/restore/skip 三态+原因可溯', () => {
  const values = { 疾病: '脓毒症' };
  const decisions = planMarkerSyncDecisions(
    [
      { param: '疾病', text: '{{疾病}}' }, // fill
      { param: '疾病', text: '脓毒症' }, // unchanged
      { param: '疾病', text: '别的字' }, // 用户改过 → fill 覆盖（联动口径：标记跨度以表单为准）
      { param: '疾病', text: '{{疾病}}' }, // 空值场景对照（下方单独调用）
    ],
    values
  );
  assert.deepEqual(
    decisions.map((d) => d.action),
    ['fill', 'skip', 'fill', 'fill']
  );
  assert.deepEqual(decisions[1], { param: '疾病', action: 'skip', reason: 'unchanged' });
  // 空值：绿标记 → already-marker skip；非标记文本 → restore
  const cleared = planMarkerSyncDecisions(
    [
      { param: '疾病', text: '{{疾病}}' },
      { param: '疾病', text: '脓毒症' },
    ],
    { 疾病: '' }
  );
  assert.deepEqual(
    cleared.map((d) => ({ action: d.action, reason: d.reason || null })),
    [
      { action: 'skip', reason: 'already-marker' },
      { action: 'restore', reason: null },
    ]
  );
  // 无联动参数 → no-link
  assert.deepEqual(planMarkerSyncDecisions([{ param: '暴露因素1', text: 'x' }], { 疾病: '脓毒症' }), [
    { param: '暴露因素1', action: 'skip', reason: 'no-link' },
  ]);
  // applySpanDecision：skip 原样返回
  assert.deepEqual(applySpanDecision({ text: '原样', hl: true }, { action: 'skip', reason: 'unchanged' }), {
    text: '原样',
    hl: true,
  });
});

/* ---------- 七、STEP3 文件名默认值预填（并入指令 2026-11-23） ---------- */
import { dateStampOf, buildFilenameDefault, prefillDecision } from '../editor.js';

test('⑦① dateStampOf：YYYYMMDD 本地日期戳（可注入固定日期）', () => {
  assert.equal(dateStampOf(new Date(2026, 10, 23)), '20261123', '11 月=10（补零）');
  assert.equal(dateStampOf(new Date(2026, 0, 5)), '20260105', '1 月/5 日补零');
  assert.match(dateStampOf(), /^\d{8}$/, '缺省取当天');
});

test('⑦② buildFilenameDefault：日期-客户-工作量-产品名，空段跳过', () => {
  assert.equal(
    buildFilenameDefault({ date: '20261123', customer: '张三', workload: '4', productName: 'MIMIC回顾性研究' }),
    '20261123-张三-4-MIMIC回顾性研究'
  );
  assert.equal(
    buildFilenameDefault({ date: '20261123', customer: '', workload: '4', productName: 'MIMIC回顾性研究' }),
    '20261123-4-MIMIC回顾性研究',
    '客户段为空跳过（MIMIC 标准行实况）'
  );
  assert.equal(
    buildFilenameDefault({ date: '20261123', customer: 'Shine', workload: null, productName: '骨关节炎方案' }),
    '20261123-Shine-骨关节炎方案',
    '工作量段为空跳过'
  );
  assert.equal(
    buildFilenameDefault({ date: '20261123', customer: '  ', workload: '', productName: null }),
    '20261123',
    '全空段只余日期'
  );
  assert.equal(
    buildFilenameDefault({ date: '20261123', customer: 'Shine', workload: '4', productName: 'X' }).includes('//'),
    false
  );
});

test('⑦③ prefillDecision：首次/模板切换预填，手改不覆盖，dirty 随模板切换复位', () => {
  assert.equal(prefillDecision(null, 'tplA', false), true, '首次进入 → 预填');
  assert.equal(prefillDecision('tplA', 'tplA', false), false, '同模板已预填 → 不重复');
  assert.equal(prefillDecision('tplA', 'tplB', false), true, '模板切换 → 重预填');
  assert.equal(prefillDecision('tplA', 'tplA', true), false, '手改后同模板不覆盖');
  assert.equal(prefillDecision('tplA', 'tplB', true), false, '手改后未复位 dirty → 不覆盖（调用方在模板切换时复位）');
});

test('⑦④ 预填值沿用 sanitizeFilename 清洗：台账字段带非法字符 → 组装后合法', async () => {
  const { sanitizeFilename } = await import('../app.js');
  const raw = buildFilenameDefault({
    date: '20261123',
    customer: '张三',
    workload: '4',
    productName: 'MIMIC/回顾性研究:方案',
  });
  assert.ok(raw.includes('/'), '组装本身不清洗（体现台账原值）');
  const clean = sanitizeFilename(raw);
  assert.equal(clean, '20261123-张三-4-MIMIC回顾性研究方案', '清洗后合法（下载/保存沿用同规则）');
});

test('⑦⑤ P0 防回归：app.js 全部静态 $() 引用 id 必须存在于 index.html（2026-11-23 线上事故钉死）', () => {
  // 事故背景：线上部署对的 app.js/index.html 元素 id 错位 → wire() 内 addEventListener 抛
  // TypeError → init 后续全跳过 → 页面全空。本断言钉死「源内引用一致性」：任何迁移重命名
  // 输入框而 wire() 未同步时当场红。
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...new Set([...app.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]))];
  assert.ok(ids.length >= 50, `应覆盖全部静态引用（实测 ${ids.length} 个去重 id）`);
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, [], `app.js 引用但 index.html 缺失的 id：${missing.join(', ')}`);
  // wire() 焦点核对：STEP1 筛选 fName 与 STEP3 文件名 docFilename 是两个并存的不同元素
  // （前者 STEP1 套路名筛选、后者生成文件名——DS-EDITOR-001 STEP3 迁移从未退役 fName）。
  const fNamePos = html.indexOf('id="fName"');
  const docPos = html.indexOf('id="docFilename"');
  assert.ok(fNamePos >= 0, 'STEP1 筛选 fName 存在');
  assert.ok(docPos >= 0, 'STEP3 文件名 docFilename 存在');
  assert.notEqual(fNamePos, docPos, '两元素互不相同');
});

/* ---------- 八、P0 二次热修：fSourceLabel 改名不得抹掉 fSource 下拉（2026-11-23） ---------- */

/* textContent 赋值语义模拟：label 元素整体替换为「开标签+新文案+闭标签」（清空全部子节点）。 */
function simulateTextContentAssign(html, labelId, newText) {
  const open = html.match(new RegExp(`<label id="${labelId}"[^>]*>`));
  if (!open) return html;
  const start = open.index + open[0].length;
  const close = html.indexOf('</label>', start);
  if (close < 0) return html;
  return html.slice(0, start) + newText + html.slice(close);
}

test('⑧① P0 二次热修：台账模式改名后 getElementById(fSource) 必须非 null（先复现再修）', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  // 复现（修复前形态）：label 包裹 select + textContent 赋值 → 子节点全清 → 下拉被抹 → null 崩溃
  const preFix = '<label id="fSourceLabel">数据方向<select id="fSource"></select></label>';
  const mutatedPre = simulateTextContentAssign(preFix, 'fSourceLabel', '活动标签');
  assert.ok(!mutatedPre.includes('id="fSource"'), '复现：修复前 textContent 赋值抹掉下拉（getElementById=null）');
  // 修复后：真 index.html 同一操作 → 下拉仍在位且仍是 select
  const mutatedNow = simulateTextContentAssign(html, 'fSourceLabel', '活动标签');
  assert.ok(mutatedNow.includes('<select id="fSource">'), '改名后 fSource 下拉不被抹（仍为 select 元素）');
  // 结构不变量：fSourceLabel 标签体只许文本（无任何子元素）+ for 指向 fSource（无障碍与语义绑定）
  const labelOpen = html.match(/<label id="fSourceLabel"[^>]*>/);
  assert.ok(labelOpen, 'fSourceLabel 在');
  assert.ok(labelOpen[0].includes('for="fSource"'), 'label for 指向 fSource（工单热修规格）');
  assert.ok(html.includes('<select id="fSource">'), 'select#fSource 在位（label 兄弟节点）');
  // 功能保留：台账模式改名动作仍在（app.js 源内），且为节点级安全写法（不再 textContent 整体赋值）
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /fSourceLabel\.childNodes\[0\]/, 'app.js 用节点级写法改名（P0 二次热修）');
  assert.ok(!app.includes("fSourceLabel.textContent"), '不得再对 fSourceLabel 整体 textContent 赋值');
});

test('⑧② fType 同构核查：label 无 id、无改名动作 → 无雷（工单核对项）', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(html.includes('<label>研究类型'), 'fType label 为裸 label（无 id）');
  assert.ok(!html.includes('id="fTypeLabel"'), 'fType label 无 id → 无 textContent 改名目标');
  assert.ok(!app.includes("fTypeLabel"), 'app.js 无 fTypeLabel 改名动作 → 无雷');
  // fSource 的 label 有 id 有改名，但 select 已移出标签体 → 结构安全（限定标签体范围断言）
  const labelBody = html.match(/<label id="fSourceLabel"[^>]*>([\s\S]*?)<\/label>/);
  assert.ok(labelBody, 'fSourceLabel 在');
  assert.ok(!/<select/.test(labelBody[1]), 'fSource select 不在 fSourceLabel 标签体内');
  assert.ok(html.includes('<select id="fSource">'), 'select#fSource 在位（label 兄弟节点）');
});

/* ---------- 九、视图切换模式类管理（TDD 修复工单 2026-11-24） ---------- */
import {
  VIEW_MODE_CLASSES,
  modeClassesAfterSwitch,
} from '../editor.js';

test('⑨① 模式类矩阵：任意当前类 × 目标视图 → 恰好一个目标模式类（多并存=红）', () => {
  const currents = [
    [],
    ['lit-mode'],
    ['qa-mode'],
    ['mimic-mode'],
    ['faers-mode'],
    ['mimic-mode', 'lit-mode'],
    ['faers-mode', 'qa-mode'],
    ['mimic-mode', 'lit-mode', 'faers-mode', 'qa-mode'],
  ];
  const targets = ['design', 'qa', 'lit', 'mimic', 'faers'];
  for (const cur of currents) {
    for (const tgt of targets) {
      const after = modeClassesAfterSwitch(cur, tgt);
      const modes = after.filter((c) => VIEW_MODE_CLASSES.includes(c));
      const expected = tgt === 'design' ? [] : [`${tgt}-mode`];
      assert.deepEqual(
        modes,
        expected,
        `当前[${cur.join(',')}] → 切${tgt}：模式类应恰为[${expected.join(',')}]，实测[${modes.join(',')}]`
      );
      // 非模式类必须保留（联动开关等其他类不丢）
      for (const keep of cur.filter((c) => !VIEW_MODE_CLASSES.includes(c))) {
        assert.ok(after.includes(keep), `非模式类应保留：${keep}`);
      }
    }
  }
});

test('⑨② 三个切换函数统一经 applyViewMode 摘全四模式类（静态结构断言——修复前此断言红）', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  // 修复口径：统一助手 applyViewMode 一次摘除全部四模式类再挂目标类；
  // 三个切换函数体内必须各有一处 applyViewMode 调用（目标视图字面量）。
  const expectations = [
    ['switchLitView', "applyViewMode(on ? 'lit' : 'design')"],
    ['switchMimicView', "applyViewMode(on ? 'mimic' : 'design')"],
    ['switchFaersView', "applyViewMode(on ? 'faers' : 'design')"],
  ];
  for (const [fn, call] of expectations) {
    const start = app.indexOf(`function ${fn}`);
    assert.ok(start >= 0, `函数存在：${fn}`);
    const body = app.slice(start, app.indexOf('\nfunction ', start) > 0 ? app.indexOf('\nfunction ', start) : app.length);
    assert.ok(body.includes('applyViewMode('), `${fn} 应经 applyViewMode 统一管理模式类`);
    assert.ok(body.includes(call), `${fn} 的目标视图参数应为：${call}`);
  }
  // 助手本体：VIEW_MODE_CLASSES 全摘 + 目标类回挂（app.js 定义）
  const helper = app.slice(app.indexOf('function applyViewMode'), app.indexOf('\n}', app.indexOf('function applyViewMode')) + 2);
  assert.match(helper, /for \(const cls of VIEW_MODE_CLASSES\)/, '逐类摘除（四类全清）');
  assert.match(helper, /classList\.add\(`\$\{view\}-mode`\)/, '目标模式类回挂');
});

/* ---------- 十、P0 三次热修防回归：app.js 引用的 editor 标识符必须已导入（2026-11-24） ---------- */

test('⑩① 静态双向比对：app.js 引用 editor.js 导出的标识符必须全部在 import 清单（浏览器 ReferenceError 盲区钉死）', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../editor.js', import.meta.url), 'utf8');
  const editorExports = new Set(
    [...editorSrc.matchAll(/export\s+(?:async\s+)?(?:function|const|class|let)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1])
  );
  // 从 editor.js 的 import 块抽取已导入标识符
  const impBlock = app.slice(app.indexOf("} from './editor.js'")).lastIndexOf('} from');
  const start = app.lastIndexOf('import {', app.indexOf("} from './editor.js'"));
  const imported = [...app.slice(start, app.indexOf("} from './editor.js'")).matchAll(/^\s*([A-Za-z_$][\w$]*),?$/gm)].map((m) => m[1]);
  assert.ok(imported.length >= 10, `editor.js 导入清单应 ≥10 项（实测 ${imported.length}）`);
  // 全部已导入标识符必须真实存在于 editor.js 导出（防手滑写错名）
  for (const name of imported) {
    assert.ok(editorExports.has(name), `导入的标识符在 editor.js 不存在：${name}`);
  }
  // 反向：app.js 体内裸引用 editor.js 导出的标识符（如 VIEW_MODE_CLASSES/modeClassesAfterSwitch）
  // 若未在 import 清单 → 浏览器 ReferenceError（本 P0 根因）。核心两个钉死。
  for (const name of ['VIEW_MODE_CLASSES', 'modeClassesAfterSwitch']) {
    if (editorExports.has(name)) {
      assert.ok(
        imported.includes(name) || !new RegExp(`(?<![\w.$.'"])${name}(?![\w'])`).test(app.replace(/import\s*{[^}]*} from '\.\/editor\.js'/, '')),
        `app.js 引用 ${name} 但未导入（浏览器 ReferenceError）`
      );
    }
  }
  assert.ok(imported.includes('VIEW_MODE_CLASSES'), 'P0 修复：VIEW_MODE_CLASSES 必须在导入清单');
  assert.ok(imported.includes('modeClassesAfterSwitch'), 'modeClassesAfterSwitch 必须在导入清单');
});
