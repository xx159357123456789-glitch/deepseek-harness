/**
 * V2 and V3: the deployed NHANES dictionary's measured structure and real
 * query behavior, asserted against the values an independent recomputation
 * produced from the same file (see the task report for the command).
 *
 * The suite self-skips on a host where the configured dictionary is absent;
 * wherever the file exists, a drift in its measured structure — record count,
 * distinct variable names, module count, field list, or SHA-256 — fails loud,
 * because a silent data swap would invalidate every recorded number.
 */
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  inspectNhanesDictionary,
  lookupNhanesVariables,
  NHANES_DICTIONARY_FIELDS,
  type TaoluNhanesConfig,
} from '../src/index.ts'

/** The deployed dictionary path, overridable for hosts that mount it elsewhere. */
const REAL_DATA_PATH = process.env.TAOLU_NHANES_DATA_PATH ?? 'D:/claude/taolu/public/nhanes-variables.json'

/** The SHA-256 the independent recomputation measured for the deployed file. */
const REAL_SHA256 = '05a442040f2bb88c22b5272601adfa5966db56e74d33293fd20b12683a38d74a'

/** The byte size the independent recomputation measured for the deployed file. */
const REAL_BYTES = 6_430_642

/** The structure numbers the independent recomputation measured. */
const REAL_RECORDS = 14_395
const REAL_DISTINCT_VARIABLE_NAMES = 12_667
const REAL_MODULES = 450

/** A configuration sized for the deployed dictionary. */
const realConfig: TaoluNhanesConfig = {
  dataPath: REAL_DATA_PATH,
  maxFileBytes: 32_000_000,
  maxRecords: 20_000,
  maxQueryChars: 200,
  maxMatches: 5,
  maxFieldChars: 200,
}

const describeReal = existsSync(REAL_DATA_PATH) ? describe : describe.skip

describeReal('deployed NHANES dictionary', () => {
  it('V2: the measured structure equals the independently recomputed numbers', async () => {
    const structure = await inspectNhanesDictionary(realConfig)
    expect(structure.recordCount).toBe(REAL_RECORDS)
    expect(structure.distinctVariableNames).toBe(REAL_DISTINCT_VARIABLE_NAMES)
    expect(structure.moduleCount).toBe(REAL_MODULES)
    expect(structure.fields).toEqual([...NHANES_DICTIONARY_FIELDS])
    expect(structure.fields).toHaveLength(7)
    expect(structure.source.bytes).toBe(REAL_BYTES)
    expect(structure.source.sha256).toBe(REAL_SHA256)
    expect(structure.source.readMs).toBeGreaterThanOrEqual(0)
  })

  it('V3: real queries answer with matches, provenance, and the standing limitations', async () => {
    for (const query of ['bp', 'bmx', 'diq', 'lbxgh', 'alq']) {
      const result = await lookupNhanesVariables(query, realConfig)
      expect(result.status).toBe('matched')
      expect(result.matchCount).toBeGreaterThan(0)
      expect(result.matches.length).toBeLessThanOrEqual(realConfig.maxMatches)
      expect(result.dictionaryFields).toEqual([...NHANES_DICTIONARY_FIELDS])
      expect(result.limitations.length).toBeGreaterThanOrEqual(3)
      expect(result.dictionary.source.sha256).toBe(REAL_SHA256)
      // The recorded provenance line: hits, source identity, and read cost.
      console.log(
        `[nhanes-real] query=${JSON.stringify(query)} matchCount=${String(result.matchCount)} `
          + `matchesTruncated=${String(result.matchesTruncated)} sha256=${result.dictionary.source.sha256} `
          + `bytes=${String(result.dictionary.source.bytes)} readMs=${String(result.dictionary.source.readMs)}`,
      )
    }
  })

  it('V3: a query no variable name carries settles as an honest no_match', async () => {
    const result = await lookupNhanesVariables('糖尿病', realConfig)
    expect(result.status).toBe('no_match')
    expect(result.matchCount).toBe(0)
    expect(result.dictionaryFields).toEqual([...NHANES_DICTIONARY_FIELDS])
    expect(result.limitations.length).toBeGreaterThanOrEqual(3)
  })

  it('V1: a high-matchCount query still carries no availability claim', async () => {
    const result = await lookupNhanesVariables('e', realConfig)
    expect(result.matchCount).toBeGreaterThan(1000)
    expect(result.status).toBe('matched')
    expect(result.matches).toHaveLength(realConfig.maxMatches)
    expect(result.matchesTruncated).toBe(true)
    expect(Object.keys(result)).not.toContain('canDoStudy')
    expect(result.limitations.find(line => line.includes('never evidence that NHANES data for the query exists')))
      .toBeDefined()
    console.log(`[nhanes-real] query="e" matchCount=${String(result.matchCount)} — envelope carries dictionaryFields (${String(result.dictionaryFields.length)}) and ${String(result.limitations.length)} limitations`)
  })
})
