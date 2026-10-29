/**
 * Stable error identities for the topic recommendation tool. Every failure
 * mode the tool and its activation can produce carries a fixed `code` so a
 * caller can distinguish an unreadable catalog snapshot from a bad request
 * without reading message text.
 *
 * {@link TaoluTopicError} extends the harness error base because that is what
 * carries a code across the tool boundary: `ToolRuntime` attaches a thrown
 * error's `{ name, code }` to the result — and the agent loop copies it onto
 * the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-topic-recommendation/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the topic recommendation tool. */
export type TaoluTopicErrorCode =
  /** The configured catalog snapshot is blank, missing, or fails manifest verification. */
  | 'INVALID_CATALOG_SNAPSHOT'
  /** The request field is over its bound, off its vocabulary, or carries an unknown key. */
  | 'INVALID_INPUT'

/** One topic recommendation failure with its fixed code. */
export class TaoluTopicError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluTopicErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the failing step and its observed value.
   */
  constructor(code: TaoluTopicErrorCode, message: string) {
    super(message, code)
  }
}
