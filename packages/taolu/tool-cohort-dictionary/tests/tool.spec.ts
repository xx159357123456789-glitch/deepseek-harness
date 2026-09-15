/**
 * Tool-path behavior: the run outcome for hits and misses, the license and
 * evidence declarations every successful result carries, the boundary
 * rejections, and the model-facing text.
 *
 * Fixtures are written to a temp directory per test, and the real dictionary
 * readers run against them, so the tool is exercised end to end.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertConfigBounds, withinConfigCeiling } from '../src/config.ts'
import { readCharlsDictionary, readClhlsDictionary } from '../src/dictionary.ts'
import { TaoluCohortError } from '../src/errors.ts'
import { runSearch, renderResult, CHARLS_LICENSE_LIMITATION, CLHLS_EVIDENCE_LIMITATION, DICTIONARY_ONLY_LIMITATION, presentTaoluCohortCall, presentTaoluCohortResult } from '../src/tool.ts'
import { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME, type TaoluCohortConfig } from '../src/types.ts'
import { charlsCsvGbk } from './fixtures/charls-csv.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** The CLHLS fixture rows: the real header plus English-label variables. */
const CLHLS_ROWS = [
  ['Variable', 'Label'],
  ['trueage_18', 'validated age'],
  ['b12_18', 'self-reported health'],
  ['g511_18', 'blood pressure test for the 1st time: systolic'],
] as const

/** One fixture directory with both dictionaries, written per test. */
async function dictionaryDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-tool-'))
  roots.push(root)
  await writeFile(join(root, 'CHARLS.csv'), charlsCsvGbk())
  await writeFile(join(root, 'CLHLS.xlsx'), buildWorkbook([{ name: 'Sheet1', rows: [...CLHLS_ROWS] }]))
  return root
}

/** A validated configuration pointing at one fixture directory. */
function configFor(dataDir: string, overrides: Partial<TaoluCohortConfig> = {}): TaoluCohortConfig {
  return {
    dataDir,
    maxFileBytes: 4 * 1024 * 1024,
    maxRecords: 100_000,
    maxQueryChars: 100,
    maxMatches: 8,
    ...overrides,
  }
}

/** The real dictionary reader, as the plugin wires it. */
async function readDictionaries(policy: { dataDir: string; maxFileBytes: number; maxRecords: number }) {
  const charls = readCharlsDictionary(policy)
  const clhls = await readClhlsDictionary(policy)
  return { charls, clhls }
}

/** Run one search the way the tool body does. */
async function search(keyword: string, config: TaoluCohortConfig, signal: AbortSignal = new AbortController().signal) {
  return await runSearch(keyword, { readDictionaries, config }, signal)
}

describe('V3 standing declarations', () => {
  it('carries the license, evidence, and scope declarations on a completed result', async () => {
    const outcome = await search('健康', configFor(await dictionaryDir()))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.limitations).toEqual([
      CHARLS_LICENSE_LIMITATION,
      CLHLS_EVIDENCE_LIMITATION,
      DICTIONARY_ONLY_LIMITATION,
    ])
    expect(outcome.result.limitations.join('\n')).toContain('REQ-W3-002')
    expect(outcome.result.limitations.join('\n')).toContain('该队列暂无已核验证据，仅有变量字典')
    expect(outcome.result.limitations.join('\n')).toContain('不构成现实中该变量不存在的结论')
  })

  it('carries the same declarations on a no_match result', async () => {
    const outcome = await search('zzz不存在', configFor(await dictionaryDir()))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.status).toBe('no_match')
    expect(outcome.result.limitations).toContain(CHARLS_LICENSE_LIMITATION)
    expect(outcome.result.limitations).toContain(CLHLS_EVIDENCE_LIMITATION)
    expect(outcome.result.limitations).toContain(DICTIONARY_ONLY_LIMITATION)
    expect(renderResult(outcome.result)).toContain(CHARLS_LICENSE_LIMITATION)
  })
})

describe('V2 search outcome', () => {
  it('reports a CHARLS hit with queue provenance and both dictionary reads', async () => {
    const outcome = await search('性别', configFor(await dictionaryDir()))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    const result = outcome.result
    expect(result.status).toBe('completed')
    expect(result.metaVersion).toBe(TAOLU_COHORT_META_VERSION)
    expect(result.tool).toBe(TAOLU_COHORT_TOOL_NAME)
    expect(result.hits).toHaveLength(1)
    expect(result.hits?.[0]).toMatchObject({ queue: 'CHARLS', variable: 'gender', meaning: '性别', rowNumber: 2 })
    expect(result.sources).toHaveLength(2)
    expect(result.sources.map(source => source.queue)).toEqual(['CHARLS', 'CLHLS'])
    for (const source of result.sources) {
      expect(source.sha256).toMatch(/^[0-9a-f]{64}$/u)
      expect(source.records).toBeGreaterThan(0)
      expect(source.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/u)
    }
    expect(result.sources[0]).toMatchObject({ encoding: 'gbk', file: 'CHARLS.csv' })
    expect(result.sources[1]).toMatchObject({ encoding: 'utf-8', file: 'CLHLS.xlsx' })
    expect(result.totalMatches).toBe(1)
    expect(result.truncated).toBe(false)
  })

  it('reports a CLHLS hit for an English keyword', async () => {
    const outcome = await search('blood pressure', configFor(await dictionaryDir()))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.hits?.map(hit => hit.queue)).toEqual(['CLHLS'])
    expect(outcome.result.conclusion).toContain('共命中 1 个变量')
  })

  it('flags and counts hits the reported-match bound cuts', async () => {
    const outcome = await search('e', configFor(await dictionaryDir(), { maxMatches: 2 }))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.hits).toHaveLength(2)
    expect(outcome.result.hits?.map(hit => `${hit.queue}:${hit.variable}`)).toEqual(['CHARLS:gender', 'CHARLS:cesd10'])
    expect(outcome.result.totalMatches).toBe(6)
    expect(outcome.result.truncated).toBe(true)
    expect(outcome.result.limitations.join('\n')).toContain('仅返回前 2 条')
  })

  it('flags a read cut by the record bound', async () => {
    const outcome = await search('性别', configFor(await dictionaryDir(), { maxRecords: 1 }))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.sources.map(source => source.records)).toEqual([1, 1])
    expect(outcome.result.limitations.join('\n')).toContain('maxRecords 低于字典实际条数')
  })

  it('renders hits, the read report, and the declarations as model-facing text', async () => {
    const outcome = await search('性别', configFor(await dictionaryDir()))
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    const text = renderResult(outcome.result)
    expect(text).toContain('- [CHARLS] gender —— 性别（CHARLS.csv 第 2 行）')
    expect(text).toContain('字典读取报告：')
    expect(text).toContain('sha256 ')
    expect(text).toContain('限制与声明：')
  })
})

describe('V4 boundary rejections', () => {
  it('rejects an empty and a whitespace-only keyword', async () => {
    const config = configFor(await dictionaryDir())
    expect(await search('', config)).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(await search('   ', config)).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    const outcome = await search('   ', config)
    if (outcome.kind === 'failure') expect(outcome.message).toContain('non-empty string')
  })

  it('rejects a keyword over the character bound', async () => {
    const outcome = await search('字'.repeat(101), configFor(await dictionaryDir(), { maxQueryChars: 100 }))
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    if (outcome.kind !== 'failure') return
    expect(outcome.message).toContain('at most 100')
  })

  it('fails an over-bound dictionary with its stable code', async () => {
    const outcome = await search('性别', configFor(await dictionaryDir(), { maxFileBytes: 1 }))
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_OVER_BOUND' })
  })

  it('fails a missing dictionary with its stable code', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-tool-'))
    roots.push(root)
    const outcome = await search('性别', configFor(root))
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING' })
  })

  it('raises caller cancellation as an abort, not a failure result', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(search('性别', configFor(await dictionaryDir()), controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects configuration bounds outside their ceilings', () => {
    expect(() => assertConfigBounds(configFor('x', { maxMatches: 0 }))).toThrow(/maxMatches must be a positive integer/u)
    expect(() => assertConfigBounds(configFor('x', { maxRecords: 100_001 }))).toThrow(/maxRecords must not exceed 100000/u)
    expect(() => assertConfigBounds(configFor('  '))).toThrow(/dataDir must not be blank/u)
    expect(() => assertConfigBounds(configFor('x', { maxFileBytes: 2 ** 30 }))).toThrow(/maxFileBytes must not exceed/u)
    expect(withinConfigCeiling('maxQueryChars', 512)).toBe(true)
    expect(withinConfigCeiling('maxQueryChars', 513)).toBe(false)
    expect(withinConfigCeiling('dataDir', 1)).toBe(true)
  })
})

describe('presentation', () => {
  it('titles the pending card by the keyword', () => {
    expect(presentTaoluCohortCall({ keyword: '性别' })).toEqual({
      card: 'generic',
      title: '性别',
      kind: 'search',
      rawInput: '性别',
    })
  })

  it('titles the settled card by the conclusion and reads no foreign meta', () => {
    const card = presentTaoluCohortResult({ keyword: '性别' }, {
      isError: false,
      meta: {},
    } as never)
    expect(card).toBeUndefined()
  })
})
