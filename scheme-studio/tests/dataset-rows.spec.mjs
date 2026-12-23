// 售前方案台 · 数据集行级 DOM 回归（工单 item 37 · 2026-11-26 重写，node:test，零依赖）
// 前契约（2026-11-25 缺陷修复续2）：行旁五项元数据输入不算条数、不进回填——
//   数据集槽位重做后行 = 整行拼装文本单输入框，元数据输入不复存在；
//   「只认主输入（data-role=base/extra）」的口径保留为结构性回归（DS⑩⑪）。
//   DS⑫⑬ 改写为字符串/对象双形回填；DS⑭ 改写为拼装文本去重与顺序。
// 本文件用最小假 DOM（零依赖，不引入 jsdom），只实现行级函数用到的选择器子集。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datasetGroupValuesAll, fillGroupRows, planSurveyFill, bindSurveyConfirmButton } from '../app.js';

/* ---------- 最小假 DOM ---------- */

let docState = null;
let restoreDoc = null;

function installFakeDom() {
  docState = { roots: [] };
  const matchesSimple = (el, part) => {
    const tag = (part.match(/^[a-zA-Z]+/) || [''])[0].toLowerCase();
    if (tag && (el.tag || '').toLowerCase() !== tag) return false;
    const idMatch = part.match(/#([\w-]+)/);
    if (idMatch && el.id !== idMatch[1]) return false;
    for (const cls of [...part.matchAll(/\.([\w-]+)/g)].map((m) => m[1])) {
      const clsList =
        el.classes && el.classes.length
          ? el.classes
          : el.className
            ? String(el.className).split(/\s+/)
            : [];
      if (!clsList.includes(cls)) return false;
    }
    for (const [, attr, val] of [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)]) {
      // data-* 属性名归一为 dataset 键（data-role → role）
      const key = attr.startsWith('data-')
        ? attr.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())
        : attr;
      const actual =
        el.dataset && key in el.dataset
          ? el.dataset[key]
          : el.attrs
            ? el.attrs[attr]
            : undefined;
      if (val !== undefined) {
        if (actual !== val) return false;
      } else if (actual === undefined || actual === null) {
        return false;
      }
    }
    return true;
  };
  const matches = (el, sel) =>
    sel.split(',').some((s) => {
      const parts = s.trim().split(/\s+/);
      if (!matchesSimple(el, parts[parts.length - 1])) return false;
      let anc = el.parent;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (anc && !matchesSimple(anc, parts[i])) anc = anc.parent;
        if (!anc) return false;
      }
      return true;
    });
  const descendants = (el, into = []) => {
    for (const c of el.children || []) {
      into.push(c);
      descendants(c, into);
    }
    return into;
  };
  const makeEl = (props = {}) => {
    const el = {
      tag: props.tag || 'div',
      id: props.id || undefined,
      classes: props.classes || [],
      dataset: props.dataset || {},
      attrs: props.attrs || {},
      value: props.value ?? '',
      hidden: props.hidden ?? false,
      textContent: '',
      innerHTML: '',
      children: [],
      parent: null,
      classList: { add() {}, remove() {}, toggle() { return false; } },
      listeners: {},
      addEventListener(name, handler) { el.listeners[name] = handler; },
      appendChild(c) {
        c.parent = el;
        el.children.push(c);
        return c;
      },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter(child => child !== el); },
      focus() {},
      click() { return el.listeners.click?.({ target: el }); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSimple(cur, sel.trim())) return cur;
          cur = cur.parent;
        }
        return null;
      },
    };
    el.querySelectorAll = (sel) => descendants(el).filter((x) => matches(x, sel));
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    return el;
  };
  const fakeDocument = {
    createElement: (tag) => makeEl({ tag }),
    createElementNS: () => makeEl({ tag: 'svg' }),
    getElementById: (id) => makeEl({ tag: 'div', id }),
    querySelectorAll: (sel) =>
      docState.roots.flatMap((r) => [r, ...descendants(r)]).filter((x) => matches(x, sel)),
    querySelector: null,
    body: makeEl({ tag: 'body' }),
    addEventListener() {},
    removeEventListener() {},
  };
  fakeDocument.querySelector = (sel) => fakeDocument.querySelectorAll(sel)[0] || null;
  const prev = globalThis.document;
  globalThis.document = fakeDocument;
  restoreDoc = () => {
    globalThis.document = prev;
    docState = null;
  };
  return { makeEl };
}

/* 构建一个组的假 DOM：rows = [{text, role}]（行 = 整行拼装文本单输入框） */
function buildGroupDom(makeEl, { groupKey, rows }) {
  const root = makeEl({ tag: 'div', id: 'cellGroups' });
  const rowsEl = makeEl({ tag: 'div', classes: ['ds-rows'], dataset: { group: groupKey } });
  root.appendChild(rowsEl);
  for (const r of rows) {
    const row = makeEl({ tag: 'div', classes: ['ds-row'] });
    rowsEl.appendChild(row);
    const main = makeEl({ tag: 'input', dataset: { role: r.role, group: groupKey }, value: r.text });
    row.appendChild(main);
  }
  docState.roots.push(root);
  return { root, rowsEl };
}

/* ---------- 条数只认主输入（结构性回归） ---------- */

test('真实确认按钮重选同一数据集，更新行与成员且不触其他目标', async () => {
  const { makeEl } = installFakeDom();
  const old = { selection: { gse: 'GSE1', targetKey: '[训练集]', groups: [{ label: '组', sampleIds: ['GSM1'] }] }, text: 'GSE1（组 1条GSM样本记录）' };
  const otherTrain = { selection: { gse: 'GSE2', targetKey: '[训练集]', groups: [{ label: '另一个', sampleIds: ['GSM5'] }] }, text: 'GSE2（另一个）' };
  const unrelated = { selection: { gse: 'GSE1', targetKey: '[验证集]', groups: [{ label: '其他', sampleIds: ['GSM8'] }] }, text: 'GSE1（其他）' };
  const train = buildGroupDom(makeEl, { groupKey: '[训练集]', rows: [{ text: old.text, role: 'base' }, { text: old.text, role: 'extra' }, { text: 'GSE10（手工内容）', role: 'extra' }, { text: otherTrain.text, role: 'extra' }] });
  const validation = buildGroupDom(makeEl, { groupKey: '[验证集]', rows: [{ text: unrelated.text, role: 'base' }] });
  const studioState = { selectedId: 'tpl', templateRevision: 1, datasetSelections: new Map([['tpl', [old, { ...old }, otherTrain, unrelated]]]) };
  const block = { templateId: 'tpl', targets: [{ key: '[训练集]' }, { key: '[验证集]' }] };
  const row = { dataset: { pick: '[训练集]' } }, record = { gse: 'GSE1' }, rowEls = new Map([[record, row]]);
  const button = makeEl({ tag: 'button' });
  let next = null;
  const controller = new AbortController();
  const notices = [];
  bindSurveyConfirmButton({ button, block, templateRevision: 1, getResults: () => [record], rowEls, needs: {}, needText: '肺癌', surveyInput: { values: {}, needText: '肺癌' }, strategy: {}, close: () => {}, dialogController: controller, studioState, reviewController: { open: async () => ({}) }, promptReview: async () => next, notify: message => notices.push(message) });
  try {
    next = { selection: { ...old.selection, groups: [{ label: '组', sampleIds: ['GSM1', 'GSM2'] }] }, text: 'GSE1（组 2条GSM样本记录）' };
    await button.click();
    assert.deepEqual(train.rowsEl.querySelectorAll('input[data-role="base"],input[data-role="extra"]').map(i => i.value), [next.text, 'GSE10（手工内容）', otherTrain.text]);
    assert.deepEqual(studioState.datasetSelections.get('tpl'), [otherTrain, unrelated, next]);
    assert.equal(validation.rowsEl.querySelector('input').value, unrelated.text);
    next = { selection: { ...old.selection, groups: [{ label: '组', sampleIds: ['GSM3', 'GSM4'] }] }, text: next.text };
    await button.click();
    assert.deepEqual(studioState.datasetSelections.get('tpl'), [otherTrain, unrelated, next]);
    assert.deepEqual(train.rowsEl.querySelectorAll('input[data-role="base"],input[data-role="extra"]').map(i => i.value), [next.text, 'GSE10（手工内容）', otherTrain.text]);
    train.rowsEl.querySelector('input').value = 'GSE1（用户手工改写）';
    next = { ...next, text: 'GSE1（新方案）' };
    await button.click();
    assert.equal(train.rowsEl.querySelector('input').value, 'GSE1（用户手工改写）');
    assert.notEqual(studioState.datasetSelections.get('tpl').at(-1).text, next.text);
    assert.match(notices.at(-1), /手动编辑/);
  } finally { restoreDoc(); }
});

test('确认GSE1不会把已有GSE10误认为同一数据集', async () => {
  const { makeEl } = installFakeDom();
  const train = buildGroupDom(makeEl, { groupKey: '[训练集]', rows: [{ text: 'GSE10（原有）', role: 'base' }] });
  const studioState = { selectedId: 'tpl', templateRevision: 1, datasetSelections: new Map() };
  const record = { gse: 'GSE1' }, button = makeEl({ tag: 'button' });
  const selection = { selection: { gse: 'GSE1', targetKey: '[训练集]', groups: [{ label: '组', sampleIds: ['GSM1'] }] }, text: 'GSE1（组 1条GSM样本记录）' };
  bindSurveyConfirmButton({ button, block: { templateId: 'tpl', targets: [{ key: '[训练集]' }] }, templateRevision: 1, getResults: () => [record], rowEls: new Map([[record, { dataset: { pick: '[训练集]' } }]]), needs: {}, needText: '肺癌', surveyInput: { values: {}, needText: '肺癌' }, strategy: {}, close: () => {}, dialogController: new AbortController(), studioState, reviewController: { open: async () => ({}) }, promptReview: async () => selection, notify: () => {} });
  try {
    await button.click();
    assert.deepEqual(train.rowsEl.querySelectorAll('input[data-role="base"],input[data-role="extra"]').map(i => i.value), ['GSE10（原有）', selection.text]);
    assert.deepEqual(studioState.datasetSelections.get('tpl'), [selection]);
  } finally { restoreDoc(); }
});

test('DS⑩ datasetGroupValuesAll：3 行拼装文本只计 3，行序保留', () => {
  const { makeEl } = installFakeDom();
  buildGroupDom(makeEl, {
    groupKey: '[训练集]',
    rows: [
      { text: 'GSE38959（人，T1，G1，转录组）', role: 'base' },
      { text: 'GSE65194（人，T2，G2，转录组）', role: 'extra' },
      { text: 'GSE161529（人，T3，G3，单细胞转录组）', role: 'extra' },
    ],
  });
  const all = datasetGroupValuesAll();
  assert.deepEqual(
    all['[训练集]'],
    [
      'GSE38959（人，T1，G1，转录组）',
      'GSE65194（人，T2，G2，转录组）',
      'GSE161529（人，T3，G3，单细胞转录组）',
    ],
    '行文本逐字收集、行序=base+extras'
  );
});

test('DS⑪ 空主输入不计（空行不计语义保留）', () => {
  const { makeEl } = installFakeDom();
  buildGroupDom(makeEl, {
    groupKey: '[训练集]',
    rows: [
      { text: 'GSE1（人，组织，分组，RNA-seq）', role: 'base' },
      { text: '', role: 'extra' },
    ],
  });
  const all = datasetGroupValuesAll();
  assert.equal(all['[训练集]'].length, 1, '空行按原语义不计');
  assert.deepEqual(all['[训练集]'], ['GSE1（人，组织，分组，RNA-seq）']);
});

/* ---------- 回填：字符串/条目对象双形 ---------- */

test('DS⑫ fillGroupRows：字符串逐字进主输入或新增行，永不写非数据集输入', () => {
  const { makeEl } = installFakeDom();
  const { rowsEl } = buildGroupDom(makeEl, {
    groupKey: '[训练集]',
    rows: [{ text: '', role: 'base' }],
  });
  const filled = fillGroupRows('[训练集]', ['GSE176078（人，T，G，转录组）']);
  assert.equal(filled, 1, '回填 1 条');
  const mains = rowsEl.querySelectorAll('input[data-role="base"],input[data-role="extra"]');
  assert.deepEqual(
    mains.map((i) => i.value.trim()).filter(Boolean),
    ['GSE176078（人，T，G，转录组）'],
    '行文本逐字进主输入'
  );
  assert.equal(datasetGroupValuesAll()['[训练集]'].length, 1, '回填后条数=1');
});

test('DS⑬ 旧行保留 + 新拼装行新增（对象经 assembleDatasetRow 拼装）', () => {
  const { makeEl } = installFakeDom();
  const { rowsEl } = buildGroupDom(makeEl, {
    groupKey: '[训练集]',
    rows: [
      { text: 'GSE38959（人，T1，G1，转录组）', role: 'base' },
      { text: 'GSE000000002', role: 'extra' },
    ],
  });
  fillGroupRows('[训练集]', [
    { gse: 'GSE176078', species: '人', tissue: 'T', groups: 'G', seqType: '转录组' },
  ]);
  const mains = rowsEl.querySelectorAll('input[data-role="base"],input[data-role="extra"]');
  assert.deepEqual(
    mains.map((i) => i.value.trim()).filter(Boolean),
    [
      'GSE38959（人，T1，G1，转录组）',
      'GSE000000002',
      'GSE176078（人，T，G，转录组）',
    ],
    '旧行两条保留原序，新条目拼装后新增一行'
  );
  assert.equal(rowsEl.querySelectorAll('.ds-row').length, 3, '共 3 行：旧行 2 + 新行 1');
});

/* ---------- 既有语义回归：回填去重与顺序 ---------- */

test('DS⑭ planSurveyFill 去重与顺序不变（拼装文本口径）', () => {
  const plan = planSurveyFill(
    [
      { gse: 'GSE1', pick: 'train' },
      { gse: 'GSE2', pick: 'train' },
      { gse: 'GSE1', pick: 'train' },
      { gse: 'GSE3', pick: 'val' },
    ],
    { groups: { train: '[训练集]', val: '[验证集]' }, existing: { '[训练集]': ['GSE0'] } }
  );
  assert.deepEqual(
    plan['[训练集]'],
    ['GSE1', 'GSE2'],
    '同轮重复去重 + existing 去重 + 顺序保留（无元数据条目 → 拼装=编号）'
  );
  assert.deepEqual(plan['[验证集]'], ['GSE3'], '验证集组独立归集');
});
