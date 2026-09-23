/**
 * The qa adapter's vocabulary: the deployment configuration, the projection key
 * and wire value, and the types shared by the tools, the projection, and a
 * client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Cordis context merges, the
 * qa-service loader, or the package root. Package tests and Host-internal
 * modules import the sibling modules directly.
 * @module @deepseek-ai/dsh-tool-qa/types
 */

import type { TaoluQaPresentedRun, TaoluQaRun } from './wire.ts'

export { TAOLU_QA_META_VERSION, TAOLU_QA_TOOL_NAMES } from './constants.ts'
export type { TaoluQaToolName } from './constants.ts'
export type {
  TaoluQaAnswerItem,
  TaoluQaAnswerKind,
  TaoluQaAnswerRecord,
  TaoluQaItemOutcome,
  TaoluQaKnowledgeEntry,
  TaoluQaKnowledgeRecord,
  TaoluQaPhenotypeRecord,
  TaoluQaPresentedRun,
  TaoluQaRecord,
  TaoluQaRun,
  TaoluQaSourceRef,
  TaoluQaTriageRecord,
  TaoluQaTriageType,
} from './wire.ts'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. There is no machine or repository default for
 * {@link TaoluQaConfig.qaServiceRoot}: a deployment that omits it fails to load
 * rather than guessing a checkout location.
 */
export interface TaoluQaConfig {
  /**
   * Directory holding the qa-service checkout whose `src` modules this plugin
   * loads. Required. The path stays on the Host: results never carry it.
   */
  qaServiceRoot: string
  /**
   * Base URL of the taolu gateway; optional, default `''`. Empty or absent
   * selects local mode: the checkout named by {@link TaoluQaConfig.qaServiceRoot}
   * is validated at activation and loaded per call. Any non-blank value selects
   * remote mode: `qa_answer` POSTs its request text to `{gatewayUrl}/api/qa`,
   * activation skips the local checkout checks, and the three remaining tools
   * fail with `GATEWAY_ERROR` because the gateway exposes no endpoint for them.
   */
  gatewayUrl?: string
  /**
   * Milliseconds one remote `qa_answer` request may run before it aborts as
   * `GATEWAY_ERROR`; optional, default `120000`. The gateway publishes no
   * timeout budget of its own, so this bound is the only one the call has.
   */
  gatewayRequestTimeoutMs?: number
  /**
   * Character bound on one request text. Must not exceed qa-service's own
   * `MAX_TEXT_LENGTH`, the bound its HTTP endpoints apply to the same
   * functions, so this adapter cannot hand the service a request it would have
   * rejected.
   */
  maxTextChars: number
  /**
   * Byte bound on one scheme file the model hands to `qa_answer`. Checked per
   * file before any content is read, so an oversized upload fails with
   * `FILE_TOO_LARGE` instead of entering a request text.
   */
  maxAnswerFileBytes: number
  /** Items one `qa_answer` result retains before it reports `itemsTruncated`. */
  maxAnswerItems: number
  /** Entries one `qa_knowledge` result retains before it reports `entriesTruncated`. */
  maxKnowledgeEntries: number
  /** PMIDs one `qa_phenotype_source` answer may resolve before the call fails. */
  maxPmids: number
  /** Characters retained from one field, inside that field's protocol ceiling. */
  maxFieldChars: number
}

/**
 * The durable status of one run.
 *
 * - `completed` — the service returned a reading this package validated.
 * - `failed` — the run settled with a stable error code and carries no reading.
 * - `cancelled` — the caller aborted; a retry is a new tool call.
 * - `running` — a durable call exists with no result yet.
 */
export type TaoluQaStatus = 'completed' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run.
 *
 * `interrupted` is a reading of `running` for a Session that is no longer
 * running, so it belongs to the presentation type rather than to the durable
 * record: no tool result ever stores it.
 */
export type TaoluQaPresentedStatus = TaoluQaStatus | 'interrupted'

/** The wire value one client reads for the `taoluQa` projection key. */
export interface TaoluQaProjection {
  /** Envelope version of the record `latest` carries. */
  metaVersion: number
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluQaPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluQa: TaoluQaProjectionState
  }

  interface SessionProjectionMap {
    taoluQa: TaoluQaProjection
  }
}

/**
 * Fold state of the `taoluQa` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluQaProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluQaRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
