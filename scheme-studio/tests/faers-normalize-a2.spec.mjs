/* DS-FAERS-UI · A2 最小真库归一测试（工单 2026-11-25 sqtl-faers-original-ui）
   前提：faers-ui.js/faers.js/index.html/styles.css 已按业主裁定 A2 逐字节还原原版
   （master blob cd6c46ec / 8ef37499），faers.js 末尾只追加 normalizeFaersRows。
   本文件只测这一个追加函数 + UI 侧一行导入接线，不涉及任何重做版结构。
   口径：输出键名 = 原版结果表中文列；bigint 计数字符串转数字；行形未确认抛错（原版
   catch 落示例并在来源行写原因），绝不伪造。全部离线。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeFaersRows } from '../faers.js';

test('A2① indications：行形 {indication, patient_count} → 中文列〔适应症/报告数/占比〕；bigint 字符串转数字', () => {
  const rows = normalizeFaersRows('indications', {
    rows: [
      { indication: 'PAIN', patient_count: '300' },
      { indication: 'FEVER', patient_count: '100' },
    ],
  });
  assert.deepEqual(Object.keys(rows[0]), ['适应症', '报告数', '占比'], '列头必须是原版结果表中文列');
  assert.equal(rows[0]['报告数'], 300, 'bigint 计数字符串必须转数字');
  assert.equal(rows[0]['占比'], '75.0%', '占比分母=本表合计');
  assert.equal(rows[1]['占比'], '25.0%');
});

test('A2② soc：行形 {soc_name, patient_count} → 中文列〔SOC/报告数/占比〕', () => {
  const rows = normalizeFaersRows('soc', {
    rows: [
      { soc_name: '胃肠系统', patient_count: '91125' },
      { soc_name: '心脏', patient_count: '8875' },
    ],
  });
  assert.deepEqual(Object.keys(rows[0]), ['SOC', '报告数', '占比']);
  assert.equal(rows[0]['报告数'], 91125);
  assert.equal(rows[0]['占比'], '91.1%');
  assert.equal(rows[1]['占比'], '8.9%');
});

test('A2③ meddra-pt：占比分母固定 total_patients（行合计可超分母，如实展示）', () => {
  const rows = normalizeFaersRows('meddra-pt', {
    pt_names: ['NAUSEA', 'HEADACHE'],
    soc_distribution: [
      { soc_name: '胃肠系统', soc_count: '60' },
      { soc_name: '神经系统', soc_count: '60' },
    ],
    total_patients: '100',
  });
  assert.deepEqual(Object.keys(rows[0]), ['SOC', '报告数', '占比']);
  assert.equal(rows[0]['报告数'], 60);
  assert.equal(rows[0]['占比'], '60.0%', '分母是 total_patients=100，不是行合计 120');
  assert.equal(rows[1]['占比'], '60.0%');
});

test('A2④ disease-indication / disease-reaction：单行〔病例数〕；disease-drug 两类打标〔类别/药物名/病例数〕', () => {
  const r1 = normalizeFaersRows('disease-indication', { patient_count: '42' });
  assert.deepEqual(Object.keys(r1[0]), ['病例数']);
  assert.equal(r1[0]['病例数'], 42);
  const r2 = normalizeFaersRows('disease-drug', {
    indication_drugs: { count: 2, drugs: [{ drugname: 'ASPIRIN', case_count: '10' }] },
    reaction_drugs: { count: 1, drugs: [{ drugname: 'IBUPROFEN', case_count: '5' }] },
  });
  assert.deepEqual(Object.keys(r2[0]), ['类别', '药物名', '病例数']);
  assert.equal(r2[0]['类别'], '治疗药物');
  assert.equal(r2[1]['类别'], '致不良反应药物');
  assert.equal(r2[1]['病例数'], 5);
});

test('A2⑤ 空行集=真实零结果（原版口径：查询完成无匹配行）；不编造行', () => {
  assert.deepEqual(normalizeFaersRows('soc', { rows: [] }), []);
  assert.deepEqual(normalizeFaersRows('indications', { rows: [] }), []);
});

test('A2⑥ 行形未确认/计数不可解析 → 抛错（原版 catch 落示例并在来源行写原因），绝不伪造', () => {
  assert.throws(() => normalizeFaersRows('soc', null), /rows 数组（行形未确认）/);
  assert.throws(() => normalizeFaersRows('soc', {}), /rows 数组（行形未确认）/);
  assert.throws(() => normalizeFaersRows('soc', { rows: [{ soc_name: 'x', patient_count: 'oops' }] }), /不可解析/);
  assert.throws(() => normalizeFaersRows('disease-drug', { indication_drugs: { drugs: 'x' } }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('meddra-pt', { soc_distribution: [{ soc_name: 'x', soc_count: '1' }] }), /total_patients/);
  assert.throws(() => normalizeFaersRows('unknown-type', { rows: [{ a: 1 }] }), /未知查询类型/);
});

test('A2⑦ pt：真模式到不了归一（转发白名单拒绝）；防御性兜底抛缺陷说明，不编造 PT 行', () => {
  assert.throws(() => normalizeFaersRows('pt', { rows: [{ pt: 'x' }] }), /reactions-pt 端点缺陷/);
});

test('A2⑧ 既有原版导出零改动：faers.js 原版 9 个导出全部健在（防追加段破坏原版契约）', async () => {
  const mod = await import('../faers.js');
  for (const name of [
    'QUERY_TYPES',
    'mockResolveDrug',
    'signalMetrics',
    'isSignal',
    'mockSignalTable',
    'rowsToCsv',
    'FAERS_FORWARD_PATHS',
    'faersRealSupported',
    'faersGatewayPath',
    'normalizeFaersRows', // A2 追加
  ]) {
    assert.notEqual(mod[name], undefined, `导出缺失：${name}`);
  }
  assert.equal(mod.QUERY_TYPES.length, 7);
  assert.equal(mod.mockResolveDrug('x').groups.length, 2, '原版 mockResolveDrug 行为不变');
});

test('A2⑨ UI 侧接线锚点：faers-ui.js = 原版结构 + 仅一行导入（归一函数经 import 可用，ReferenceError 根除）', () => {
  const uiSrc = readFileSync(fileURLToPath(new URL('../faers-ui.js', import.meta.url)), 'utf8');
  assert.match(uiSrc, /import \{[\s\S]*normalizeFaersRows[\s\S]*\} from '\.\/faers\.js';/, '导入缺失');
  assert.match(uiSrc, /normalizeFaersRows\(state\.activeQuery/, '原版 run() 调用点在');
  // 原版结构锚点（重做版结构必须不存在）
  assert.ok(uiSrc.includes("'匹配药物'"), '原版「匹配药物」按钮在');
  assert.ok(uiSrc.includes("'执行查询（FAERS 库）'"), '原版「执行查询（FAERS 库）」按钮在');
  assert.ok(!uiSrc.includes('faers-step'), '重做三步卡结构不在');
  assert.ok(!uiSrc.includes('示例演示'), '重做「示例演示」按钮不在');
  assert.ok(!uiSrc.includes('skeletonTable'), '重做骨架表不在');
  const size = Buffer.byteLength(uiSrc, 'utf8');
  assert.ok(size > 9905 && size < 10200, `faers-ui.js 应=原版 9905B+一行导入（实测 ${size}B）`);
});

/* ---------- A2 负向守卫收紧（打回工单 task_e7c38d1834b4：五类畸形禁止静默转换） ---------- */

test('A2⑩ 文本标识守卫：soc_name/indication/drugname 缺失、空串、纯空白一律抛「行形未确认」', () => {
  // 探针用例：缺文本标识（{rows:[{patient_count:'1'}]}）
  assert.throws(() => normalizeFaersRows('soc', { rows: [{ patient_count: '1' }] }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('soc', { rows: [{ soc_name: '', patient_count: '1' }] }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('soc', { rows: [{ soc_name: '   ', patient_count: '1' }] }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('soc', { rows: [{ soc_name: null, patient_count: '1' }] }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('indications', { rows: [{ patient_count: '1' }] }), /行形未确认/);
  assert.throws(() => normalizeFaersRows('meddra-pt', { soc_distribution: [{ soc_count: '1' }], total_patients: '5' }), /行形未确认/);
  assert.throws(
    () => normalizeFaersRows('disease-drug', {
      indication_drugs: { drugs: [{ case_count: '1' }] },
      reaction_drugs: { drugs: [{ drugname: 'B', case_count: '1' }] },
    }),
    /行形未确认/
  );
});

test('A2⑪ 计数守卫：null/undefined/空串/空白串/布尔/小数/科学计数法/非数字一律抛「不可解析」；超安全整数抛「超出安全整数」不丢精度', () => {
  const socRow = (patient_count) => normalizeFaersRows('soc', { rows: [{ soc_name: 'X', patient_count }] });
  // 探针四例：null / '' / true / 大数（null/''/布尔曾分别被 Number() 静默转 0/0/1）
  assert.throws(() => socRow(null), /计数字段 patient_count 不可解析/);
  assert.throws(() => socRow(''), /计数字段 patient_count 不可解析/);
  assert.throws(() => socRow(true), /计数字段 patient_count 不可解析/);
  assert.throws(() => socRow(false), /计数字段 patient_count 不可解析/);
  assert.throws(() => socRow(undefined), /计数字段 patient_count 不可解析/);
  assert.throws(() => socRow('   '), /计数字段 patient_count 不可解析/, '纯空白串拒绝');
  assert.throws(() => socRow(1.5), /不可解析/, '小数拒绝');
  assert.throws(() => socRow('1e3'), /不可解析/, '科学计数法字符串拒绝');
  assert.throws(() => socRow('0x10'), /不可解析/, '非纯数字字符串拒绝');
  assert.throws(() => socRow('1,000'), /不可解析/, '带分隔符字符串拒绝');
  // 探针第五例：9007199254740993（> Number.MAX_SAFE_INTEGER，旧实现 Number() 丢精度成 …992）
  assert.throws(() => socRow('9007199254740993'), /超出安全整数/, '超安全整数字符串必须拒绝，不得精度失真');
  assert.throws(() => socRow(9007199254740993), /超出安全整数/, '超安全整数 number 必须拒绝');
  assert.throws(() => socRow(1e21), /超出安全整数/, '超大 number 必须拒绝');
  // 边界：安全整数上下界必须放行
  assert.equal(socRow('9007199254740991')[0]['报告数'], 9007199254740991, 'MAX_SAFE_INTEGER 放行');
  assert.equal(socRow(0)[0]['报告数'], 0, '0 放行');
});

test('A2⑫ 成功形态锁定（守卫收紧不得改动成功形态）：真实行形全键深比对', () => {
  const soc = normalizeFaersRows('soc', {
    rows: [
      { soc_name: '胃肠系统', patient_count: '91125' },
      { soc_name: '心脏', patient_count: '8875' },
    ],
  });
  assert.deepEqual(soc, [
    { SOC: '胃肠系统', 报告数: 91125, 占比: '91.1%' },
    { SOC: '心脏', 报告数: 8875, 占比: '8.9%' },
  ]);
  const ind = normalizeFaersRows('indications', { rows: [{ indication: 'PAIN', patient_count: '300' }] });
  assert.deepEqual(ind, [{ 适应症: 'PAIN', 报告数: 300, 占比: '100.0%' }]);
  const meddra = normalizeFaersRows('meddra-pt', {
    pt_names: ['NAUSEA'],
    soc_distribution: [{ soc_name: 'GENERAL', soc_count: '6' }],
    total_patients: '10',
  });
  assert.deepEqual(meddra, [{ SOC: 'GENERAL', 报告数: 6, 占比: '60.0%' }], 'meddra-pt 占比分母=total_patients');
  const dd = normalizeFaersRows('disease-drug', {
    indication_drugs: { drugs: [{ drugname: 'ASPIRIN', case_count: '10' }] },
    reaction_drugs: { drugs: [{ drugname: 'IBUPROFEN', case_count: '5' }] },
  });
  assert.deepEqual(dd, [
    { 类别: '治疗药物', 药物名: 'ASPIRIN', 病例数: 10 },
    { 类别: '致不良反应药物', 药物名: 'IBUPROFEN', 病例数: 5 },
  ]);
  assert.deepEqual(normalizeFaersRows('disease-indication', { patient_count: '42' }), [{ 病例数: 42 }]);
  assert.deepEqual(normalizeFaersRows('soc', { rows: [] }), [], '空行数组仍返回空结果（真实零结果，口径不变）');
});
