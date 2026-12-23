// 工单 2026-11-25：方案答疑「选择工作目录」加固——不许静默失败。
// 全替身驱动：假桥 HTTP 服务 / 死端口 / jsdom DOM，不依赖真桥（127.0.0.1:3181）。
// 覆盖三条钉死项：①断桥文案（refused/timeout/云端页面 + 按钮未连接仍可见）
// ②弹层三分明文（请求失败 / 空目录「此目录下没有可列条目」/ 越界）
// ③选中态与按钮启用（pointerdown+click 真实序列、幂等、「进入」热区、使用后边界条路径与数字）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createServer } from 'node:http';

/* ---------- 替身基建（必须在 import qa.js 之前布置 DOM 与死端口） ---------- */

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const dom = new JSDOM(
  `<!doctype html><html><body><div id="toast" hidden></div><div id="qaBridgeHost"></div></body></html>`,
  { url: 'http://127.0.0.1:8143/' },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.location = dom.window.location;
const DEAD_BASE = `http://127.0.0.1:${await freePort()}`;
globalThis.__QA_BRIDGE_BASE__ = DEAD_BASE; // import 时的自动探测落在死端口，绝不碰真桥

const {
  qaState,
  renderBridge,
  probeBridge,
  onPickBtnClick,
  computeBridgeOfflineReason,
  pickerEmptyNote,
  filesUnderBoundary,
  boundaryFullPath,
} = await import('../qa.js');

const $ = (id) => document.getElementById(id);
const MouseEventCtor = dom.window.MouseEvent;

/* 真实鼠标按压序列：pointerdown → mousedown → mouseup → click（冗余绑定三路全覆盖）。 */
function mousePress(el) {
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
    el.dispatchEvent(new MouseEventCtor(type, { bubbles: true, cancelable: true }));
  }
}

async function until(fn, ms = 2000, what = '条件') {
  const t0 = Date.now();
  for (;;) {
    try {
      if (fn()) return;
    } catch { /* 断言前 DOM 尚未就绪，按未满足继续等 */ }
    if (Date.now() - t0 > ms) throw new Error(`等待超时：${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/* 假桥：按 routes 响应 /bridge/status 与 /bridge/list；hit.hang = 接收但不回包（测探测超时）。 */
function startFakeBridge(routes) {
  const srv = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fake');
    const hit = routes[url.pathname];
    if (!hit) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'not found' }));
      return;
    }
    if (hit.hang) return; // 故意挂起
    res.writeHead(hit.status || 200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(hit.body));
  });
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      resolve({
        srv,
        base: `http://127.0.0.1:${srv.address().port}`,
        close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); }),
      });
    });
  });
}

/* 假桥清单：docs（含 2 文件）+ 空目录（depth2，真空）+ 深层/第三层（depth3，桥清单深度上限外）。 */
const FAKE_ROOT = 'D:\\替身根';
const TREE = [
  {
    name: 'docs', path: '/docs', type: 'dir',
    children: [
      { name: '方案说明.docx', path: '/docs/方案说明.docx', type: 'file', size: 123, kind: 'docx' },
      { name: '客户反馈.docx', path: '/docs/客户反馈.docx', type: 'file', size: 456, kind: 'docx' },
      { name: '空目录', path: '/docs/空目录', type: 'dir', children: [] },
      {
        name: '深层', path: '/docs/深层', type: 'dir',
        children: [{ name: '第三层', path: '/docs/深层/第三层', type: 'dir', children: [] }],
      },
    ],
  },
];
function flattenTree(nodes, out = []) {
  for (const n of nodes || []) {
    const rel = String(n.path).replace(/^\/+/, '');
    if (n.type === 'dir') {
      out.push({ path: rel, name: n.name, kind: 'dir', size: 0 });
      flattenTree(n.children, out);
    } else {
      out.push({ path: rel, name: n.name, kind: 'file', size: Number(n.size) || 0 });
    }
  }
  return out;
}
const LIST_BODY = {
  ok: true,
  version: 't-fake',
  root: FAKE_ROOT,
  tree: TREE,
  items: flattenTree(TREE),
  count: 5,
  truncated: false,
  depthTruncated: false,
  maxEntries: 500,
  maxDepth: 3,
};
const STATUS_BODY = { ok: true, version: 't-fake', root: FAKE_ROOT, files: 2, maxDepth: 3, maxEntries: 500 };

function resetBridgeState() {
  Object.assign(qaState.bridge, {
    status: 'probing',
    version: '',
    root: '',
    totalFiles: 0,
    boundary: '',
    selected: false,
    list: null,
    listError: '',
    failKind: '',
    failDetail: '',
    offlineReason: '',
    picker: { open: false, path: '', selected: '', loading: false, error: '' },
  });
  qaState.identify = { running: false, error: '', result: null };
  qaState.product = null;
}

/* 弹层里按目录名找行 / 找「进入」按钮。 */
function dirRow(name) {
  return [...document.querySelectorAll('.lb-dir-row')]
    .find((r) => r.querySelector('.lb-dir-name')?.textContent === name);
}
function enterBtn(name) {
  return dirRow(name)?.querySelector('.lb-enter') || null;
}

/* ---------- ① 断桥明文（按钮可见 + 三类原因） ---------- */

test('①① 断桥态：探测失败后「选择工作目录」按钮仍可见（不再靠 connected 隐藏）', async () => {
  resetBridgeState();
  globalThis.__QA_BRIDGE_BASE__ = DEAD_BASE;
  await probeBridge();
  assert.equal(qaState.bridge.status, 'offline', '死端口 → offline');
  assert.equal(qaState.bridge.failKind, 'refused', '连接拒绝 → refused');
  const pick = $('lbPickBtn');
  assert.ok(pick, '注入的按钮在');
  assert.equal(pick.hidden, false, '未连接时按钮仍显示（工单钉死）');
  assert.match(pick.textContent, /选择工作目录/);
});

test('①② 断桥文案·桥未启动：点按钮出明文原因（持久渲染，非 toast 一闪）', () => {
  $('lbPickBtn').click();
  const box = $('lbOfflineReason');
  assert.ok(box, '原因条元素在');
  assert.equal(box.hidden, false, '原因条可见');
  assert.match(box.textContent, /本机桥未启动/);
  assert.match(box.textContent, /node local-bridge\/bridge\.mjs --dir/);
  assert.ok(box.textContent.trim().length > 30, '明文非空白');
});

test('①③ 断桥文案·端口不通：挂起不回包 → 2.5s 探测超时 →「端口不通」原因', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({ '/bridge/status': { hang: true } });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    assert.equal(qaState.bridge.status, 'offline');
    assert.equal(qaState.bridge.failKind, 'timeout', '无响应 → timeout 分类');
    $('lbPickBtn').click();
    const box = $('lbOfflineReason');
    assert.equal(box.hidden, false);
    assert.match(box.textContent, /端口不通/);
    assert.match(box.textContent, /无响应/);
  } finally {
    await fake.close();
  }
});

test('①④ 断桥文案·云端页面：非本机地址 →「页面来自云端」原因并指路 127.0.0.1:8143', async () => {
  resetBridgeState();
  globalThis.__QA_BRIDGE_BASE__ = DEAD_BASE;
  await probeBridge();
  const realLoc = globalThis.location;
  globalThis.location = { hostname: 'cloud.example.com' }; // 只读 hostname 的替身
  try {
    const reason = computeBridgeOfflineReason();
    assert.match(reason, /页面来自云端|浏览器不允许/);
    assert.match(reason, /http:\/\/127\.0\.0\.1:8143/, '给出去本机打开的地址');
    // item 44 后，不支持原生 picker 的云端点击默认转入文件上传；桥分支明文单独钉渲染。
    qaState.bridge.offlineReason = reason;
    renderBridge();
    assert.match($('lbOfflineReason').textContent, /cloud\.example\.com/);
  } finally {
    globalThis.location = realLoc;
  }
});

/* ---------- ② 弹层三分明文（假桥） ---------- */

test('②① 弹层·请求失败：清单 500 →「目录读取失败」明文，弹层不留白', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { status: 500, body: { ok: false, error: 'boom' } },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    assert.equal(qaState.bridge.status, 'connected', '假桥 status 通');
    $('lbPickBtn').click();
    await until(() => qaState.bridge.picker.error, 2000, '清单错误冒出');
    assert.equal($('lbPicker').hidden, false, '弹层展开');
    const dirs = $('lbDirs');
    assert.match(dirs.textContent, /目录读取失败/);
    assert.match(dirs.textContent, /HTTP 500/);
    assert.ok(dirs.textContent.trim().length > 10, '失败态非空白弹层');
    assert.equal($('lbUseBtn').disabled, true, '失败态「使用此目录」禁用');
  } finally {
    await fake.close();
  }
});

test('②② 弹层·空目录：进入空子目录 → 明文「此目录下没有可列条目」', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { body: LIST_BODY },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    $('lbPickBtn').click();
    await until(() => !qaState.bridge.picker.loading && dirRow('docs'), 2000, '根层清单渲染');
    // 真实鼠标：点「docs」行的「进入」热区
    enterBtn('docs').click();
    await until(() => qaState.bridge.picker.path === 'docs' && !qaState.bridge.picker.loading, 2000, '进入 docs');
    enterBtn('空目录').click();
    await until(() => qaState.bridge.picker.path === 'docs/空目录' && !qaState.bridge.picker.loading, 2000, '进入空目录');
    const dirs = $('lbDirs');
    assert.match(dirs.textContent, /此目录下没有可列条目/, '工单钉死原话');
    assert.ok(dirs.textContent.trim().length > 10, '空目录态非空白弹层');
    assert.equal(dirs.querySelectorAll('.lb-dir-row').length, 1, '只剩根目录一行');
  } finally {
    await fake.close();
  }
});

test('②③ 弹层·越界：进入第 3 层目录（桥清单深度上限外）→「越界提示」明文', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { body: LIST_BODY },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    $('lbPickBtn').click();
    await until(() => !qaState.bridge.picker.loading && dirRow('docs'), 2000, '根层清单渲染');
    enterBtn('docs').click();
    await until(() => qaState.bridge.picker.path === 'docs' && !qaState.bridge.picker.loading, 2000, '进入 docs');
    enterBtn('深层').click();
    await until(() => qaState.bridge.picker.path === 'docs/深层' && !qaState.bridge.picker.loading, 2000, '进入深层');
    enterBtn('第三层').click();
    await until(() => qaState.bridge.picker.path === 'docs/深层/第三层' && !qaState.bridge.picker.loading, 2000, '进入第三层');
    const dirs = $('lbDirs');
    assert.match(dirs.textContent, /越界提示/, '越界要明文，不许静默');
    assert.match(dirs.textContent, /深度上限/);
    assert.match(dirs.textContent, /最多 3 层/);
    assert.ok(dirs.textContent.trim().length > 10, '越界态非空白弹层');
  } finally {
    await fake.close();
  }
});

test('②④ pickerEmptyNote 口径单测：未知路径/截断/根空 三分支各有明文', () => {
  qaState.bridge.list = { items: [{ path: 'a', name: 'a', kind: 'dir', size: 0 }], truncated: false, count: 1, maxDepth: 3, maxEntries: 500 };
  assert.match(pickerEmptyNote('ghost'), /不在桥清单内/);
  // 深度越界：路径必须在清单内（真实第三层目录），子条目才属于「被深度上限挡住」
  qaState.bridge.list = {
    items: [
      { path: 'a', name: 'a', kind: 'dir', size: 0 },
      { path: 'a/b', name: 'b', kind: 'dir', size: 0 },
      { path: 'a/b/c', name: 'c', kind: 'dir', size: 0 },
    ],
    truncated: false, count: 3, maxDepth: 3, maxEntries: 500,
  };
  assert.match(pickerEmptyNote('a/b/c'), /越界提示/);
  qaState.bridge.list = { items: [], truncated: true, count: 0, maxDepth: 3, maxEntries: 500 };
  assert.match(pickerEmptyNote('a'), /条数上限/);
  assert.match(pickerEmptyNote(''), /根目录下没有子目录/);
  qaState.bridge.list = { items: [{ path: 'a', name: 'a', kind: 'dir', size: 0 }], truncated: false, count: 1, maxDepth: 3, maxEntries: 500 };
  assert.match(pickerEmptyNote('a'), /此目录下没有可列条目/);
  qaState.bridge.list = null;
});

/* ---------- ③ 选中态与按钮启用（真实鼠标序列 + 幂等 + 热区） ---------- */

test('③① 选中态：真实鼠标序列点目录行 → 高亮 class +「使用此目录」启用；未选时禁用', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { body: LIST_BODY },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    $('lbPickBtn').click();
    await until(() => !qaState.bridge.picker.loading && dirRow('docs'), 2000, '根层清单渲染');
    assert.equal($('lbUseBtn').disabled, true, '未选中时「使用此目录」禁用');
    // 真实鼠标全序列（pointerdown 会触发重渲染，后续事件落在旧节点上——幂等守卫应兜住）
    mousePress(dirRow('docs'));
    await until(() => qaState.bridge.picker.selected === 'docs', 1000, '行选中');
    const fresh = dirRow('docs');
    assert.ok(fresh.classList.contains('selected'), '选中行有高亮 class');
    assert.equal($('lbUseBtn').disabled, false, '选中后「使用此目录」可点');
    assert.match($('lbPickerHint').textContent, /将使用：docs/);
  } finally {
    await fake.close();
  }
});

test('③② 幂等 + 仅 pointerdown 也能选中（自动化环境兜底）+ 高亮唯一', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { body: LIST_BODY },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    $('lbPickBtn').click();
    await until(() => !qaState.bridge.picker.loading && dirRow('docs'), 2000, '根层清单渲染');
    // 仅 pointerdown（不发 click 的自动化序列）
    dirRow('docs').dispatchEvent(new MouseEventCtor('pointerdown', { bubbles: true, cancelable: true }));
    await until(() => qaState.bridge.picker.selected === 'docs', 1000, 'pointerdown 选中');
    // 重复全序列两次（幂等）
    mousePress(dirRow('docs'));
    mousePress(dirRow('docs'));
    const sel = [...document.querySelectorAll('.lb-dir-row.selected')];
    assert.equal(sel.length, 1, '高亮行唯一');
    assert.equal(sel[0].textContent.includes('docs'), true);
    assert.equal(qaState.bridge.picker.selected, 'docs');
  } finally {
    await fake.close();
  }
});

test('③③ 使用此目录 → 边界条出现路径与文件数（数字=2）+ toast 反馈', async () => {
  resetBridgeState();
  const fake = await startFakeBridge({
    '/bridge/status': { body: STATUS_BODY },
    '/bridge/list': { body: LIST_BODY },
  });
  globalThis.__QA_BRIDGE_BASE__ = fake.base;
  try {
    await probeBridge();
    $('lbPickBtn').click();
    await until(() => !qaState.bridge.picker.loading && dirRow('docs'), 2000, '根层清单渲染');
    mousePress(dirRow('docs'));
    await until(() => qaState.bridge.picker.selected === 'docs', 1000, '行选中');
    $('lbUseBtn').click();
    assert.equal(qaState.bridge.selected, true);
    assert.equal(qaState.bridge.boundary, 'docs');
    assert.equal($('lbPicker').hidden, true, '弹层收起');
    assert.equal($('lbBoundary').hidden, false, '边界条出现');
    assert.equal($('lbBoundPath').textContent, `${FAKE_ROOT}/docs`, '边界条路径');
    const filesNote = $('lbBoundFiles').textContent.match(/边界内 (\d+) 个文件/);
    assert.ok(filesNote, '边界条带文件数');
    assert.equal(filesNote[1], '2', '文件数=2（docs 下两个 docx）');
    assert.match($('toast').textContent, /工作目录已设为/);
    assert.equal(filesUnderBoundary().length, 2, 'filesUnderBoundary 口径一致');
    assert.equal(boundaryFullPath(), `${FAKE_ROOT}/docs`);
  } finally {
    await fake.close();
  }
});

test('③④ 选中高亮的 CSS 规则钉死在 styles.css（可见高亮不被误删）', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.lb-dir-row\.selected\{[^}]*background[^}]*\}/, '选中行有背景高亮规则');
  assert.match(css, /\.lb-offline-reason\{/, '断桥原因条样式在');
  assert.match(css, /\.lb-offline-reason\[hidden\]\{display:none\}/, '原因条 hidden 生效规则在');
});
