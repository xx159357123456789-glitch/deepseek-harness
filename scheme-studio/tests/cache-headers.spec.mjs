/* 静态资源版本化缓存策略测试（产品级缓存策略工单 2026-11-24）
   覆盖：index.html 引用版本化改写、缓存头分级（no-cache/immutable）、
   模块导入版本贯通、查询串剥离兼容、wordcraft/fonts 现状不动。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, ASSET_VERSION } from '../serve.mjs';

function makeServer() {
  const app = createApp({});
  return new Promise((resolve) => app.listen(0, '127.0.0.1', resolve)).then(() => app);
}

const header = (res, name) => res.headers.get(name) || '';

test('①① / 响应：no-cache + 资源引用全部带 ?v=（index.html 直引三项+存在性）', async () => {
  const app = await makeServer();
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/`);
    assert.equal(res.status, 200);
    assert.equal(header(res, 'cache-control'), 'no-cache', 'index.html 每次协商校验');
    const html = await res.text();
    for (const f of ['app.js', 'styles.css', 'qa.js']) {
      assert.ok(html.includes(`/${f}?v=${ASSET_VERSION}`), `index 引用版本化：${f}`);
      assert.ok(!html.includes(`href="/${f}"`) && !html.includes(`src="/${f}"`), `旧裸引用清零：${f}`);
    }
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('①② 版本化请求：?v=ASSET_VERSION → immutable 一年；裸路径 → no-cache（旧引用兼容）', async () => {
  const app = await makeServer();
  try {
    const b = `http://127.0.0.1:${app.address().port}`;
    for (const f of ['app.js', 'styles.css', 'qa.js', 'editor.js', 'mimic.js', 'mimic-ui.js', 'faers.js', 'faers-ui.js', 'geo-needs.mjs']) {
      const versioned = await fetch(`${b}/${f}?v=${ASSET_VERSION}`);
      assert.equal(versioned.status, 200, `${f} 带版本应 200`);
      assert.equal(header(versioned, 'cache-control'), 'public, max-age=31536000, immutable', `${f} 带版本 → immutable`);
      const bare = await fetch(`${b}/${f}`);
      assert.equal(bare.status, 200, `${f} 裸路径仍可访问（兼容旧引用）`);
      assert.equal(header(bare, 'cache-control'), 'no-cache', `${f} 裸路径 → no-cache（升级兜底）`);
    }
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('①③ 模块导入版本贯通：app.js/mimic-ui.js/faers-ui.js 的相对导入带 ?v=', async () => {
  const app = await makeServer();
  try {
    const b = `http://127.0.0.1:${app.address().port}`;
    const appJs = await (await fetch(`${b}/app.js?v=${ASSET_VERSION}`)).text();
    assert.ok(appJs.includes(`'./editor.js?v=${ASSET_VERSION}'`), 'app.js → editor.js 版本贯通');
    assert.ok(appJs.includes(`'./geo-needs.mjs?v=${ASSET_VERSION}'`), 'app.js → geo-needs.mjs 版本贯通');
    const mimicUi = await (await fetch(`${b}/mimic-ui.js?v=${ASSET_VERSION}`)).text();
    assert.ok(mimicUi.includes(`'./mimic.js?v=${ASSET_VERSION}'`), 'mimic-ui → mimic.js 版本贯通');
    const faersUi = await (await fetch(`${b}/faers-ui.js?v=${ASSET_VERSION}`)).text();
    assert.ok(faersUi.includes(`'./faers.js?v=${ASSET_VERSION}'`), 'faers-ui → faers.js 版本贯通');
    // editor.js 无模块导入 → 内容不被误改（contains marker）
    const editorJs = await (await fetch(`${b}/editor.js?v=${ASSET_VERSION}`)).text();
    assert.ok(editorJs.includes('DS-MIMIC-UI-001') || editorJs.length > 1000, 'editor.js 正常出文');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('①④ wordcraft/fonts 缓存现状不动；错误查询串不影响静态命中', async () => {
  const app = await makeServer();
  try {
    const b = `http://127.0.0.1:${app.address().port}`;
    const fonts = await fetch(`${b}/fonts/simsun.ttc`);
    assert.equal(header(fonts, 'cache-control'), 'public, max-age=604800', 'fonts 缓存头现状保留');
    const wc = await fetch(`${b}/wordcraft/index.html`);
    assert.equal(wc.status, 200, 'wordcraft 路由保留');
    // 乱造查询串（版本不对）→ 仍命中静态（no-cache 兜底，不会 404）
    const stale = await fetch(`${b}/app.js?v=old-version`);
    assert.equal(stale.status, 200);
    assert.equal(header(stale, 'cache-control'), 'no-cache', '版本不匹配 → no-cache 兜底');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('①⑤ ASSET_VERSION 常量导出：单一发布常量（发版=改这一处，可带批次后缀）', () => {
  assert.match(ASSET_VERSION, /^v\d{8}(-\d+)?$/, '版本形态 v+日期（可带 -批次）');
});
