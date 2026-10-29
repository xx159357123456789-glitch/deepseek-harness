/**
 * Stable error identities for the product-match path.
 *
 * {@link TaoluProductMatchError} extends the harness error base because that
 * is what carries a code across the tool boundary: `ToolRuntime` attaches a
 * thrown error's `{ name, code }` to the result — and the agent loop copies it
 * onto the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-product-matching/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the product-match path. */
export type TaoluProductMatchErrorCode =
  /** The submitted profile is outside the profile schema: a wrong type, an over-bound field, or an unknown key. */
  | 'INVALID_INPUT'

/** One product-match failure with its fixed code. */
export class TaoluProductMatchError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluProductMatchErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the violated rule and its observed value.
   */
  constructor(code: TaoluProductMatchErrorCode, message: string) {
    super(message, code)
  }
}
