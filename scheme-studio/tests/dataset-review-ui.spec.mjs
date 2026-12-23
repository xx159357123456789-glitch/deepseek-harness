import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDatasetSelection, formatReviewedDataset, createDatasetReviewController, withAdoptedOptions, promptDatasetReview } from '../dataset-review-ui.js';

const review = { gse: 'GSE1', status: 'partial', metadata: { species: '人', tissue: '肺', seqType: '芯片', seqTech: 'array' }, samples: [{ gsm: 'GSM1' }, { gsm: 'GSM2' }, { gsm: 'GSM3' }], groupOptions: [{ id: 'a', groups: [{ label: '病例', sampleIds: ['GSM1', 'GSM2'] }, { label: '对照', sampleIds: ['GSM3'] }] }], risks: [{ code: 'time', message: '时间点不一致' }] };

test('用户编辑成员后按真实成员数形成回填文本', () => {
  const selection = buildDatasetSelection({ review, reviewId: 'r1', targetKey: '[训练集]', optionId: 'a', groups: [{ label: '新病例', sampleIds: ['GSM2'] }, { label: '对照', sampleIds: ['GSM3'] }], riskAcknowledged: true });
  assert.equal(selection.userEdited, true);
  assert.match(formatReviewedDataset(review, selection), /新病例.*1/);
  assert.doesNotMatch(formatReviewedDataset(review, selection), /GSM\d+/);
});

test('官方元数据在回填处转为中文且组成员不是对象文本', () => {
  const online = { ...review, metadata: { species: 'Homo sapiens', tissue: '肺', seqType: 'array', seqTech: 'array' } };
  const selection = buildDatasetSelection({ review: online, reviewId: 'r1', targetKey: '[训练集]', optionId: 'a', groups: online.groupOptions[0].groups, riskAcknowledged: true });
  const text = formatReviewedDataset(online, selection);
  assert.match(text, /人.*转录组.*芯片/);
  assert.doesNotMatch(text, /array|\[object Object\]/);
  const single = formatReviewedDataset({ ...online, metadata: { species: 'Mus musculus', seqType: 'single-cell', seqTech: 'scRNA-seq' } }, selection);
  assert.match(single, /小鼠.*单细胞转录组/);
});

test('成功采用只失效该数据集核验缓存，下次从服务端取得历史', async () => {
  let calls = 0;
  let history = [];
  const controller = createDatasetReviewController(async (gse, needText) => { calls++; return { review: { gse, needText }, adoptedSchemes: [...history] }; });
  await controller.open('GSE1', '有预后');
  await controller.open('GSE1', '有临床');
  await controller.open('GSE2', '有预后');
  await controller.open('GSE1', '有预后');
  assert.equal(calls, 3);
  history = [{ gse: 'GSE1', generationId: 'saved-id', source: 'user-adopted' }];
  controller.recordAdoption({ gse: 'GSE1' });
  assert.equal((await controller.open('GSE1', '有预后')).adoptedSchemes[0].generationId, 'saved-id');
  await controller.open('GSE1', '有临床');
  await controller.open('GSE2', '有预后');
  assert.equal(calls, 5);
});

test('采用后旧在途核验不能重新写入过期缓存', async () => {
  const resolvers = [];
  const controller = createDatasetReviewController(() => new Promise(resolve => resolvers.push(resolve)));
  const old = controller.open('GSE1', '肺癌');
  await Promise.resolve();
  controller.recordAdoption({ gse: 'GSE1' });
  const fresh = controller.open('GSE1', '肺癌');
  await Promise.resolve();
  assert.equal(resolvers.length, 2);
  resolvers[1]({ review: { gse: 'GSE1' }, adoptedSchemes: [{ generationId: 'new' }] });
  await fresh;
  resolvers[0]({ review: { gse: 'GSE1' }, adoptedSchemes: [] });
  await old;
  assert.equal((await controller.open('GSE1', '肺癌')).adoptedSchemes[0].generationId, 'new');
});

test('历史采用仅成员仍有效时可复用，自定义组可建', () => {
  const history = [{ generationId: 'gen1', targetKey: '[训练集]', optionId: 'a', groups: [{ label: '已调整', sampleIds: ['GSM2'] }] }, { generationId: 'gen2', targetKey: '[训练集]', optionId: 'a', groups: [{ label: '失效', sampleIds: ['GSM99'] }] }];
  const enriched = withAdoptedOptions(review, history);
  const reused = enriched.groupOptions.find(o => o.source === '用户此前采用');
  assert.deepEqual(reused.groups, history[0].groups);
  assert.equal(reused.publicationSupported, false);
  assert.equal(enriched.adoptedStatus[1].reusable, false);
  assert.ok(!enriched.groupOptions.some(o => o.groups.some(g => g.sampleIds.includes('GSM99'))));
  const selection = buildDatasetSelection({ review: enriched, reviewId: 'r1', targetKey: '[训练集]', optionId: reused.id, groups: reused.groups, riskAcknowledged: true });
  assert.deepEqual(selection.groups, history[0].groups);
  const custom = buildDatasetSelection({ review: enriched, reviewId: 'r1', targetKey: '[训练集]', optionId: '__user_custom__', groups: [{ label: '自建', sampleIds: ['GSM3'] }], riskAcknowledged: true });
  assert.equal(custom.groups[0].sampleIds[0], 'GSM3');
});

test('无明确组织时来源列表过长不冒充组织', () => {
  const text = formatReviewedDataset({ metadata: { tissue: 'a; b; c; d', tissueSource: 'sourceName' } }, { gse: 'GSE1', groups: [{ label: 'x', sampleIds: ['GSM1'] }] });
  assert.match(text, /组织未确认/);
  assert.doesNotMatch(text, /a; b; c; d/);
});

test('父弹窗取消后复核子窗关闭且不返回选择', async () => {
  class Node {
    constructor() { this.children = []; this.dataset = {}; this.value = ''; }
    appendChild(node) { this.children.push(node); return node; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
    addEventListener() {}
    replaceChildren() { this.children = []; }
    remove() { this.removed = true; }
  }
  const original = globalThis.document;
  const body = new Node();
  globalThis.document = { body, createElement: () => new Node(), createTextNode: text => ({ text }) };
  try {
    const abort = new AbortController();
    const pending = promptDatasetReview({ review, reviewId: 'r1', targetKey: '[训练集]', signal: abort.signal });
    const overlay = body.children[0];
    abort.abort();
    assert.equal(await pending, null);
    assert.equal(overlay.removed, true);
    const already = new AbortController(); already.abort();
    assert.equal(await promptDatasetReview({ review, reviewId: 'r1', targetKey: '[训练集]', signal: already.signal }), null);
    assert.equal(body.children.length, 1);
  } finally { if (original === undefined) delete globalThis.document; else globalThis.document = original; }
});

test('可展开GSM标题和原始特征辅助用户辨认时间点', async () => {
  class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.events = {}; this.value = ''; }
    appendChild(node) { this.children.push(node); return node; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
    addEventListener(name, fn) { this.events[name] = fn; }
    replaceChildren() { this.children = []; }
    remove() {}
  }
  const original = globalThis.document;
  const body = new Node('body');
  globalThis.document = { body, createElement: tag => new Node(tag), createTextNode: text => ({ textContent: text }) };
  try {
    const abort = new AbortController();
    const samples = [{ gsm: 'GSM1', title: 'NS T0', sourceName: 'PBMC', characteristics: ['time: T0'] }, { gsm: 'GSM2', title: 'NS T6', sourceName: 'PBMC', characteristics: ['time: T6'] }];
    const pending = promptDatasetReview({ review: { ...review, samples }, reviewId: 'r1', targetKey: '[训练集]', signal: abort.signal });
    const box = body.children[0].children[0];
    const details = box.children.find(node => node.tag === 'details');
    details.open = true; details.events.toggle();
    const content = details.children.map(node => node.textContent || '').join(' ');
    assert.match(content, /GSM1.*NS T0.*time: T0/);
    assert.match(content, /GSM2.*NS T6.*time: T6/);
    abort.abort(); await pending;
  } finally { if (original === undefined) delete globalThis.document; else globalThis.document = original; }
});

test('无效或重复样本、未知方案及未确认风险不能形成选择', () => {
  const base = { review, reviewId: 'r1', targetKey: '[训练集]', optionId: 'a', riskAcknowledged: true };
  for (const groups of [[{ label: 'x', sampleIds: ['GSM99'] }], [{ label: 'x', sampleIds: ['GSM1', 'GSM1'] }], [{ label: '', sampleIds: ['GSM1'] }]]) assert.throws(() => buildDatasetSelection({ ...base, groups }));
  assert.throws(() => buildDatasetSelection({ ...base, optionId: 'other', groups: review.groupOptions[0].groups }));
  assert.throws(() => buildDatasetSelection({ ...base, riskAcknowledged: false, groups: review.groupOptions[0].groups }));
});
