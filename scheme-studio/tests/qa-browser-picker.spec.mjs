// 工单 item 44：云端 HTTPS 原生目录分流、懒加载与 Firefox/Safari 文件上传降级。
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  `<!doctype html><html><body><div id="toast" hidden></div><div id="qaBridgeHost"></div></body></html>`,
  { url: 'https://47.116.177.58:8443/' },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.location = dom.window.location;
Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

let pickerCalls = 0;
let pickerRoot = null;
const shownRoots = [];
window.showDirectoryPicker = async function showDirectoryPicker(options) {
  pickerCalls += 1;
  shownRoots.push(options);
  return pickerRoot;
};

const {
  qaState,
  onPickBtnClick,
  addFileToCorpus,
  qaGenerateUrl,
  qaRouteMode,
  isLocalQaOrigin,
  openFallbackPicker,
} = await import('../qa.js');

const $ = (id) => document.getElementById(id);

function makeRoot(name, entries) {
  return {
    kind: 'directory',
    name,
    requestPermission: async () => 'granted',
    getDirectoryHandle: async (childName) => {
      const hit = entries.find(([name, handle]) => name === childName && handle.kind === 'directory');
      if (!hit) throw new Error('not found');
      return hit[1];
    },
    entries: async function* () {
      yield* entries;
    },
  };
}

function makeDir(name) {
  return { kind: 'directory', name, entries: async function* () {} };
}

function makeFile(name, bytes) {
  return new dom.window.File([bytes], name);
}

function makeFileHandle(name, bytes, { size, error } = {}) {
  const file = new dom.window.File([bytes], name);
  let calls = 0;
  const handle = {
    kind: 'file',
    name,
    async getFile() {
      calls += 1;
      if (error) throw error;
      return file;
    },
  };
  if (Number.isFinite(size)) handle.size = size;
  return { handle, file, calls: () => calls };
}

function fileRow(name) {
  return [...document.querySelectorAll('.lb-file-row')].find((row) => row.textContent.includes(name));
}

async function until(fn, what = '状态') {
  const started = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - started > 2000) throw new Error(`等待超时：${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

before(() => {
  qaState.runtime.mode = 'browser';
});

test('路由：云端安全上下文支持原生 picker；非本机来源不视为本地桥', () => {
  assert.equal(isLocalQaOrigin(), false);
  assert.equal(qaRouteMode(), 'browser');
});

test('原生 picker：按钮回调直接选根，页内只懒加载当前一层目录', async () => {
  const child = makeDir('docs');
  pickerRoot = makeRoot('浏览器工作目录', [
    [child.name, child],
    ['方案.docx', makeFile('方案.docx', new Uint8Array(8))],
    ['忽略.png', makeFile('忽略.png', new Uint8Array(3))],
  ]);
  await onPickBtnClick();
  assert.equal(pickerCalls, 1);
  assert.deepEqual(shownRoots[0], { mode: 'read' });
  await until(() => qaState.browser.rootName === '浏览器工作目录', '根目录加载');
  assert.equal(qaState.browser.path, '');
  assert.equal(qaState.browser.entries.length, 3, '只列当前一层');
  assert.equal(document.querySelectorAll('.lb-dir-row').length, 3);
  assert.ok(fileRow('方案.docx'), 'docx 行有加入入口');
  assert.equal(fileRow('忽略.png').querySelector('.lb-add').disabled, true, '不支持格式禁用');

  await enter(child);
  async function enter(handle) {
    const dirs = [...document.querySelectorAll('.lb-browser-dir')];
    const row = dirs.find((r) => r.textContent.includes(handle.name));
    row.querySelector('.lb-enter').click();
  }
  await until(() => qaState.browser.path === 'docs', '进入子目录');
  assert.equal(qaState.browser.entries.length, 0);
  assert.match($('lbDirs').textContent, /此目录下没有可列条目/);
});

test('懒加载：600 个文件的一层目录即时渲染，不递归进入子目录', async () => {
  const entries = Array.from({ length: 600 }, (_, i) => [`file-${i}.txt`, makeFile(`file-${i}.txt`, new Uint8Array(1))]);
  pickerRoot = makeRoot('大文件夹', entries);
  const started = Date.now();
  await onPickBtnClick();
  await until(() => qaState.browser.entries.length === 600, '大目录一层清单');
  assert.ok(Date.now() - started < 1000, `懒加载一层目录过慢：${Date.now() - started}ms`);
  assert.equal(document.querySelectorAll('.lb-file-row').length, 600);
});

test('选文件：docx 转 base64、文本原样送 /api/qa/corpus，内容进同一条答疑管线', async (t) => {
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    const total = calls.length;
    return new Response(JSON.stringify({
      ok: true,
      corpusId: 'corpus_test_id',
      sessionId: qaState.browser.sessionId,
      totalFiles: total,
      totalBytes: total * 10,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = oldFetch; });

  const docx = makeFile('方案.docx', new Uint8Array([1, 2, 3]));
  const text = makeFile('补充.txt', new Uint8Array([104, 105]));
  await addFileToCorpus(docx, 'docs/方案.docx');
  await addFileToCorpus(text, 'docs/补充.txt');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, '/api/qa/corpus');
  assert.equal(calls[0].body.fileName, '方案.docx');
  assert.equal(calls[0].body.path, 'docs/方案.docx');
  assert.equal(Buffer.from(calls[0].body.base64, 'base64').toString(), '');
  assert.equal(calls[1].body.text, 'hi');
  assert.equal(qaState.browser.corpusId, 'corpus_test_id');
  assert.equal(qaState.browser.acceptedFiles, 2);

  const id = {
    source: 'corpus',
    root: '浏览器工作目录',
    plan: { path: 'docs/方案.docx' },
    feedback: { path: 'docs/客户反馈.docx' },
  };
  const url = new URL(`https://cloud.example.com${qaGenerateUrl(id)}`);
  assert.equal(url.searchParams.get('sessionId'), qaState.browser.sessionId);
  assert.equal(url.searchParams.get('corpusId'), 'corpus_test_id');
  assert.equal(url.searchParams.get('plan'), 'docs/方案.docx');
  assert.equal(url.searchParams.get('feedback'), 'docs/客户反馈.docx');
});

test('降级：Firefox/Safari 特性缺失时同一入口转 input multiple，中文提示钉死', async (t) => {
  const oldPicker = window.showDirectoryPicker;
  delete window.showDirectoryPicker;
  t.after(() => { window.showDirectoryPicker = oldPicker; });
  assert.equal(qaRouteMode(), 'fallback');
  await onPickBtnClick();
  const input = document.querySelector('input[type="file"]');
  assert.ok(input, '降级文件选择器已注入');
  assert.equal(input.multiple, true);
  assert.equal(input.accept, '.docx,.txt,.md');
  assert.equal(qaState.browser.open, true);
  assert.match($('lbDirs').textContent, /当前浏览器不支持选择文件夹，请直接上传文件/);
  assert.match($('toast').textContent, /当前浏览器不支持选择文件夹，请直接上传文件/);
});

test('降级函数仍保持同一中文口径，供 CSS/DOM 回归复用', async () => {
  qaState.browser.open = false;
  openFallbackPicker();
  assert.match($('lbDirs').textContent, /当前浏览器不支持选择文件夹，请直接上传文件/);
});

test('原生句柄：加入语料前先 getFile，再按 File 读取并送 corpus', async (t) => {
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({
      ok: true,
      corpusId: 'corpus_handle_id',
      sessionId: qaState.browser.sessionId,
      totalFiles: calls.length,
      totalBytes: calls.length * 10,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = oldFetch; });

  const docx = makeFileHandle('方案.docx', new Uint8Array([1, 2, 3]));
  const text = makeFileHandle('补充.txt', new Uint8Array([104, 105]));
  Object.assign(qaState.browser, {
    open: false,
    loading: false,
    error: '',
    rootName: '',
    path: '',
    entries: [],
    corpusId: '',
    sessionId: 'qa-handle-test',
    acceptedFiles: 0,
    acceptedBytes: 0,
    skippedFiles: 0,
  });
  pickerRoot = makeRoot('浏览器工作目录', [
    ['方案.docx', docx.handle],
    ['补充.txt', text.handle],
  ]);
  await onPickBtnClick();
  await until(() => qaState.browser.entries.length === 2, '原生句柄列表');

  fileRow('方案.docx').querySelector('.lb-add').click();
  await until(() => calls.length === 1 && qaState.browser.acceptedFiles === 1, 'docx 入语料');
  assert.equal(docx.calls(), 1, '先调 getFile()');
  assert.equal(calls[0].url, '/api/qa/corpus');
  assert.equal(calls[0].body.fileName, '方案.docx');
  assert.equal(Buffer.from(calls[0].body.base64, 'base64').toString(), '\u0001\u0002\u0003');
  assert.equal(fileRow('方案.docx').querySelector('.hint').textContent, '大小未知', '句柄无同步大小时不显示 0 B');

  fileRow('补充.txt').querySelector('.lb-add').click();
  await until(() => calls.length === 2 && qaState.browser.acceptedFiles === 2, 'txt 入语料');
  assert.equal(text.calls(), 1, '文本句柄也先 getFile()');
  assert.equal(calls[1].body.text, 'hi');
});

test('原生句柄：读取失败显示中文原因，不计入不支持格式', async (t) => {
  const oldFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('fetched despite read failure');
  };
  t.after(() => { globalThis.fetch = oldFetch; });

  const unreadable = makeFileHandle('不可读.docx', new Uint8Array([1]), {
    error: Object.assign(new Error('The file could not be read'), { name: 'NotReadableError' }),
  });
  Object.assign(qaState.browser, {
    open: false,
    loading: false,
    error: '',
    rootName: '',
    path: '',
    entries: [],
    corpusId: '',
    sessionId: 'qa-handle-error-test',
    acceptedFiles: 0,
    acceptedBytes: 0,
    skippedFiles: 0,
  });
  pickerRoot = makeRoot('浏览器工作目录', [['不可读.docx', unreadable.handle]]);
  await onPickBtnClick();
  await until(() => qaState.browser.entries.length === 1, '错误句柄列表');
  fileRow('不可读.docx').querySelector('.lb-add').click();
  await until(() => $('toast').textContent.includes('读取失败'), '中文读取失败提示');
  assert.equal(fetchCalls, 0, '读取失败不发 corpus 请求');
  assert.equal(qaState.browser.skippedFiles, 0, '读取失败不计入不支持格式');
  assert.match($('toast').textContent, /文件不可读.*The file could not be read/);
});
