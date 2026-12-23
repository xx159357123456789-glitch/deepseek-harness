/**
 * Stable error identities of the scheme-task path. Tool failures carry a
 * fixed `code` through the harness error base — that is what attaches
 * `{ name, code }` to the durable `tool/result` — and Host command failures
 * carry theirs through the Remote error vocabulary, so a caller discriminates
 * on `code`, never on message text.
 * @module @deepseek-ai/dsh-taolu-scheme-task/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'

/**
 * Merge the package's domain codes into the Remote failure vocabulary, so
 * generated clients narrow `details` per code with no cast.
 */
declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** A domain rule refused the command; `detail` names the violated rule. */
    'scheme-task/invalid-input': { readonly detail: string }
    /** The command names a run that is not the current anchor in the required state. */
    'scheme-task/unknown-run': { readonly detail: string }
    /** `expectedRevision` does not match the version the Host holds. */
    'scheme-task/revision-stale': { readonly detail: string }
    /** The submitted requirement is unchanged from the current revision's. */
    'scheme-task/duplicate-run': { readonly detail: string }
  }
}

/** Every domain failure code the Host commands can return. */
export type SchemeTaskErrorCode = keyof Pick<
  import('@deepseek-ai/dsh-typert-protocol').RemoteErrorDetailsMap,
  'scheme-task/invalid-input' | 'scheme-task/unknown-run' | 'scheme-task/revision-stale' | 'scheme-task/duplicate-run'
>

/**
 * One Host command failure. Thrown as the Remote error class because that is
 * what the Gateway encodes onto the wire unchanged.
 */
export class SchemeTaskError extends RemoteError<SchemeTaskErrorCode> {
  /**
   * @param code - the fixed domain code.
   * @param message - a message naming the violated rule and its observed value.
   */
  constructor(code: SchemeTaskErrorCode, message: string) {
    super(code, message, { detail: message })
  }
}

/** Machine-routable failure codes of the routes tool. */
export type SchemeTaskToolErrorCode =
  /** An argument is blank, over-bound, wrong-shaped, or off its declared vocabulary. */
  | 'INVALID_INPUT'
  /** The call names a run that is not the current open anchor. */
  | 'RUN_STALE'
  /** The run's candidates were already accepted; a run settles once. */
  | 'RUN_SETTLED'

/** One routes-tool failure with its fixed code. */
export class SchemeTaskToolError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: SchemeTaskToolErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message naming the violated rule and its observed value.
   */
  constructor(code: SchemeTaskToolErrorCode, message: string) {
    super(message, code)
  }
}
