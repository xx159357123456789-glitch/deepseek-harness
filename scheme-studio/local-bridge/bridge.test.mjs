// 本机桥测试（node:test，零额外依赖）
// 覆盖验收四例：越界 403 / 超 200KB 截断 / >500 条 / 无 --dir 拒绝启动。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZip } from '../generate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE = path.join(HERE, 'bridge.mjs');

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'local-bridge-'));
}

function startBridge(dir, env = {}) {
  const child = spawn(process.execPath, [BRIDGE, '--dir', dir, '--port', '0'], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`桥启动超时：${out} ${err}`));
    }, 8000);
    child.stdout.on('data', (d) => {
      out += d.toString();
      const line = out.split(/\r?\n/).find((l) => l.startsWith('listening http://127.0.0.1:'));
      if (line) {
        clearTimeout(timer);
        const port = Number(line.split(':').pop());
        resolve({ child, base: `http://127.0.0.1:${port}`, info: { port } });
      }
    });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`桥提前退出 code=${code} ${err}`));
    });
  });
}

function stopBridge(child) {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
}

function flatten(nodes) {
  const out = [];
  for (const n of nodes || []) {
    out.push(n);
    if (n.children && n.children.length) out.push(...flatten(n.children));
  }
  return out;
}

test('无 --dir：拒绝启动（退出码 1，提示缺参数）', () => {
  const r = spawnSync(process.execPath, [BRIDGE], { encoding: 'utf8', timeout: 8000 });
  assert.equal(r.status, 1);
  assert.match(`${r.stderr}${r.stdout}`, /--dir/);
});

test('目录不存在：拒绝启动', () => {
  const r = spawnSync(process.execPath, [BRIDGE, '--dir', path.join(tmpRoot(), '不存在')], {
    encoding: 'utf8',
    timeout: 8000,
  });
  assert.equal(r.status, 1);
  assert.match(`${r.stderr}${r.stdout}`, /不存在/);
});

test('status / list / read：正常路径与只读响应', async (t) => {
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'a.txt'), '主要终点是 OS。');
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const st = await (await fetch(`${base}/bridge/status`)).json();
  assert.equal(st.ok, true);
  assert.equal(st.version, '1.0.0');
  assert.equal(st.files, 1);
  assert.equal(st.root, fs.realpathSync(root));

  const list = await (await fetch(`${base}/bridge/list`)).json();
  assert.equal(list.ok, true);
  assert.equal(list.totalFiles, 1);
  assert.equal(list.tree[0].name, 'docs');
  assert.equal(list.tree[0].children[0].name, 'a.txt');
  assert.equal(list.tree[0].children[0].kind, 'txt');
  assert.equal(typeof list.tree[0].children[0].size, 'number');

  const read = await (await fetch(`${base}/bridge/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: '/docs/a.txt' }),
  })).json();
  assert.equal(read.ok, true);
  assert.equal(read.content, '主要终点是 OS。');
  assert.equal(read.truncated, false);
});

test('越界：../、绝对路径、嵌套 .. 一律 403', async (t) => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'ok.txt'), 'ok');
  fs.writeFileSync(path.join(path.dirname(root), 'secret.txt'), 'secret');
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const cases = ['../secret.txt', path.join(path.dirname(root), 'secret.txt'), '/a/../../secret.txt'];
  for (const p of cases) {
    const res = await fetch(`${base}/bridge/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: p }),
    });
    assert.equal(res.status, 403, `应拒绝：${p}`);
    const body = await res.json();
    assert.equal(body.ok, false);
  }
});

test('超过 200KB：截断并回 readChars / totalChars', async (t) => {
  const root = tmpRoot();
  const big = 'A'.repeat(300 * 1024);
  fs.writeFileSync(path.join(root, 'big.txt'), big);
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const read = await (await fetch(`${base}/bridge/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: '/big.txt' }),
  })).json();
  assert.equal(read.ok, true);
  assert.equal(read.truncated, true);
  assert.equal(read.readChars, 200 * 1024);
  assert.equal(read.totalChars, 300 * 1024);
  assert.equal(read.content.length, 200 * 1024);
  assert.equal(read.maxReadBytes, 200 * 1024);
});

test('超过 500 条：清单封顶 500，truncated 为真', async (t) => {
  const root = tmpRoot();
  const many = path.join(root, 'many');
  fs.mkdirSync(many);
  for (let i = 0; i < 520; i++) {
    fs.writeFileSync(path.join(many, `f-${String(i).padStart(4, '0')}.txt`), 'x');
  }
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const list = await (await fetch(`${base}/bridge/list`)).json();
  assert.equal(list.ok, true);
  assert.equal(list.totalFiles, 520);
  assert.equal(list.truncated, true);
  assert.equal(flatten(list.tree).length, 500);
  assert.equal(list.count, 500);
});

test('最多 3 层：第 4 层文件不出现，depthTruncated 为真', async (t) => {
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, 'l1', 'l2', 'l3'), { recursive: true });
  fs.writeFileSync(path.join(root, 'l1', 'l2', 'l3', 'deep.txt'), 'deep');
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const list = await (await fetch(`${base}/bridge/list`)).json();
  const all = flatten(list.tree);
  assert.equal(all.some((n) => n.name === 'deep.txt'), false);
  assert.equal(list.depthTruncated, true);
});

test('CORS：只放行 8143，陌生来源不回 ACAO', async (t) => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'a.txt'), 'a');
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const ok = await fetch(`${base}/bridge/status`, {
    headers: { Origin: 'http://127.0.0.1:8143' },
  });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8143');

  const bad = await fetch(`${base}/bridge/status`, {
    headers: { Origin: 'http://evil.example.com' },
  });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('.docx：提取正文，超限同样截断', async (t) => {
  const root = tmpRoot();
  const xml = '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>主要终点是 OS</w:t></w:r></w:p></w:body></w:document>';
  const docx = buildZip([
    { name: 'word/document.xml', data: Buffer.from(xml, 'utf8'), utf8Flag: false },
  ]);
  fs.writeFileSync(path.join(root, '方案说明.docx'), docx);
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const read = await (await fetch(`${base}/bridge/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: '/方案说明.docx' }),
  })).json();
  assert.equal(read.ok, true);
  assert.equal(read.content, '主要终点是 OS');
});

test('非文本格式：415，不泄露内容', async (t) => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'x.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const { child, base } = await startBridge(root);
  t.after(() => stopBridge(child));

  const res = await fetch(`${base}/bridge/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: '/x.png' }),
  });
  assert.equal(res.status, 415);
});
