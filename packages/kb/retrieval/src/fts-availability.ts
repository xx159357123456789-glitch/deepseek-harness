import { DatabaseSync } from 'node:sqlite'

/**
 * Runtime availability probe for the SQLite FTS5 `trigram` tokenizer. The
 * retrieval design fixes trigram as the primary CJK path and a LIKE scan as
 * the short-term fallback, so whether the tokenizer exists decides the index
 * shape at open time — probed once per process, never assumed.
 * @module fts-availability
 */

export interface FtsAvailability {
  /** FTS5 virtual tables are compiled in. */
  readonly fts5: boolean
  /** The trigram tokenizer is available on FTS5 tables. */
  readonly trigram: boolean
  /** SQLite engine version string from the runtime. */
  readonly sqliteVersion: string
}

/** True when the engine supports the FTS5 trigram tokenizer this design needs. */
export function probeFtsAvailability(db: DatabaseSync): FtsAvailability {
  let fts5 = false
  let trigram = false
  try {
    db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts_probe USING fts5(body)')
    fts5 = true
    db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts_probe_trigram USING fts5(body, tokenize = \'trigram\')')
    trigram = true
  } catch {
    // Missing FTS5 or trigram keeps the boolean false; callers own the fallback.
  } finally {
    try { db.exec('DROP TABLE IF EXISTS kb_fts_probe') } catch { /* probe table absent */ }
    try { db.exec('DROP TABLE IF EXISTS kb_fts_probe_trigram') } catch { /* probe table absent */ }
  }
  const version = db.prepare('SELECT sqlite_version() AS v').get() as { v: string }
  return { fts5, trigram, sqliteVersion: version.v }
}
