/**
 * Stable error identities for the network-pharmacology pre-check. A source
 * failure carries exactly one of the three mutually exclusive source states —
 * `SOURCE_MISSING`, `READ_ERROR`, or `PARSE_ERROR` — so a caller distinguishes a
 * missing directory or file from an I/O failure and from unusable content
 * without reading message text. Source states are thrown, never returned as a
 * successful-but-empty result: an error and an empty result can never share a
 * shape.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/errors
 */

/**
 * The three mutually exclusive source-failure states.
 *
 * - `SOURCE_MISSING` — the configured directory, or one required file in it,
 *   does not exist.
 * - `READ_ERROR` — an I/O failure while reading an existing file, or a file
 *   over the configured byte bound; the read may be retried.
 * - `PARSE_ERROR` — the bytes were read but the content cannot serve this
 *   contract: not a workbook container, unusable worksheet or cache structure,
 *   or an inflated part over the protocol bound.
 */
export type NetworkPharmacologySourceState = 'SOURCE_MISSING' | 'READ_ERROR' | 'PARSE_ERROR'

/**
 * One source failure with its fixed state and the source it concerns.
 *
 * The class name is carried over from the taolu-business source this package
 * adapts; the `state` discriminator replaces that source's single undifferentiated
 * error so the three states stay machine-routable.
 */
export class NetworkPharmacologySourceUnavailableError extends Error {
  /** The failing source's declared name, or `'dataRoot'` for the directory itself. */
  readonly source: string

  /**
   * @param state - the mutually exclusive source state.
   * @param source - the failing source's declared name, or `'dataRoot'`.
   * @param message - a message naming the failing source and its observed value; never the file content.
   */
  constructor(readonly state: NetworkPharmacologySourceState, source: string, message: string) {
    super(message)
    this.name = 'NetworkPharmacologySourceUnavailableError'
    this.source = source
  }
}

/** The non-source failure codes of the pre-check. */
export type NetworkPharmacologyErrorCode =
  /** The request field is empty, over its character bound, or a non-string. */
  | 'INVALID_INPUT'
  /** The remote gateway answered a non-200 status, or the gateway request failed on the network or its timeout. */
  | 'GATEWAY_ERROR'

/** One request-side failure with its fixed code. */
export class NetworkPharmacologyError extends Error {
  /**
   * @param code - the fixed failure code.
   * @param message - a message naming the failing check and its observed value.
   */
  constructor(readonly code: NetworkPharmacologyErrorCode, message: string) {
    super(message)
    this.name = 'NetworkPharmacologyError'
  }
}
