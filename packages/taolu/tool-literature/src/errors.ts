/**
 * Stable error identities for the literature feasibility path. Every failure
 * mode the tool and the PubMed reader can produce carries a fixed `code` so a
 * caller (and the projection) can distinguish an unusable request from a rate
 * limit, an unreadable response, and a cancellation without reading message
 * text.
 *
 * {@link TaoluLitError} extends the harness error base because that is what
 * carries a code across the tool boundary: `ToolRuntime` attaches a thrown
 * error's `{ name, code }` to the result — and the agent loop copies it onto the
 * durable `tool/result` event — only for that base class, so a plain `Error`
 * with a `code` field would reach a reader as an unnamed failure.
 * @module @deepseek-ai/dsh-tool-literature/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the literature feasibility path. */
export type TaoluLitErrorCode =
  /** The request field is empty, over its character bound, or a non-string. */
  | 'INVALID_INPUT'
  /** PubMed could not be reached, or answered outside the accepted statuses. */
  | 'PUBMED_UNAVAILABLE'
  /** PubMed rejected the request with HTTP 429. */
  | 'PUBMED_RATE_LIMITED'
  /** PubMed answered HTTP 5xx. */
  | 'PUBMED_SERVER_ERROR'
  /** PubMed answered a body that carries no readable result. */
  | 'PUBMED_INVALID_RESPONSE'
  /** The PubMed response exceeded the configured character bound. */
  | 'PUBMED_RESPONSE_OVER_BOUND'
  /** The caller aborted the call. */
  | 'CANCELLED'

/** One literature feasibility failure with its fixed code. */
export class TaoluLitError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluLitErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(code: TaoluLitErrorCode, message: string) {
    super(message, code)
  }
}
