/**
 * Result assembly for the NHANES dictionary lookup.
 *
 * The standing limitations are derived from the measured structure itself, so
 * every result — matched or not — carries the same honest reading of what the
 * dictionary is: seven fields, none of them a survey cycle, year, dataset
 * file name, or CDC URL. No code path can emit a result without them.
 * @module @deepseek-ai/dsh-nhanes-dictionary/result
 */

import { NHANES_VARIABLE_NAME_FIELD, TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'
import type { TaoluNhanesDictionaryStructure, TaoluNhanesLookup, TaoluNhanesMatchSet } from './types.ts'

/**
 * The limitation lines the measured structure forces onto every result.
 * @param structure - the structure measured from the configured dictionary.
 * @returns the standing limitation list.
 */
export function nhanesStandingLimitations(structure: TaoluNhanesDictionaryStructure): string[] {
  return [
    `The source dictionary (${structure.source.fileName}) carries exactly the fields [${structure.fields.join(', ')}]; `
      + 'none of them identifies a survey cycle, a year, a dataset file name, or a CDC URL, so matchCount is a '
      + 'substring count over variable names inside this dictionary and is never evidence that NHANES data for the query exists.',
    `Matching is a case-insensitive substring over the variable-name field only (${NHANES_VARIABLE_NAME_FIELD}); `
      + 'the other fields are not searched, one variable name can appear in several records and modules, '
      + 'and a variable name is a column code, not a study conclusion.',
    'This result makes no claim about data availability, study feasibility, or any NHANES release; '
      + 'obtaining or interpreting NHANES datasets is outside this dictionary.',
  ]
}

/**
 * Assemble the settled envelope of one lookup.
 * @param query - the trimmed query the lookup ran.
 * @param structure - the structure measured from the configured dictionary.
 * @param matchSet - the matches the query produced.
 * @returns the result envelope with the measured field list and the standing limitations.
 */
export function buildNhanesLookup(
  query: string,
  structure: TaoluNhanesDictionaryStructure,
  matchSet: TaoluNhanesMatchSet,
): TaoluNhanesLookup {
  return {
    status: matchSet.matchCount === 0 ? 'no_match' : 'matched',
    metaVersion: TAOLU_NHANES_META_VERSION,
    tool: TAOLU_NHANES_TOOL_NAME,
    query,
    matchCount: matchSet.matchCount,
    matches: matchSet.matches,
    matchesTruncated: matchSet.matchesTruncated,
    dictionaryFields: structure.fields,
    dictionary: structure,
    limitations: nhanesStandingLimitations(structure),
  }
}
