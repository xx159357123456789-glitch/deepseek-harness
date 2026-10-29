/**
 * Stable error identities for the NHANES dictionary lookup tool. Every failure
 * mode the tool, the upstream dictionary reader, or the gateway client can
 * produce carries a fixed `code`, so a caller (and the projection) can
 * distinguish a missing or oversized source from a malformed one, an invalid
 * request, a gateway failure, and a cancellation, without reading message text.
 *
 * The six source and request codes mirror `@deepseek-ai/dsh-nhanes-dictionary`'s
 * own codes verbatim, so a rejection the upstream reader throws crosses this
 * boundary with its identity intact.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/errors
 */

/** Machine-routable failure codes of the NHANES dictionary lookup path. */
export type TaoluNhanesToolErrorCode =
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
  /** The request field is empty, over its character bound, or a non-string. */
  | 'INVALID_INPUT'
  /** The gateway answered a non-200 status or the HTTP request itself failed. */
  | 'GATEWAY_ERROR'
  /** The caller aborted the call. */
  | 'CANCELLED'

/** One NHANES dictionary lookup failure with its fixed code. */
export class TaoluNhanesToolError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(readonly code: TaoluNhanesToolErrorCode, message: string) {
    super(message)
    this.name = 'TaoluNhanesToolError'
  }
}
