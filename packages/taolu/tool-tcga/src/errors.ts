/**
 * Stable error identities for the TCGA clinical file-level availability path.
 *
 * Every failure this capability can reach is a thrown typed error: a declared
 * source that cannot be read and a malformed topic are conditions, not
 * measurements, so none of them may settle as a `no_match` result — that
 * status is reserved for a readable directory whose file names simply do not
 * match.
 *
 * {@link TaoluTcgaError} extends the harness error base because that is what
 * carries a code across the tool boundary: `ToolRuntime` attaches a thrown
 * error's `{ name, code }` to the result — and the agent loop copies it onto
 * the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-tcga/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes thrown by this capability. */
export type TaoluTcgaErrorCode =
  /** The declared data root or its clinical subdirectory does not exist or cannot be read. */
  | 'SOURCE_MISSING'
  /** The clinical subdirectory holds no usable `.xlsx` file, or a matched file cannot be read. */
  | 'SOURCE_INVALID'
  /** The topic is empty or normalizes to empty. No source access was issued. */
  | 'INVALID_INPUT'
  /** Remote mode only: the gateway answered a non-200 status or the request failed (network, timeout, non-JSON). */
  | 'GATEWAY_ERROR'

/** One TCGA availability failure with its fixed code. */
export class TaoluTcgaError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluTcgaErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the rejected input or source and its observed state.
   */
  constructor(code: TaoluTcgaErrorCode, message: string) {
    super(message, code)
  }
}
