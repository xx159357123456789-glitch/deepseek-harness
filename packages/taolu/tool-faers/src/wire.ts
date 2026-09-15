/**
 * The protocol and safety bounds every value this capability reads, retains,
 * or configures is held to.
 *
 * These are not deployment tunables. A durable record is re-validated on every
 * replay and served to clients, so its size is bounded by this protocol rather
 * than by whichever configuration produced the value. A deployment picks
 * values inside these ceilings; {@link import('./config.ts').assertConfigBounds}
 * rejects a configuration above one at activation.
 *
 * Two bounds are pinned to the upstream pure logic this package adapts: one
 * keyword is at most 500 characters and one facet family holds at most 50
 * values, the same ceilings `faers-drug-search.ts` and
 * `faers-report-exploration.ts` enforced upstream.
 * @module @deepseek-ai/dsh-tool-faers/wire
 */

/** Protocol and safety upper bounds for every value crossing a boundary. */
export const WIRE_BOUNDS = {
  /** Characters in one search keyword: the upstream keyword bound. */
  keyword: 500,
  /** Characters in one source snapshot field: the upstream safe-text bound. */
  snapshotText: 2_000,
  /** Buckets one facet family may carry: the upstream facet ceiling. */
  facetValues: 50,
  /** Characters in one facet label. */
  label: 500,
  /** Facet families one record may carry. */
  sections: 4,
  /** Characters in one conclusion. */
  conclusion: 2_048,
  /** Limitation lines one record may carry. */
  limitationLines: 4,
  /** Characters in one limitation line. */
  limitation: 512,
  /** Columns one query result may declare. */
  columns: 8,
  /** Characters retained from the server's reported version string. */
  serverVersion: 128,
  /** Characters in one retrieval timestamp. */
  timestamp: 64,
} as const

/**
 * Safety ceilings for the configurable bounds. A deployment picks a value at
 * or below its ceiling; the ceiling exists so a mistyped field cannot turn one
 * call into an unbounded scan or a multi-megabyte tool result.
 */
export const CONFIG_CEILINGS = {
  /** Rows one facet query may return. */
  maxRows: 200,
  /** Characters in one keyword, at the upstream keyword bound. */
  maxQueryChars: WIRE_BOUNDS.keyword,
  /** Milliseconds one call may run, covering connect, auth, and every query. */
  requestTimeoutMs: 120_000,
} as const

/** The deadline reason code, so a timeout is distinguishable from caller cancellation. */
export const FAERS_TIMEOUT_CODE = 'FAERS_REQUEST_TIMEOUT'

/** The `application_name` the wire client announces to the server. */
export const FAERS_APPLICATION_NAME = 'taolu-faers'
