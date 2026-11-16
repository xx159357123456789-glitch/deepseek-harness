import type { DatabaseSync } from 'node:sqlite'
import type { KbStore, KbDailyRecord, KbSourceRecord } from '@deepseek-ai/dsh-kb-source-store'
import { probeFtsAvailability } from './fts-availability.ts'
import { searchKnowledge, formatSearchHits, type KbSearchHit, type KbSearchResult } from './search.ts'
import { parseQuery, tokenizeDocument, MIN_TRIGRAM_QUERY_LENGTH, type KbParsedQuery } from './tokenize.ts'

/**
 * Index writer and reindex for the KB full-text corpus (M3 task A). One FTS
 * row per interpreted daily record; the immutable snapshot text is indexed so
 * claims stay locatable against it. Indexing is idempotent per record: a
 * re-run deletes and re-inserts the record's row.
 * @module index-store
 */

export { formatSearchHits, searchKnowledge, probeFtsAvailability, parseQuery, tokenizeDocument, MIN_TRIGRAM_QUERY_LENGTH }
export type { KbSearchHit, KbSearchResult, KbParsedQuery }

/** What one corpus row is built from. */
export interface KbIndexInput {
  readonly record: KbDailyRecord
  readonly source: KbSourceRecord
  /** The immutable snapshot text (already stored; pass `store.readSnapshot`). */
  readonly snapshotText: string
}

/** Index (or re-index) one interpreted record. Deletes the prior row first. */
export function indexRecord(db: DatabaseSync, input: KbIndexInput): void {
  const { record, source, snapshotText } = input
  db.prepare('DELETE FROM kb_fts WHERE record_id = ?').run(record.recordId)
  db.prepare(`
    INSERT INTO kb_fts (title, interpretation, claims, snapshot, topics, source_id, record_id, date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    source.title,
    record.interpretation,
    record.keyClaims.map(claim => `${claim.claim} ${claim.locator}`).join('\n'),
    snapshotText,
    record.topics.join(' '),
    record.sourceId,
    record.recordId,
    record.createdAt.slice(0, 10),
  )
}

/**
 * Rebuild the corpus rows for one UTC date from the store (no model calls).
 * Reads the interpreted records and their immutable snapshots and rewrites
 * each row. The natural backfill for records ingested before the retrieval
 * layer existed, and for after a tokenizer change.
 * @returns the number of rows (re)written.
 */
export function reindexDate(store: KbStore, date: string): number {
  const db = store.database
  let count = 0
  for (const record of store.listDailyRecordsByDate(date)) {
    const source = store.getSource(record.sourceId)
    if (source === null) continue
    indexRecord(db, { record, source, snapshotText: store.readSnapshot(record.sourceId, source.snapshotId) })
    count += 1
  }
  return count
}
