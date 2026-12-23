import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

test('index.html 无方案答疑导航、页面块与 qa.js 引用（含旧版本化引用写法）', () => {
  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(!html.includes('data-nav="方案答疑"'), '导航不得再有方案答疑入口');
  assert.ok(!html.includes('id="qaMain"'), '页面不得再有 qaMain 块');
  assert.ok(!html.includes('qaIdentifyBtn') && !html.includes('qaGenBtn'), '答疑控件不得残留');
  assert.ok(!html.includes('/qa.js'), 'index.html 不得再引用 qa.js');
});

test('旧入口不可达：/qa.js 与 /api/qa/* 一律 404，其余接口仍可用', async () => {
  const { createApp } = await import('../serve.mjs');
  const app = createApp({});
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const qaJs = await fetch(`${base}/qa.js`);
    assert.equal(qaJs.status, 404, '/qa.js 必须不可达');
    const upload = await fetch(`${base}/api/qa/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(upload.status, 404, '/api/qa/upload 必须不可达');
    const stream = await fetch(`${base}/api/qa/generate-stream`);
    assert.equal(stream.status, 404, '/api/qa/generate-stream 必须不可达');
    const manifest = await fetch(`${base}/api/manifest`);
    assert.equal(manifest.status, 200, '其余功能接口必须仍在');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('算法与资料只读保留：qa.js、qa-engine 源文件与页面脚本引用仍可供技能提取', () => {
  const kept = [
    'qa.js',
    'qa-engine/index.mjs',
    'qa-engine/qa-server.mjs',
    'qa-engine/docx-parse.mjs',
    'qa-engine/docx-compose.mjs',
    'qa-engine/segment.mjs',
    'qa-engine/triage.mjs',
    'qa-engine/kb.mjs',
    'qa-engine/paradigm.mjs',
    'qa-engine/llm.mjs',
    'qa-engine/stream.mjs',
  ];
  for (const f of kept) {
    assert.ok(existsSync(path.join(root, f)), `${f} 必须保留（只读，不删算法与资料）`);
  }
  const serve = readFileSync(path.join(root, 'serve.mjs'), 'utf8');
  assert.ok(!serve.includes("'/qa.js'"), 'serve.mjs 不得再挂 /qa.js 静态路由');
});
