import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMatches } from '../geo-search.mjs';
import { runGeoSurvey } from '../geo-survey.mjs';
import { surveyConstraints } from '../survey-constraints.mjs';
import { needsRiskAcknowledgement } from '../dataset-review-ui.js';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('否定和不限条件不变成要求，混合正反条件独立', async () => {
  for (const phrase of ['不要求预后', '预后信息不限', '不需要临床信息']) {
    const c = surveyConstraints({}, phrase);
    assert.equal(c.hasClinical, false); assert.equal(c.hasPrognosis, false);
    assert.equal(needsRiskAcknowledgement({ status: 'verified', metadata: {}, risks: [] }, phrase), false);
  }
  assert.deepEqual(surveyConstraints({}, '不要求预后，但需要临床信息'), { hasClinical: true, hasPrognosis: false, tissue: '' });
  assert.deepEqual(surveyConstraints({}, '有预后，不需要临床信息'), { hasClinical: false, hasPrognosis: true, tissue: '' });
  const dir = mkdtempSync(path.join(tmpdir(), 'negative-survey-'));
  const index = path.join(dir, 'geo.jsonl');
  writeFileSync(index, JSON.stringify({ gse: 'GSE1', diseaseKeywords: ['肺癌'], seqType: 'array', hasPrognosis: false }));
  try {
    for (const needText of ['肺癌，不要求预后', '肺癌，预后信息不限', '肺癌，不需要临床信息']) {
      const result = await runGeoSurvey({ needText, geoPath: index, llmFactory: () => ({ chat: async () => { throw Error('offline'); } }) });
      assert.deepEqual(result.results.map(r => r.gse), ['GSE1']);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('临床、预后和组织条件在配额之前共同筛选', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ gse: `GSE${i + 1}`, diseaseKeywords: ['sepsis'], hasClinical: true, hasPrognosis: false, tissue: 'blood', seqType: 'bulk RNA-seq' }));
  rows.push({ gse: 'GSE21', diseaseKeywords: ['sepsis'], hasClinical: true, hasPrognosis: true, tissue: 'blood', seqType: 'bulk RNA-seq' });
  const lines = rows.map(JSON.stringify);
  const result = await collectMatches(() => lines.values(), 'sepsis', 1, { sampleType: 'bulk', hasClinical: true, hasPrognosis: true, tissue: 'blood' });
  assert.deepEqual(result.results.map(r => r.gse), ['GSE21']);
});

test('降级检索不把预后拼进疾病词，精选补全后再筛选', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-constraints-'));
  const index = path.join(dir, 'geo.jsonl');
  const rows = [{ gse: 'GSE1', diseaseKeywords: ['肺腺癌'], disease: '肺腺癌', seqType: 'bulk RNA-seq', hasClinical: true, hasPrognosis: false, tissue: '肺' }, { gse: 'GSE2', diseaseKeywords: ['肺腺癌'], disease: '肺腺癌', seqType: 'bulk RNA-seq', hasClinical: true, hasPrognosis: true, tissue: '肺' }];
  writeFileSync(index, rows.map(JSON.stringify).join('\n'));
  try {
    const result = await runGeoSurvey({ values: { 疾病: '肺腺癌' }, needText: '肺腺癌，有临床信息，有预后', geoPath: index, sampleType: 'bulk', curatedEntries: rows.map(r => ({ gse: r.gse, diseases: ['肺腺癌'], seqType: 'bulk RNA-seq', tissue: '肺' })), llmFactory: () => ({ chat: async () => { throw new Error('offline'); } }) });
    assert.deepEqual(result.results.map(r => r.gse), ['GSE2']);
    assert.equal(result.results[0].hasPrognosis, true);
    const noField = await runGeoSurvey({ needText: '肺腺癌，有临床信息，有预后', geoPath: index, sampleType: 'bulk', llmFactory: () => ({ chat: async () => { throw new Error('offline'); } }) });
    assert.deepEqual(noField.results.map(r => r.gse), ['GSE2']);
    writeFileSync(index, [...rows, { gse: 'GSE3', diseaseKeywords: ['肺癌'], disease: '肺癌', seqType: 'bulk RNA-seq', hasClinical: true, hasPrognosis: true, tissue: '肺' }].map(JSON.stringify).join('\n'));
    const ai = await runGeoSurvey({ values: { 疾病: '肺腺癌' }, needText: '有预后', geoPath: index, sampleType: 'bulk', llmFactory: () => ({ chat: async () => '{"keywords":["肺癌"],"diseaseTerms":["肺癌"]}' }), maxRounds: 1 });
    assert.ok(!ai.results.some(r => r.gse === 'GSE3'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('用户三条原话按疾病、临床、预后、组织和测序类型共同粗筛', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-sentences-'));
  const index = path.join(dir, 'geo.jsonl');
  const rows = [
    { gse: 'GSE1', diseaseKeywords: ['肺癌'], disease: '肺癌', hasPrognosis: true, tissue: '肺', seqType: 'bulk RNA-seq' },
    { gse: 'GSE2', diseaseKeywords: ['肺癌'], disease: '肺癌', hasPrognosis: false, tissue: '肺', seqType: 'bulk RNA-seq' },
    { gse: 'GSE3', diseaseKeywords: ['脓毒症'], disease: '脓毒症', clinical: '是，包含年龄性别', seqType: 'bulk RNA-seq' },
    { gse: 'GSE4', diseaseKeywords: ['脓毒症'], disease: '脓毒症', hasClinical: false, seqType: 'bulk RNA-seq' },
    { gse: 'GSE5', diseaseKeywords: ['肺腺癌'], disease: '肺腺癌', hasPrognosis: true, tissue: '肺', seqType: 'bulk RNA-seq' },
    { gse: 'GSE6', diseaseKeywords: ['肺腺癌'], disease: '肺腺癌', hasPrognosis: true, tissue: '血', seqType: 'bulk RNA-seq' },
    { gse: 'GSE7', diseaseKeywords: ['肺腺癌'], disease: '肺腺癌', hasPrognosis: true, tissue: '肺', seqType: 'scRNA-seq' },
  ];
  writeFileSync(index, rows.map(JSON.stringify).join('\n'));
  const run = needText => runGeoSurvey({ needText, geoPath: index, llmFactory: () => ({ chat: async () => { throw new Error('offline'); } }) });
  try {
    assert.deepEqual((await run('肺癌，有预后')).results.map(r => r.gse), ['GSE1']);
    assert.deepEqual((await run('脓毒症 有临床信息')).results.map(r => r.gse), ['GSE3']);
    assert.deepEqual((await run('肺腺癌，肺，预后数据，转录组')).results.map(r => r.gse), ['GSE5']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
