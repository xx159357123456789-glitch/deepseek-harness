/**
 * Stable errors of the .science package format. Every rejection carries a
 * code a caller can branch on, never a bare message.
 * @module @deepseek-ai/dsh-science-package/errors
 */

/** Stable error codes of the .science package format. */
export type SciencePackageErrorCode = 'INVALID_INPUT' | 'UNSUPPORTED_VERSION'

/** Error with a stable code raised by export and import validation. */
export class SciencePackageError extends Error {
  /** The stable code naming the violated rule. */
  readonly code: SciencePackageErrorCode

  /**
   * @param code - stable code naming the violated rule.
   * @param message - human-readable explanation naming the offending field.
   */
  constructor(code: SciencePackageErrorCode, message: string) {
    super(`dsh-science-package: ${message}`)
    this.name = 'SciencePackageError'
    this.code = code
  }
}
