/**
 * Stable error identities for the Geo dataset search. Every failure mode the
 * tool and its index reader can produce carries a fixed `code`, so a caller and
 * the projection distinguish a missing index from an over-bound or malformed
 * one, and an invalid request from a cancellation, without reading message
 * text.
 * @module @deepseek-ai/dsh-tool-geo-datasets/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the Geo dataset search. */
export type TaoluGeoDatasetErrorCode =
  /** The configured index path does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** The index exceeds the configured byte bound. */
  | 'SOURCE_OVER_BOUND'
  /** A line of the index is not one readable dataset record. */
  | 'INVALID_LIBRARY'
  /** A request field is missing, empty, over its bound, or outside its vocabulary. */
  | 'INVALID_INPUT'
  /** The caller aborted the call. */
  | 'CANCELLED'
  /** The remote gateway request failed: a non-200 answer, a network failure, or an unreadable payload. */
  | 'GATEWAY_ERROR'

/**
 * One Geo dataset search failure with its fixed code.
 *
 * The harness error base is what carries a code across the tool boundary:
 * `ToolRuntime` attaches a thrown error's `{ name, code }` to the result, so a
 * caller reads the failure arm without parsing message text.
 */
export class TaoluGeoDatasetError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluGeoDatasetErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(code: TaoluGeoDatasetErrorCode, message: string) {
    super(message, code)
  }
}
