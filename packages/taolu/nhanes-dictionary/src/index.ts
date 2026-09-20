/**
 * `@deepseek-ai/dsh-nhanes-dictionary`: deterministic substring lookup over a
 * deployment-configured NHANES variable dictionary.
 *
 * The package answers exactly one bounded question — which variable names a
 * substring matches, and which fields this dictionary actually carries — and
 * refuses to answer more. The dictionary carries no survey cycle, year,
 * dataset file name, or CDC URL, so every result carries the measured
 * `dictionaryFields` and the standing `limitations`, and the lookup never
 * fabricates the facts the dictionary does not have. The LLM flow of the
 * retired taolu route is replaced by the calling agent itself; this package
 * registers nothing, holds no state, and reaches no network and no model.
 *
 * The exports here are the pure operations a consumer (the future Cordis
 * tool registration) composes, beside the constants and types a reader names.
 * @module @deepseek-ai/dsh-nhanes-dictionary
 */

import { readNhanesDictionary } from './dictionary.ts'
import { matchNhanesRows, validateNhanesQuery } from './match.ts'
import { assertNhanesConfig } from './config.ts'
import { buildNhanesLookup } from './result.ts'
import type { TaoluNhanesConfig, TaoluNhanesLookup } from './types.ts'

export { assertNhanesConfig } from './config.ts'
export { readNhanesDictionary, inspectNhanesDictionary, type TaoluNhanesDictionary, type TaoluNhanesDictionaryRow } from './dictionary.ts'
export { TaoluNhanesError, type TaoluNhanesErrorCode } from './errors.ts'
export {
  NHANES_CATEGORY_FIELD,
  NHANES_DESCRIPTION_EN_FIELD,
  NHANES_DESCRIPTION_ZH_FIELD,
  NHANES_DICTIONARY_FIELDS,
  NHANES_MODULE_FIELD,
  NHANES_POPULATION_FIELD,
  NHANES_SUMMARY_EN_FIELD,
  NHANES_VARIABLE_NAME_FIELD,
  TAOLU_NHANES_META_VERSION,
  TAOLU_NHANES_TOOL_NAME,
} from './constants.ts'
export { buildNhanesLookup, nhanesStandingLimitations } from './result.ts'
export { matchNhanesRows, validateNhanesQuery } from './match.ts'
export type {
  TaoluNhanesConfig,
  TaoluNhanesDictionarySource,
  TaoluNhanesDictionaryStructure,
  TaoluNhanesLookup,
  TaoluNhanesLookupStatus,
  TaoluNhanesMatch,
  TaoluNhanesMatchSet,
} from './types.ts'

/**
 * Run one bounded dictionary lookup.
 *
 * The configured file is read in full on every call, so a dictionary replaced
 * between calls is read through its new version. The query is validated
 * before the file is touched.
 * @param query - the query exactly as the caller supplied it.
 * @param config - the validated deployment configuration.
 * @returns the settled envelope with the matches, the measured field list,
 * the source identity, and the standing limitations.
 * @throws {TaoluNhanesError} `INVALID_INPUT` for an empty or over-bound
 * query; `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, `SOURCE_OVER_RECORDS`,
 * `EMPTY_DICTIONARY`, or `INVALID_DICTIONARY` for a dictionary that cannot
 * serve a lookup.
 * @throws {Error} when the configuration itself is invalid.
 */
export async function lookupNhanesVariables(query: string, config: TaoluNhanesConfig): Promise<TaoluNhanesLookup> {
  assertNhanesConfig(config)
  const trimmed = validateNhanesQuery(query, config)
  const { structure, rows } = await readNhanesDictionary(config)
  const matchSet = matchNhanesRows(rows, trimmed, config.maxMatches, config.maxFieldChars)
  return buildNhanesLookup(trimmed, structure, matchSet)
}
