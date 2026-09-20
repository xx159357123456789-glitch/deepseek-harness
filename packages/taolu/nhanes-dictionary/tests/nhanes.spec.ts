/**
 * The honesty invariant and the bounded rejections of the NHANES dictionary
 * lookup, over a synthetic ten-record dictionary in the real seven-field
 * schema (`tests/fixtures/dictionary.json`).
 *
 * V1 pins the envelope contract: every result — matched or not — carries the
 * measured `dictionaryFields` and the standing `limitations`, and no field of
 * the envelope can be read as a claim that NHANES data for the query exists.
 * V4 pins the bounded rejections: empty and over-long queries, oversized
 * files, over-bound record counts, and schema drift all fail loud with their
 * stable codes before any match is reported.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  assertNhanesConfig,
  inspectNhanesDictionary,
  lookupNhanesVariables,
  matchNhanesRows,
  NHANES_DICTIONARY_FIELDS,
  readNhanesDictionary,
  validateNhanesQuery,
  type TaoluNhanesConfig,
} from '../src/index.ts'

/** The fixture dictionary, in the real seven-field schema. */
const fixturePath = fileURLToPath(new URL('./fixtures/dictionary.json', import.meta.url))

/** The configuration every fixture lookup runs under. */
const fixtureConfig: TaoluNhanesConfig = {
  dataPath: fixturePath,
  maxFileBytes: 1_000_000,
  maxRecords: 20,
  maxQueryChars: 64,
  maxMatches: 3,
  maxFieldChars: 200,
}

/** Field names a result envelope must never carry in an availability sense. */
const OVERCLAIM_KEY_PATTERN = /cycle|year|dataset|url|availab|feasib|cando|hasdata|canstudy/i

/** The exact top-level key order of a settled lookup envelope. */
const ENVELOPE_KEYS = [
  'status',
  'metaVersion',
  'tool',
  'query',
  'matchCount',
  'matches',
  'matchesTruncated',
  'dictionaryFields',
  'dictionary',
  'limitations',
] as const

/** Collect every object key of a JSON value, for the overclaim key scan. */
function collectKeys(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const entry of value) collectKeys(entry, into)
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, entry] of Object.entries(value)) {
      into.push(key)
      collectKeys(entry, into)
    }
  }
  return into
}

/** Assert the full honesty envelope on one lookup result. */
function assertHonestEnvelope(result: Awaited<ReturnType<typeof lookupNhanesVariables>>): void {
  expect(result.dictionaryFields).toEqual([...NHANES_DICTIONARY_FIELDS])
  expect(result.dictionaryFields).toHaveLength(7)
  expect(result.limitations.length).toBeGreaterThanOrEqual(3)
  expect(Object.keys(result)).toEqual([...ENVELOPE_KEYS])
  for (const key of collectKeys(result)) expect(key).not.toMatch(OVERCLAIM_KEY_PATTERN)
  const availability = result.limitations
    .find(line => line.includes('never evidence that NHANES data for the query exists'))
  expect(availability).toBeDefined()
}

/** Assert a synchronous call rejects with the stable code. */
function assertRejection(run: () => unknown, code: string): void {
  try {
    run()
    expect.unreachable(`expected a rejection with code ${code}`)
  } catch (error: unknown) {
    expect(error).toMatchObject({ code })
  }
}

describe('fixture dictionary', () => {
  it('V1: a high-match query carries the field list and limitations and no availability field', async () => {
    const result = await lookupNhanesVariables('b', fixtureConfig)
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(7)
    expect(result.matches).toHaveLength(3)
    expect(result.matchesTruncated).toBe(true)
    assertHonestEnvelope(result)
  })

  it('V1: a no-match result still carries the field list and limitations', async () => {
    const result = await lookupNhanesVariables('no such variable name', fixtureConfig)
    expect(result.status).toBe('no_match')
    expect(result.matchCount).toBe(0)
    expect(result.matches).toHaveLength(0)
    expect(result.matchesTruncated).toBe(false)
    assertHonestEnvelope(result)
  })

  it('trims the query and matches variable names case-insensitively', async () => {
    const result = await lookupNhanesVariables('  BPX  ', fixtureConfig)
    expect(result.query).toBe('BPX')
    expect(result.matchCount).toBe(3)
    expect(result.matchesTruncated).toBe(false)
    expect(result.matches.every(match => match.variableName.includes('bpx'))).toBe(true)
  })

  it('counts a name recurring across modules once per record', async () => {
    const result = await lookupNhanesVariables('bpxdiast', fixtureConfig)
    expect(result.matchCount).toBe(2)
    expect(result.matches.map(match => match.module)).toEqual(['BPX_J', 'BPXO_J'])
  })

  it('bounds each field at maxFieldChars and names the cut fields', async () => {
    const result = await lookupNhanesVariables('bmxbmi', { ...fixtureConfig, maxFieldChars: 10 })
    const match = result.matches[0]
    expect(match).toBeDefined()
    expect(match?.variableName).toBe('bmxbmi')
    expect(match?.summaryEn).toHaveLength(10)
    expect(match?.summaryEn.startsWith('Body Mass')).toBe(true)
    expect(match?.population.length).toBeLessThanOrEqual(10)
    expect(match?.truncatedFields).toEqual(['所属 Category', '变量简介-英文', '变量详情-中文', '变量详情-英文', '变量针对的调查人群'])
  })

  it('keeps an empty field value and the truncation state honest', async () => {
    const result = await lookupNhanesVariables('lbxtr', fixtureConfig)
    const match = result.matches[0]
    expect(match?.descriptionZh).toBe('')
    expect(match?.truncatedFields).toEqual([])
    expect(result.matchesTruncated).toBe(false)
  })

  it('reports the measured dictionary structure next to the matches', async () => {
    const result = await lookupNhanesVariables('diq', fixtureConfig)
    expect(result.dictionary.recordCount).toBe(10)
    expect(result.dictionary.distinctVariableNames).toBe(9)
    expect(result.dictionary.moduleCount).toBe(7)
    expect(result.dictionary.source.fileName).toBe('dictionary.json')
    expect(result.dictionary.source.bytes).toBeGreaterThan(0)
    expect(result.dictionary.source.readMs).toBeGreaterThanOrEqual(0)
    expect(result.dictionary.source.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('matches over typed rows without reading the file again', () => {
    const rows = [{
      category: 'Examination',
      module: 'BMX_J',
      variableName: 'bmxbmi',
      summaryEn: 'Body Mass Index (kg/m**2)',
      descriptionZh: '体质指数',
      descriptionEn: 'Body Mass Index (kg/m**2)',
      population: 'Both males and females 2 YEARS - 150 YEARS',
    }]
    const matchSet = matchNhanesRows(rows, 'BMI', 5, 100)
    expect(matchSet.matchCount).toBe(1)
    expect(matchSet.matchesTruncated).toBe(false)
  })

  it('rejects an empty or over-bound query before reading the file', () => {
    assertRejection(() => validateNhanesQuery('', fixtureConfig), 'INVALID_INPUT')
    assertRejection(() => validateNhanesQuery('   ', fixtureConfig), 'INVALID_INPUT')
    assertRejection(() => validateNhanesQuery('x'.repeat(fixtureConfig.maxQueryChars + 1), fixtureConfig), 'INVALID_INPUT')
    expect(validateNhanesQuery(' bp ', fixtureConfig)).toBe('bp')
  })
})

describe('bounded rejections', () => {
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-nhanes-dictionary-'))
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('rejects a missing source', async () => {
    const missing = join(root, 'absent.json')
    expect(existsSync(missing)).toBe(false)
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: missing }))
      .rejects.toMatchObject({ code: 'SOURCE_MISSING' })
  })

  it('rejects an oversized source', async () => {
    const oversized = join(root, 'oversized.json')
    await writeFile(oversized, 'x'.repeat(64), 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: oversized, maxFileBytes: 8 }))
      .rejects.toMatchObject({ code: 'SOURCE_OVER_BOUND' })
  })

  it('rejects a dictionary over the record bound', async () => {
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, maxRecords: 5 }))
      .rejects.toMatchObject({ code: 'SOURCE_OVER_RECORDS' })
  })

  it('rejects an empty dictionary', async () => {
    const empty = join(root, 'empty.json')
    await writeFile(empty, '[]', 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: empty }))
      .rejects.toMatchObject({ code: 'EMPTY_DICTIONARY' })
  })

  it('rejects invalid JSON', async () => {
    const invalid = join(root, 'invalid.json')
    await writeFile(invalid, '{"not": "an array"', 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: invalid }))
      .rejects.toMatchObject({ code: 'INVALID_DICTIONARY' })
  })

  it('rejects records that are not objects', async () => {
    const drifted = join(root, 'not-objects.json')
    await writeFile(drifted, '[1, 2]', 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: drifted }))
      .rejects.toMatchObject({ code: 'INVALID_DICTIONARY' })
  })

  it('rejects a record with a non-string value', async () => {
    const drifted = join(root, 'non-string.json')
    const rows = JSON.parse(await readFile(fixturePath, 'utf8')) as unknown[]
    ;(rows[0] as Record<string, unknown>)['变量名称'] = 7
    await writeFile(drifted, JSON.stringify(rows), 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: drifted }))
      .rejects.toMatchObject({ code: 'INVALID_DICTIONARY' })
  })

  it('rejects a dictionary with an extra field', async () => {
    const drifted = join(root, 'extra-field.json')
    const rows = JSON.parse(await readFile(fixturePath, 'utf8')) as unknown[]
    ;(rows[0] as Record<string, unknown>)['调查周期'] = '1999-2000'
    await writeFile(drifted, JSON.stringify(rows), 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: drifted }))
      .rejects.toMatchObject({ code: 'INVALID_DICTIONARY' })
  })

  it('rejects a dictionary with a missing field', async () => {
    const drifted = join(root, 'missing-field.json')
    const rows = JSON.parse(await readFile(fixturePath, 'utf8')) as unknown[]
    delete (rows[0] as Record<string, unknown>)['变量针对的调查人群']
    await writeFile(drifted, JSON.stringify(rows), 'utf8')
    await expect(lookupNhanesVariables('bp', { ...fixtureConfig, dataPath: drifted }))
      .rejects.toMatchObject({ code: 'INVALID_DICTIONARY' })
  })
})

describe('configuration validation', () => {
  it('fails naming every unusable field', () => {
    let message = ''
    try {
      assertNhanesConfig({
        dataPath: '   ',
        maxFileBytes: 0,
        maxRecords: -1,
        maxQueryChars: 1.5,
        maxMatches: Number.NaN,
        maxFieldChars: 10,
      })
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : String(error)
    }
    expect(message).toContain('invalid configuration')
    expect(message).toContain('dataPath must be a non-blank string')
    expect(message).toContain('maxFileBytes must be a positive integer, got 0')
    expect(message).toContain('maxRecords must be a positive integer, got -1')
    expect(message).toContain('maxQueryChars must be a positive integer, got 1.5')
    expect(message).toContain('maxMatches must be a positive integer, got NaN')
  })

  it('accepts the fixture configuration', () => {
    expect(() => assertNhanesConfig(fixtureConfig)).not.toThrow()
  })

  it('measures a structure without retaining rows', async () => {
    const structure = await inspectNhanesDictionary(fixtureConfig)
    const { rows } = await readNhanesDictionary(fixtureConfig)
    expect(structure.recordCount).toBe(rows.length)
    expect(structure.fields).toEqual([...NHANES_DICTIONARY_FIELDS])
  })
})
