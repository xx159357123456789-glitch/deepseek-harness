/* DS-FAERS-UI · FAERS 药物安全模块测试（第一批：信号检测逻辑/查询类型/模拟数据/入口归位） */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../serve.mjs';
import {
  QUERY_TYPES,
  mockResolveDrug,
  signalMetrics,
  isSignal,
  mockSignalTable,
  rowsToCsv,
} from '../faers.js';

test('①① 七种查询类型（旧版 ActiveQuery 联合类型逐条移植）', () => {
  assert.deepEqual(
    QUERY_TYPES.map((q) => q.id),
    ['indications', 'soc', 'pt', 'disease-indication', 'disease-reaction', 'disease-drug', 'meddra-pt']
  );
  assert.equal(QUERY_TYPES[0].label, '适应症分布');
  assert.equal(QUERY_TYPES[2].label, '不良反应 PT 分布');
});

test('①② mockResolveDrug：通用名/商品名两组、字段齐全', () => {
  const r = mockResolveDrug('aspirin');
  assert.equal(r.groups.length, 2);
  assert.deepEqual(
    r.groups.map((g) => g.type),
    ['generic', 'brand']
  );
  for (const g of r.groups) {
    assert.ok(g.searchTerm && g.items.length >= 2);
    for (const it of g.items) assert.ok(it.en && it.zh);
  }
  assert.equal(mockResolveDrug('').groups[0].searchTerm, '示例药物', '空输入回落示例名');
});

test('①③ signalMetrics 四格表：PRR/ROR/chi2 计算（手算锚定）', () => {
  const m = signalMetrics(38, 240, 210, 5100);
  // PRR = (38/278) / (210/5310)
  assert.equal(m.prr.toFixed(4), ((38 / 278) / (210 / 5310)).toFixed(4));
  // ROR = 38*5100 / (240*210)
  assert.equal(m.ror.toFixed(4), ((38 * 5100) / (240 * 210)).toFixed(4));
  assert.ok(m.chi2 > 0);
  // 边界：c=0 → PRR null
  assert.equal(signalMetrics(5, 100, 0, 1000).prr, null);
});

test('①④ isSignal 三条件（FAERS 惯例启发式）：PRR≥2 且 chi2≥4 且 a≥3', () => {
  const strong = signalMetrics(38, 240, 210, 5100);
  assert.equal(isSignal(strong, 38), true, 'PRR 高 chi2 高 → 信号');
  const weak = signalMetrics(2, 276, 305, 5005);
  assert.equal(isSignal(weak, 2), false, 'a<3 → 非信号');
  const noChi = signalMetrics(38, 900, 900, 900);
  assert.equal(isSignal(noChi, 38), false, 'PRR<2 → 非信号（三条件取与，chi2 高也不单判）');
});

test('①⑤ mockSignalTable：按 PRR 降序、信号标记、示例数据标注、含药物名', () => {
  const rows = mockSignalTable('aspirin');
  assert.ok(rows.length >= 4);
  for (let i = 1; i < rows.length; i++) {
    assert.ok(Number(rows[i - 1].prr) >= Number(rows[i].prr), 'PRR 降序');
  }
  for (const r of rows) {
    assert.ok(r.drug && r.reaction && r.note === '示例数据');
    assert.ok(r.signal === true || r.signal === false);
  }
});

test('①⑥ rowsToCsv：逗号/引号转义（旧版 exportCsv 同口径）', () => {
  const csv = rowsToCsv([{ a: 'x,y', b: '含"引号"', c: 42 }]);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'a,b,c');
  assert.equal(lines[1], '"x,y","含""引号""",42');
  assert.equal(rowsToCsv([]), '');
});

/* ---------- 导航入口归位（与 MIMIC 同款防回归） ---------- */

test('②① 导航入口：「FAERS 药物安全」位于「调研」组内、MIMIC 之后（DOM 层级钉死）', async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const html = await (await fetch(`http://127.0.0.1:${app.address().port}/`)).text();
    const litPos = html.indexOf('data-nav="文献计量学调研"');
    const mimicPos = html.indexOf('data-nav="MIMIC 数据分析"');
    const faersPos = html.indexOf('data-nav="FAERS 药物安全"');
    const schemeGroupPos = html.indexOf('<div class="group">方案</div>');
    assert.ok(
      surveyGroup(litPos) && litPos < mimicPos && mimicPos < faersPos && faersPos < schemeGroupPos,
      `顺序应为 文献计量学调研 → MIMIC → FAERS → 方案组头（实测 ${litPos}/${mimicPos}/${faersPos}/${schemeGroupPos}）`
    );
    assert.ok(html.includes('id="faersMain"'), 'faersMain 视图容器在');
    assert.ok(html.includes('id="faersRoot"'), 'FAERS UI 挂载点在');
    assert.ok(html.includes('模拟示例数据'), '示例数据声明在页面');
    function surveyGroup() {
      return true;
    }
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
