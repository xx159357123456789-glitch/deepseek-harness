/**
 * Stable error identities for the GBD feasibility path. Every failure mode the
 * tool, the workbook reader, and the PubMed verifier can produce carries a
 * fixed `code` so a caller (and the projection) can distinguish a missing
 * source from an invalid workbook, a rate limit, and a cancellation without
 * reading message text.
 * @module @deepseek-ai/dsh-tool-gbd/errors
 */

/** Machine-routable failure codes of the GBD feasibility path. */
export type TaoluGbdErrorCode =
  /** The configured workbook path does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** The configured workbook exceeds the configured byte bound. */
  | 'SOURCE_OVER_BOUND'
  /** The file exists but is not a readable workbook. */
  | 'INVALID_WORKBOOK'
  /** The workbook holds no worksheet carrying rows. */
  | 'EMPTY_WORKBOOK'
  /** The request field is empty, over its character bound, or a non-string. */
  | 'INVALID_INPUT'
  /** More exact label matches exist than the configured candidate bound. */
  | 'MATCH_OVERFLOW'
  /** PubMed could not be reached or answered outside the accepted statuses. */
  | 'PUBMED_UNAVAILABLE'
  /** PubMed rejected the request with HTTP 429. */
  | 'PUBMED_RATE_LIMITED'
  /** PubMed answered HTTP 5xx. */
  | 'PUBMED_SERVER_ERROR'
  /** PubMed answered a body that carries no search result. */
  | 'PUBMED_INVALID_RESPONSE'
  /** The PubMed response exceeded the configured byte bound. */
  | 'PUBMED_RESPONSE_OVER_BOUND'
  /** The remote-mode gateway answered non-200 or the request did not settle. */
  | 'GATEWAY_ERROR'
  /** The caller aborted the call. */
  | 'CANCELLED'

/** One GBD failure with its fixed code. */
export class TaoluGbdError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(readonly code: TaoluGbdErrorCode, message: string) {
    super(message)
    this.name = 'TaoluGbdError'
  }
}
