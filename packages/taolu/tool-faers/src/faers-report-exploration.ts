/**
 * The report-exploration side of the FAERS pure logic, adapted from the
 * upstream `packages/taolu-business/src/faers-report-exploration.ts`.
 *
 * Upstream this file parsed aggregate exploration results — label/report-count
 * buckets with a 50-value ceiling and case-insensitive label uniqueness — and
 * parsed analysis-workbench filters whose surfaces this capability does not
 * expose. This adaptation ports the bucket and report-count validation (the
 * logic every reading flows through) and leaves the workbench filter parser
 * unported: the precheck takes one keyword and one mode, and no consumer here
 * reads a filter, so a ported parser would be dead code.
 * @module @deepseek-ai/dsh-tool-faers/faers-report-exploration
 */

import { FaersError } from './errors.ts'
import { safeReadingText } from './faers-drug-search.ts'
import { WIRE_BOUNDS } from './wire.ts'

/** One label/report-count pair, as every facet family reports it. */
export interface FaersReportBucket {
  /** The facet value, e.g. a preferred term, a SOC name, or a drug name. */
  label: string
  /** How many distinct reports carry the label. A report count, nothing more. */
  reportCount: number
}

/**
 * Validate one facet family of a reading.
 * @param value - the untrusted bucket array a query produced.
 * @param name - the family name a failure names.
 * @returns the buckets, with every label and count copied.
 * @throws {FaersError} `INVALID_RESULT` when the array exceeds
 * {@link WIRE_BOUNDS.facetValues}, a bucket has the wrong shape, a label is
 * not a usable string, a count is not a non-negative integer, or two labels
 * collide case-insensitively.
 */
export function parseFaersReportBuckets(value: unknown, name: string): FaersReportBucket[] {
  if (!Array.isArray(value) || value.length > WIRE_BOUNDS.facetValues) {
    throw new FaersError('INVALID_RESULT', `FAERS ${name} buckets are invalid`)
  }
  const result = value.map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new FaersError('INVALID_RESULT', `FAERS ${name} bucket is invalid`)
    }
    const record = entry as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.length !== 2 || !keys.includes('label') || !keys.includes('reportCount')) {
      throw new FaersError('INVALID_RESULT', `FAERS ${name} bucket has an unexpected key set`)
    }
    return {
      label: safeReadingText(record.label, `${name}.label`, WIRE_BOUNDS.label),
      reportCount: parseFaersReportCount(record.reportCount, `${name}.reportCount`),
    }
  })
  const labels = new Set(result.map(bucket => bucket.label.toUpperCase()))
  if (labels.size !== result.length) {
    throw new FaersError('INVALID_RESULT', `FAERS ${name} buckets are duplicated`)
  }
  return result
}

/**
 * Validate one report count: a non-negative safe integer.
 * @param value - the untrusted count.
 * @param name - the field path a failure names.
 * @returns the count.
 * @throws {FaersError} `INVALID_RESULT` when the count is not a non-negative
 * safe integer.
 */
export function parseFaersReportCount(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new FaersError('INVALID_RESULT', `FAERS ${name} is invalid`)
  }
  return value
}

/**
 * Interpret one text cell of a count query: PostgreSQL renders `COUNT` as
 * decimal text, and a value outside the safe-integer range is a reading this
 * package refuses rather than silently rounding.
 * @param cell - the raw text cell, `null`, or an absent cell.
 * @param name - the field path a failure names.
 * @returns the parsed count.
 * @throws {FaersError} `INVALID_RESULT` when the cell is not a decimal
 * rendering of a non-negative safe integer.
 */
export function reportCountFromCell(cell: unknown, name: string): number {
  if (typeof cell !== 'string' || !/^\d{1,15}$/u.test(cell)) {
    throw new FaersError('INVALID_RESULT', `FAERS ${name} is not a usable count`)
  }
  return parseFaersReportCount(Number(cell), name)
}
