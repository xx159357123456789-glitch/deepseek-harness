/**
 * The cohort dictionary vocabulary: the model-facing result envelope, its
 * projection key and wire value, and the configuration, status, hit, and
 * source types shared by the tool, the projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host dictionary readers or the
 * Cordis context merges of the package root. Package tests and Host-internal
 * modules import the sibling modules directly.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/types
 */

import type { TaoluCohortHit, TaoluCohortSource } from './wire.ts'
import { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'

export { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'
export type { TaoluCohortEncoding, TaoluCohortHit, TaoluCohortQueue, TaoluCohortSource } from './wire.ts'

/**
 * Outcome of one search run, as the durable record stores it.
 *
 * - `completed` — the dictionaries were read and the keyword hit at least one
 *   variable. The hits and the license/evidence declarations travel with it.
 * - `no_match` — the dictionaries were read and the keyword hit nothing. A
 *   limited, successful result about the dictionaries only: it never claims a
 *   variable does not exist in reality.
 * - `failed` — the run settled with a stable error; it carries no conclusion.
 * - `cancelled` — the caller aborted the run; a retry is a new tool call.
 * - `running` — a durable call exists with no result yet.
 */
export type TaoluCohortStatus = 'completed' | 'no_match' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run.
 *
 * `interrupted` is a reading of `running` for a Session that is no longer
 * running, so it belongs to the presentation type rather than to the durable
 * record: no tool result ever stores it.
 */
export type TaoluCohortPresentedStatus = TaoluCohortStatus | 'interrupted'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. There is no machine or repository default for {@link dataDir}:
 * a deployment that omits it fails to load rather than guessing a location.
 * All five fields are required.
 */
export interface TaoluCohortConfig {
  /**
   * Base URL of the taolu gateway that serves `/api/cohort/search`. When
   * non-empty (the schema defaults it to `''`), the tool runs in gateway
   * mode: the keyword is sent over HTTP and the dictionaries never load
   * locally, so {@link dataDir} and the local read bounds are not inspected.
   * Absent or empty keeps the original local mode.
   */
  gatewayUrl?: string
  /**
   * Upper bound on one gateway-mode HTTP request, in ms (schema default
   * 60000). Validated only in gateway mode; the local mode never issues a
   * request.
   */
  gatewayRequestTimeoutMs?: number
  /**
   * Directory that holds the two dictionary files, exactly as named by the
   * package constants (`CHARLS.csv`, `CLHLS.xlsx`). The dictionaries are read
   * in place and never copied; the directory stays on the Host, and results
   * carry file names and SHA-256 digests only. Unused in gateway mode.
   */
  dataDir: string
  /** Upper bound on the bytes read from one configured dictionary file. */
  maxFileBytes: number
  /** Upper bound on variable entries retained from one dictionary. */
  maxRecords: number
  /** Upper bound on the keyword text one call may carry, in characters. */
  maxQueryChars: number
  /** Upper bound on hits one call reports; the rest are counted and flagged. */
  maxMatches: number
}

/** One variable entry as the source dictionary stores it. */
export interface TaoluCohortVariable {
  /** Variable name exactly as the dictionary spells it. */
  variable: string
  /** Variable meaning exactly as the dictionary spells it. */
  meaning: string
  /** One-based source row number, counting the header row. */
  rowNumber: number
}

/**
 * One dictionary read: its identity, its count report, and its retained
 * variable entries in source order.
 */
export interface TaoluCohortDictionaryRead extends TaoluCohortSource {
  /** Retained variable entries, in source order. */
  entries: TaoluCohortVariable[]
}

/**
 * Model-facing result of one cohort dictionary search, and the canonical value
 * the tool declares through `output.schema`. Every status carries the fields
 * that are true for it and omits the rest, so a reader never reads a
 * placeholder.
 *
 * Every successful status carries `limitations`, and `limitations` always
 * includes the CHARLS license declaration, the CLHLS evidence-status
 * declaration, and the dictionary-only scope declaration — the result never
 * speaks without them.
 */
export interface TaoluCohortResult {
  /**
   * The statuses a successful tool value carries. A failed or cancelled run
   * produces no value at all: the registry replaces it with its own error
   * identity, which the projection reads.
   */
  status: Extract<TaoluCohortStatus, 'completed' | 'no_match'>
  /** Envelope version; always {@link TAOLU_COHORT_META_VERSION}. */
  metaVersion: typeof TAOLU_COHORT_META_VERSION
  /** Producing tool; always {@link TAOLU_COHORT_TOOL_NAME}. */
  tool: typeof TAOLU_COHORT_TOOL_NAME
  /** The reading this run reached; every successful status carries one. */
  conclusion: string
  /** What this run did not establish; every successful status states its limits. */
  limitations: string[]
  /** Dictionary hits, in CHARLS-then-CLHLS source order; absent for `no_match`. */
  hits?: TaoluCohortHit[]
  /** Both dictionary reads, with SHA-256, encoding, and entry counts. */
  sources: TaoluCohortSource[]
  /** Hits across both dictionaries before the reported-match bound cut them. */
  totalMatches: number
  /** True when `totalMatches` exceeded the configured match bound. */
  truncated: boolean
}

/** The wire value one client reads for the `taoluCohortDictionary` projection key. */
export interface TaoluCohortProjection {
  /** Tool name this value folds; always {@link TAOLU_COHORT_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluCohortPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

/** One cohort dictionary search call as the durable record stores it. */
export interface TaoluCohortRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: { keyword: string }
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluCohortStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /**
   * Session time of the settling result event, ms since epoch. The explicit
   * `| undefined` matches `exactOptionalPropertyTypes` so the wire schema's
   * inferred type and this state type agree.
   */
  completedAt?: number | undefined
  conclusion?: string | undefined
  limitations?: string[] | undefined
  /** Dictionary hits, with queue provenance and source digests. */
  hits?: TaoluCohortHit[] | undefined
  /** Both dictionary reads the run reported. */
  sources?: TaoluCohortSource[] | undefined
  totalMatches?: number | undefined
  truncated?: boolean | undefined
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluCohortPresentedRun extends Omit<TaoluCohortRun, 'status'> {
  status: TaoluCohortPresentedStatus
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluCohortDictionary: TaoluCohortProjectionState
  }

  interface SessionProjectionMap {
    taoluCohortDictionary: TaoluCohortProjection
  }
}

/**
 * Fold state of the `taoluCohortDictionary` unit: the latest run plus the
 * callIds still awaiting a result. Plain JSON per the unit contract, because
 * the registry persists it as a checkpoint row.
 */
export interface TaoluCohortProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluCohortRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
