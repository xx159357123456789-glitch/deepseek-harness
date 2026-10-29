/**
 * The NHANES dictionary vocabulary: the model-facing result envelope, its
 * projection key and wire value, and the configuration and status types shared
 * by the tool, the projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host dictionary reader or the
 * Cordis context merges of the package root.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/types
 */

import type { TaoluNhanesMatchRow, TaoluNhanesDictionaryWire } from './wire.ts'
import { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'

export { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'
export type { TaoluNhanesMatchRow } from './wire.ts'
export type { TaoluNhanesDictionaryWire } from './wire.ts'

/**
 * Outcome of one lookup run, as the durable record stores it.
 *
 * - `completed` — the dictionary was read and the keyword hit at least one
 *   variable name. `matched` in the upstream envelope's vocabulary.
 * - `no_match` — the dictionary was read and the keyword hit nothing. A
 *   bounded fact about the dictionary, never a claim that a variable does not
 *   exist.
 * - `failed` — the run settled with a stable error; it carries no conclusion.
 * - `cancelled` — the caller aborted the run; a retry is a new tool call.
 * - `running` — a durable call exists with no result yet.
 */
export type TaoluNhanesStatus = 'completed' | 'no_match' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluNhanesPresentedStatus = TaoluNhanesStatus | 'interrupted'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. The five local fields are the upstream
 * `@deepseek-ai/dsh-nhanes-dictionary` `TaoluNhanesConfig` fields verbatim
 * (`dataPath` included); there is no machine or repository default for
 * `dataPath`, and a deployment that omits a bound fails validation instead of
 * running unbounded.
 */
export interface TaoluNhanesToolConfig {
  /**
   * Base URL of the taolu gateway that serves `/api/nhanes/search`. When
   * non-empty (the schema defaults it to `''`), the tool runs in gateway
   * mode: the keyword is sent over HTTP and the dictionary never loads
   * locally, so `dataPath` and the local read bounds are not inspected.
   * Absent or empty keeps the original local mode.
   */
  gatewayUrl?: string
  /**
   * Upper bound on one gateway-mode HTTP request, in ms (schema default
   * 60000). Validated only in gateway mode; local mode never issues a request.
   */
  gatewayRequestTimeoutMs?: number
  /**
   * Absolute path, or a path this deployment resolves, of the NHANES variable
   * dictionary JSON. Required. The file is read in place, never copied; the
   * path stays on the Host and results carry the file name only. Unused in
   * gateway mode.
   */
  dataPath: string
  /** Upper bound on the dictionary file size in bytes. */
  maxFileBytes: number
  /** Upper bound on records the dictionary may carry. */
  maxRecords: number
  /** Upper bound on the keyword text one call may carry, in characters. */
  maxQueryChars: number
  /** Upper bound on match rows one call reports; the rest are counted and flagged. */
  maxMatches: number
  /** Upper bound on characters retained from one field of one match row. */
  maxFieldChars: number
}

/**
 * Model-facing result of one NHANES dictionary lookup, and the canonical value
 * the tool declares through `output.schema`. Every successful status carries
 * the measured dictionary structure and the standing limitations — the result
 * never speaks without them.
 */
export interface TaoluNhanesResult {
  /** The statuses a successful tool value carries. */
  status: Extract<TaoluNhanesStatus, 'completed' | 'no_match'>
  /** Envelope version; always {@link TAOLU_NHANES_META_VERSION}. */
  metaVersion: typeof TAOLU_NHANES_META_VERSION
  /** Producing tool; always {@link TAOLU_NHANES_TOOL_NAME}. */
  tool: typeof TAOLU_NHANES_TOOL_NAME
  /** The reading this run reached; every successful status carries one. */
  conclusion: string
  /** What this run did not establish; every successful status states its limits. */
  limitations: string[]
  /** Matched rows, each field bounded; absent for `no_match`. */
  matches?: TaoluNhanesMatchRow[]
  /** Matching records before the reported-match bound cut them. */
  matchCount: number
  /** True when `matchCount` exceeded the reported rows. */
  matchesTruncated: boolean
  /** Field names measured from the dictionary; the seven known ones. */
  dictionaryFields: string[]
  /** The measured structure, including the source file identity. */
  dictionary: TaoluNhanesDictionaryWire
}

/** The wire value one client reads for the `taoluNhanesDictionary` projection key. */
export interface TaoluNhanesProjection {
  /** Tool name this value folds; always {@link TAOLU_NHANES_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluNhanesPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

/** One NHANES dictionary lookup call as the durable record stores it. */
export interface TaoluNhanesRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: { keyword: string }
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluNhanesStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  completedAt?: number | undefined
  conclusion?: string | undefined
  limitations?: string[] | undefined
  matches?: TaoluNhanesMatchRow[] | undefined
  matchCount?: number | undefined
  matchesTruncated?: boolean | undefined
  dictionaryFields?: string[] | undefined
  dictionary?: TaoluNhanesDictionaryWire | undefined
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluNhanesPresentedRun extends Omit<TaoluNhanesRun, 'status'> {
  status: TaoluNhanesPresentedStatus
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluNhanesDictionary: TaoluNhanesProjectionState
  }

  interface SessionProjectionMap {
    taoluNhanesDictionary: TaoluNhanesProjection
  }
}

/**
 * Fold state of the `taoluNhanesDictionary` unit: the latest run plus the
 * callIds still awaiting a result. Plain JSON per the unit contract, because
 * the registry persists it as a checkpoint row.
 */
export interface TaoluNhanesProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluNhanesRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
