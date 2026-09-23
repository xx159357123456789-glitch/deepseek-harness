/**
 * Stable error identities for the cohort dictionary search path. Every failure
 * mode the tool and the dictionary readers can produce carries a fixed `code`
 * so a caller (and the projection) can distinguish a missing source from an
 * over-bound or malformed one, and an invalid request from a cancellation,
 * without reading message text.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/errors
 */

/** Machine-routable failure codes of the cohort dictionary search path. */
export type TaoluCohortErrorCode =
  /** A configured dictionary path does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** A configured dictionary exceeds the configured byte bound. */
  | 'SOURCE_OVER_BOUND'
  /** A dictionary is unreadable as its declared format, has an unexpected header, or carries a malformed data row. */
  | 'INVALID_SOURCE'
  /** A dictionary holds no usable worksheet or data rows. */
  | 'EMPTY_SOURCE'
  /** The request field is empty, over its character bound, or a non-string. */
  | 'INVALID_INPUT'
  /** The caller aborted the call. */
  | 'CANCELLED'
  /** The gateway answered a non-200 status or the HTTP request itself failed. */
  | 'GATEWAY_ERROR'

/** One cohort-dictionary failure with its fixed code. */
export class TaoluCohortError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(readonly code: TaoluCohortErrorCode, message: string) {
    super(message)
    this.name = 'TaoluCohortError'
  }
}
