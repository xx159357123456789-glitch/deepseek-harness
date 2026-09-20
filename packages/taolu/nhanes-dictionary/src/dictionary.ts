/**
 * Bounded, in-place reader of the NHANES variable dictionary.
 *
 * The configured file is read in full on every call and never copied or
 * cached, so a dictionary replaced between calls is read through its new
 * version. The reader enforces the configured byte and record bounds,
 * validates that every record carries exactly the seven known fields, hashes
 * the exact bytes it read, and measures the structure the lookup reports:
 * record count, distinct variable names, module count, and the field list.
 * @module @deepseek-ai/dsh-nhanes-dictionary/dictionary
 */

import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { TaoluNhanesError } from './errors.ts'
import {
  NHANES_CATEGORY_FIELD,
  NHANES_DESCRIPTION_EN_FIELD,
  NHANES_DESCRIPTION_ZH_FIELD,
  NHANES_DICTIONARY_FIELDS,
  NHANES_MODULE_FIELD,
  NHANES_POPULATION_FIELD,
  NHANES_SUMMARY_EN_FIELD,
  NHANES_VARIABLE_NAME_FIELD,
} from './constants.ts'
import type { TaoluNhanesConfig, TaoluNhanesDictionaryStructure } from './types.ts'

/** One dictionary record typed by its seven confirmed fields. */
export interface TaoluNhanesDictionaryRow {
  /** The dictionary's `所属 Category` value. */
  category: string
  /** The dictionary's `数据模块` value. */
  module: string
  /** The dictionary's `变量名称` value. */
  variableName: string
  /** The dictionary's `变量简介-英文` value. */
  summaryEn: string
  /** The dictionary's `变量详情-中文` value. */
  descriptionZh: string
  /** The dictionary's `变量详情-英文` value. */
  descriptionEn: string
  /** The dictionary's `变量针对的调查人群` value. */
  population: string
}

/** The dictionary a lookup reads: the measured structure plus its rows. */
export interface TaoluNhanesDictionary {
  /** The structure measured from the records and the exact read bytes. */
  structure: TaoluNhanesDictionaryStructure
  /** Every record, typed by its confirmed fields, in file order. */
  rows: readonly TaoluNhanesDictionaryRow[]
}

/** One raw record as JSON.parse produced it. */
type RawRecord = Record<string, unknown>

/** The seven known field names in dictionary column order. */
const KNOWN_FIELDS: readonly string[] = NHANES_DICTIONARY_FIELDS

/**
 * Read the configured dictionary, validate it, and measure its structure
 * together with its rows.
 * @param config - the validated deployment configuration.
 * @returns the measured structure and every row, in file order.
 * @throws {TaoluNhanesError} `SOURCE_MISSING` when the file cannot be read,
 * `SOURCE_OVER_BOUND` when it exceeds `maxFileBytes`, `SOURCE_OVER_RECORDS`
 * when it holds more than `maxRecords` records, `EMPTY_DICTIONARY` when it
 * parses to no records, and `INVALID_DICTIONARY` when a record deviates from
 * the seven known fields or their string values.
 */
export async function readNhanesDictionary(config: TaoluNhanesConfig): Promise<TaoluNhanesDictionary> {
  const { bytes, readMs } = await readDictionaryBytes(config)
  const hash = createHash('sha256')
  hash.update(bytes)
  const rows = parseRows(bytes)
  if (rows.length > config.maxRecords) {
    throw new TaoluNhanesError(
      'SOURCE_OVER_RECORDS',
      `the dictionary holds ${String(rows.length)} records, over the configured bound of ${String(config.maxRecords)}`,
    )
  }
  for (const [index, row] of rows.entries()) {
    assertKnownFields(row, index)
  }
  const variableNames = new Set(rows.map(row => row[NHANES_VARIABLE_NAME_FIELD] as string))
  const modules = new Set(rows.map(row => row[NHANES_MODULE_FIELD] as string))
  return {
    structure: {
      fields: Object.keys(rows[0] as RawRecord),
      recordCount: rows.length,
      distinctVariableNames: variableNames.size,
      moduleCount: modules.size,
      source: {
        fileName: basename(config.dataPath),
        sha256: hash.digest('hex'),
        bytes: bytes.byteLength,
        readMs,
      },
    },
    rows: rows.map(toTypedRow),
  }
}

/**
 * Read the configured dictionary and measure its structure without retaining
 * the rows, for callers that ask only what the dictionary carries.
 * @param config - the validated deployment configuration.
 * @returns the measured structure, including the source file identity.
 * @throws {TaoluNhanesError} the same rejections {@link readNhanesDictionary} produces.
 */
export async function inspectNhanesDictionary(config: TaoluNhanesConfig): Promise<TaoluNhanesDictionaryStructure> {
  return (await readNhanesDictionary(config)).structure
}

/** Read the dictionary bytes inside the configured byte bound. */
async function readDictionaryBytes(config: TaoluNhanesConfig): Promise<{ bytes: Buffer; readMs: number }> {
  let size: number
  try {
    size = (await stat(config.dataPath)).size
  } catch (error: unknown) {
    throw new TaoluNhanesError('SOURCE_MISSING', `the configured dictionary cannot be read: ${messageOf(error)}`)
  }
  if (size > config.maxFileBytes) {
    throw new TaoluNhanesError(
      'SOURCE_OVER_BOUND',
      `the dictionary is ${String(size)} bytes, over the configured bound of ${String(config.maxFileBytes)}`,
    )
  }
  const startedAt = Date.now()
  const bytes = await readFile(config.dataPath)
  return { bytes, readMs: Date.now() - startedAt }
}

/** Parse the dictionary bytes into raw records or fail loud. */
function parseRows(bytes: Buffer): readonly RawRecord[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch (error: unknown) {
    throw new TaoluNhanesError('INVALID_DICTIONARY', `the dictionary is not valid JSON: ${messageOf(error)}`)
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new TaoluNhanesError('EMPTY_DICTIONARY', 'the dictionary parses to no records')
  }
  for (const [index, row] of parsed.entries()) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      throw new TaoluNhanesError('INVALID_DICTIONARY', `record ${String(index)} is not a JSON object`)
    }
    for (const field of Object.keys(row)) {
      if (typeof row[field] !== 'string') {
        throw new TaoluNhanesError('INVALID_DICTIONARY', `record ${String(index)} field ${field} is not a string`)
      }
    }
  }
  return parsed as readonly RawRecord[]
}

/** Require one record's field set to equal the seven known names exactly. */
function assertKnownFields(row: RawRecord, index: number): void {
  const actual = Object.keys(row).sort()
  const expected = [...KNOWN_FIELDS].sort()
  const missing = expected.filter(field => !actual.includes(field))
  const unexpected = actual.filter(field => !expected.includes(field))
  if (missing.length > 0 || unexpected.length > 0) {
    const parts = [
      ...missing.map(field => `missing ${field}`),
      ...unexpected.map(field => `unexpected ${field}`),
    ]
    throw new TaoluNhanesError('INVALID_DICTIONARY', `record ${String(index)} field set drifted from the seven known fields: ${parts.join('; ')}`)
  }
}

/** Project one validated raw record onto its typed row. */
function toTypedRow(row: RawRecord): TaoluNhanesDictionaryRow {
  return {
    category: row[NHANES_CATEGORY_FIELD] as string,
    module: row[NHANES_MODULE_FIELD] as string,
    variableName: row[NHANES_VARIABLE_NAME_FIELD] as string,
    summaryEn: row[NHANES_SUMMARY_EN_FIELD] as string,
    descriptionZh: row[NHANES_DESCRIPTION_ZH_FIELD] as string,
    descriptionEn: row[NHANES_DESCRIPTION_EN_FIELD] as string,
    population: row[NHANES_POPULATION_FIELD] as string,
  }
}

/** The message of a thrown value, for inclusion in a stable error. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
