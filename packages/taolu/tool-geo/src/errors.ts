/**
 * Stable error identities for the GEO sample-structure path.
 *
 * Source failures are not errors here: `notFound`, `networkError`,
 * `parseError`, and `limitExceeded` are settled result values the model reads,
 * because the capability's product rule is that those states must be
 * distinguishable in the result instead of collapsing into one thrown failure.
 * What remains an error is a request no source could answer — a malformed
 * input, rejected before any request is issued — and caller cancellation.
 *
 * {@link TaoluGeoError} extends the harness error base because that is what
 * carries a code across the tool boundary: `ToolRuntime` attaches a thrown
 * error's `{ name, code }` to the result — and the agent loop copies it onto
 * the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-geo/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes thrown by this capability. */
export type TaoluGeoErrorCode =
  /** The `gseId` or optional `gplId` is not a well-formed accession. No request was issued. */
  | 'INVALID_INPUT'
  /** The caller aborted the call. */
  | 'CANCELLED'
  /** The gateway request failed: a non-200 answer or a transport error. */
  | 'GATEWAY_ERROR'

/** One GEO sample-structure failure with its fixed code. */
export class TaoluGeoError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluGeoErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the rejected field and its observed value.
   */
  constructor(code: TaoluGeoErrorCode, message: string) {
    super(message, code)
  }
}
