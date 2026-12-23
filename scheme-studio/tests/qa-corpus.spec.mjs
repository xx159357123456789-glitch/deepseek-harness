// 工单 item 44：云端浏览器目录走内存语料；桥磁盘分支不 touched。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { buildZip, parseZip } from '../generate.mjs';
import { createQaApi } from '../qa-engine/qa-server.mjs';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function docx(text) {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="document.xml"/>
</Relationships>`;
  return buildZip([
    { name: '[Content_Types].xml', data: Buffer.from(types) },
    { name: '_rels/.rels', data: Buffer.from(rels) },
    { name: 'word/document.xml', data: Buffer.from(xml) },
  ]);
}

function mockLlm() {
  return {
    async chat(messages) {
      const system = messages[0]?.content || '';
      if (system.includes('文件识别器')) {
        return JSON.stringify({
          plan: 'docs/方案.docx',
          feedback: 'docs/客户反馈.docx',
        });
      }
      if (system.includes('拆条器')) return JSON.stringify({ items: [] });
      if (system.includes('分诊器')) return JSON.stringify({ cluster: 'DS-数据集替换调换' });
      return '可以更新为更新的数据集；当前建议保留验证集。';
    },
  };
}

async function readSse(url) {
  const res = await fetch(url);
  const events = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let at;
    while ((at = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, at);
      buf = buf.slice(at + 2);
      for (const line of chunk.split('\n')) {
        if (line.startsWith('data:')) events.push(JSON.parse(line.slice(5)));
      }
    }
  }
  return { status: res.status, events };
}

const sessionId = `corpus-test-${Date.now()}`;
let app;
let base;
let outDir;
let planZip;
let feedbackZip;
let fixtureCorpusId = '';

before(async () => {
  planZip = docx('研究方案：使用 GSE132465。');
  feedbackZip = docx('数据集是否太旧？希望换成 2022 年后的数据集。');
  outDir = mkdtempSync(path.join(os.tmpdir(), 'qa-corpus-out-'));
  const qaApi = createQaApi({ outputDir: outDir, llmFactory: mockLlm });
  app = createServer(async (req, res) => {
    const url = (req.url || '/').split('?')[0];
    const parsed = new URL(req.url || '/', 'http://localhost');
    try {
      const handled = await qaApi(
        url,
        parsed.pathname,
        parsed.searchParams,
        req,
        res,
        async (request) => JSON.parse((await new Promise((resolve, reject) => {
          const chunks = [];
          request.on('data', (chunk) => chunks.push(chunk));
          request.on('end', () => resolve(Buffer.concat(chunks)));
          request.on('error', reject);
        })).toString('utf8') || '{}'),
        (response, status, body) => {
          response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
          response.end(JSON.stringify(body));
        },
      );
      if (!handled && !res.writableEnded) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Not found' }));
      }
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  await new Promise((resolve) => app.closeAllConnections?.() || resolve());
  await new Promise((resolve) => app.close(resolve));
  rmSync(outDir, { recursive: true, force: true });
});

async function addCorpus({ path: rel, name, zip, text = '' }) {
  return fetch(`${base}/api/qa/corpus`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      corpusId: fixtureCorpusId || undefined,
      rootName: 'Browser Work',
      path: rel,
      fileName: name,
      base64: zip ? Buffer.from(zip).toString('base64') : undefined,
      text,
    }),
  });
}

test('corpus：docx/base64 与 txt/text 入内存 Map，不写 qa 目录；docx 可原样取出', async () => {
  const p = await addCorpus({ path: 'docs/方案.docx', name: '方案.docx', zip: planZip });
  assert.equal(p.status, 200);
  const pBody = await p.json();
  assert.equal(pBody.ok, true);
  assert.match(pBody.corpusId, /^[A-Za-z0-9_-]+$/);
  fixtureCorpusId = pBody.corpusId;
  assert.equal(pBody.totalFiles, 1);
  assert.equal(pBody.file.path, 'docs/方案.docx');

  const t = await addCorpus({ path: 'docs/客户反馈.docx', name: '客户反馈.docx', zip: feedbackZip });
  const tBody = await t.json();
  assert.equal(tBody.totalFiles, 2);
  const corpusId = tBody.corpusId;

  const note = await addCorpus({ path: 'notes/补充.md', name: '补充.md', text: '# 补充\n这是补充材料。' });
  const noteBody = await note.json();
  assert.equal(noteBody.corpusId, corpusId);
  assert.equal(noteBody.totalFiles, 3);

  const qaDir = path.join(outDir, 'qa');
  const entries = readdirSync(qaDir, { withFileTypes: true });
  assert.deepEqual(entries, [], '内存语料不落盘');
  globalThis.__qaCorpusFixture = { corpusId: fixtureCorpusId, planZip, feedbackZip };
});

test('corpus：非法格式跳过；非法路径/坏 docx/未知 corpusId 明确拒绝', async () => {
  const skipped = await addCorpus({ path: 'image/png.docx', name: 'png.docx', text: '' });
  assert.equal(skipped.status, 400);
  assert.equal((await skipped.json()).skipped, true);

  const evil = await addCorpus({ path: '../escape.docx', name: 'escape.docx', zip: planZip });
  assert.equal(evil.status, 403);

  const badDocx = await addCorpus({ path: 'bad.docx', name: 'bad.docx', zip: Buffer.from('not zip') });
  assert.equal(badDocx.status, 400);
  assert.match((await badDocx.json()).error, /docx 解析失败/);

  const missing = await fetch(`${base}/api/qa/identify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, corpusId: 'missing-corpus' }),
  });
  assert.equal(missing.status, 404);
});

test('identify/generate-stream：corpusId 分支不触碰本机桥，SSE 输出与下载可用', async () => {
  const { corpusId } = globalThis.__qaCorpusFixture;
  const identified = await fetch(`${base}/api/qa/identify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, corpusId }),
  });
  assert.equal(identified.status, 200);
  const id = await identified.json();
  assert.equal(id.source, 'corpus');
  assert.equal(id.corpusId, corpusId);
  assert.equal(id.plan.path, 'docs/方案.docx');
  assert.equal(id.feedback.path, 'docs/客户反馈.docx');

  const q = new URLSearchParams({
    sessionId,
    corpusId,
    plan: id.plan.path,
    feedback: id.feedback.path,
  });
  const stream = await readSse(`${base}/api/qa/generate-stream?${q}`);
  assert.equal(stream.status, 200);
  const steps = stream.events.filter((e) => e.type === 'step').map((e) => e.step);
  assert.deepEqual(steps, [1, 2, 3, 4, 5]);
  const done = stream.events.find((e) => e.type === 'done');
  assert.ok(done, 'SSE 应有 done 事件');
  assert.equal(done.bodyCount, 1);
  const download = await fetch(`${base}${done.download}`);
  assert.equal(download.status, 200);
  const packed = parseZip(Buffer.from(await download.arrayBuffer()));
  assert.ok(packed.some((e) => e.name === 'word/document.xml'));
});

test('corpus：generate-stream 编外路径拒绝，不回退桥路径', async () => {
  const { corpusId } = globalThis.__qaCorpusFixture;
  const q = new URLSearchParams({
    sessionId,
    corpusId,
    plan: 'docs/幽灵.docx',
    feedback: 'docs/客户反馈.docx',
  });
  const res = await fetch(`${base}/api/qa/generate-stream?${q}`);
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /不在内存语料/);
});
