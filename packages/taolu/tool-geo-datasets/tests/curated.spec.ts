/**
 * The curated-library behaviour of the Geo dataset search: a curated hit ranks
 * ahead of the index, one accession appears once, a configured source that
 * cannot be read fails the call by name, and the envelope discloses both
 * sources. A blank `curatedPath` keeps the legacy envelope exactly as it was.
 */

import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertConfigBounds } from '../src/config.ts'
import { GeoCuratedCache, normalizeCuratedRecord, type GeoCuratedIndex } from '../src/curated.ts'
import { TaoluGeoDatasetError } from '../src/errors.ts'
import { renderResult } from '../src/result.ts'
import {
  runGeoDatasetSearch,
  valueOrThrow,
  type GeoCuratedLoader,
  type GeoDatasetArguments,
  type GeoLibraryLoader,
} from '../src/tool.ts'
import type { GeoDatasetRecord, TaoluGeoDatasetConfig } from '../src/types.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { curatedIndexOf, curatedLine, writeCuratedLibrary } from './fixtures/curated.ts'
import { geoRecord, indexOf } from './fixtures/library.ts'

/** The configuration the deployment rows carry, narrowed for small fixtures. */
const CONFIG: TaoluGeoDatasetConfig = {
  libraryPath: '/fixtures/geo-datasets.jsonl',
  maxLibraryBytes: 1_048_576,
  maxRecords: 100,
  maxTerms: 4,
  maxTermChars: 16,
  maxMatches: 2,
  cacheTtlMs: 60_000,
}

/** The configuration with the curated library enabled over the same bounds. */
const CURATED_CONFIG: TaoluGeoDatasetConfig = {
  ...CONFIG,
  curatedPath: '/fixtures/curated-library.jsonl',
  maxCuratedBytes: 1_048_576,
}

/** The full-index records two curated scenarios race against. */
const RECORDS = [
  geoRecord({ gse: 'GSE100', disease: '非小细胞肺癌', diseaseKeywords: ['非小细胞肺癌'], species: ['人'], groups: '索引：GSE100' }),
  geoRecord({ gse: 'GSE200', disease: '乳腺癌', diseaseKeywords: ['乳腺癌'], species: ['小鼠'], groups: '索引：GSE200' }),
]

/** The normalized curated record one fixture line projects to. */
type CuratedRecord = NonNullable<ReturnType<typeof normalizeCuratedRecord>>

/** The normalized curated record one fixture line projects to. */
function curatedRecordOf(overrides: Record<string, unknown>): CuratedRecord {
  const record = normalizeCuratedRecord(curatedLine(overrides))
  if (record === undefined) throw new Error('fixture line failed the curated gate')
  return record
}

const loaderOf: GeoLibraryLoader = async () => indexOf(RECORDS)

/** A curated loader over normalized records a spec holds in memory. */
function curatedLoaderOf(records: readonly CuratedRecord[], overrides: Partial<GeoCuratedIndex> = {}): GeoCuratedLoader {
  return async () => curatedIndexOf(records as GeoDatasetRecord[], overrides)
}

/** The signal of a call no one cancelled. */
function liveSignal(): AbortSignal {
  return new AbortController().signal
}

/** Run one search with an explicit curated loader and return its settled value. */
async function search(
  args: GeoDatasetArguments,
  loadCurated: GeoCuratedLoader | undefined,
  config: TaoluGeoDatasetConfig = CURATED_CONFIG,
) {
  const outcome = await runGeoDatasetSearch(args, { loadLibrary: loaderOf, loadCurated, config }, liveSignal())
  return valueOrThrow(outcome)
}

/** The stable code a search settles with. */
async function failureCode(
  args: GeoDatasetArguments,
  deps: { loadLibrary?: GeoLibraryLoader; loadCurated?: GeoCuratedLoader; config: TaoluGeoDatasetConfig },
): Promise<string> {
  const outcome = await runGeoDatasetSearch(
    args,
    { loadLibrary: deps.loadLibrary ?? loaderOf, ...deps.loadCurated === undefined ? {} : { loadCurated: deps.loadCurated }, config: deps.config },
    liveSignal(),
  )
  return outcome.kind === 'failure' ? outcome.code : `settled ${outcome.result.status}`
}

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A fresh temporary directory this spec owns. */
async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-geo-curated-'))
  roots.push(root)
  return root
}

describe('the disabled curated path', () => {
  it('keeps the legacy envelope byte-identical: no curated source is disclosed and none is read', async () => {
    const loadCurated = vi.fn<GeoCuratedLoader>()
    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, loadCurated, config: CONFIG },
      liveSignal(),
    )
    const result = valueOrThrow(outcome)

    expect(loadCurated).not.toHaveBeenCalled()
    expect('curatedSource' in result).toBe(false)
    expect(Object.keys(result).sort()).toEqual([
      'conclusion', 'datasets', 'matchTruncated', 'metaVersion', 'provenance',
      'recordsTruncated', 'sourceTruncated', 'status', 'terms', 'tool', 'totalMatched',
    ])
    expect(result.datasets.map(dataset => dataset.gse)).toEqual(['GSE100'])
  })

  it('keeps the activation check silent about the curated bound while no path is set', () => {
    expect(() => assertConfigBounds({ ...CONFIG, maxCuratedBytes: 0 })).not.toThrow()
    expect(() => assertConfigBounds({ ...CONFIG, curatedPath: '   ', maxCuratedBytes: 0 })).not.toThrow()
  })
})

describe('curated-first merging', () => {
  it('ranks a curated hit ahead of the index hits for the same terms', async () => {
    const curated = [curatedRecordOf({ gse: 'GSE500', diseases: ['非小细胞肺癌'], groups: '精选：GSE500' })]
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] }, curatedLoaderOf(curated))

    expect(result.status).toBe('matches')
    expect(result.datasets.map(dataset => dataset.gse)).toEqual(['GSE500', 'GSE100'])
    expect(result.totalMatched).toBe(2)
    expect(result.matchTruncated).toBe(false)
    expect(result.curatedSource).toMatchObject({ curatedMatches: 1, recordsRead: 1, skippedLines: 0 })
  })

  it('keeps one accession once and lets the curated entry win it', async () => {
    const curated = [curatedRecordOf({ gse: 'GSE100', diseases: ['非小细胞肺癌'], groups: '精选：GSE100' })]
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] }, curatedLoaderOf(curated))

    expect(result.datasets.map(dataset => dataset.gse)).toEqual(['GSE100'])
    expect(result.datasets[0]?.groups).toBe('精选：GSE100')
    expect(result.totalMatched).toBe(1)
    expect(result.curatedSource).toMatchObject({ curatedMatches: 1 })
  })

  it('applies the request filters to curated entries exactly as to the index', async () => {
    const curated = [curatedRecordOf({ gse: 'GSE500', diseases: ['非小细胞肺癌'], species: '人' })]
    const excluded = await search(
      { diseaseTerms: ['非小细胞肺癌', '乳腺癌'], species: '小鼠' },
      curatedLoaderOf(curated),
    )

    expect(excluded.datasets.map(dataset => dataset.gse)).toEqual(['GSE200'])
    expect(excluded.totalMatched).toBe(1)
    expect(excluded.curatedSource).toMatchObject({ curatedMatches: 0 })

    const admitted = await search(
      { diseaseTerms: ['非小细胞肺癌', '乳腺癌'], species: '人' },
      curatedLoaderOf(curated),
    )
    expect(admitted.datasets.map(dataset => dataset.gse)).toEqual(['GSE500', 'GSE100'])
  })

  it('discloses the truncation of the merged list against the union total', async () => {
    const curated = [
      curatedRecordOf({ gse: 'GSE500', diseases: ['非小细胞肺癌'] }),
      curatedRecordOf({ gse: 'GSE501', diseases: ['非小细胞肺癌'] }),
      curatedRecordOf({ gse: 'GSE502', diseases: ['乳腺癌'] }),
    ]
    const result = await search({ diseaseTerms: ['非小细胞肺癌', '乳腺癌'] }, curatedLoaderOf(curated), {
      ...CURATED_CONFIG,
      maxMatches: 2,
    })

    expect(result.datasets).toHaveLength(2)
    expect(result.datasets.every(dataset => dataset.gse.startsWith('GSE50'))).toBe(true)
    expect(result.totalMatched).toBe(5)
    expect(result.matchTruncated).toBe(true)
    expect(result.curatedSource).toMatchObject({ curatedMatches: 2 })
  })

  it('reports the no_match arm across both sources without inventing a curated hit', async () => {
    const curated = [curatedRecordOf({ gse: 'GSE500', diseases: ['非小细胞肺癌'] })]
    const result = await search({ diseaseTerms: ['完全不存在的疾病'] }, curatedLoaderOf(curated))

    expect(result.status).toBe('no_match')
    expect(result.datasets).toEqual([])
    expect(result.totalMatched).toBe(0)
    expect(result.curatedSource).toMatchObject({ curatedMatches: 0, recordsRead: 1 })
  })
})

describe('the configured curated source', () => {
  it('fails the call when the curated file is missing instead of answering without it', async () => {
    expect(await failureCode({ diseaseTerms: ['非小细胞肺癌'] }, {
      loadCurated: async () => {
        throw new TaoluGeoDatasetError('SOURCE_MISSING', 'the curated Geo dataset library /fixtures/curated-library.jsonl cannot be read: absent')
      },
      config: CURATED_CONFIG,
    })).toBe('SOURCE_MISSING')
  })

  it('fails the call when the curated file grows past its byte bound', async () => {
    expect(await failureCode({ diseaseTerms: ['非小细胞肺癌'] }, {
      loadCurated: async () => {
        throw new TaoluGeoDatasetError('SOURCE_OVER_BOUND', 'the curated Geo dataset library /fixtures/curated-library.jsonl is 9 bytes, over the configured 8-byte bound')
      },
      config: CURATED_CONFIG,
    })).toBe('SOURCE_OVER_BOUND')
  })

  it('fails the call when no curated loader is configured even though the path is set', async () => {
    expect(await failureCode({ diseaseTerms: ['非小细胞肺癌'] }, { config: CURATED_CONFIG })).toBe('INVALID_LIBRARY')
  })
})

describe('GeoCuratedCache', () => {
  const LIMITS = { maxCuratedBytes: 1_048_576, maxRecords: 100 }

  /** The stable code of a rejected load. */
  async function codeOf(action: Promise<unknown>): Promise<string> {
    try {
      await action
    } catch (error: unknown) {
      return (error as TaoluGeoDatasetError).code
    }
    return 'no failure'
  }

  it('serves the retained library, reports its identity, and rebuilds after a replacement', async () => {
    const dir = await tempDir()
    const path = await writeCuratedLibrary(dir, [curatedLine({ gse: 'GSE500' })])
    const cache = new GeoCuratedCache(60_000)

    const first = await cache.load(path, LIMITS)
    const second = await cache.load(path, LIMITS)
    expect(second).toBe(first)
    expect(second.records.map(record => record.gse)).toEqual(['GSE500'])
    expect(second.sha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(second.skippedLines).toBe(0)
    expect(cache.size).toBe(1)

    await writeCuratedLibrary(dir, [curatedLine({ gse: 'GSE500' }), curatedLine({ gse: 'GSE501' })])
    const rebuilt = await cache.load(path, LIMITS)
    expect(rebuilt).not.toBe(first)
    expect(rebuilt.records).toHaveLength(2)
    expect(rebuilt.sha256).not.toBe(first.sha256)
  })

  it('reports a removed curated file as a missing source and retains nothing', async () => {
    const dir = await tempDir()
    const path = await writeCuratedLibrary(dir, [curatedLine({ gse: 'GSE500' })])
    const cache = new GeoCuratedCache(60_000)
    await cache.load(path, LIMITS)

    await unlink(path)

    expect(await codeOf(cache.load(path, LIMITS))).toBe('SOURCE_MISSING')
    expect(cache.size).toBe(0)
    expect(cache.retainedBytes).toBe(0)
  })

  it('reports a curated file over its configured byte bound', async () => {
    const dir = await tempDir()
    const path = await writeCuratedLibrary(dir, [curatedLine({ gse: 'GSE500' })])

    expect(await codeOf(new GeoCuratedCache(60_000).load(path, { maxCuratedBytes: 8, maxRecords: 100 })))
      .toBe('SOURCE_OVER_BOUND')
  })

  it('counts unreadable lines instead of silently answering from fewer entries', async () => {
    const dir = await tempDir()
    const path = join(dir, 'curated-library.jsonl')
    await writeFile(path, [
      JSON.stringify(curatedLine({ gse: 'GSE500' })),
      'not json at all',
      JSON.stringify(curatedLine({ gse: 'GSE501', verified: false })),
      JSON.stringify(curatedLine({ gse: '' })),
      JSON.stringify(curatedLine({ gse: 'GSE502', diseases: [] })),
    ].join('\n') + '\n')

    const index = await new GeoCuratedCache(60_000).load(path, LIMITS)

    expect(index.records.map(record => record.gse)).toEqual(['GSE500'])
    expect(index.skippedLines).toBe(4)
  })

  it('reads at most the configured record count and discloses it', async () => {
    const dir = await tempDir()
    const path = await writeCuratedLibrary(dir, [
      curatedLine({ gse: 'GSE500' }),
      curatedLine({ gse: 'GSE501' }),
      curatedLine({ gse: 'GSE502' }),
    ])

    const index = await new GeoCuratedCache(60_000).load(path, { maxCuratedBytes: 1_048_576, maxRecords: 2 })

    expect(index.records.map(record => record.gse)).toEqual(['GSE500', 'GSE501'])
    expect(index.sourceTruncated).toBe(true)
    expect(index.bytes).toBeGreaterThan(0)
    expect(index.mtimeMs).toBeGreaterThan(0)
    expect(index.path).toBe(path)
  })

  it('ignores blank lines without counting them as unreadable', async () => {
    const dir = await tempDir()
    const path = join(dir, 'curated-library.jsonl')
    await writeFile(path, `\n${JSON.stringify(curatedLine({ gse: 'GSE500' }))}\n\n`)

    const index = await new GeoCuratedCache(60_000).load(path, LIMITS)

    expect(index.records).toHaveLength(1)
    expect(index.skippedLines).toBe(0)
  })
})

describe('normalizeCuratedRecord', () => {
  it('projects one verified line into the record shape the search reads', () => {
    const record = normalizeCuratedRecord(curatedLine({
      gse: 'GSE500',
      diseases: ['非小细胞肺癌', '肺腺癌'],
      species: '人、小鼠',
      seqType: '转录组、单细胞转录组、蛋白组',
    }))

    expect(record).toMatchObject({
      gse: 'GSE500',
      disease: '非小细胞肺癌、肺腺癌',
      diseaseKeywords: ['非小细胞肺癌', '肺腺癌'],
      species: ['人', '小鼠'],
      seqType: ['转录组', '单细胞转录组'],
      tumorType: '',
      hasClinical: false,
      hasPrognosis: false,
      groupsTruncated: false,
      geoLink: 'https://example.test/geo',
    })
  })

  it('refuses a line the gate rejects, naming nothing it would have to guess', () => {
    expect(normalizeCuratedRecord('not an object')).toBeUndefined()
    expect(normalizeCuratedRecord(null)).toBeUndefined()
    expect(normalizeCuratedRecord([curatedLine()])).toBeUndefined()
    expect(normalizeCuratedRecord(curatedLine({ verified: false }))).toBeUndefined()
    expect(normalizeCuratedRecord(curatedLine({ gse: '   ' }))).toBeUndefined()
    expect(normalizeCuratedRecord(curatedLine({ diseases: [] }))).toBeUndefined()
    expect(normalizeCuratedRecord(curatedLine({ diseases: ['  ', ''] }))).toBeUndefined()
  })

  it('marks a joined disease text that outgrows its record bound as unreadable', () => {
    const long = '癌'.repeat(2000)
    expect(normalizeCuratedRecord(curatedLine({ diseases: [long, long, long] }))).toBeUndefined()
  })

  it('keeps only http(s) links and discloses a cut 分组 text', () => {
    const record = normalizeCuratedRecord(curatedLine({
      links: { geo: 'javascript:alert(1)', geo2r: 'https://example.test/geo2r', pubmed: 'ftp://example.test' },
      groups: '组'.repeat(7000),
    }))

    expect(record).toMatchObject({
      geoLink: '',
      geo2rLink: 'https://example.test/geo2r',
      pubmedLink: '',
      groupsTruncated: true,
    })
    expect((record?.groups ?? '').length).toBeLessThanOrEqual(6000)
  })
})

describe('the curated configuration bounds', () => {
  it('accepts the curated bound at exactly its ceiling', () => {
    expect(() => assertConfigBounds({
      ...CONFIG,
      curatedPath: 'D:/geo/curated-library.jsonl',
      maxCuratedBytes: CONFIG_CEILINGS.maxCuratedBytes,
    })).not.toThrow()
  })

  it('rejects a curated bound left at zero or over the ceiling while the path is set', () => {
    expect(() => assertConfigBounds({ ...CONFIG, curatedPath: 'D:/geo/curated-library.jsonl', maxCuratedBytes: 0 }))
      .toThrow(/maxCuratedBytes must be a positive integer no greater than 67108864, got 0 when curatedPath is set/u)
    expect(() => assertConfigBounds({
      ...CONFIG,
      curatedPath: 'D:/geo/curated-library.jsonl',
      maxCuratedBytes: CONFIG_CEILINGS.maxCuratedBytes + 1,
    })).toThrow(/maxCuratedBytes must be a positive integer no greater than 67108864, got 67108865 when curatedPath is set/u)
  })

  it('keeps the curated ceiling in the shared table', () => {
    expect(CONFIG_CEILINGS.maxCuratedBytes).toBe(67_108_864)
  })
})

describe('renderResult with a curated source', () => {
  it('discloses the curated path, its digest, its counts, and how many hits it contributed', async () => {
    const curated = [curatedRecordOf({ gse: 'GSE500', diseases: ['非小细胞肺癌'] })]
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] }, curatedLoaderOf(curated, { skippedLines: 2 }))
    const text = renderResult(result)

    expect(text).toContain('精选库：')
    expect(text).toContain('/fixtures/curated-library.jsonl')
    expect(text).toContain('b'.repeat(64))
    expect(text).toContain('读取 1 条')
    expect(text).toContain('跳过 2 行')
    expect(text).toContain('1 个数据集来自精选库')
  })

  it('prints no curated line for a disabled run', async () => {
    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: CONFIG },
      liveSignal(),
    )
    const text = renderResult(valueOrThrow(outcome))

    expect(text).not.toContain('精选库')
  })
})
