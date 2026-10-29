/**
 * Stable error identities for the scheme-generation path. Every failure mode
 * the tool, the asset boundary, and the self-check can produce carries a fixed
 * `code` so a caller can distinguish a bad request from a missing template, an
 * integrity drift, and a red self-check gate without reading message text.
 *
 * {@link TaoluSchemeError} extends the harness error base because that is what
 * carries a code across the tool boundary: `ToolRuntime` attaches a thrown
 * error's `{ name, code }` to the result — and the agent loop copies it onto
 * the durable `tool/result` event — only for that base class.
 * @module @deepseek-ai/dsh-tool-scheme-generate/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the scheme-generation path. */
export type TaoluSchemeErrorCode =
  /** The request field is blank or over-bound, a slot key escapes the manifest, or a value breaks the discipline. */
  | 'INVALID_INPUT'
  /** The requested template id is not in the manifest. */
  | 'TEMPLATE_UNKNOWN'
  /** A configured path (templatesDir, a template file) does not exist. */
  | 'TEMPLATE_MISSING'
  /** The template bytes drifted from the manifest's SHA-256 or byte count. */
  | 'TEMPLATE_INTEGRITY'
  /** The manifest cannot be read, parsed, or fails its semantic validation. */
  | 'MANIFEST_INVALID'
  /** A self-check gate is red; no draft file was written. */
  | 'SELF_CHECK_FAILED'
  /** The output directory does not exist or the draft write failed. */
  | 'OUTPUT_UNWRITABLE'

/** One scheme-generation failure with its fixed code. */
export class TaoluSchemeError extends HarnessError {
  /** The fixed failure code, narrowed from the base class's open code string. */
  declare readonly code: TaoluSchemeErrorCode

  /**
   * @param code - the fixed failure code.
   * @param message - a message that names the violated rule and its observed value.
   */
  constructor(code: TaoluSchemeErrorCode, message: string) {
    super(message, code)
  }
}
