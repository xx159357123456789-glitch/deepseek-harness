/**
 * Dictionary reading behavior: explicit GBK/UTF-8 decoding, CSV and worksheet
 * parsing, SHA-256 identity, and every format-drift rejection the readers own.
 *
 * Fixtures are written to a temp directory per test: the CHARLS bytes come
 * from the precomputed GBK fixture, the CLHLS workbook from the test-only XLSX
 * writer, so the readers are exercised end to end.
 */

import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decodeDictionaryText, inspectSources, parseCsvRows, readCharlsDictionary, readClhlsDictionary, sha256Hex } from '../src/dictionary.ts'
import { TaoluCohortError } from '../src/errors.ts'
import { charlsCsvGbk, charlsCsvUtf8Bom, charlsCsvUtf8NoBom } from './fixtures/charls-csv.ts'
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
async function dictionaryDir(options: {
  charls?: Buffer
  clhlsRows?: readonly (readonly string[])[]
  clhlsBytes?: Buffer
  skipCharls?: boolean
  skipClhls?: boolean
} = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-dict-'))
  roots.push(root)
  if (!options.skipCharls) await writeFile(join(root, 'CHARLS.csv'), options.charls ?? charlsCsvGbk())
  if (!options.skipClhls) {
    const bytes = options.clhlsBytes ?? buildWorkbook([{ name: 'Sheet1', rows: options.clhlsRows ?? [...CLHLS_ROWS] }])
    await writeFile(join(root, 'CLHLS.xlsx'), bytes)
  }
  return root
}

/** The read policy one fixture directory reads under. */
function policyFor(dataDir: string, overrides: { maxFileBytes?: number; maxRecords?: number } = {}): { dataDir: string; maxFileBytes: number; maxRecords: number } {
  return {
    dataDir,
    maxFileBytes: overrides.maxFileBytes ?? 4 * 1024 * 1024,
    maxRecords: overrides.maxRecords ?? 100_000,
  }
}

describe('CHARLS.csv reading', () => {
  it('decodes GBK explicitly and reports the read identity', async () => {
    const bytes = charlsCsvGbk()
    const read = readCharlsDictionary(policyFor(await dictionaryDir({ charls: bytes })))
    expect(read.queue).toBe('CHARLS')
    expect(read.file).toBe('CHARLS.csv')
    expect(read.encoding).toBe('gbk')
    expect(read.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(read.byteSize).toBe(bytes.length)
    expect(read.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/u)
    expect(read.records).toBe(4)
    expect(read.recordsTruncated).toBe(false)
    expect(read.entries).toEqual([
      { variable: 'gender', meaning: '性别', rowNumber: 2 },
      { variable: 'srh', meaning: '自评健康', rowNumber: 3 },
      { variable: 'cesd10', meaning: '心理健康(30分,越大越差)', rowNumber: 4 },
      { variable: 'diabe_1', meaning: '糖尿病(包括血检检测)', rowNumber: 5 },
    ])
  })

  it('decodes a byte-order-marked UTF-8 re-encoding as UTF-8', async () => {
    const read = readCharlsDictionary(policyFor(await dictionaryDir({ charls: charlsCsvUtf8Bom() })))
    expect(read.encoding).toBe('utf-8')
    expect(read.entries.map(entry => entry.variable)).toEqual(['gender', 'srh', 'cesd10', 'diabe_1'])
    expect(read.entries[2]?.meaning).toBe('心理健康(30分,越大越差)')
  })

  it('rejects a BOM-less UTF-8 file instead of silently mojibake-reading it', async () => {
    const dir = await dictionaryDir({ charls: charlsCsvUtf8NoBom() })
    expect(() => readCharlsDictionary(policyFor(dir))).toThrow(TaoluCohortError)
    expect(() => readCharlsDictionary(policyFor(dir))).toThrow(/header/u)
  })

  it('keeps a quoted embedded comma inside one field', () => {
    const rows = parseCsvRows('列名,含义\r\ncesd10,"心理健康(30分,越大越差)"\r\n')
    expect(rows).toEqual([['列名', '含义'], ['cesd10', '心理健康(30分,越大越差)']])
  })

  it('parses quoted newlines, doubled quotes, and LF-only rows', () => {
    expect(parseCsvRows('a,"b\nc"\r\nd,"e""f"\nx,y\n')).toEqual([
      ['a', 'b\nc'],
      ['d', 'e"f'],
      ['x', 'y'],
    ])
  })

  it('rejects a data row whose field count drifted', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-dict-'))
    roots.push(root)
    await writeFile(join(root, 'CHARLS.csv'), Buffer.concat([charlsCsvGbk(), Buffer.from('a,b,c\r\n', 'utf8')]))
    expect(() => readCharlsDictionary(policyFor(root))).toThrow(/row 6 has 3 fields/u)
  })

  it('reports a bounded read instead of reading the whole dictionary', async () => {
    const read = readCharlsDictionary(policyFor(await dictionaryDir(), { maxRecords: 2 }))
    expect(read.records).toBe(2)
    expect(read.recordsTruncated).toBe(true)
    expect(read.entries.map(entry => entry.variable)).toEqual(['gender', 'srh'])
  })

  it('keeps an interior blank line from renumbering the rows that follow', async () => {
    // Slice the canonical GBK fixture between the `gender` and `srh` rows and
    // insert one blank line, so the reader must report srh at its true row 4.
    const gbk = charlsCsvGbk()
    const bytes = Buffer.concat([gbk.subarray(0, 24), Buffer.from('\r\n', 'binary'), gbk.subarray(24)])
    const read = readCharlsDictionary(policyFor(await dictionaryDir({ charls: bytes })))
    expect(read.entries.map(entry => entry.rowNumber)).toEqual([2, 4, 5, 6])
    expect(read.entries[1]).toMatchObject({ variable: 'srh', meaning: '自评健康' })
  })
})

describe('CLHLS.xlsx reading', () => {
  it('reads the first worksheet with row numbers and the read identity', async () => {
    const bytes = buildWorkbook([{ name: 'Sheet1', rows: [...CLHLS_ROWS] }])
    const read = await readClhlsDictionary(policyFor(await dictionaryDir({ clhlsBytes: bytes })))
    expect(read.queue).toBe('CLHLS')
    expect(read.file).toBe('CLHLS.xlsx')
    expect(read.encoding).toBe('utf-8')
    expect(read.sha256).toBe(sha256Hex(bytes))
    expect(read.records).toBe(3)
    expect(read.recordsTruncated).toBe(false)
    expect(read.entries).toEqual([
      { variable: 'trueage_18', meaning: 'validated age', rowNumber: 2 },
      { variable: 'b12_18', meaning: 'self-reported health', rowNumber: 3 },
      { variable: 'g511_18', meaning: 'blood pressure test for the 1st time: systolic', rowNumber: 4 },
    ])
  })

  it('keeps a dropped empty row from renumbering the rows that remain', async () => {
    const read = await readClhlsDictionary(policyFor(await dictionaryDir({
      clhlsRows: [['Variable', 'Label'], ['a1', 'one'], [], ['a2', 'two']],
    })))
    expect(read.entries.map(entry => entry.rowNumber)).toEqual([2, 4])
  })

  it('rejects a workbook whose header drifted', async () => {
    expect(readClhlsDictionary(policyFor(await dictionaryDir({
      clhlsRows: [['var', 'desc'], ['a1', 'one']],
    })))).rejects.toMatchObject({ code: 'INVALID_SOURCE' })
  })

  it('rejects a workbook that is not a workbook', async () => {
    expect(readClhlsDictionary(policyFor(await dictionaryDir({ clhlsBytes: Buffer.from('not a zip archive') }))))
      .rejects.toMatchObject({ code: 'INVALID_SOURCE' })
  })

  it('rejects a row with an empty variable name or meaning', async () => {
    expect(readClhlsDictionary(policyFor(await dictionaryDir({
      clhlsRows: [['Variable', 'Label'], ['a1', '']],
    })))).rejects.toMatchObject({ code: 'INVALID_SOURCE' })
  })
})

describe('source policy', () => {
  it('fails a missing dictionary and an over-bound dictionary by name', async () => {
    const dir = await dictionaryDir({ skipClhls: true })
    expect(() => inspectSources(policyFor(dir))).toThrow(/CLHLS\.xlsx/u)
    expect(() => inspectSources(policyFor(dir))).toThrow(TaoluCohortError)
    const overBound = policyFor(await dictionaryDir(), { maxFileBytes: 1 })
    expect(() => inspectSources(overBound)).toThrow(/over the configured 1-byte bound/u)
    expect(() => readCharlsDictionary(overBound)).toThrow(TaoluCohortError)
    expect(() => inspectSources(policyFor(join(dir, '..', 'missing-dir')))).toThrow(/does not exist/u)
  })

  it('decodes only the declared encodings', () => {
    const decoded = decodeDictionaryText(charlsCsvGbk(), 'CHARLS.csv')
    expect(decoded.encoding).toBe('gbk')
    expect(decoded.text.startsWith('列名,含义')).toBe(true)
    expect(decodeDictionaryText(charlsCsvUtf8Bom(), 'CHARLS.csv').encoding).toBe('utf-8')
    expect(() => decodeDictionaryText(Buffer.from([0xEF, 0xBB, 0xBF, 0xFF, 0xFE, 0xFF]), 'CHARLS.csv'))
      .toThrow(/does not decode as UTF-8/u)
  })
})
