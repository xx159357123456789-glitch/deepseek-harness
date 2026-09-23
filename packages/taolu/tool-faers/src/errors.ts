/**
 * Stable error identities for the FAERS precheck. Every failure mode carries a
 * fixed `code`, so a caller and the tool registry can tell a missing
 * credential variable from an unreachable PostgreSQL, a malformed reading, a
 * rejected keyword, and a deadline — without reading message text.
 *
 * The class extends the harness error base rather than `Error`, because that
 * is what carries a code through a tool result: the registry records a thrown
 * harness error's `{ name, code }` on the durable `tool/result` event. A plain
 * `Error` subclass would reach durable state as an unidentified failure.
 *
 * `SOURCE_UNAVAILABLE` is the code that keeps the upstream audit's second
 * accident impossible: "could not connect" is a failure with no record, never
 * a successful result describing zero rows.
 * @module @deepseek-ai/dsh-tool-faers/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the FAERS precheck. */
export type FaersErrorCode =
  /**
   * A `${connectionEnvPrefix}_*` environment variable is missing, blank, or
   * not a usable port. Raised before any socket is opened; no other prefix is
   * ever consulted.
   */
  | 'CONFIGURATION'
  /**
   * The FAERS PostgreSQL could not be reached, rejected the credentials or the
   * protocol, answered with an error, or closed the connection mid-reading. A
   * call with this code carries no record.
   */
  | 'SOURCE_UNAVAILABLE'
  /** A reading from the database fell outside the shape this package validates. */
  | 'INVALID_RESULT'
  /** The request keyword is empty, whitespace-only, or longer than the configured bound. */
  | 'INVALID_INPUT'
  /** The configured request deadline elapsed before the reading settled. */
  | 'TIMEOUT'
  /**
   * The taolu gateway answered a remote-mode call with a non-200 status or the
   * HTTP request itself failed. The message carries the gateway's own error
   * code (e.g. `INVALID_INPUT`, `DB_NOT_CONFIGURED`, `DB_NOT_WIRED`) and its
   * status. A call with this code carries no record.
   */
  | 'GATEWAY_ERROR'

/** One FAERS precheck failure with its fixed code. */
export class FaersError extends HarnessError {
  /**
   * @param code - the fixed failure code.
   * @param message - a message naming the failing step and its observed value.
   * Messages never carry credential values: they name variables, steps, and
   * server-reported SQLSTATEs, nothing secret.
   */
  constructor(override readonly code: FaersErrorCode, message: string) {
    super(message, code)
  }
}
