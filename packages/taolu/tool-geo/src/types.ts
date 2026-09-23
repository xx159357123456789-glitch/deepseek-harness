/**
 * The GEO sample-structure vocabulary: the model-facing result union, the
 * projection key and wire value, and the types shared by the tool, the
 * projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host reader or the Cordis
 * context merges of the package root. Package tests and Host-internal modules
 * import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-geo/types
 */

import { TAOLU_GEO_META_VERSION, TAOLU_GEO_TOOL_NAME } from './constants.ts'

export { TAOLU_GEO_META_VERSION, TAOLU_GEO_TOOL_NAME } from './constants.ts'

/**
 * Outcome of one settled run, as the durable record stores it.
 *
 * - `mapped` — the series matrix was read and parsed; the sample structure is
 *   measured. `totalSamples` is at least 1: a matrix without sample rows is a
 *   `parseError`, never a zero-sample success.
 * - `notFound` — GEO answered HTTP 404 for the queried matrix address. A
 *   statement about that address only.
 * - `networkError` — the request did not complete: a timeout, a connection
 *   failure, or another non-2xx answer. Retryable.
 * - `parseError` — content arrived but is not a readable gzip series matrix.
 * - `limitExceeded` — content arrived but exceeded the configured
 *   `maxSamples` or `maxMatrixBytes` bound, so it was refused.
 *
 * The four non-mapped outcomes carry `detail` and no sample fields: no
 * failure path is shaped like a success, and none carries a sample count.
 */
export type TaoluGeoOutcome = 'mapped' | 'notFound' | 'networkError' | 'parseError' | 'limitExceeded'

/** The source-failure outcomes; none of them is a measurement. */
export type TaoluGeoUnavailableOutcome = Exclude<TaoluGeoOutcome, 'mapped'>

/** Role of one group, derived from the archived kernel's control indicators. */
export type TaoluGeoGroupRole = 'control' | 'disease' | ''

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. No field carries a default: a deployment states its own limits
 * rather than inheriting hidden ones.
 */
export interface TaoluGeoConfig {
  /**
   * Base URL of the taolu gateway whose `/api/geo/gse` route serves this run.
   * Non-empty switches the tool to remote mode: one HTTP call replaces the
   * local NCBI reader and every local-mode field is unused. Empty keeps the
   * local NCBI reader. Optional on the interface because the gateway host
   * constructs configs without it; the schema defaults it to `''`.
   */
  gatewayUrl?: string | undefined
  /** Cooperative timeout of one gateway request, ms; schema default 90000. */
  gatewayRequestTimeoutMs?: number | undefined
  /** Contact address sent with every request, as the source asks. */
  ncbiEmail: string
  /** Cooperative timeout of one outbound request, ms. */
  requestTimeoutMs: number
  /** Lifetime of one in-process cache entry, ms. */
  cacheTtlMs: number
  /** Upper bound on sample entries one run reads. */
  maxSamples: number
  /** Upper bound on bytes one response may transfer, compressed and inflated alike. */
  maxMatrixBytes: number
  /** User-agent token sent with every request. */
  userAgent: string
}

/**
 * One group of the mapped sample structure. A type alias, so a
 * `Record<string, TaoluGeoGroupSummary>` stays assignable to the output
 * schema's inferred record value.
 */
export type TaoluGeoGroupSummary = {
  /** Number of samples whose grouping label equals this group's key. */
  count: number
  /** Keyword-derived role; `''` for the unlabeled group, if any. */
  role: TaoluGeoGroupRole
}

/**
 * One sample of the mapped sample structure. A type alias, for the same
 * schema-inference assignability as {@link TaoluGeoGroupSummary}.
 */
export type TaoluGeoSampleRecord = {
  /** The grouping label this sample carries, `''` when it carries none. */
  group: string
  /** Keyword-derived role of the label, or `''` when the label is empty. */
  role: TaoluGeoGroupRole
  /** The `!Sample_title` column value for this sample. */
  title: string
  /** The `!Sample_source_name_ch1` column value for this sample. */
  sourceName: string
}

/** Fields every settled result carries, whatever it measured. */
export interface TaoluGeoResultBase {
  /** Envelope version; always {@link TAOLU_GEO_META_VERSION}. */
  metaVersion: typeof TAOLU_GEO_META_VERSION
  /** Producing tool; always {@link TAOLU_GEO_TOOL_NAME}. */
  tool: typeof TAOLU_GEO_TOOL_NAME
  /** The series accession this run queried. */
  gseId: string
  /**
   * The platform of the matrix actually read; `''` when the platform-free
   * series matrix was used. This is the effective platform, which differs
   * from a requested `gplId` when the discovery step picked another file.
   */
  gplId: string
  /** The exact outbound URL this run read from, or last attempted. */
  sourceUrl: string
  /** Instant the source answer was settled, ISO-8601. */
  retrievedAt: string
  /** The conclusion, traceable to the outcome and its measured fields. */
  conclusion: string
  /** What this run did not establish; never empty. */
  limitations: string[]
}

/** A mapped sample structure. */
export interface TaoluGeoMappedResult extends TaoluGeoResultBase {
  /** The outcome discriminator of a measured run. */
  outcome: 'mapped'
  /** Number of samples the matrix reports; at least 1. */
  totalSamples: number
  /** The characteristics field the grouping heuristic selected, `''` when none. */
  groupingKey: string
  /** Group label to summary, widest count first. */
  groups: Record<string, TaoluGeoGroupSummary>
  /** Sample accession to record, in matrix column order. */
  samples: Record<string, TaoluGeoSampleRecord>
}

/** A settled run that measured nothing, with the reason it settled so. */
export interface TaoluGeoUnavailableResult extends TaoluGeoResultBase {
  /** The outcome discriminator of an unmeasured run. */
  outcome: TaoluGeoUnavailableOutcome
  /** The observed fact behind the outcome: status, transport error, or bound hit. */
  detail: string
}

/** Model-facing result of one run, and the canonical value the tool declares. */
export type TaoluGeoResult = TaoluGeoMappedResult | TaoluGeoUnavailableResult

/**
 * Status of one run as the durable record and the projection store it.
 * `unavailable` folds every settled source-failure outcome; the distinction
 * between those outcomes stays on the run's `result` field.
 */
export type TaoluGeoStatus = 'completed' | 'unavailable' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluGeoPresentedStatus = TaoluGeoStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluGeoSettledStatus = Exclude<TaoluGeoStatus, 'running'>

/** The request one run carries, exactly as the model supplied it. */
export interface TaoluGeoRunInput {
  /** The series accession, validated against `^GSE\d+$` before any request. */
  gseId: string
  /** The optional platform accession, validated against `^GPL\d+$`. */
  gplId?: string | undefined
}

/** One GEO tool call as the durable record stores it. */
export interface TaoluGeoRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluGeoRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluGeoStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /**
   * Session time of the settling result event, ms since epoch. The explicit
   * `| undefined` matches `exactOptionalPropertyTypes` so the wire schema's
   * inferred type and this state type agree.
   */
  completedAt?: number | undefined
  /** The settled run's outcome, absent while `running` or after a thrown failure. */
  outcome?: TaoluGeoOutcome | undefined
  /** The settled result envelope, absent while `running` or after a thrown failure. */
  result?: TaoluGeoResult | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluGeoPresentedRun extends Omit<TaoluGeoRun, 'status'> {
  status: TaoluGeoPresentedStatus
}

/** The wire value one client reads for the `taoluGeo` projection key. */
export interface TaoluGeoProjection {
  /** Tool name this value folds; always {@link TAOLU_GEO_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluGeoPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluGeo: TaoluGeoProjectionState
  }

  interface SessionProjectionMap {
    taoluGeo: TaoluGeoProjection
  }
}

/**
 * Fold state of the `taoluGeo` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluGeoProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluGeoRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
