/**
 * Stable error identities for the research-report submission path.
 *
 * Every failure the tool can produce carries a fixed `code` so the durable
 * error identity distinguishes a report outside its schema from a payload over
 * the serialized-envelope protocol ceiling without reading message text.
 *
 * {@link TaoluResearchReportError} extends the harness error base because that
 * is what carries a code across the tool boundary: `ToolRuntime` attaches a
 * thrown error's `{ name, code }` to the result — and the agent loop copies it
 * onto the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-research-report/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the research-report submission path. */
export type TaoluResearchReportErrorCode =
  /** The submitted report is outside the report schema: a bound, a status rule, or the duplicate-library rule failed. */
  | 'INVALID_INPUT'
  /** The serialized envelope exceeded the 64 KiB protocol ceiling. */
  | 'REPORT_OVER_BOUND'

/** One research-report failure with its fixed code. */
export class TaoluResearchReportError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluResearchReportErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the violated rule and its observed value.
   */
  constructor(code: TaoluResearchReportErrorCode, message: string) {
    super(message, code)
  }
}
