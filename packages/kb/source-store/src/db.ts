import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

/**
 * SQLite schema and connection for the KB store. The store owns exactly one
 * database file per data root; snapshots live beside it as plain files so the
 * immutable-evidence copy never depends on the database.
 */

/** Bumped on any breaking schema change; see AGENTS.md monotonic SCHEMA_VERSION. */
export const KB_SCHEMA_VERSION = 1

export interface KbDbPaths {
  readonly dbFile: string
  readonly snapshotsDir: string
}

export function resolveDataPaths(dataDir: string): KbDbPaths {
  return {
    dbFile: join(dataDir, 'kb.sqlite'),
    snapshotsDir: join(dataDir, 'snapshots'),
  }
}

export function openKbDatabase(dataDir: string): { db: DatabaseSync; paths: KbDbPaths } {
  mkdirSync(dataDir, { recursive: true })
  const paths = resolveDataPaths(dataDir)
  mkdirSync(paths.snapshotsDir, { recursive: true })
  const db = new DatabaseSync(paths.dbFile)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  migrate(db)
  return { db, paths }
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `)
  const row = db.prepare('SELECT value FROM meta WHERE key = \'schema_version\'').get() as { value: string } | undefined
  const current = row === undefined ? 0 : Number(row.value)
  if (current > KB_SCHEMA_VERSION) {
    throw new Error(`kb store: database schema version ${current} is newer than this build knows (${KB_SCHEMA_VERSION})`)
  }
  if (current === KB_SCHEMA_VERSION) return

  if (current < 1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sources (
        source_id TEXT PRIMARY KEY,
        url_original TEXT NOT NULL,
        url_normalized TEXT NOT NULL,
        platform TEXT NOT NULL,
        title TEXT NOT NULL,
        discovered_at TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        snapshot_id TEXT NOT NULL UNIQUE,
        source_version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        method TEXT NOT NULL,
        coverage REAL,
        coverage_state TEXT NOT NULL,
        status TEXT NOT NULL,
        failure_stage TEXT,
        failure_note TEXT,
        duration_seconds REAL,
        language TEXT,
        meta TEXT NOT NULL DEFAULT '{}',
        UNIQUE (url_normalized, content_hash)
      );
      CREATE INDEX IF NOT EXISTS idx_sources_url ON sources (url_normalized);

      CREATE TABLE IF NOT EXISTS daily_records (
        record_id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES sources (source_id),
        source_version INTEGER NOT NULL,
        user TEXT NOT NULL,
        origin TEXT NOT NULL,
        interpretation TEXT NOT NULL,
        key_claims TEXT NOT NULL,
        topics TEXT NOT NULL,
        coverage_state TEXT NOT NULL,
        queryable_at TEXT NOT NULL,
        pending_merge INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_daily_records_created ON daily_records (created_at);

      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        artifacts TEXT NOT NULL DEFAULT '[]',
        error TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS usage_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL REFERENCES runs (run_id),
        provider TEXT NOT NULL,
        kind TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        accuracy TEXT NOT NULL,
        currency TEXT,
        cost_basis TEXT,
        recorded_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_run ON usage_records (run_id);
    `)
  }
  db.prepare('INSERT INTO meta (key, value) VALUES (\'schema_version\', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(String(KB_SCHEMA_VERSION))
}
