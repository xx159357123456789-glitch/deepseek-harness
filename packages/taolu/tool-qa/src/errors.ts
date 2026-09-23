/**
 * Stable error identities for the qa adapter. Every failure mode the adapter
 * can produce carries a fixed `code`, so a caller and the projection can tell a
 * missing service checkout from an unreadable module, an invalid service
 * return, a rejected request, and a cancellation without reading message text.
 *
 * The class extends the harness error base rather than `Error`, because that is
 * what carries a code through a tool result: the registry records a thrown
 * harness error's `{ name, code }` on the durable `tool/result` event, and the
 * `taoluQa` projection reads the code from there. A plain `Error` subclass would
 * reach the projection as an unidentified failure.
 * @module @deepseek-ai/dsh-tool-qa/errors
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Machine-routable failure codes of the qa adapter. */
export type TaoluQaErrorCode =
  /** The configured qa-service root, or one of its `src` modules, is absent. */
  | 'SERVICE_ROOT_MISSING'
  /** A qa-service module exists but could not be imported. */
  | 'SERVICE_UNLOADABLE'
  /** A qa-service function raised. */
  | 'SERVICE_FAILED'
  /** A qa-service function returned a value outside its own published contract. */
  | 'SERVICE_RESULT_INVALID'
  /** The phenotype path needs `FEISHU_APP_ID` and `FEISHU_APP_SECRET` in the host environment. */
  | 'FEISHU_CREDENTIALS_MISSING'
  /** The service took its model path, which this deployment does not expose. */
  | 'MODEL_PATH_UNSUPPORTED'
  /** The request text is empty or longer than the configured bound. */
  | 'INVALID_INPUT'
  /** One `qa_answer` file has an extension outside the accepted set. */
  | 'FILE_TYPE_UNSUPPORTED'
  /** One `qa_answer` file could not be read or parsed. */
  | 'FILE_UNREADABLE'
  /** One `qa_answer` file exceeds the configured byte bound. */
  | 'FILE_TOO_LARGE'
  /** The phenotype answer resolved more PMIDs than the configured bound. */
  | 'PMID_OVER_BOUND'
  /** The caller aborted the call. */
  | 'CANCELLED'
  /** The remote gateway was unreachable, answered a non-200 status, or has no endpoint for the requested tool. */
  | 'GATEWAY_ERROR'

/** One adapter failure with its fixed code. */
export class TaoluQaError extends HarnessError {
  /**
   * @param code - the fixed failure code.
   * @param message - a message naming the failing step and its observed value.
   */
  constructor(override readonly code: TaoluQaErrorCode, message: string) {
    super(message, code)
  }
}
