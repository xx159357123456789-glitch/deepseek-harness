/**
 * Stable error identities for the route screening capability. Every failure
 * mode the tool can produce carries a fixed `code`, so a caller distinguishes
 * an unusable request, a refused draft, and a PubMed failure without reading
 * message text.
 *
 * {@link TaoluRouteScreeningError} extends the harness error base because that
 * is what carries a code across the tool boundary: `ToolRuntime` attaches a
 * thrown error's `{ name, code }` to the result only for that base class.
 * @module @deepseek-ai/dsh-tool-route-screening/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the route screening capability. */
export type TaoluRouteScreeningErrorCode =
  /** The request field is empty, over its bound, not English, or names an empty or unknown route subset. */
  | 'INVALID_INPUT'
  /** The draft narrative carries a number that traces to no evidence of this run. */
  | 'REDLINE_VIOLATION'
  /** PubMed could not be reached or did not answer inside the configured timeout. */
  | 'PUBMED_UNAVAILABLE'
  /** PubMed answered HTTP 429. */
  | 'PUBMED_RATE_LIMITED'
  /** PubMed answered an HTTP 5xx status. */
  | 'PUBMED_SERVER_ERROR'
  /** PubMed answered an unexpected status, or its body is not the document the reader parses. */
  | 'PUBMED_INVALID_RESPONSE'
  /** The web provider capped the response, or it exceeded the configured character bound. */
  | 'PUBMED_RESPONSE_OVER_BOUND'

/** One route screening failure with its fixed code. */
export class TaoluRouteScreeningError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluRouteScreeningErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(code: TaoluRouteScreeningErrorCode, message: string) {
    super(message, code)
  }
}
