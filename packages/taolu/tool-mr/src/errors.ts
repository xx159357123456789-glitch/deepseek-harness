/**
 * Stable error identities for the MR catalog search. Every failure mode the
 * tool and the catalog reader can produce carries a fixed `code` so a caller
 * can distinguish a missing source from an over-bound source, a drifted
 * schema, and a bad request without reading message text.
 * @module @deepseek-ai/dsh-tool-mr/errors
 */

/** Machine-routable failure codes of the MR catalog search. */
export type TaoluMrErrorCode =
  /** A configured catalog path does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** A configured catalog exceeds the configured byte bound. */
  | 'SOURCE_OVER_BOUND'
  /** The file parsed but its first worksheet lacks a required catalog column. */
  | 'INVALID_CATALOG'
  /** The request field is empty where one is required, over its bound, or a non-string. */
  | 'INVALID_INPUT'
  /** The gateway request failed: non-200 response, unreadable body, or network error. */
  | 'GATEWAY_ERROR'
  /** The caller aborted the call. */
  | 'CANCELLED'

/** One MR catalog failure with its fixed code. */
export class TaoluMrError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(readonly code: TaoluMrErrorCode, message: string) {
    super(message)
    this.name = 'TaoluMrError'
  }
}
