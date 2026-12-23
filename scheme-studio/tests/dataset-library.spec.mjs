import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatasetLibrary } from '../dataset-library.mjs';
import { importArchive } from '../scripts/import-dataset-preferred.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';

function zip(name, content) {
  const n = Buffer.from(name), data = Buffer.from(content), local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(n.length, 26); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
  central.writeUInt32LE(0x02014b50); central.writeUInt32LE(crc32(data), 16); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + n.length, 12); end.writeUInt32LE(local.length + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}
function fixture() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-test-')); }


test('verification persists with assigned id', () => {
  const db = openDatasetLibrary({ dbPath: ':memory:' });
  const reviewId = db.saveVerification({ gse: 'GSE123', status: 'partial' });
  assert.equal(typeof reviewId, 'string');
  assert.deepEqual(db.getVerification(reviewId), { gse: 'GSE123', status: 'partial', reviewId });
  db.close();
});

test('adoption survives reopen, retries and SQL injection', () => {
  const dir = fixture(), dbPath = path.join(dir, 'library.sqlite');
  let db = openDatasetLibrary({ dbPath });
  const scheme = { gse: 'GSE123', targetKey: "x'); DROP TABLE adoptions;--", reviewId: 'r', optionId: 'o', groups: [{ label: 'a', sampleIds: ['GSM123'] }], userEdited: true, riskAcknowledged: true };
  assert.deepEqual(db.saveAdoptedSchemes({ generationId: 'g', templateId: 't', schemes: [scheme] }), { saved: 1, skipped: 0 });
  assert.deepEqual(db.saveAdoptedSchemes({ generationId: 'g', templateId: 't', schemes: [scheme] }), { saved: 0, skipped: 1 });
  db.close(); db = openDatasetLibrary({ dbPath });
  assert.equal(db.getAdoptedSchemes('GSE123')[0].targetKey, scheme.targetKey);
  assert.deepEqual(db.getAdoptedSchemes("GSE123' OR 1=1 --"), []);
  db.close();
});

test('reject traversal without writing datasets', () => {
  const dir = fixture(), archive = path.join(dir, 'archive.zip');
  fs.writeFileSync(archive, zip('../evil.json', '{}'));
  assert.throws(() => importArchive({ archive, dbPath: path.join(dir, 'd.db'), reportPath: path.join(dir, 'report.json') }), /unsafe zip path/);
});

test('import retains source fields and survives reimport without altering adoptions', () => {
  const dir = fixture(), archive = path.join(dir, 'a.zip'), dbPath = path.join(dir, 'd.db'), reportPath = path.join(dir, 'report.json');
  const source = { gse_id: 'GSE123', series_title: 'title', group_info: [{ gsm: 'GSM123', 'group_ab**': 'A', 'has_clinical_info**': 'F', extra: 'keep' }, { gsm: 'GSM124', 'group_ab**': '', 'has_survival_info**': 'T' }] };
  fs.writeFileSync(archive, zip('x/GSE123_group_info.json', JSON.stringify(source)));
  let report = importArchive({ archive, dbPath, reportPath }); assert.equal(report.uniqueGse, 1);
  let db = openDatasetLibrary({ dbPath }); const record = db.get('GSE123');
  assert.equal(record.samples[0].clinical, false); assert.equal(record.samples[1].prognosis, true); assert.equal(record.samples[0].attributes.extra, 'keep');
  assert.deepEqual(record.groupOptions[0].excludedSampleIds, ['GSM124']);
  assert.equal(record.groupOptions[0].publicationSupported, false);
  db.saveAdoptedSchemes({ generationId: 'g', schemes: [{ gse: 'GSE123', groups: [] }] }); db.close();
  report = importArchive({ archive, dbPath, reportPath }); assert.equal(report.uniqueGse, 1);
  db = openDatasetLibrary({ dbPath }); assert.equal(db.getAdoptedSchemes('GSE123').length, 1); db.close();
});

test('damaged ZIP data is isolated', () => {
  const dir = fixture(), archive = path.join(dir, 'a.zip');
  const bytes = zip('GSE123.json', '{}'); bytes[30 + Buffer.byteLength('GSE123.json')] ^= 1; fs.writeFileSync(archive, bytes);
  const report = importArchive({ archive, dbPath: path.join(dir, 'd.db'), reportPath: path.join(dir, 'r.json') });
  assert.equal(report.invalidJson, 1); assert.match(report.quarantined[0].detail, /integrity/);
});

test('quarantine malformed sample fields without importing', () => {
  const dir = fixture(), archive = path.join(dir, 'a.zip'), dbPath = path.join(dir, 'd.db'), reportPath = path.join(dir, 'r.json');
  fs.writeFileSync(archive, zip('GSE123_group_info.json', JSON.stringify({ gse_id: 'GSE123', group_info: [{ gsm: 'NOTGSM' }] })));
  const report = importArchive({ archive, dbPath, reportPath });
  assert.equal(report.validJson, 1); assert.equal(report.uniqueGse, 0); assert.equal(report.quarantined[0].reason, 'invalid-gsm');
});

test('without successful generation call no adoption is created', () => {
  const db = openDatasetLibrary({ dbPath: ':memory:' });
  assert.deepEqual(db.getAdoptedSchemes('GSE123'), []); db.close();
});
