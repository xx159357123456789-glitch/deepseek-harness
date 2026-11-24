/* DS-MIMIC-UI-001 · MIMIC 模块测试（第一批：框架/守卫/Step1/Step2/入口归位）
   覆盖：五步框架与守卫矩阵、协变量默认集、示例数据形态、SVG 图表构建、导航入口归位。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STEPS,
  NEXT_LABELS,
  POPULATION_TYPES,
  OUTCOME_OPTIONS,
  COVARIATE_CATEGORIES,
  COVARIATE_OPTIONS,
  defaultFilters,
  makeCovSubOptions,
  canProceedStep1,
  canProceedStep2,
  canProceed,
  mockBaselineRows,
  mockKmCurves,
  mockForestRows,
  kmSvg,
  forestSvg,
  baselineTableHtml,
} from '../mimic.js';
import { createApp } from '../serve.mjs';

test('①① 五步框架与下一步标签（旧版 lib/steps.ts 移植）', () => {
  assert.deepEqual(
    STEPS.map((s) => s.title),
    ['研究人群配置', '生成基线表', '生存与关联分析', '亚组分析', '敏感性分析']
  );
  assert.deepEqual(
    STEPS.map((s) => s.id),
    [1, 2, 3, 4, 5]
  );
  assert.equal(NEXT_LABELS[1], '下一步：生成基线表');
  assert.equal(NEXT_LABELS[4], '下一步：敏感性分析');
  assert.equal(NEXT_LABELS[5], undefined);
});

test('①② Step1 守卫矩阵：人群类型 + populationCountValidated（旧版 canProceedStep1）', () => {
  assert.equal(canProceedStep1({ populationType: 'sepsis', populationCountValidated: true }), true);
  assert.equal(canProceedStep1({ populationType: 'sepsis', populationCountValidated: false }), false, '未验证人群数量不能进 Step2');
  assert.equal(canProceedStep1({ populationType: '', populationCountValidated: true }), false, '未选人群类型不能进 Step2');
  assert.equal(canProceedStep1(null), false);
});

test('①③ Step2 守卫与通用守卫：患者数>0 且数据就绪；3-5 步无额外守卫', () => {
  assert.equal(canProceedStep2(412, true), true);
  assert.equal(canProceedStep2(0, true), false, '无患者不能进 Step3');
  assert.equal(canProceedStep2(412, false), false, '基线数据未就绪不能进 Step3');
  const base = { filters: { populationType: 'icu', populationCountValidated: true }, patientIdCount: 10, step2DataReady: true };
  for (let step = 1; step <= 5; step++) {
    assert.equal(canProceed(step, base), true, `step${step} 应可通过`);
  }
  assert.equal(canProceed(1, { filters: { populationType: '', populationCountValidated: false }, patientIdCount: 0, step2DataReady: false }), false);
  assert.equal(canProceed(2, { filters: {}, patientIdCount: 0, step2DataReady: true }), false);
});

test('①④ 默认过滤器：协变量默认集展开（窗口×统计 whole_stay_max 形态）', () => {
  const df = defaultFilters();
  assert.equal(df.populationType, 'sepsis');
  assert.equal(df.ageMin, 18);
  assert.equal(df.ageMax, 120);
  assert.deepEqual(df.outcomes, ['hospital_mortality']);
  assert.ok(df.covariates.includes('age') && df.covariates.includes('gender'), '无窗口协变量按 id 登记');
  assert.ok(df.covariates.includes('wbc_whole_stay_max'), '有窗口协变量按 whole_stay_max 子选项登记');
  assert.ok(df.covariates.includes('myocardial_infarct'), 'Charlson 合并症按 id 登记');
  assert.ok(!df.covariates.includes('sofa'), 'SOFA 默认未选（旧版同口径）');
  // 子选项生成：4 窗口 × 3 统计 = 12
  assert.equal(makeCovSubOptions('wbc', true).length, 12);
  assert.deepEqual(makeCovSubOptions('age', false), [{ id: 'age', timeWindow: '', statistic: '', label: '' }]);
});

test('①⑤ 协变量清单：分类 9 类、选项完整、每条有分类（旧版结构）', () => {
  assert.equal(COVARIATE_CATEGORIES.length, 9);
  assert.deepEqual(COVARIATE_CATEGORIES.map((c) => c.id), [
    'demographics',
    'comorbidities_charlson',
    'vital',
    'blood',
    'biochemistry',
    'electrolyte',
    'blood_gas',
    'infection',
    'coagulation',
  ]);
  for (const o of COVARIATE_OPTIONS) {
    assert.ok(o.id && o.name && o.category, `协变量字段齐全：${o.id}`);
    assert.ok(COVARIATE_CATEGORIES.some((c) => c.id === o.category), `分类存在：${o.id}`);
  }
  const ids = new Set(COVARIATE_OPTIONS.map((o) => o.id));
  assert.equal(ids.size, COVARIATE_OPTIONS.length, '协变量 id 唯一');
});

test('①⑥ 人群与结局选项：四人群/两基础人群/四自定义类型/五结局', () => {
  assert.deepEqual(
    POPULATION_TYPES.map((p) => p.value),
    ['sepsis', 'icu', 'hospital', 'custom']
  );
  assert.equal(OUTCOME_OPTIONS.length, 5);
  assert.ok(OUTCOME_OPTIONS.some((o) => o.key === 'hospital_mortality'));
});

/* ---------- 模拟数据与 SVG ---------- */

test('②① 基线表示例数据：Table 1 列结构与行数', () => {
  const rows = mockBaselineRows();
  assert.ok(rows.length >= 8);
  for (const r of rows) {
    assert.ok(r.variable && r.overall && r.alive != null && r.dead != null && r.p != null);
  }
  const html = baselineTableHtml(rows);
  assert.match(html, /<table class="mimic-table">/);
  assert.match(html, /<th>Variable<\/th>/);
  assert.match(html, /<th>存活组<\/th>/);
  assert.match(html, /<th>p-value<\/th>/);
  assert.match(html, /<td>脓毒症|<td>/);
});

test('②② KM 曲线 SVG：两对比线、轴与图例、示例标注', () => {
  const svg = kmSvg();
  assert.match(svg, /<svg viewBox="0 0 560 280"/);
  assert.match(svg, /示例数据/);
  assert.match(svg, /stroke="#2e6b46"/, '存活组绿线');
  assert.match(svg, /stroke="#a0413d"/, '死亡组红线');
  assert.match(svg, /— 存活组/, '图例');
  const curves = mockKmCurves();
  assert.equal(curves.length, 2);
  assert.equal(curves[0].points[0][1], 1, '起点生存率 1');
});

test('②③ 森林图 SVG：OR 方块、CI 横线、参照虚线、示例标注', () => {
  const svg = forestSvg();
  assert.match(svg, /<rect[^>]*fill="#2e6b46"/);
  assert.match(svg, /stroke-dasharray="4 3"/, 'OR=1 参照虚线');
  assert.match(svg, /示例数据/);
  const rows = mockForestRows();
  assert.ok(rows.length >= 8);
  for (const r of rows) {
    assert.ok(r.lo <= r.or && r.or <= r.hi, `CI 包含 OR：${r.subgroup}`);
  }
});

/* ---------- 导航入口归位（用户打回同类防回归） ---------- */

test('③① 导航入口：「MIMIC 数据分析」位于「调研」组内、文献计量学调研之后（DOM 层级钉死）', async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const html = await (await fetch(`http://127.0.0.1:${app.address().port}/`)).text();
    const surveyGroupPos = html.indexOf('<div class="group">调研</div>');
    const litPos = html.indexOf('data-nav="文献计量学调研"');
    const mimicPos = html.indexOf('data-nav="MIMIC 数据分析"');
    const schemeGroupPos = html.indexOf('<div class="group">方案</div>');
    assert.ok(
      surveyGroupPos < litPos && litPos < mimicPos && mimicPos < schemeGroupPos,
      `顺序应为 调研组头 → 文献计量学调研 → MIMIC 数据分析 → 方案组头（实测 ${surveyGroupPos}/${litPos}/${mimicPos}/${schemeGroupPos}）`
    );
    assert.ok(html.includes('id="mimicMain"'), 'mimicMain 视图容器在');
    assert.ok(html.includes('id="mimicWizard"'), '五步向导挂载点在');
    assert.ok(html.includes('模拟示例数据'), '示例数据声明在页面');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

/* ---------- 中检修复（视图切换 + 清单渲染不卡加载） ---------- */

test('⑤① 视图切换 CSS 权威性：mimic-mode 隐藏其余列 + .col[hidden] 强制隐藏（中检修复①）', async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const css = await (await fetch(`http://127.0.0.1:${app.address().port}/styles.css`)).text();
    assert.match(css, /\.app\.mimic-mode>\.col:not\(#mimicMain\),\.app\.mimic-mode>\.splitter\{display:none\}/, 'mimic-mode 列隐藏规则在');
    assert.match(css, /\.col\[hidden\]\{display:none!important\}/, '列容器 hidden 属性升级为强制隐藏（作者 display:flex 不再覆盖）');
    const appJs = await (await fetch(`http://127.0.0.1:${app.address().port}/app.js`)).text();
    assert.match(appJs, /dm\.hidden = on/, '切换时显式置 designMain.hidden');
    assert.match(appJs, /renderMimicWizard\(/, '向导渲染调用在');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('⑤② 清单渲染不卡加载：init 网格渲染前移 + 异常可视（中检修复②）', async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const appJs = await (await fetch(`http://127.0.0.1:${app.address().port}/app.js`)).text();
    // 网格渲染先于 wire()（wire 异常不再卡网格）
    const gridPos = appJs.indexOf('if (listOk) renderGrid();');
    const wirePos = appJs.indexOf('  wire();');
    assert.ok(gridPos > 0 && wirePos > gridPos, `网格渲染应在 wire 之前（grid@${gridPos} wire@${wirePos}）`);
    // init 异常可视：顶层 catch 上报
    assert.match(appJs, /init\(\)\.catch\(/, 'init().catch 可视化上报在');
    const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(idx, /清单加载中/, '初始占位文案存在（异常时替换为「页面初始化异常」）');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
