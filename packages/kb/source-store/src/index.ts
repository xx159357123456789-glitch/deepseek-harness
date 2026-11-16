/**
 * `@deepseek-ai/dsh-kb-source-store`: SQLite persistence for the AI knowledge
 * assistant's source records, daily interpretation records, and run/usage
 * bookkeeping (handover document §6 contract, local-first milestone M2).
 *
 * The store registers nothing and provides no service; it is the pure
 * persistence layer the ingest pipeline and query entry compose.
 * @module @deepseek-ai/dsh-kb-source-store
 */

export { contentHash, detectPlatform, normalizeUrl, bilibiliBvId, KbNormalizeError } from './normalize.ts'
export { KB_SCHEMA_VERSION, openKbDatabase, resolveDataPaths, type KbDbPaths } from './db.ts'
export {
  KbStore,
  type KbDailyRecordInput,
  type KbRunInput,
  type KbRunStartResult,
  type KbSourceInput,
  type KbUpsertResult,
  type KbUsageInput,
} from './store.ts'
export type {
  KbAcquisitionMethod,
  KbCoverageState,
  KbDailyRecord,
  KbKeyClaim,
  KbRun,
  KbSourceRecord,
  KbSourceStatus,
  KbUsageRecord,
} from './types.ts'
