/**
 * Validation of the NHANES dictionary lookup configuration.
 *
 * Every value is a deployment choice supplied by the caller; none has a code
 * default. All six fields are required: a missing or non-positive bound would
 * silently read nothing or run unbounded, and a blank `dataPath` names no
 * dictionary, so every such value fails loudly with the field named.
 * @module @deepseek-ai/dsh-nhanes-dictionary/config
 */

import type { TaoluNhanesConfig } from './types.ts'

/** Configured bounds that must be positive integers. */
const POSITIVE_FIELDS: readonly (keyof Omit<TaoluNhanesConfig, 'dataPath'>)[] = [
  'maxFileBytes',
  'maxRecords',
  'maxQueryChars',
  'maxMatches',
  'maxFieldChars',
]

/**
 * Re-check a configuration before any lookup runs against it.
 * @param config - the configuration a caller assembled.
 * @throws {Error} naming every field that cannot produce a readable lookup.
 */
export function assertNhanesConfig(config: TaoluNhanesConfig): void {
  const problems: string[] = []
  if (typeof config.dataPath !== 'string' || config.dataPath.trim() === '') {
    problems.push('dataPath must be a non-blank string')
  }
  for (const field of POSITIVE_FIELDS) {
    const value = config[field]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
      problems.push(`${field} must be a positive integer, got ${String(value)}`)
    }
  }
  if (problems.length > 0) throw new Error(`dsh-nhanes-dictionary: invalid configuration: ${problems.join('; ')}`)
}
