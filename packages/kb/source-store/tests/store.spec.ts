import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KbStore } from '../src/store.ts'
import { normalizeUrl, contentHash, bilibiliBvId, detectPlatform, KbNormalizeError } from '../src/normalize.ts'

let dataDir: string

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'kb-store-'))
})

afterAll(() => {
  // WAL files stay locked by the SQLite handles on Windows; cleanup is best-effort.
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  } catch {
    /* temp dir, harmless to leave behind */
  }
})

describe('normalizeUrl', () => {
  it('strips tracking params, fragments, and trailing slashes while keeping the BV path', () => {
    expect(normalizeUrl('https://www.bilibili.com/video/BV1Gu411P7ge/?spm_id_from=333.788&p=2#reply'))
      .toBe('https://www.bilibili.com/video/BV1Gu411P7ge?p=2')
  })

  it('lowercases the host and drops default ports', () => {
    expect(normalizeUrl('https://EXAMPLE.com:443/a/B/')).toBe('https://example.com/a/B')
    expect(normalizeUrl('http://example.com:80/x/')).toBe('http://example.com/x')
  })

  it('sorts remaining query params deterministically', () => {
    expect(normalizeUrl('https://example.com/p?b=2&a=1')).toBe('https://example.com/p?a=1&b=2')
  })

  it('rejects non-absolute URLs', () => {
    expect(() => normalizeUrl('not-a-url')).toThrow(KbNormalizeError)
  })
})

describe('detectPlatform / bilibiliBvId', () => {
  it('detects bilibili and extracts the BV id', () => {
    expect(detectPlatform('https://www.bilibili.com/video/BV1Gu411P7ge')).toBe('bilibili')
    expect(detectPlatform('https://b23.tv/BV1Gu411P7ge')).toBe('bilibili')
    expect(detectPlatform('https://example.com/post/1')).toBe('web')
    expect(bilibiliBvId('https://www.bilibili.com/video/BV1Gu411P7ge?x=1')).toBe('BV1Gu411P7ge')
    expect(bilibiliBvId('https://example.com/video/BV1Gu411P7ge')).toBeNull()
  })
})

describe('KbStore.upsertSource idempotency', () => {
  it('reuses the same source for identical URL and content', () => {
    const store = new KbStore(dataDir)
    const first = store.upsertSource({
      urlOriginal: 'https://www.bilibili.com/video/BV1Gu411P7ge?spm_id_from=share',
      title: '量子计算机',
      snapshotText: '第一版正文',
      method: 'subtitle',
      coverage: 0.99,
      coverageState: 'full',
      fetchedAt: '2026-11-16T02:00:00.000Z',
    })
    const second = store.upsertSource({
      urlOriginal: 'https://www.bilibili.com/video/BV1Gu411P7ge',
      title: '量子计算机',
      snapshotText: '第一版正文',
      method: 'subtitle',
      coverage: 0.99,
      coverageState: 'full',
      fetchedAt: '2026-11-16T03:00:00.000Z',
    })
    expect(first.reused).toBe(false)
    expect(second.reused).toBe(true)
    expect(second.source.sourceId).toBe(first.source.sourceId)
    expect(second.source.sourceVersion).toBe(1)
    expect(second.source.discoveredAt).toBe('2026-11-16T02:00:00.000Z')
  })

  it('opens a new version when the same URL delivers changed content', () => {
    const store = new KbStore(dataDir)
    const v1 = store.upsertSource({
      urlOriginal: 'https://example.com/article',
      title: '文章',
      snapshotText: '旧内容',
      method: 'web',
      fetchedAt: '2026-11-16T02:00:00.000Z',
    })
    const v2 = store.upsertSource({
      urlOriginal: 'https://example.com/article',
      title: '文章改版',
      snapshotText: '新内容',
      method: 'web',
      fetchedAt: '2026-11-16T09:00:00.000Z',
    })
    expect(v2.newVersion).toBe(true)
    expect(v2.source.sourceVersion).toBe(2)
    expect(v2.source.contentHash).toBe(contentHash('新内容'))
    const latest = store.findLatestSourceByUrl('https://example.com/article/')
    expect(latest?.sourceVersion).toBe(2)
    // The old version stays addressable with its own immutable snapshot.
    const oldSnapshot = store.readSnapshot(v1.source.sourceId, v1.source.snapshotId)
    expect(oldSnapshot).toBe('旧内容')
  })

  it('writes the snapshot file beside the database and stores exact bytes', () => {
    const store = new KbStore(dataDir)
    const up = store.upsertSource({
      urlOriginal: 'https://example.com/snap',
      title: 't',
      snapshotText: '快照正文',
      method: 'web',
    })
    expect(existsSync(up.snapshotPath)).toBe(true)
    expect(readFileSync(up.snapshotPath, 'utf8')).toBe('快照正文')
    expect(store.readSnapshot(up.source.sourceId, up.source.snapshotId)).toBe('快照正文')
  })
})

describe('KbStore daily records', () => {
  it('binds a record to the exact source version and rejects version mismatch', () => {
    const store = new KbStore(dataDir)
    const src = store.upsertSource({
      urlOriginal: 'https://example.com/bind',
      title: 't',
      snapshotText: '正文',
      method: 'web',
    })
    expect(() => store.addDailyRecord({
      sourceId: src.source.sourceId,
      sourceVersion: 99,
      interpretation: '解读',
      keyClaims: [],
    })).toThrow(/version/)

    const record = store.addDailyRecord({
      sourceId: src.source.sourceId,
      sourceVersion: 1,
      interpretation: '这是一篇讲 X 的文章',
      keyClaims: [{ claim: 'X 有效', locator: '第 2 段 "X 有效"' }],
      topics: ['X'],
      createdAt: '2026-11-16T05:00:00.000Z',
    })
    expect(record.pendingMerge).toBe(true)
    expect(record.coverageState).toBe('unknown')
    expect(store.getDailyRecord(record.recordId)?.interpretation).toBe('这是一篇讲 X 的文章')

    store.clearPendingMerge(record.recordId)
    expect(store.getDailyRecord(record.recordId)?.pendingMerge).toBe(false)
  })

  it('lists records by UTC date for the same-day query entry', () => {
    const store = new KbStore(dataDir)
    const src = store.upsertSource({
      urlOriginal: 'https://example.com/day',
      title: 't',
      snapshotText: '正文',
      method: 'web',
    })
    store.addDailyRecord({
      sourceId: src.source.sourceId,
      sourceVersion: 1,
      interpretation: '当日可查内容',
      keyClaims: [],
      createdAt: '2026-11-16T12:00:00.000Z',
    })
    const today = store.listDailyRecordsByDate('2026-11-16')
    expect(today.some(r => r.interpretation === '当日可查内容')).toBe(true)
    expect(store.listDailyRecordsByDate('2026-11-15')).toHaveLength(0)
  })
})

describe('KbStore runs and usage', () => {
  it('reuses a succeeded run for the same idempotency key and counts retries of unfinished runs', () => {
    const store = new KbStore(dataDir)
    const first = store.startRun({ idempotencyKey: 'ingest:https://example.com/r', scope: 'ingest' })
    expect(first.reused).toBe(false)
    expect(first.run.attempts).toBe(1)
    store.finishRun(first.run.runId, 'succeeded', ['src-x'])
    const again = store.startRun({ idempotencyKey: 'ingest:https://example.com/r', scope: 'ingest' })
    expect(again.reused).toBe(true)
    expect(again.run.runId).toBe(first.run.runId)
    expect(again.run.attempts).toBe(1)

    const failing = store.startRun({ idempotencyKey: 'ingest:https://example.com/f', scope: 'ingest' })
    store.finishRun(failing.run.runId, 'failed', [], '网络失败')
    const retry = store.startRun({ idempotencyKey: 'ingest:https://example.com/f', scope: 'ingest' })
    expect(retry.reused).toBe(false)
    expect(retry.run.attempts).toBe(2)
    expect(retry.run.status).toBe('running')
    expect(store.getRunByIdempotencyKey('ingest:https://example.com/f')?.attempts).toBe(2)
  })

  it('records usage with explicit accuracy and refuses unknown runs', () => {
    const store = new KbStore(dataDir)
    const run = store.startRun({ idempotencyKey: 'ingest:usage', scope: 'ingest' }).run
    const usage = store.recordUsage({
      runId: run.runId,
      provider: 'deepseek',
      kind: 'model-tokens',
      quantity: 1234,
      unit: 'tokens',
      accuracy: 'actual',
    })
    expect(usage.accuracy).toBe('actual')
    store.recordUsage({ runId: run.runId, provider: 'local-asr', kind: 'asr-seconds', quantity: 15.0, unit: 'seconds', accuracy: 'actual' })
    expect(store.listUsageForRun(run.runId)).toHaveLength(2)
    expect(() => store.recordUsage({ runId: 'run-missing', provider: 'x', kind: 'y', quantity: 1, unit: 'z' })).toThrow(/unknown run/)
  })

  it('keeps unknown usage unknown instead of recording zero', () => {
    const store = new KbStore(dataDir)
    const run = store.startRun({ idempotencyKey: 'ingest:usage-unknown', scope: 'ingest' }).run
    const usage = store.recordUsage({ runId: run.runId, provider: 'web', kind: 'fetch', quantity: 0, unit: 'requests', accuracy: 'unknown' })
    expect(usage.accuracy).toBe('unknown')
    expect(usage.quantity).toBe(0)
  })
})
