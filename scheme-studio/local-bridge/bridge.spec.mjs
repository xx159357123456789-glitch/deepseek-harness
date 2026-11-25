// bridge.spec.mjs：本机桥四例验收。只用 node:test 与内置模块，零依赖。
// 跑法：cd D:/sqtl/scheme-studio/local-bridge && node --test bridge.spec.mjs
// 测试用 PORT=0 自选空闲端口，不占用正式端口 3181。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE = path.join(HERE, 'bridge.mjs');
const START_TIMEOUT_MS = 15000;
const STOP_TIMEOUT_MS = 5000;

function startBridge(root) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BRIDGE, '--dir', root], {
      cwd: HERE,
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // 忽略：进程可能已退出。
      }
      finish(reject, new Error(`bridge 启动超时\nstderr: ${stderr}`));
    }, START_TIMEOUT_MS);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const m = stdout.match(/listening http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) finish(resolve, { child, port: Number(m[1]) });
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (err) => finish(reject, err));
    child.on('exit', (code) => {
      finish(reject, new Error(`bridge 提前退出 code=${code}\nstderr: ${stderr}`));
    });
  });
}

function stopBridge(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // 忽略。
      }
      resolve();
    }, STOP_TIMEOUT_MS);
    timer.unref();
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });
}

function request(port, method, reqPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          ...(payload
            ? { 'content-type': 'application/json', 'content-length': payload.length }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, json, text });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function makeRoot(prefix = 'bridge-spec-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function startWithCleanup(t, root) {
  const handle = await startBridge(root);
  t.after(async () => {
    await stopBridge(handle.child);
    await fs.rm(root, { recursive: true, force: true });
  });
  return handle;
}

test('例1：越界路径（../ 与绝对路径）读取返回 403 越界', async (t) => {
  const root = await makeRoot();
  const outsideName = `bridge-outside-${process.pid}-${Date.now()}.txt`;
  const outsideFile = path.join(path.dirname(root), outsideName);
  await fs.writeFile(outsideFile, '外部文件，不该被读到');
  t.after(() => fs.rm(outsideFile, { force: true }));

  const { port } = await startWithCleanup(t, root);

  const parentEscape = await request(port, 'POST', '/bridge/read', { path: `../${outsideName}` });
  assert.equal(parentEscape.status, 403);
  assert.equal(parentEscape.json?.ok, false);
  assert.equal(parentEscape.json?.error, '越界');

  const absoluteEscape = await request(port, 'POST', '/bridge/read', { path: outsideFile });
  assert.equal(absoluteEscape.status, 403);
  assert.equal(absoluteEscape.json?.error, '越界');

  const mixedEscape = await request(port, 'POST', '/bridge/read', { path: `sub/../../${outsideName}` });
  assert.equal(mixedEscape.status, 403);
  assert.equal(mixedEscape.json?.error, '越界');

  // 顺带验证 CORS：白名单放行，其它源不放行。
  const allowed = await request(port, 'GET', '/bridge/status', undefined, {
    Origin: 'http://127.0.0.1:8143',
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.json?.ok, true);
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://127.0.0.1:8143');

  const denied = await request(port, 'GET', '/bridge/status', undefined, {
    Origin: `http://evil-${Date.now()}.test`,
  });
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('例2：超过 200KB 的文件被截断，小文件完整返回', async (t) => {
  const root = await makeRoot();
  const bigBytes = 300 * 1024;
  await fs.writeFile(path.join(root, 'big.txt'), Buffer.alloc(bigBytes, 0x61));
  await fs.writeFile(path.join(root, 'small.txt'), '你好，世界');

  const { port } = await startWithCleanup(t, root);

  const big = await request(port, 'POST', '/bridge/read', { path: 'big.txt' });
  assert.equal(big.status, 200);
  assert.equal(big.json?.ok, true);
  assert.equal(big.json?.path, 'big.txt');
  assert.equal(big.json?.truncated, true);
  assert.equal(big.json?.totalChars, bigBytes);
  assert.ok(big.json.readChars <= 200 * 1024, `readChars=${big.json.readChars} 超过 200KB`);
  assert.equal(big.json.readChars, big.json.text.length);

  const small = await request(port, 'POST', '/bridge/read', { path: 'small.txt' });
  assert.equal(small.status, 200);
  assert.equal(small.json?.truncated, false);
  assert.equal(small.json?.text, '你好，世界');
  assert.equal(small.json?.totalChars, 5);
  assert.equal(small.json?.readChars, 5);
});

test('例3：列表最多 500 条，深度不超过 3', async (t) => {
  // 3a：600 个文件 → 只返回 500 条。
  const rootMany = await makeRoot();
  await Promise.all(
    Array.from({ length: 600 }, (_, i) =>
      fs.writeFile(path.join(rootMany, `f${String(i).padStart(4, '0')}.txt`), 'x'),
    ),
  );
  const many = await startWithCleanup(t, rootMany);

  const listMany = await request(many.port, 'GET', '/bridge/list');
  assert.equal(listMany.status, 200);
  assert.equal(listMany.json?.ok, true);
  assert.ok(Array.isArray(listMany.json.items));
  assert.equal(listMany.json.items.length, 500, `条目数 ${listMany.json.items.length} 不等于 500`);
  for (const item of listMany.json.items) {
    assert.equal(typeof item.path, 'string');
    assert.equal(typeof item.name, 'string');
    assert.ok(item.kind === 'dir' || item.kind === 'file', `kind 非法: ${item.kind}`);
    assert.equal(typeof item.size, 'number');
  }

  // 3b：深层目录 → 只列出深度<=3 的条目。
  const rootDeep = await makeRoot();
  await fs.mkdir(path.join(rootDeep, 'd1', 'd2', 'd3', 'd4'), { recursive: true });
  await fs.writeFile(path.join(rootDeep, 'd1', 'f1.txt'), 'x');
  await fs.writeFile(path.join(rootDeep, 'd1', 'd2', 'f2.txt'), 'x');
  await fs.writeFile(path.join(rootDeep, 'd1', 'd2', 'd3', 'f3.txt'), 'x');
  await fs.writeFile(path.join(rootDeep, 'd1', 'd2', 'd3', 'd4', 'too-deep.txt'), 'x');
  const deep = await startWithCleanup(t, rootDeep);

  const listDeep = await request(deep.port, 'GET', '/bridge/list');
  assert.equal(listDeep.status, 200);
  const paths = listDeep.json.items.map((item) => item.path);
  for (const p of paths) {
    assert.ok(p.split('/').length <= 3, `深度超限: ${p}`);
  }
  assert.ok(paths.includes('d1/d2/f2.txt'), '深度 3 的文件应被列出');
  assert.ok(paths.includes('d1/d2/d3'), '深度 3 的目录应被列出');
  assert.ok(!paths.includes('d1/d2/d3/f3.txt'), '深度 4 的文件不应被列出');
  assert.ok(!paths.includes('d1/d2/d3/d4'), '深度 4 的目录不应被列出');
  assert.ok(!paths.includes('d1/d2/d3/d4/too-deep.txt'), '深度 5 的文件不应被列出');
});

test('例4：缺少 --dir 启动退出码非 0', () => {
  const result = spawnSync(process.execPath, [BRIDGE], {
    cwd: HERE,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  assert.notEqual(result.status, 0, `退出码应为非 0，实际 ${result.status}`);
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  assert.match(output, /--dir/);
  assert.match(output, /用法|usage/i);
});
