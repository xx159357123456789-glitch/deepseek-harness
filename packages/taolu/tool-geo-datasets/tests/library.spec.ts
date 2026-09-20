import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  GeoLibraryCache,
  measureRetainedBytes,
  parseLibraryRecord,
  type GeoLibraryLimits,
} from '../src/library.ts'
import { buildTermIndex } from '../src/match.ts'
import type { TaoluGeoDatasetError } from '../src/errors.ts'
import { geoRecord, writeLibrary } from './fixtures/library.ts'

const LIMITS: GeoLibraryLimits = { maxLibraryBytes: 1_048_576, maxRecords: 100 }

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A fresh temporary directory this spec owns. */
async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-geo-library-'))
  roots.push(root)
  return root
}

/** The stable code of a rejected load. */
async function codeOf(action: Promise<unknown>): Promise<string> {
  try {
    await action
  } catch (error: unknown) {
    return (error as TaoluGeoDatasetError).code
  }
  return 'no failure'
}

describe('GeoLibraryCache', () => {
  it('serves the retained index without reading the file again', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'] })])
    const cache = new GeoLibraryCache(60_000)

    const first = await cache.load(path, LIMITS)
    const second = await cache.load(path, LIMITS)

    expect(second).toBe(first)
    expect(second.records.map(record => record.gse)).toEqual(['GSE1'])
    expect(second.termIndex.get('肺癌')).toEqual([0])
    expect(cache.size).toBe(1)
    expect(cache.retainedBytes).toBeGreaterThan(0)
  })

  it('rebuilds once the retained index outlives its configured lifetime', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])
    const cache = new GeoLibraryCache(1)

    const first = await cache.load(path, LIMITS)
    await new Promise(resolve => setTimeout(resolve, 10))
    const second = await cache.load(path, LIMITS)

    expect(second).not.toBe(first)
    expect(second.sha256).toBe(first.sha256)
  })

  it('rebuilds when the file is replaced rather than serving the stale index', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])
    const cache = new GeoLibraryCache(60_000)
    const first = await cache.load(path, LIMITS)

    await writeLibrary(dir, [geoRecord({ gse: 'GSE1' }), geoRecord({ gse: 'GSE2' })])
    const second = await cache.load(path, LIMITS)

    expect(second).not.toBe(first)
    expect(second.records).toHaveLength(2)
    expect(second.sha256).not.toBe(first.sha256)
  })

  it('reports a removed index as a missing source and retains nothing', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])
    const cache = new GeoLibraryCache(60_000)
    await cache.load(path, LIMITS)

    await unlink(path)

    expect(await codeOf(cache.load(path, LIMITS))).toBe('SOURCE_MISSING')
    expect(cache.size).toBe(0)
    expect(cache.retainedBytes).toBe(0)
  })

  it('reports an index wider than the configured byte bound', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])

    expect(await codeOf(new GeoLibraryCache(60_000).load(path, { maxLibraryBytes: 8, maxRecords: 100 })))
      .toBe('SOURCE_OVER_BOUND')
  })

  it('reports a malformed line by its number instead of indexing undefined', async () => {
    const dir = await tempDir()
    const path = join(dir, 'geo-datasets.jsonl')
    await writeFile(path, `${JSON.stringify(geoRecord({ gse: 'GSE1' }))}\n{"gse": "GSE2"}\n`)

    expect(await codeOf(new GeoLibraryCache(60_000).load(path, LIMITS))).toBe('INVALID_LIBRARY')
    await expect(new GeoLibraryCache(60_000).load(path, LIMITS)).rejects.toThrow(/line 2/u)
  })

  it('reads at most the configured record count and discloses it', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [
      geoRecord({ gse: 'GSE1' }),
      geoRecord({ gse: 'GSE2' }),
      geoRecord({ gse: 'GSE3' }),
    ])

    const index = await new GeoLibraryCache(60_000).load(path, { maxLibraryBytes: 1_048_576, maxRecords: 2 })

    expect(index.records.map(record => record.gse)).toEqual(['GSE1', 'GSE2'])
    expect(index.sourceTruncated).toBe(true)
    expect(index.bytes).toBeGreaterThan(0)
    expect(index.mtimeMs).toBeGreaterThan(0)
    expect(index.path).toBe(path)
  })

  it('does not disclose truncation for an index that fits the record bound', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])

    expect((await new GeoLibraryCache(60_000).load(path, LIMITS)).sourceTruncated).toBe(false)
  })

  it('ignores blank lines rather than failing on them', async () => {
    const dir = await tempDir()
    const path = join(dir, 'geo-datasets.jsonl')
    await writeFile(path, `\n${JSON.stringify(geoRecord({ gse: 'GSE1' }))}\n\n`)

    expect((await new GeoLibraryCache(60_000).load(path, LIMITS)).records).toHaveLength(1)
  })

  it('drops the accounted bytes when the retained index is evicted', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'] })])
    const cache = new GeoLibraryCache(60_000)
    await cache.load(path, LIMITS)

    expect(cache.retainedBytes).toBeGreaterThan(0)
    cache.evict()

    expect(cache.size).toBe(0)
    expect(cache.retainedBytes).toBe(0)
  })

  it('answers from an index the retention bound refuses to keep', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])
    const cache = new GeoLibraryCache(60_000, { entries: 1, bytes: 1 })

    const index = await cache.load(path, LIMITS)

    expect(index.records).toHaveLength(1)
    expect(cache.size).toBe(0)
    expect(cache.retainedBytes).toBe(0)
  })

  it('retains nothing when the retention admits no entry', async () => {
    const dir = await tempDir()
    const path = await writeLibrary(dir, [geoRecord({ gse: 'GSE1' })])
    const cache = new GeoLibraryCache(60_000, { entries: 0, bytes: 1_048_576 })

    await cache.load(path, LIMITS)

    expect(cache.size).toBe(0)
  })
})

describe('measureRetainedBytes', () => {
  it('accounts the record lines and the index keys', () => {
    const line = JSON.stringify(geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'] }))
    const termIndex = buildTermIndex([geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'] })])

    expect(measureRetainedBytes([line], termIndex)).toBe(Buffer.byteLength(line, 'utf8') + Buffer.byteLength('肺癌', 'utf8'))
    expect(measureRetainedBytes([], new Map())).toBe(0)
  })
})

describe('parseLibraryRecord', () => {
  it('parses one complete record', () => {
    const record = geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'], hasClinical: true })

    expect(parseLibraryRecord(JSON.stringify(record), 1)).toEqual(record)
  })

  it('names what each malformed line is missing', () => {
    expect(() => parseLibraryRecord('{', 4)).toThrow(/line 4 of the Geo dataset index is not JSON/u)
    expect(() => parseLibraryRecord('[]', 5)).toThrow(/line 5 of the Geo dataset index is not a JSON object/u)
    expect(() => parseLibraryRecord(JSON.stringify({ ...geoRecord({}), gse: 1 }), 6)).toThrow(/has no string gse/u)
    expect(() => parseLibraryRecord(JSON.stringify({ ...geoRecord({}), terms: 'x' }), 7)).toThrow(/has no string list terms/u)
    expect(() => parseLibraryRecord(JSON.stringify({ ...geoRecord({}), species: [1] }), 8)).toThrow(/has no string list species/u)
    expect(() => parseLibraryRecord(JSON.stringify({ ...geoRecord({}), hasClinical: 'yes' }), 9))
      .toThrow(/has no boolean hasClinical/u)
  })
})
