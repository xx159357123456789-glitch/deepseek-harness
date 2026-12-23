import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../serve.mjs';
import { formatReviewedDataset, createDatasetReviewController } from '../dataset-review-ui.js';
import { parseZip } from '../generate.mjs';

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('核验路由使用注入库、保存真实状态并返回此前用户采用', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-review-'));
  const saved = [];
  const library = { get: id => ({ gse: id }), saveVerification: r => { saved.push(r); return 'review-1'; }, getAdoptedSchemes: () => [{ source: 'user-adopted', groups: [] }] };
  const app = createApp({ outputDir, datasetLibrary: library, verifyDataset: async ({ gse, libraryRecord }) => ({ gse, status: 'partial', samples: [], groupOptions: [], risks: [], metadata: { title: libraryRecord.gse } }) });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const response = await post(base + '/api/dataset-review', { gse: 'GSE123', needText: '肺癌' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.review.status, 'partial');
    assert.equal(body.reviewId, 'review-1');
    assert.equal(body.adoptedSchemes[0].source, 'user-adopted');
    assert.equal(saved.length, 1);
    assert.equal((await post(base + '/api/dataset-review', { gse: 'https://evil.test', needText: '' })).status, 400);
  } finally { await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('在线失败保留失败状态并允许知情采用离线分组', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-failed-'));
  let saved;
  const library = { get: () => ({ samples: [{ gsm: 'GSM1' }], groupOptions: [{ id: 'offline', groups: [{ label: '病例', sampleIds: ['GSM1'] }], recommended: true, publicationSupported: true }] }), saveVerification: review => { saved = review; return 'r'; }, getAdoptedSchemes: () => [] };
  const app = createApp({ outputDir, datasetLibrary: library, verifyDataset: async ({ gse }) => ({ gse, status: 'failed', samples: [], groupOptions: [], risks: [], limitations: ['在线不可用'] }) });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  try {
    const response = await post(`http://127.0.0.1:${app.address().port}/api/dataset-review`, { gse: 'GSE1' });
    const body = await response.json();
    assert.equal(body.review.status, 'failed');
    assert.equal(saved.groupOptions[0].publicationSupported, false);
    assert.equal(saved.groupOptions[0].recommended, false);
    assert.match(saved.limitations.join(' '), /离线资料，未在线核实/);
  } finally { await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('用户历史分组能复用，失效历史与伪造自建成员遭拒', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-history-'));
  let savedReview;
  const history = [{ gse: 'GSE123', generationId: 'gen1', targetKey: '[训练集]', optionId: 'old', groups: [{ label: '用户调整', sampleIds: ['GSM2'] }] }, { gse: 'GSE123', generationId: 'gen2', targetKey: '[训练集]', optionId: 'old', groups: [{ label: '失效', sampleIds: ['GSM99'] }] }];
  const review = { gse: 'GSE123', status: 'partial', metadata: { species: '人' }, samples: [{ gsm: 'GSM1' }, { gsm: 'GSM2' }], groupOptions: [], risks: [] };
  const library = { get: () => null, getAdoptedSchemes: () => history, saveVerification: r => { savedReview = r; return 'r1'; }, getVerification: () => savedReview, saveAdoptedSchemes: () => ({ saved: 1, skipped: 0 }) };
  const app = createApp({ outputDir, datasetLibrary: library, verifyDataset: async () => review });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const data = await (await post(base + '/api/dataset-review', { gse: 'GSE123' })).json();
    assert.equal(data.review.adoptedStatus[0].reusable, true);
    assert.equal(data.review.adoptedStatus[1].reusable, false);
    const option = data.review.groupOptions.find(o => o.source === '用户此前采用');
    assert.equal(option.publicationSupported, false);
    const selection = { gse: 'GSE123', targetKey: '[训练集]', reviewId: data.reviewId, optionId: option.id, groups: option.groups, riskAcknowledged: true };
    const text = formatReviewedDataset(data.review, selection);
    const body = { templateId: '单细胞/肿瘤/2+单细胞方案', values: { '[训练集]': [text] }, datasets: { '[训练集]': [text] }, datasetSelections: [selection] };
    assert.equal((await post(base + '/api/generate', body)).status, 200);
    const customValid = { ...selection, optionId: '__user_custom__', groups: [{ label: '自建', sampleIds: ['GSM1'] }, { label: '新增组', sampleIds: ['GSM2'] }] };
    const customText = formatReviewedDataset(data.review, customValid);
    assert.equal((await post(base + '/api/generate', { ...body, values: { '[训练集]': [customText] }, datasets: { '[训练集]': [customText] }, datasetSelections: [customValid] })).status, 200);
    const duplicate = { ...customValid, groups: [{ label: '一', sampleIds: ['GSM1'] }, { label: '二', sampleIds: ['GSM1'] }] };
    assert.equal((await post(base + '/api/generate', { ...body, datasetSelections: [duplicate] })).status, 400);
    history[0].groups[0].sampleIds = ['GSM99'];
    assert.equal((await post(base + '/api/generate', body)).status, 400);
    const custom = { ...selection, optionId: '__user_custom__', groups: [{ label: '自建', sampleIds: ['GSM99'] }] };
    assert.equal((await post(base + '/api/generate', { ...body, datasetSelections: [custom] })).status, 400);
  } finally { await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('生成后重新核验读取真实采用历史并再次生成', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-reopen-'));
  const histories = [], verifications = new Map();
  const review = { gse: 'GSE123', status: 'partial', metadata: { species: '人' }, samples: [{ gsm: 'GSM1' }, { gsm: 'GSM2' }], groupOptions: [{ id: 'a', groups: [{ label: '原分组', sampleIds: ['GSM1', 'GSM2'] }] }], risks: [] };
  const library = { get: () => null, getAdoptedSchemes: () => [...histories], saveVerification: value => { const id = `r${verifications.size + 1}`; verifications.set(id, value); return id; }, getVerification: id => verifications.get(id), saveAdoptedSchemes: ({ generationId, templateId, schemes }) => { histories.push(...schemes.map(s => ({ ...s, generationId, templateId, source: 'user-adopted' }))); return { saved: schemes.length, skipped: 0 }; } };
  const app = createApp({ outputDir, datasetLibrary: library, verifyDataset: async () => review });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  let calls = 0;
  const controller = createDatasetReviewController(async (gse, needText) => { calls++; return (await post(base + '/api/dataset-review', { gse, needText })).json(); });
  const generate = async (data, optionId, groups) => {
    const selection = { gse: 'GSE123', targetKey: '[训练集]', reviewId: data.reviewId, optionId, groups, riskAcknowledged: true };
    const text = formatReviewedDataset(data.review, selection);
    const res = await post(base + '/api/generate', { templateId: '单细胞/肿瘤/2+单细胞方案', values: { '[训练集]': [text] }, datasets: { '[训练集]': [text] }, datasetSelections: [selection] });
    assert.equal(res.status, 200);
    return res.json();
  };
  try {
    const first = await controller.open('GSE123', '肺癌');
    await generate(first, 'a', [{ label: '调整组', sampleIds: ['GSM2'] }]);
    controller.recordAdoption({ gse: 'GSE123' });
    const second = await controller.open('GSE123', '肺癌');
    assert.equal(calls, 2);
    assert.ok(second.adoptedSchemes[0].generationId);
    const adopted = second.review.groupOptions.find(o => o.source === '用户此前采用');
    assert.deepEqual(adopted.groups, [{ label: '调整组', sampleIds: ['GSM2'] }]);
    await generate(second, adopted.id, adopted.groups);
  } finally { await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('核验请求限制体积和并发', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-limit-'));
  const releases = [];
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  const library = { get: () => null, saveVerification: () => 'review-id', getAdoptedSchemes: () => [] };
  const app = createApp({ outputDir, datasetLibrary: library, verifyDataset: ({ gse }) => new Promise(resolve => { releases.push(() => resolve({ gse, status: 'failed', samples: [], groupOptions: [], risks: [] })); if (releases.length === 2) ready(); }) });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    assert.equal((await post(base + '/api/dataset-review', { gse: 'GSE1', needText: 'x'.repeat(17000) })).status, 413);
    const one = post(base + '/api/dataset-review', { gse: 'GSE1' });
    const two = post(base + '/api/dataset-review', { gse: 'GSE2' });
    await started;
    assert.equal((await post(base + '/api/dataset-review', { gse: 'GSE3' })).status, 429);
    releases.forEach(release => release());
    assert.equal((await (await one).json()).review.status, 'failed');
    assert.equal((await two).status, 200);
  } finally { releases.forEach(release => release()); await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('同秒生成不同分组时各自保留文档和采用记录', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-same-second-'));
  const review = { gse: 'GSE123', status: 'partial', metadata: { species: '人' }, samples: [{ gsm: 'GSM1' }, { gsm: 'GSM2' }], groupOptions: [{ id: 'a', groups: [{ label: '原组', sampleIds: ['GSM1', 'GSM2'] }] }], risks: [] };
  const saved = [];
  const library = { getVerification: () => review, getAdoptedSchemes: () => [], saveAdoptedSchemes: entry => { saved.push(entry); return { saved: entry.schemes.length, skipped: 0 }; } };
  const app = createApp({ outputDir, datasetLibrary: library });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const RealDate = globalThis.Date;
  try {
    globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-11-30T12:34:56.000Z'])); } static now() { return RealDate.parse('2026-11-30T12:34:56.000Z'); } };
    const generate = async (label, gsm) => {
      const selection = { gse: 'GSE123', targetKey: '[训练集]', reviewId: 'r1', optionId: 'a', groups: [{ label, sampleIds: [gsm] }], riskAcknowledged: true };
      const text = formatReviewedDataset(review, selection);
      const response = await post(base + '/api/generate', { templateId: '单细胞/肿瘤/2+单细胞方案', values: { '[训练集]': [text] }, datasets: { '[训练集]': [text] }, datasetSelections: [selection] });
      assert.equal(response.status, 200);
      return response.json();
    };
    const first = await generate('甲组', 'GSM1');
    const second = await generate('乙组', 'GSM2');
    assert.notEqual(first.file, second.file);
    assert.equal(saved.length, 2);
    for (const [index, data, expected, unwanted] of [[0, first, '甲组', '乙组'], [1, second, '乙组', '甲组']]) {
      assert.equal(data.adoption.generationId, saved[index].generationId);
      assert.ok(decodeURIComponent(data.file).includes(saved[index].generationId));
      const xml = parseZip(Buffer.from(await (await fetch(base + data.file)).arrayBuffer())).find(item => item.name === 'word/document.xml').data.toString('utf8');
      assert.ok(xml.includes(expected)); assert.ok(!xml.includes(unwanted));
    }
    assert.deepEqual(saved.map(entry => entry.schemes[0].groups[0].sampleIds), [['GSM1'], ['GSM2']]);
  } finally { globalThis.Date = RealDate; await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});

test('生成时核对最终成员，只有成功生成后才记录采用', async () => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'scheme-generation-'));
  const review = { gse: 'GSE123', status: 'partial', metadata: { species: '人', tissue: '肺', seqType: '芯片' }, samples: [{ gsm: 'GSM1' }, { gsm: 'GSM2' }], groupOptions: [{ id: 'a', groups: [{ label: '病例', sampleIds: ['GSM1', 'GSM2'] }] }], risks: [] };
  const saved = [];
  const library = { getVerification: () => review, saveAdoptedSchemes: entry => { saved.push(entry); return { saved: entry.schemes.length, skipped: 0 }; } };
  const app = createApp({ outputDir, datasetLibrary: library });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const selection = { gse: 'GSE123', targetKey: '[训练集]', reviewId: 'r1', optionId: 'a', groups: [{ label: '病例', sampleIds: ['GSM2'] }], userEdited: true, riskAcknowledged: true };
    const text = formatReviewedDataset(review, selection);
    const body = { templateId: '单细胞/肿瘤/2+单细胞方案', values: { '[训练集]': [text] }, datasets: { '[训练集]': [text] }, datasetSelections: [selection] };
    const bad = await post(base + '/api/generate', { ...body, datasetSelections: [{ ...selection, groups: [{ label: '病例', sampleIds: ['GSM99'] }] }] });
    assert.equal(bad.status, 400);
    assert.equal(saved.length, 0);
    const mismatch = await post(base + '/api/generate', { ...body, datasets: { '[训练集]': ['手工修改'] } });
    assert.equal(mismatch.status, 400);
    const otherTarget = await post(base + '/api/generate', { ...body, datasetSelections: [{ ...selection, targetKey: '[疾病2验证集]' }] });
    assert.equal(otherTarget.status, 400);
    const ok = await post(base + '/api/generate', body);
    assert.equal(ok.status, 200);
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0].schemes[0].groups, selection.groups);
    const response = await ok.json();
    const document = parseZip(Buffer.from(await (await fetch(base + response.file)).arrayBuffer())).find(item => item.name === 'word/document.xml');
    assert.ok(document.data.toString('utf8').includes('病例 1条GSM样本记录'));
    assert.ok(!document.data.toString('utf8').includes('GSM2'));
    library.saveAdoptedSchemes = () => { throw new Error('disk failure'); };
    const notSaved = await post(base + '/api/generate', body);
    const partial = await notSaved.json();
    assert.equal(notSaved.status, 200);
    assert.match(partial.adoptionError, /方案已生成，分组未保存/);
    assert.equal((await fetch(base + partial.file)).status, 200);
    rmSync(outputDir, { recursive: true, force: true });
    const failed = await post(base + '/api/generate', body);
    assert.equal(failed.status, 500);
    assert.equal(saved.length, 1);
  } finally { await new Promise(resolve => app.close(resolve)); rmSync(outputDir, { recursive: true, force: true }); }
});
