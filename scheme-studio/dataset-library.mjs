import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

export function openDatasetLibrary({ dbPath }) {
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS datasets(gse TEXT PRIMARY KEY, title TEXT NOT NULL, record TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS verifications(id TEXT PRIMARY KEY, record TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS adoptions(id TEXT PRIMARY KEY, gse TEXT NOT NULL, generation_id TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(generation_id,id));`);
  const parse = row => row ? JSON.parse(row.record) : null;
  return {
    get(gse) { return parse(db.prepare('SELECT record FROM datasets WHERE gse=?').get(gse)); },
    list({ query = '', limit = 50 } = {}) {
      const n = Math.max(0, Math.min(1000, Number.isFinite(Number(limit)) ? Math.trunc(Number(limit)) : 50));
      return db.prepare('SELECT gse,title,record FROM datasets WHERE instr(lower(gse),lower(?)) OR instr(lower(title),lower(?)) ORDER BY gse LIMIT ?').all(String(query), String(query), n).map(row => { const r = JSON.parse(row.record); return { gse: row.gse, title: row.title, totalSamples: r.totalSamples, source: r.source }; });
    },
    saveVerification(review) {
      const reviewId = randomUUID();
      db.prepare('INSERT INTO verifications VALUES (?,?)').run(reviewId, JSON.stringify({ ...review, reviewId }));
      return reviewId;
    },
    getVerification(reviewId) { return parse(db.prepare('SELECT record FROM verifications WHERE id=?').get(reviewId)); },
    saveAdoptedSchemes({ generationId, templateId, schemes }) {
      if (typeof generationId !== 'string' || !generationId || !Array.isArray(schemes)) throw new Error('generationId and schemes required');
      let saved = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const scheme of schemes) {
          if (!/^GSE\d+$/.test(scheme.gse) || !Array.isArray(scheme.groups)) throw new Error('invalid adopted scheme');
          const content = JSON.stringify(canonical({ generationId, templateId: templateId ?? null, scheme }));
          const id = createHash('sha256').update(content).digest('hex');
          const record = JSON.stringify({ ...scheme, generationId, templateId, adoptedAt: new Date().toISOString(), source: 'user-adopted' });
          saved += Number(db.prepare('INSERT OR IGNORE INTO adoptions VALUES (?,?,?,?)').run(id, scheme.gse, generationId, record).changes);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return { saved, skipped: schemes.length - saved };
    },
    getAdoptedSchemes(gse) { return db.prepare('SELECT record FROM adoptions WHERE gse=? ORDER BY rowid').all(gse).map(parse); },
    close() { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close(); },
  };
}
