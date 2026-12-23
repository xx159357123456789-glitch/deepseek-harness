import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDatasetLibrary } from '../dataset-library.mjs';

const MAX_ENTRY = 32 * 1024 * 1024, MAX_TOTAL = 1024 * 1024 * 1024;
function entries(buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) if (buffer.readUInt32LE(i) === 0x06054b50 && i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) { end = i; break; }
  if (end < 0 || buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) throw Error('invalid zip directory');
  const count = buffer.readUInt16LE(end + 10), size = buffer.readUInt32LE(end + 12), start = buffer.readUInt32LE(end + 16);
  if (start + size !== end || count === 65535) throw Error('invalid or zip64 directory');
  const result = []; let p = start, total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || buffer.readUInt32LE(p) !== 0x02014b50) throw Error('invalid central header');
    const flags = buffer.readUInt16LE(p + 8), method = buffer.readUInt16LE(p + 10), crc = buffer.readUInt32LE(p + 16), compressed = buffer.readUInt32LE(p + 20), length = buffer.readUInt32LE(p + 24), nl = buffer.readUInt16LE(p + 28), el = buffer.readUInt16LE(p + 30), cl = buffer.readUInt16LE(p + 32), offset = buffer.readUInt32LE(p + 42);
    if (p + 46 + nl + el + cl > end) throw Error('invalid directory length');
    const name = buffer.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + el + cl;
    if (!name || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').some(s => s === '..' || s === '.')) throw Error(`unsafe zip path: ${name}`);
    total += length; if (length > MAX_ENTRY || total > MAX_TOTAL) throw Error('zip size limit');
    if (flags & 1 || ![0, 8].includes(method)) throw Error('unsupported zip entry');
    if (offset + 30 > start || buffer.readUInt32LE(offset) !== 0x04034b50) throw Error('invalid local header');
    const localNameLen = buffer.readUInt16LE(offset + 26), localExtraLen = buffer.readUInt16LE(offset + 28);
    if (buffer.toString('utf8', offset + 30, offset + 30 + localNameLen) !== name) throw Error('zip name mismatch');
    const dataOffset = offset + 30 + localNameLen + localExtraLen;
    if (dataOffset + compressed > start) throw Error('invalid zip data');
    result.push({ name, length, data() { const raw = buffer.subarray(dataOffset, dataOffset + compressed); const out = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : Buffer.from(raw); if (out.length !== length || zlib.crc32(out) !== crc) throw Error('zip integrity mismatch'); return out; } });
  }
  if (p !== end) throw Error('invalid directory size');
  return result;
}
const flag = v => v === true || String(v).toUpperCase() === 'T' ? true : v === false || String(v).toUpperCase() === 'F' ? false : null;
function normalize(raw, member) {
  const gse = raw.gse_id;
  if (typeof gse !== 'string' || !/^GSE\d+$/.test(gse)) throw Error('invalid-gse');
  if (path.posix.basename(member).match(/^(GSE\d+)(?:_|\.)/i)?.[1] !== gse) throw Error('filename-mismatch');
  if (!Array.isArray(raw.group_info)) throw Error('missing-group-info');
  const seen = new Set();
  const samples = raw.group_info.map(s => {
    if (!s || typeof s !== 'object' || typeof s.gsm !== 'string' || !/^GSM\d+$/.test(s.gsm)) throw Error('invalid-gsm');
    if (seen.has(s.gsm)) throw Error('duplicate-gsm'); seen.add(s.gsm);
    return { gsm: s.gsm, title: s.title ?? '', organism: s.organism ?? '', sourceName: s.source_name ?? '', tissue: s.tissue ?? '', platformId: s.platform_id ?? '', groupLabel: s['group**'] ?? '', groupCode: s['group_ab**'] ?? '', clinical: flag(s['has_clinical_info**']), prognosis: flag(s['has_survival_info**']), attributes: s };
  });
  const groupOptions = [];
  for (const [key, label] of [['group_ab**','离线分组代码'], ['group**','离线分组标签']]) {
    const groups = new Map(), excludedSampleIds = [];
    for (const s of samples) { const v = s.attributes[key]; if (typeof v !== 'string' || !v.trim()) { excludedSampleIds.push(s.gsm); continue; } const val = v.trim(); if (!groups.has(val)) groups.set(val, []); groups.get(val).push(s.gsm); }
    if (groups.size) groupOptions.push({ id: `offline:${key}`, label, groups: [...groups].map(([label, sampleIds]) => ({ label, sampleIds })), excludedSampleIds, source: 'offline-import', evidence: [], publicationSupported: false, recommended: false });
  }
  return { gse, title: raw.series_title ?? '', totalSamples: samples.length, samples, groupOptions, originalPmids: raw.pubmed_id ?? [], citingPmids: raw.cited_by_pmids ?? [], platforms: raw.platforms ?? {}, source: { type: 'offline-import', member }, original: raw };
}
export function importArchive({ archive, dbPath, reportPath }) {
  const paths = [archive, dbPath, reportPath].map(p => path.resolve(p).toLowerCase());
  if (new Set(paths).size !== 3) throw Error('archive, database and report must be different files');
  const bytes = fs.readFileSync(archive), members = entries(bytes);
  const library = openDatasetLibrary({ dbPath }); library.close();
  const db = new DatabaseSync(dbPath); db.exec('PRAGMA journal_mode=WAL; BEGIN IMMEDIATE');
  const report = { archive, archiveSha256: createHash('sha256').update(bytes).digest('hex'), members: members.length, jsonMembers: 0, validJson: 0, invalidJson: 0, uniqueGse: 0, duplicates: 0, samples: 0, options: 0, quarantined: [] };
  const inserted = new Set(), put = db.prepare('INSERT INTO datasets(gse,title,record) VALUES (?,?,?) ON CONFLICT(gse) DO UPDATE SET title=excluded.title,record=excluded.record');
  try {
    for (const item of members) {
      if (!item.name.toLowerCase().endsWith('.json')) continue;
      report.jsonMembers++; let raw, originalJson;
      try { originalJson = item.data().toString('utf8'); raw = JSON.parse(originalJson); report.validJson++; } catch (error) { report.invalidJson++; report.quarantined.push({ member: item.name, reason: 'invalid-json-or-zip-data', detail: error.message }); continue; }
      try {
        const record = normalize(raw, item.name);
        record.originalJson = originalJson;
        if (inserted.has(record.gse)) { report.duplicates++; report.quarantined.push({ member: item.name, reason: 'duplicate-gse', gse: record.gse }); continue; }
        inserted.add(record.gse); put.run(record.gse, String(record.title), JSON.stringify(record)); report.uniqueGse++; report.samples += record.samples.length; report.options += record.groupOptions.length;
      } catch (error) { report.quarantined.push({ member: item.name, reason: error.message }); }
    }
    db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (error) { db.exec('ROLLBACK'); throw error; } finally { db.close(); }
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  return report;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), values = {};
  for (let i = 0; i < args.length; i += 2) { if (!['--archive','--db','--report'].includes(args[i]) || !args[i + 1]) throw Error('usage: --archive <path> --db <path> --report <path>'); values[args[i]] = args[i + 1]; }
  if (!values['--archive'] || !values['--db'] || !values['--report']) throw Error('usage: --archive <path> --db <path> --report <path>');
  console.log(JSON.stringify(importArchive({ archive: values['--archive'], dbPath: values['--db'], reportPath: values['--report'] })));
}
