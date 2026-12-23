/* DS-MIMIC-UI-001 · MIMIC 模块测试（2026-11-25 工单精简版）
   原版复制层上线后，本文件只保留与 mock 无关的宿主契约：
   ③① 导航入口归位（用户打回同类防回归）；⑤① 视图切换 CSS/挂载接线；⑤② 清单渲染不卡加载。
   已删除（mock 专属，理由见任务报告 report.md「旧测试处置」节）：
   ①① 旧五步框架标题（原版步进器文案不同，契约已迁移至 mimic-original.spec.mjs）；
   ①②①③ 守卫矩阵（迁移至 mimic-original.spec.mjs，对齐原版守卫）；
   ①④①⑤①⑥ 默认过滤器/协变量清单（迁移至 mimic-original.spec.mjs，按原版 px 63 项口径）；
   ②①②③ 示例数据/SVG 图表（mock 专属，随 mock 退出视图一并删除）。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../serve.mjs';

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
    assert.ok(html.includes('id="mimicOriginal"'), '原版复制层挂载点在');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

/* ---------- 中检修复（视图切换 + 清单渲染不卡加载） ---------- */

test('⑤① 视图切换 CSS 权威性：mimic-mode 隐藏其余列 + 复制层挂载接线（中检修复①）', async () => {
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const css = await (await fetch(`http://127.0.0.1:${app.address().port}/styles.css`)).text();
    assert.match(
      css,
      /\.app\.mimic-mode>\.col:not\(#mimicMain\),\.app\.mimic-mode>\.splitter,\.app\.mimic-mode>\.side\{display:none\}/,
      'mimic-mode 列隐藏规则在（打回工单：全视口层一并隐藏侧栏）'
    );
    assert.match(css, /\.col\[hidden\]\{display:none!important\}/, '列容器 hidden 属性升级为强制隐藏（作者 display:flex 不再覆盖）');
    const appJs = await (await fetch(`http://127.0.0.1:${app.address().port}/app.js`)).text();
    assert.match(appJs, /dm\.hidden = on/, '切换时显式置 designMain.hidden');
    assert.match(appJs, /mountMimicOriginal\(/, '复制层挂载调用在');
    assert.match(appJs, /mimic-original\/main\.js/, '复制层入口模块引用在');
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
