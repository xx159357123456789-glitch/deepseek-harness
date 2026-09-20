/**
 * Deterministic substring matching over the dictionary's variable-name field.
 *
 * Matching is case-insensitive and bounded: `matchCount` counts every matching
 * record, while at most `maxMatches` bounded rows travel in the result and
 * `matchesTruncated` states when more exist. A variable name recurring in
 * several modules counts once per record, and the other dictionary fields are
 * never searched.
 * @module @deepseek-ai/dsh-nhanes-dictionary/match
 */

import type { TaoluNhanesDictionaryRow } from './dictionary.ts'
import { TaoluNhanesError } from './errors.ts'
import {
  NHANES_CATEGORY_FIELD,
  NHANES_DESCRIPTION_EN_FIELD,
  NHANES_DESCRIPTION_ZH_FIELD,
  NHANES_MODULE_FIELD,
  NHANES_POPULATION_FIELD,
  NHANES_SUMMARY_EN_FIELD,
  NHANES_VARIABLE_NAME_FIELD,
} from './constants.ts'
import type { TaoluNhanesConfig, TaoluNhanesMatch, TaoluNhanesMatchSet } from './types.ts'

/**
 * Validate and normalize the query a lookup runs.
 * @param query - the query exactly as the caller supplied it.
 * @param config - the validated deployment configuration.
 * @returns the trimmed query.
 * @throws {TaoluNhanesError} `INVALID_INPUT` when the query is empty after
 * trimming or exceeds `maxQueryChars`.
 */
export function validateNhanesQuery(query: string, config: TaoluNhanesConfig): string {
  const trimmed = query.trim()
  if (trimmed.length === 0) {
    throw new TaoluNhanesError('INVALID_INPUT', 'the query must be a non-empty string')
  }
  if (trimmed.length > config.maxQueryChars) {
    throw new TaoluNhanesError(
      'INVALID_INPUT',
      `the query must be at most ${String(config.maxQueryChars)} characters, got ${String(trimmed.length)}`,
    )
  }
  return trimmed
}

/**
 * Match one query against every row's variable name and bound the reported
 * rows.
 * @param rows - the dictionary rows, in file order.
 * @param query - the trimmed query {@link validateNhanesQuery} produced.
 * @param maxMatches - the configured row bound for one result.
 * @param maxFieldChars - the configured per-field character bound.
 * @returns the full matching-record count, the first bounded rows, and
 * whether records exist beyond them.
 */
export function matchNhanesRows(
  rows: readonly TaoluNhanesDictionaryRow[],
  query: string,
  maxMatches: number,
  maxFieldChars: number,
): TaoluNhanesMatchSet {
  const needle = query.toLowerCase()
  const matches: TaoluNhanesMatch[] = []
  let matchCount = 0
  for (const row of rows) {
    if (!row.variableName.toLowerCase().includes(needle)) continue
    matchCount += 1
    if (matches.length >= maxMatches) continue
    matches.push(boundRow(row, maxFieldChars))
  }
  return { matchCount, matches, matchesTruncated: matchCount > matches.length }
}

/** Project one row onto a match row with every field bounded. */
function boundRow(row: TaoluNhanesDictionaryRow, maxFieldChars: number): TaoluNhanesMatch {
  const truncatedFields: string[] = []
  return {
    variableName: boundedField(row.variableName, NHANES_VARIABLE_NAME_FIELD, maxFieldChars, truncatedFields),
    category: boundedField(row.category, NHANES_CATEGORY_FIELD, maxFieldChars, truncatedFields),
    module: boundedField(row.module, NHANES_MODULE_FIELD, maxFieldChars, truncatedFields),
    summaryEn: boundedField(row.summaryEn, NHANES_SUMMARY_EN_FIELD, maxFieldChars, truncatedFields),
    descriptionZh: boundedField(row.descriptionZh, NHANES_DESCRIPTION_ZH_FIELD, maxFieldChars, truncatedFields),
    descriptionEn: boundedField(row.descriptionEn, NHANES_DESCRIPTION_EN_FIELD, maxFieldChars, truncatedFields),
    population: boundedField(row.population, NHANES_POPULATION_FIELD, maxFieldChars, truncatedFields),
    truncatedFields,
  }
}

/**
 * Retain one field value inside the character bound, recording the original
 * field name when the value was cut.
 * @param value - the exact dictionary value.
 * @param field - the field's original dictionary name, for the truncation note.
 * @param maxFieldChars - the configured per-field character bound.
 * @param truncatedFields - the accumulator collecting cut field names.
 * @returns the retained value.
 */
function boundedField(value: string, field: string, maxFieldChars: number, truncatedFields: string[]): string {
  if (value.length <= maxFieldChars) return value
  truncatedFields.push(field)
  return value.slice(0, maxFieldChars)
}
