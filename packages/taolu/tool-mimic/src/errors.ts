/**
 * The one stable error this capability throws.
 *
 * Every failure this capability can produce carries a stable code, and only
 * caller cancellation throws a cancellation identity: the tool registry owns
 * that terminal state. A count of zero is not an error — an observed run
 * reports it as a `not_met` verdict.
 * @module @deepseek-ai/dsh-tool-mimic/errors
 */

/** Every stable failure code a MIMIC feasibility run can settle with. */
export type TaoluMimicErrorCode =
  | 'CONFIGURATION'
  | 'INVALID_INPUT'
  | 'INVALID_RESULT'
  | 'KNOWLEDGE_BASE_UNAVAILABLE'
  | 'SOURCE_OVER_BOUND'
  | 'SOURCE_UNAVAILABLE'
  | 'GATEWAY_ERROR'
  | 'TIMEOUT'
  | 'CANCELLED'

/** The one error type this package throws; `code` is the stable failure identity. */
export class TaoluMimicError extends Error {
  /** The stable code a client or test can branch on. */
  readonly code: TaoluMimicErrorCode

  /**
   * @param code - the stable failure code.
   * @param message - the complete, self-contained failure description.
   */
  constructor(code: TaoluMimicErrorCode, message: string) {
    super(message)
    this.name = 'TaoluMimicError'
    this.code = code
  }
}

/** @returns the abort error the tool registry recognizes as caller cancellation. */
export function mimicAbortError(): DOMException {
  return new DOMException('the MIMIC cohort feasibility call was cancelled', 'AbortError')
}
