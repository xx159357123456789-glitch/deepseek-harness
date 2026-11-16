import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { contentHash, detectPlatform, normalizeUrl } from './normalize.ts'
import { openKbDatabase, type KbDbPaths } from './db.ts'
import type {
  KbAcquisitionMethod,
  KbCoverageState,
  KbDailyRecord,
  KbKeyClaim,
  KbRun,
  KbSourceRecord,
  KbSourceStatus,
  KbUsageRecord,
} from './types.ts'

/** Input for registering one fetched source version. */
export interface KbSourceInput {
  readonly urlOriginal: string
  readonly title: string
  /** Snapshot text; hashed and written to an immutable file. */
  readonly snapshotText: string
  readonly method: KbAcquisitionMethod
  readonly coverage?: number | null
  readonly coverageState?: KbCoverageState
  readonly status?: KbSourceStatus
  readonly failureStage?: string | null
  readonly failureNote?: string | null
  readonly durationSeconds?: number | null
  readonly language?: string | null
  readonly meta?: Record<string, unknown>
  /** ISO 8601 instant; defaults to now. Test seam for deterministic records. */
  readonly fetchedAt?: string
  /** Platform override; defaults to URL-derived detection. */
  readonly platform?: string
}

export interface KbUpsertResult {
  readonly source: KbSourceRecord
  /** True when an identical (URL, content hash) source already existed. */
  readonly reused: boolean
  /** True when the URL existed with different content and a new version opened. */
  readonly newVersion: boolean
  /** Absolute path of the immutable snapshot file. */
  readonly snapshotPath: string
}

export interface KbDailyRecordInput {
  readonly sourceId: string
  readonly sourceVersion: number
  readonly interpretation: string
  readonly keyClaims: readonly KbKeyClaim[]
  readonly topics?: readonly string[]
  readonly user?: string
  readonly origin?: string
  readonly coverageState?: KbCoverageState
  readonly createdAt?: string
}

export interface KbRunInput {
  readonly idempotencyKey: string
  readonly scope: string
  readonly startedAt?: string
}

export interface KbRunStartResult {
  readonly run: KbRun
  /** True when a completed run with the same key was reused (no new attempt). */
  readonly reused: boolean
}

export interface KbUsageInput {
  readonly runId: string
  readonly provider: string
  readonly kind: string
  readonly quantity: number
  readonly unit: string
  readonly accuracy?: 'actual' | 'estimated' | 'unknown'
  readonly currency?: string | null
  readonly costBasis?: string | null
  readonly recordedAt?: string
}

interface SourceRow {
  source_id: string
  url_original: string
  url_normalized: string
  platform: string
  title: string
  discovered_at: string
  fetched_at: string
  snapshot_id: string
  source_version: number
  content_hash: string
  method: string
  coverage: number | null
  coverage_state: string
  status: string
  failure_stage: string | null
  failure_note: string | null
  duration_seconds: number | null
  language: string | null
  meta: string
}

/**
 * The KB persistent store: sources with immutable snapshots, daily records,
 * runs with attempt bookkeeping, and usage events. All ids are deterministic
 * from content so a retried pipeline writes the same rows, not duplicates.
 */
export class KbStore {
  private readonly db: DatabaseSync
  private readonly paths: KbDbPaths
  private readonly rootDir: string

  constructor(dataDir: string) {
    const opened = openKbDatabase(dataDir)
    this.db = opened.db
    this.paths = opened.paths
    this.rootDir = dataDir
  }

  /**
   * The underlying SQLite connection (WAL mode, migrated to the current
   * schema). Sibling KB packages (retrieval, memory, tagging) own their own
   * tables in this one database and read store tables through SQL, so the
   * whole KB shares one persistent file and one schema version.
   */
  get database(): DatabaseSync {
    return this.db
  }

  /** The data root this store was opened on. */
  get dataDir(): string {
    return this.rootDir
  }

  /** Register one fetched source version with idempotent reuse semantics. */
  upsertSource(input: KbSourceInput): KbUpsertResult {
    const urlNormalized = normalizeUrl(input.urlOriginal)
    const platform = input.platform ?? detectPlatform(input.urlOriginal)
    const hash = contentHash(input.snapshotText)
    const fetchedAt = input.fetchedAt ?? new Date().toISOString()

    const existing = this.db
      .prepare('SELECT * FROM sources WHERE url_normalized = ? AND content_hash = ?')
      .get(urlNormalized, hash) as unknown as SourceRow | undefined
    if (existing !== undefined) {
      const snapshotPath = this.snapshotPath(existing.source_id, existing.snapshot_id)
      return { source: rowToSource(existing), reused: true, newVersion: false, snapshotPath }
    }

    const sameUrl = this.db
      .prepare('SELECT MAX(source_version) AS max_version FROM sources WHERE url_normalized = ?')
      .get(urlNormalized) as { max_version: number | null }
    const version = (sameUrl.max_version ?? 0) + 1
    const snapshotId = `snap-${createHash('sha256').update(`${urlNormalized}\n${hash}`).digest('hex').slice(0, 16)}`
    const sourceId = `src-${createHash('sha256').update(`${urlNormalized}\nv${version}`).digest('hex').slice(0, 16)}`
    const discoveredAt = this.firstDiscoveredAt(urlNormalized) ?? fetchedAt

    const snapshotPath = this.snapshotPath(sourceId, snapshotId)
    const snapshotDir = join(this.paths.snapshotsDir, sourceId)
    mkdirSync(snapshotDir, { recursive: true })
    // Snapshots are immutable: an existing file for a fresh (url, hash) pair means a
    // retried run after a crash between file write and insert; rewriting identical bytes is safe.
    writeFileSync(snapshotPath, input.snapshotText, 'utf8')

    this.db.prepare(`
      INSERT INTO sources (
        source_id, url_original, url_normalized, platform, title, discovered_at, fetched_at,
        snapshot_id, source_version, content_hash, method, coverage, coverage_state, status,
        failure_stage, failure_note, duration_seconds, language, meta
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sourceId,
      input.urlOriginal,
      urlNormalized,
      platform,
      input.title,
      discoveredAt,
      fetchedAt,
      snapshotId,
      version,
      hash,
      input.method,
      input.coverage ?? null,
      input.coverageState ?? 'unknown',
      input.status ?? 'available',
      input.failureStage ?? null,
      input.failureNote ?? null,
      input.durationSeconds ?? null,
      input.language ?? null,
      JSON.stringify(input.meta ?? {}),
    )
    const row = this.db.prepare('SELECT * FROM sources WHERE source_id = ?').get(sourceId) as unknown as SourceRow
    return { source: rowToSource(row), reused: false, newVersion: version > 1, snapshotPath }
  }

  /** Read back one source by id. */
  getSource(sourceId: string): KbSourceRecord | null {
    const row = this.db.prepare('SELECT * FROM sources WHERE source_id = ?').get(sourceId) as unknown as SourceRow | undefined
    return row === undefined ? null : rowToSource(row)
  }

  /** Latest source version for a URL, or null when the URL was never ingested. */
  findLatestSourceByUrl(url: string): KbSourceRecord | null {
    const urlNormalized = normalizeUrl(url)
    const row = this.db
      .prepare('SELECT * FROM sources WHERE url_normalized = ? ORDER BY source_version DESC LIMIT 1')
      .get(urlNormalized) as unknown as SourceRow | undefined
    return row === undefined ? null : rowToSource(row)
  }

  /** All sources discovered on an ISO date (UTC calendar day of discovered_at). */
  listSourcesByDate(dateIso: string): KbSourceRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM sources WHERE substr(discovered_at, 1, 10) = ? ORDER BY discovered_at ASC')
      .all(dateIso) as unknown as SourceRow[]
    return rows.map(rowToSource)
  }

  /** Read the immutable snapshot text for a source version. */
  readSnapshot(sourceId: string, snapshotId: string): string {
    return readFileSync(this.snapshotPath(sourceId, snapshotId), 'utf8')
  }

  private firstDiscoveredAt(urlNormalized: string): string | null {
    const row = this.db
      .prepare('SELECT MIN(discovered_at) AS first FROM sources WHERE url_normalized = ?')
      .get(urlNormalized) as { first: string | null }
    return row.first
  }

  private snapshotPath(sourceId: string, snapshotId: string): string {
    return join(this.paths.snapshotsDir, sourceId, `${snapshotId}.txt`)
  }

  /** Attach the briefing interpretation of one source version as a daily record. */
  addDailyRecord(input: KbDailyRecordInput): KbDailyRecord {
    const source = this.getSource(input.sourceId)
    if (source === null) throw new Error(`kb store: unknown source ${input.sourceId}`)
    if (source.sourceVersion !== input.sourceVersion) {
      throw new Error(`kb store: record binds version ${input.sourceVersion} but source ${input.sourceId} is at version ${source.sourceVersion}`)
    }
    const createdAt = input.createdAt ?? new Date().toISOString()
    const recordId = `dr-${createHash('sha256').update(`${input.sourceId}\nv${input.sourceVersion}\n${createdAt}`).digest('hex').slice(0, 16)}`
    this.db.prepare(`
      INSERT INTO daily_records (
        record_id, source_id, source_version, user, origin, interpretation, key_claims,
        topics, coverage_state, queryable_at, pending_merge, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      recordId,
      input.sourceId,
      input.sourceVersion,
      input.user ?? 'local',
      input.origin ?? 'manual',
      input.interpretation,
      JSON.stringify(input.keyClaims),
      JSON.stringify(input.topics ?? []),
      input.coverageState ?? source.coverageState,
      createdAt,
      createdAt,
    )
    const row = this.getDailyRecord(recordId)
    if (row === null) throw new Error('kb store: daily record insert did not round-trip')
    return row
  }

  getDailyRecord(recordId: string): KbDailyRecord | null {
    const row = this.db.prepare('SELECT * FROM daily_records WHERE record_id = ?').get(recordId) as unknown as DailyRow | undefined
    return row === undefined ? null : rowToDaily(row)
  }

  /** All daily records created on an ISO date (UTC calendar day of created_at). */
  listDailyRecordsByDate(dateIso: string): KbDailyRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM daily_records WHERE substr(created_at, 1, 10) = ? ORDER BY created_at ASC')
      .all(dateIso) as unknown as DailyRow[]
    return rows.map(rowToDaily)
  }

  /** Mark a record consumed by the nightly merge. */
  clearPendingMerge(recordId: string): void {
    this.db.prepare('UPDATE daily_records SET pending_merge = 0 WHERE record_id = ?').run(recordId)
  }

  /** Start (or reuse) a run by idempotency key. A finished run is reused as-is. */
  startRun(input: KbRunInput): KbRunStartResult {
    const existing = this.db
      .prepare('SELECT * FROM runs WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as unknown as RunRow | undefined
    if (existing !== undefined && existing.status === 'succeeded') {
      return { run: rowToRun(existing), reused: true }
    }
    if (existing !== undefined) {
      this.db
        .prepare('UPDATE runs SET attempts = attempts + 1, status = \'running\', error = NULL WHERE run_id = ?')
        .run(existing.run_id)
      const row = this.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(existing.run_id) as unknown as RunRow
      return { run: rowToRun(row), reused: false }
    }
    const runId = `run-${randomUUID().slice(0, 12)}`
    this.db.prepare(`
      INSERT INTO runs (run_id, idempotency_key, scope, status, attempts, artifacts, error, started_at, finished_at)
      VALUES (?, ?, ?, 'running', 1, '[]', NULL, ?, NULL)
    `).run(runId, input.idempotencyKey, input.scope, input.startedAt ?? new Date().toISOString())
    const row = this.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId) as unknown as RunRow
    return { run: rowToRun(row), reused: false }
  }

  /** Finish a run with artifacts (snapshot/record references) or an error. */
  finishRun(runId: string, status: 'succeeded' | 'failed', artifacts: readonly string[], error?: string): void {
    this.db
      .prepare('UPDATE runs SET status = ?, artifacts = ?, error = ?, finished_at = ? WHERE run_id = ?')
      .run(status, JSON.stringify(artifacts), error ?? null, new Date().toISOString(), runId)
  }

  getRun(runId: string): KbRun | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId) as unknown as RunRow | undefined
    return row === undefined ? null : rowToRun(row)
  }

  getRunByIdempotencyKey(key: string): KbRun | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE idempotency_key = ?').get(key) as unknown as RunRow | undefined
    return row === undefined ? null : rowToRun(row)
  }

  /** Record one consumption event. Unknown accuracy stays unknown, never zero. */
  recordUsage(input: KbUsageInput): KbUsageRecord {
    if (this.getRun(input.runId) === null) throw new Error(`kb store: unknown run ${input.runId}`)
    const recordedAt = input.recordedAt ?? new Date().toISOString()
    const result = this.db.prepare(`
      INSERT INTO usage_records (run_id, provider, kind, quantity, unit, accuracy, currency, cost_basis, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.runId,
      input.provider,
      input.kind,
      input.quantity,
      input.unit,
      input.accuracy ?? 'unknown',
      input.currency ?? null,
      input.costBasis ?? null,
      recordedAt,
    )
    const row = this.db
      .prepare('SELECT * FROM usage_records WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as unknown as UsageRow
    return rowToUsage(row)
  }

  listUsageForRun(runId: string): KbUsageRecord[] {
    const rows = this.db.prepare('SELECT * FROM usage_records WHERE run_id = ? ORDER BY id ASC').all(runId) as unknown as UsageRow[]
    return rows.map(rowToUsage)
  }
}

interface DailyRow {
  record_id: string
  source_id: string
  source_version: number
  user: string
  origin: string
  interpretation: string
  key_claims: string
  topics: string
  coverage_state: string
  queryable_at: string
  pending_merge: number
  created_at: string
}

interface RunRow {
  run_id: string
  idempotency_key: string
  scope: string
  status: string
  attempts: number
  artifacts: string
  error: string | null
  started_at: string
  finished_at: string | null
}

interface UsageRow {
  id: number
  run_id: string
  provider: string
  kind: string
  quantity: number
  unit: string
  accuracy: string
  currency: string | null
  cost_basis: string | null
  recorded_at: string
}

function rowToSource(row: SourceRow): KbSourceRecord {
  return {
    sourceId: row.source_id,
    urlOriginal: row.url_original,
    urlNormalized: row.url_normalized,
    platform: row.platform,
    title: row.title,
    discoveredAt: row.discovered_at,
    fetchedAt: row.fetched_at,
    snapshotId: row.snapshot_id,
    sourceVersion: row.source_version,
    contentHash: row.content_hash,
    method: row.method as KbAcquisitionMethod,
    coverage: row.coverage,
    coverageState: row.coverage_state as KbCoverageState,
    status: row.status as KbSourceStatus,
    failureStage: row.failure_stage,
    failureNote: row.failure_note,
    durationSeconds: row.duration_seconds,
    language: row.language,
    meta: JSON.parse(row.meta) as Record<string, unknown>,
  }
}

function rowToDaily(row: DailyRow): KbDailyRecord {
  return {
    recordId: row.record_id,
    sourceId: row.source_id,
    sourceVersion: row.source_version,
    user: row.user,
    origin: row.origin,
    interpretation: row.interpretation,
    keyClaims: JSON.parse(row.key_claims) as KbKeyClaim[],
    topics: JSON.parse(row.topics) as string[],
    coverageState: row.coverage_state as KbCoverageState,
    queryableAt: row.queryable_at,
    pendingMerge: row.pending_merge === 1,
    createdAt: row.created_at,
  }
}

function rowToRun(row: RunRow): KbRun {
  return {
    runId: row.run_id,
    idempotencyKey: row.idempotency_key,
    scope: row.scope,
    status: row.status as KbRun['status'],
    attempts: row.attempts,
    artifacts: JSON.parse(row.artifacts) as string[],
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

function rowToUsage(row: UsageRow): KbUsageRecord {
  return {
    id: row.id,
    runId: row.run_id,
    provider: row.provider,
    kind: row.kind,
    quantity: row.quantity,
    unit: row.unit,
    accuracy: row.accuracy as KbUsageRecord['accuracy'],
    currency: row.currency,
    costBasis: row.cost_basis,
    recordedAt: row.recorded_at,
  }
}
