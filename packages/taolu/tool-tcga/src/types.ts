/**
 * The TCGA clinical file-level availability vocabulary: the model-facing
 * result, the projection key and wire value, and the types shared by the
 * tool, the projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host reader or the Cordis
 * context merges of the package root. Package tests and Host-internal modules
 * import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-tcga/types
 */

import { HARD_CODED_SHEET_NAME, TAOLU_TCGA_META_VERSION, TAOLU_TCGA_TOOL_NAME } from './constants.ts'

export { TAOLU_TCGA_META_VERSION, TAOLU_TCGA_TOOL_NAME } from './constants.ts'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. No field carries a default: a deployment declares its own
 * clinical data root, and the workbooks under it are read in place at call
 * time — no real TCGA file is ever copied into a deployment of this package.
 */
export interface TaoluTcgaConfig {
  /**
   * Directory whose first subdirectory holds the TCGA clinical `.xlsx`
   * workbooks (the source's `<rootDir>/assets/GEO-TCGA`), read in place.
   * Unused in remote mode: a non-empty {@link TaoluTcgaConfig.gatewayUrl}
   * routes every run through the gateway instead. Optional: the schema
   * defaults it to `''`; local mode requires it non-blank.
   */
  dataDir: string
  /**
   * Base URL of the deployment's `taolu-gateway` host plugin. Empty string
   * selects local mode (in-place directory reads); non-empty selects remote
   * mode, where every run calls
   * `<gatewayUrl>/api/tcga/availability?q=<topic>` and no local TCGA path is
   * read or validated.
   */
  gatewayUrl?: string | null
  /**
   * Request budget for one remote-mode availability call, ms; also caps how
   * long a remote run may wait on a stalled gateway connection.
   */
  gatewayRequestTimeoutMs?: number | null
}

/**
 * The fixed four-key record data object. The keys are the source's literals
 * (:306-314) and the key set is closed: a record data object carries exactly
 * these four string values and no others, whatever the workbook contains.
 */
export interface TaoluTcgaRecordData {
  /** The clinical file's own name. */
  '临床数据文件': string
  /** The source's hardcoded `'Sheet 1'` literal (:310), as a literal type. */
  '工作表': typeof HARD_CODED_SHEET_NAME
  /** The file's clinical row count as a decimal string. */
  '临床记录行数': string
  /** The disease code that matched the file name, or the topic-match label. */
  '主题匹配代码': string
}

/** One matched clinical file, as a result record carries it. */
export interface TaoluTcgaRecord {
  /** The record id: `tcga-` plus the file name (source :306). */
  id: string
  /** The record title: the file name (source :307). */
  title: string
  /** The fixed four-key data object. */
  data: TaoluTcgaRecordData
}

/** One matched clinical file's source line, versioned by file mtime. */
export interface TaoluTcgaSource {
  /** The source label, always `'taolu.local.tcga'` (source :303). */
  source: string
  /** The file's path relative to the declared data root, `/`-separated. */
  locator: string
  /** The file's modification time, ISO-8601 to second precision. */
  versionAt: string
  /**
   * The file's clinical row count (:303, via :301). This is the file's own
   * record count, never a per-file match count: matching is by file name.
   */
  observedMatchCount: number
}

/**
 * Status of one settled run that read the declared source: `matched` when at
 * least one clinical file matched, `no_match` when the directory was readable
 * but no file name matched. A source that cannot be read at all never settles
 * — it throws a typed {@link TaoluTcgaError} instead.
 */
export type TaoluTcgaStatus = 'matched' | 'no_match'

/** The model-facing result of one run, and the canonical value the tool declares. */
export interface TaoluTcgaResult {
  /** Envelope version; always {@link TAOLU_TCGA_META_VERSION}. */
  metaVersion: typeof TAOLU_TCGA_META_VERSION
  /** Producing tool; always {@link TAOLU_TCGA_TOOL_NAME}. */
  tool: typeof TAOLU_TCGA_TOOL_NAME
  /** The queried topic, trimmed. */
  topic: string
  /** The query terms the file names were matched against, deduplicated. */
  queryTerms: string[]
  /** The settled status; a thrown failure carries no result at all. */
  status: TaoluTcgaStatus
  /** Number of matched clinical files; never truncated. */
  matchCount: number
  /** One record per retained matched file, at most `MAX_RECORDS`. */
  records: TaoluTcgaRecord[]
  /** One source line per matched file, never truncated. */
  sources: TaoluTcgaSource[]
  /** The conclusion, traceable to the status and the matched-file count. */
  conclusion: string
  /** The authorization statement; construction fails without it. */
  authorization: string
  /** The privacy-classification statement; construction fails without it. */
  privacyClassification: string
}

/**
 * Durable status of a run. `matched` and `no_match` complete a run;
 * `failed` folds every thrown typed error; `cancelled` folds an abort the
 * tool registry substituted for the result.
 */
export type TaoluTcgaRunStatus = TaoluTcgaStatus | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluTcgaPresentedStatus = TaoluTcgaRunStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluTcgaSettledStatus = Exclude<TaoluTcgaRunStatus, 'running'>

/** The request one run carries, exactly as the model supplied it. */
export interface TaoluTcgaRunInput {
  /** The disease topic, trimmed; empty topics are rejected before any read. */
  topic: string
}

/** One TCGA tool call as the durable record stores it. */
export interface TaoluTcgaRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluTcgaRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluTcgaRunStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /**
   * Session time of the settling result event, ms since epoch. The explicit
   * `| undefined` matches `exactOptionalPropertyTypes` so the wire schema's
   * inferred type and this state type agree.
   */
  completedAt?: number | undefined
  /** The settled run's status, absent while `running` or after a thrown failure. */
  outcome?: TaoluTcgaStatus | undefined
  /** The settled result envelope, absent while `running` or after a thrown failure. */
  result?: TaoluTcgaResult | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluTcgaPresentedRun extends Omit<TaoluTcgaRun, 'status'> {
  status: TaoluTcgaPresentedStatus
}

/** The wire value one client reads for the `taoluTcga` projection key. */
export interface TaoluTcgaProjection {
  /** Tool name this value folds; always {@link TAOLU_TCGA_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluTcgaPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluTcga: TaoluTcgaProjectionState
  }

  interface SessionProjectionMap {
    taoluTcga: TaoluTcgaProjection
  }
}

/**
 * Fold state of the `taoluTcga` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluTcgaProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluTcgaRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
