/**
 * The GBD feasibility vocabulary: the model-facing result envelope, its
 * projection key and wire value, and the status, scope, and article types
 * shared by the tool, the projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host workbook reader, the PubMed
 * verifier, or the Cordis context merges of the package root. Package tests and
 * Host-internal modules import the sibling modules directly.
 * @module @deepseek-ai/dsh-tool-gbd/types
 */

import type { TaoluGbdEvidenceRow, TaoluGbdQueryRecord, TaoluGbdReadingScope } from './wire.ts'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME } from './constants.ts'

export { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME } from './constants.ts'
export type {
  TaoluGbdArticle,
  TaoluGbdCell,
  TaoluGbdEvidence,
  TaoluGbdEvidenceRow,
  TaoluGbdQueryRecord,
  TaoluGbdReadingScope,
} from './wire.ts'

/**
 * Outcome of one feasibility run, as the durable record stores it.
 *
 * - `completed` — the workbook supplied an exact match and the PubMed step
 *   read at least one article abstract. This is the only status that asserts a
 *   literature verification.
 * - `no_match` — the configured workbook holds no exact match. A limited,
 *   successful result about this workbook, never a claim about GBD coverage.
 * - `conditional` — the workbook supplied evidence and the literature
 *   verification is unresolved: PubMed returned articles without abstracts,
 *   returned no identifier at all, or was unavailable after its one automatic
 *   retry. The table evidence stands; no abstract backs a literature claim.
 * - `failed` — the run settled with a stable error; it carries no conclusion.
 * - `cancelled` — the caller aborted the run; a retry is a new tool call.
 * - `running` — a durable call exists with no result yet.
 */
export type TaoluGbdStatus = 'completed' | 'no_match' | 'conditional' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run.
 *
 * `interrupted` is a reading of `running` for a Session that is no longer
 * running, so it belongs to the presentation type rather than to the durable
 * record: no tool result ever stores it.
 */
export type TaoluGbdPresentedStatus = TaoluGbdStatus | 'interrupted'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. There is no machine or repository default for {@link dataPath}:
 * a deployment that omits it fails to load rather than guessing a location.
 */
export interface TaoluGbdConfig {
  /**
   * Absolute path, or a path this deployment resolves, of the classification
   * workbook. Required. The path stays on the Host: results carry the file
   * name only.
   */
  dataPath: string
  /** Upper bound on the bytes read from the configured workbook. */
  maxWorkbookBytes: number
  /** Upper bound on worksheet rows read from the configured sheet. */
  maxWorkbookRows: number
  /** Upper bound on columns retained per source row. */
  maxRowColumns: number
  /** Upper bound on characters retained from one cell. */
  maxCellChars: number
  /** Upper bound on the label text a request may carry, in characters. */
  maxQueryChars: number
  /** Upper bound on exact matches one request reports. */
  maxMatchCandidates: number
  /** PubMed E-utilities base URL; the request paths are protocol-owned. */
  pubmedBaseUrl: string
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: number
  /** Automatic retries after a temporary PubMed failure; at most 1. */
  pubmedMaxRetries: number
  /** Upper bound on articles one verification reads. */
  pubmedMaxArticles: number
  /** Upper bound on characters retained from one article title. */
  pubmedMaxTitleChars: number
  /** Upper bound on characters retained from one article abstract. */
  pubmedMaxAbstractChars: number
  /** Upper bound on characters retained from one journal or source name. */
  pubmedMaxSourceChars: number
  /** Upper bound on characters read from one PubMed response body. */
  pubmedMaxResponseChars: number
  /**
   * Base URL of the remote-mode gateway (`GET {gatewayUrl}/api/gbd/check`).
   * `undefined` or an empty/blank string keeps local mode; a non-blank value
   * routes every run through the gateway, which runs this same package's
   * `runFeasibility` server-side and returns the identical result JSON.
   */
  gatewayUrl?: string
  /**
   * Timeout of one gateway request in remote mode, ms. Must sit at or above
   * the gateway's own 90s call budget; defaults to 120000.
   */
  gatewayRequestTimeoutMs?: number
}

/** Which label field a request matched. */
export type TaoluGbdMatchField = TaoluGbdEvidenceRow['matchedField']

/**
 * One exact label match: the workbook evidence row itself, carrying the field
 * that matched. `exact` is the only match kind this capability reports, and it
 * is stated on the row rather than wrapping it, so the durable record and the
 * model-facing value hold one shape.
 */
export type TaoluGbdMatch = TaoluGbdEvidenceRow

/**
 * Model-facing result of one GBD feasibility run, and the canonical value the
 * tool declares through `output.schema`. Every status carries the fields that
 * are true for it and omits the rest, so a reader never reads a placeholder.
 *
 * `completed` requires an exact workbook match and a literature reading with at
 * least one abstract; a run that matched the workbook but read only titles, or
 * only the search count, reports `conditional` and states the reason.
 */
export interface TaoluGbdResult {
  /**
   * The statuses a successful tool value carries. A failed or cancelled run
   * produces no value at all: the registry replaces it with its own error
   * identity, which the projection reads.
   */
  status: Extract<TaoluGbdStatus, 'completed' | 'no_match' | 'conditional'>
  /** Envelope version; always {@link TAOLU_GBD_META_VERSION}. */
  metaVersion: typeof TAOLU_GBD_META_VERSION
  /** Producing tool; always {@link TAOLU_GBD_TOOL_NAME}. */
  tool: typeof TAOLU_GBD_TOOL_NAME
  /** The table reading this run reached; every successful status carries one. */
  conclusion: string
  /** What this run did not establish; every successful status states its limits. */
  limitations: string[]
  /** Workbook evidence for an exact match; absent for `no_match`. */
  matches?: TaoluGbdMatch[]
  /** Every PubMed request the run issued, in execution order. */
  queries?: TaoluGbdQueryRecord[]
  /** The widest reading scope across `queries`. */
  readingScope: TaoluGbdReadingScope
  /** Where this result's evidence came from: workbook, request, time, and version. */
  provenance: TaoluGbdProvenance
}

/** The provenance block every settled GBD result carries. */
export interface TaoluGbdProvenance {
  /** The workbook file name this run read. */
  sourceId: string
  /** The request text this run checked. */
  query: string
  /** When the literature query settled, ISO-8601; the workbook read time when no query settled. */
  queriedAt: string
  /** The workbook's declared modification time, ISO-8601. */
  dataVersion: string
  /** Producing tool name. */
  toolName: string
}

/** The wire value one client reads for the `taoluGbd` projection key. */
export interface TaoluGbdProjection {
  /** Tool name this value folds; always {@link TAOLU_GBD_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluGbdPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

/** One GBD tool call as the durable record stores it. */
export interface TaoluGbdRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: { diseaseOrTopic: string }
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluGbdStatus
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
  /** Workbook evidence rows, with their provenance and retained cells. */
  sources?: TaoluGbdEvidenceRow[] | undefined
  /** The PubMed query record with its bounded articles, absent when no request settled. */
  query?: TaoluGbdQueryRecord | undefined
  readingScope: TaoluGbdReadingScope
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluGbdPresentedRun extends Omit<TaoluGbdRun, 'status'> {
  status: TaoluGbdPresentedStatus
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluGbd: TaoluGbdProjectionState
  }

  interface SessionProjectionMap {
    taoluGbd: TaoluGbdProjection
  }
}

/**
 * Fold state of the `taoluGbd` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluGbdProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluGbdRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
