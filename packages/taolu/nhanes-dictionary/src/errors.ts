/**
 * Stable error identities of the NHANES dictionary lookup. Every rejection —
 * a missing or oversized source, a dictionary that violates its own schema or
 * the configured record bound, and an invalid query — carries a fixed `code`
 * so a caller can distinguish the failure modes without reading message text.
 * @module @deepseek-ai/dsh-nhanes-dictionary/errors
 */

/** Machine-routable failure codes of the NHANES dictionary lookup. */
export type TaoluNhanesErrorCode =
  /** The configured dictionary path does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** The configured dictionary exceeds the configured byte bound. */
  | 'SOURCE_OVER_BOUND'
  /** The dictionary holds more records than the configured record bound. */
  | 'SOURCE_OVER_RECORDS'
  /** The parsed dictionary carries no records. */
  | 'EMPTY_DICTIONARY'
  /** The file exists but is not a dictionary with exactly the seven known fields. */
  | 'INVALID_DICTIONARY'
  /** The query is empty after trimming or over its character bound. */
  | 'INVALID_INPUT'

/** One NHANES dictionary lookup failure with its fixed code. */
export class TaoluNhanesError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(readonly code: TaoluNhanesErrorCode, message: string) {
    super(message)
    this.name = 'TaoluNhanesError'
  }
}
