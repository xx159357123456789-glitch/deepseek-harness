/**
 * The deployment-facing types of the MR catalog search.
 *
 * This module holds types only. The result, match, and source-stamp shapes are
 * derived from the wire schemas in `./wire`; the configuration type is the one
 * shape a deployment authors directly. The projection types below name the
 * run record a client reads.
 * @module @deepseek-ai/dsh-tool-mr/types
 */

import type { TaoluMrResult } from './wire.ts'

export type { TaoluMrMatch, TaoluMrResult, TaoluMrSourceStamp } from './wire.ts'

/** The three catalog sources this capability reads. */
export type CatalogSourceId = 'ukb' | 'ebi' | 'finngen'

/** One configured catalog file and the source identity it carries. */
export interface CatalogFileRef {
  /** Stable source id used in every result row. */
  source: CatalogSourceId
  /** File name inside the configured catalog directory. */
  file: string
}

/**
 * Validated deployment configuration. Every field is required: a deployment
 * states its own catalog directory and bounds rather than inheriting defaults.
 */
export interface TaoluMrConfig {
  /** Directory holding the three catalog workbooks, read in place. */
  catalogDir: string
  /** Upper bound on one catalog file's size in bytes. */
  maxFileBytes: number
  /** Upper bound on data rows examined from one catalog's first worksheet. */
  maxRows: number
  /** Upper bound on characters one query may carry. */
  maxQueryChars: number
  /** Upper bound on matches one call reports. */
  maxMatches: number
  /**
   * Base URL of the taolu gateway. A non-empty value routes every run through
   * its `GET /api/mr/search` endpoint instead of reading local catalogs; the
   * schema default `''` keeps local mode. Optional because the gateway host
   * composes this type with its own literal config, which stays local.
   */
  gatewayUrl?: string | undefined
  /**
   * Upper bound on one gateway HTTP request in milliseconds; the schema
   * default is 150000, above the gateway's own 120s call budget.
   */
  gatewayRequestTimeoutMs?: number | undefined
}

/**
 * Status of one run as the durable record and the projection store it.
 *
 * `no_match` and `need_english_query` are readings of their own: the catalogs
 * were read and answered, so neither is folded into `failed`. `completed`
 * covers the catalog summary and a search that matched.
 */
export type TaoluMrStatus = 'completed' | 'no_match' | 'need_english_query' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluMrPresentedStatus = TaoluMrStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluMrSettledStatus = Exclude<TaoluMrStatus, 'running'>

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluMrRunInput {
  /** The query as supplied, or `''` for the catalog-summary call. */
  query: string
}

/** One MR tool call as the durable record stores it. */
export interface TaoluMrRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluMrRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluMrStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled result, absent while `running` or after a thrown failure. */
  result?: TaoluMrResult | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluMrPresentedRun extends Omit<TaoluMrRun, 'status'> {
  status: TaoluMrPresentedStatus
}

/** The wire value one client reads for the `taoluMr` projection key. */
export interface TaoluMrProjection {
  /** Tool name this value folds; always {@link import('./constants.ts').TAOLU_MR_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluMrPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluMr: TaoluMrProjectionState
  }

  interface SessionProjectionMap {
    taoluMr: TaoluMrProjection
  }
}

/**
 * Fold state of the `taoluMr` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluMrProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluMrRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
