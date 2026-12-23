import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { paramCellsOf, gateState } from '../app.js';
import { FIELD_CONTRACTS } from '../field-contracts.js';
import { parseZip, generateDocx } from '../generate.mjs';
import { createMrCatalog } from '../mr-catalog.mjs';
import { MR_MARKER, GTEX_MARKER, formatMrPicks, formatGtexSelection } from '../mr-fields.js';
const manifest = JSON.parse(fs.readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url)));
const templateBytes = t => fs.readFileSync(new URL('../../assets/scheme/templates/' + t.relativePath, import.meta.url));
const textOf = bytes => parseZip(bytes).filter(e => /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)).map(e => e.data.toString().replace(/<[^>]+>/g, '').replaceAll('&apos;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')).join('\n');
const documentParagraphsOf = bytes => {
  const xml = parseZip(bytes).find(e => e.name === 'word/document.xml').data.toString();
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)].map(([, paragraph]) => paragraph.replace(/<[^>]+>/g, '').replaceAll('&apos;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
};
const mrId = '孟德尔+转录组/7+ 转录组MR';

test('nine prior unresolved templates remain HOLD without hiding their baseline availability', () => {
  const checklist = JSON.parse(fs.readFileSync(new URL('../field-template-checklist.json', import.meta.url)));
  assert.equal(checklist.templates.filter(t => t.status === 'HOLD').length, 9);
  for (const id of ['14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习', '14DAY/14天文献计量学1档2.8w', '14DAY/14天文献计量学2档4.8w', '14DAY/3+肿瘤转录组+AlphaFold 3方案-14DAY']) {
    const entry = checklist.templates.find(t => t.id === id);
    assert.equal(entry.status, 'HOLD'); assert.ok(entry.inheritedHoldReason); assert.ok(manifest.some(t => t.id === id));
  }
  assert.equal(checklist.templates.find(t => t.id === mrId).status, 'ready-for-independent-review');
  assert.equal(checklist.templates.find(t => t.id.includes('FAERS')).status, 'ready-for-independent-review');
});

test('all 54 templates expose exactly their declared fields, authoritative hints and distinct form keys', () => {
  assert.equal(manifest.length, 54);
  for (const t of manifest) {
    const cells = paramCellsOf(t);
    assert.deepEqual(Object.keys(FIELD_CONTRACTS[t.id].fields).sort(), cells.map(c => c.param).sort(), t.id);
    assert.equal(new Set(cells.map(c => c.param)).size, cells.length, t.id);
    for (const c of cells) { assert.ok(c.authority, `${t.id} ${c.param}`); assert.ok(c.hint, `${t.id} ${c.param}`); }
  }
});

test('MR and TCGA fields do not advertise GEO research; unknown identifiers stay manual HOLD', () => {
  for (const t of manifest) for (const c of paramCellsOf(t)) {
    if (c.param === '[数据集]' && (t.id.startsWith('转录组/肿瘤/') || /MR/.test(c.name))) assert.equal(c.survey, false, t.id);
    if (['[id]', '[pmid]'].includes(c.param)) { assert.equal(c.aiDraft, false); assert.equal(c.survey, false); assert.match(c.hint, /待确认|复制/); }
  }
  const cells = paramCellsOf(manifest.find(t => t.id === mrId));
  assert.equal(cells.find(c => c.param === MR_MARKER).survey, false);
  assert.equal(cells.find(c => c.param === GTEX_MARKER).aiDraft, false);
  assert.equal(cells.find(c => c.param === '[转录组数据集]').survey, true);
});

test('FAERS trade name and generic name fill different Word locations without sharing the drug English field', () => {
  const t = manifest.find(t => t.id.includes('FAERS'));
  const cells = paramCellsOf(t);
  const values = { 药物: '合成药物', '[药物英文名]': 'Drug English 0007', '[商品名]': 'Trade 0012', '[通用名]': 'Generic 0034' };
  assert.deepEqual(cells.map(c => c.param).sort(), Object.keys(values).sort());
  for (const c of cells) assert.equal(c.aiDraft, false);
  const text = textOf(generateDocx(templateBytes(t), t, values));
  assert.ok(text.includes('药物：合成药物Drug English 0007'));
  assert.ok(text.includes('商品名Trade 0012和通用名Generic 0034'));
  assert.doesNotMatch(text, /\[(英文名|药物英文名|商品名|通用名)\]/);
  assert.equal(gateState(cells, cells.map(c => values[c.param])).canGenerate, true);
});

test('network-pharmacology templates require a manual drug-English value only at the definition', () => {
  const targets = [
    { id: '14DAY/202507-3+网络药理学+分子对接', suffix: '3' },
    { id: '14DAY/202507-5+非肿瘤-网络药理学+WGCNA+机器学习', suffix: '5' },
  ];
  for (const { id, suffix } of targets) {
    const template = manifest.find(candidate => candidate.id === id);
    assert.ok(template, id);
    const contract = FIELD_CONTRACTS[id].fields['药物_英文'];
    assert.equal(contract.label, '药物英文名');
    assert.match(contract.authority, /用户手动核对/);
    assert.match(contract.hint, /手动核对/);
    assert.match(contract.hint, /疾病\/表型英文/);
    assert.match(contract.hint, /FAERS/);
    assert.equal(contract.aiDraft, false);
    assert.equal(contract.survey, false);

    const cells = paramCellsOf(template);
    const englishCell = cells.find(cell => cell.param === '药物_英文');
    assert.ok(englishCell, id);
    assert.equal(englishCell.displayName, '药物英文名');
    assert.equal(englishCell.aiDraft, false);
    assert.equal(englishCell.survey, false);
    const emptyValues = cells.map(cell => cell.param === '药物_英文' ? '' : `Ready-${suffix}`);
    const emptyState = gateState(cells, emptyValues);
    assert.equal(emptyState.canGenerate, false);
    assert.ok(emptyState.missing.includes(englishCell.name));

    const values = Object.fromEntries(cells.map((cell, index) => [
      cell.param,
      cell.param === '药物' ? `DrugChinese-${suffix}` : cell.param === '药物_英文' ? `NetpharmEnglish-${suffix}` : `Exact-${suffix}-${index}`,
    ]));
    assert.equal(gateState(cells, cells.map(cell => values[cell.param])).canGenerate, true);
    const paragraphs = documentParagraphsOf(generateDocx(templateBytes(template), template, values));
    const englishValue = values['药物_英文'];
    const text = paragraphs.join('\n');
    assert.equal(paragraphs[6], `药物：${values['药物']}（${englishValue}）`);
    assert.equal(text.split(englishValue).length - 1, 1);
    assert.doesNotMatch(text, /\{\{(?:药物|药物_英文)\}\}/);
  }
});

test('every template generates from form values with exact identifiers and no declared markers remaining', () => {
  const catalog = createMrCatalog();
  const picks = [catalog.search({ source: 'ebi', query: 'GCST009373' }).results[0], catalog.search({ source: 'finngen', query: 'AB1TUBERCU_MILIARY' }).results[0]];
  for (const t of manifest) {
    const cells = paramCellsOf(t);
    const values = Object.fromEntries(cells.map((c, i) => [c.param, c.param === MR_MARKER ? formatMrPicks(picks) : c.param === GTEX_MARKER ? formatGtexSelection(['Whole Blood', 'Liver'], catalog.tissues()) : `Exact-000${i}-A`]));
    const text = textOf(generateDocx(templateBytes(t), t, values));
    for (const c of cells) {
      assert.ok(text.includes(values[c.param]), `${t.id} ${c.param}`);
      assert.ok(!text.includes(c.param.startsWith('[') ? c.param : `{{${c.param}}}`), `${t.id} ${c.param}`);
    }
    assert.equal(gateState(cells, cells.map(c => values[c.param])).canGenerate, true, t.id);
  }
});

test('manifest hashes match the readiness checklist and drug English appears only in the approved templates', () => {
  const checklist = JSON.parse(fs.readFileSync(new URL('../field-template-checklist.json', import.meta.url)));
  assert.equal(checklist.templates.length, manifest.length);
  const targetIds = [
    '14DAY/202507-3+网络药理学+分子对接',
    '14DAY/202507-5+非肿瘤-网络药理学+WGCNA+机器学习',
  ].sort();
  assert.deepEqual(manifest.filter(template => template.curlyVars.includes('药物_英文')).map(template => template.id).sort(), targetIds);
  for (const template of manifest) {
    const bytes = templateBytes(template);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const entry = checklist.templates.find(candidate => candidate.id === template.id);
    assert.ok(entry, template.id);
    assert.equal(sha, template.sha256, template.id);
    assert.equal(sha, entry.sha256, template.id);
    assert.equal(bytes.length, template.bytes, template.id);
    assert.equal(entry.template, template.relativePath, template.id);
  }
  for (const id of targetIds) {
    const entry = checklist.templates.find(candidate => candidate.id === id);
    assert.equal(entry.status, 'ready-for-independent-review', id);
  }
});
