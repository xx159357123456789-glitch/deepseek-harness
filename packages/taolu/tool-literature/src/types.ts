/**
 * The literature feasibility vocabulary: the model-facing result envelope, its
 * projection key and wire value, and the outcome, evidence, and article types
 * shared by the tool, the projection, and every client reader.
 *
 * This module holds only types plus the projection table merges, so a client
 * aggregate can import it without pulling the Host PubMed reader or the Cordis
 * context merges of the package root. Package tests and Host-internal modules
 * import the sibling modules directly.
 * @module @deepseek-ai/dsh-tool-literature/types
 */

import type {
  TaoluLitArticle,
  TaoluLitDuplicateCheck,
  TaoluLitOutcome,
  TaoluLitSimilarTopic,
  TaoluLitSource,
  TaoluLitVolume,
} from './wire.ts'
import { TAOLU_LIT_META_VERSION, TAOLU_LIT_TOOL_NAME } from './constants.ts'

export { TAOLU_LIT_META_VERSION, TAOLU_LIT_TOOL_NAME } from './constants.ts'
export type {
  TaoluLitArticle,
  TaoluLitDuplicateCheck,
  TaoluLitEvidenceLevel,
  TaoluLitOutcome,
  TaoluLitSimilarTopic,
  TaoluLitSource,
  TaoluLitVolume,
} from './wire.ts'

/**
 * Outcome of one feasibility run, as the durable record stores it.
 *
 * - `completed` — the volume search answered and the repetition pre-check is
 *   settled: either the volume is below the product threshold that asks for one,
 *   or the bibliometric expression was measured. It asserts no repetition.
 * - `no_results` — the configured source answered the expression with no record
 *   at all. A limited, successful result about that source and expression, never
 *   a claim that no such research exists.
 * - `conditional` — the run reached no volume measurement (a CJK request with no
 *   curated English topic) or reached one but left the repetition pre-check
 *   unresolved. The volume answer stands; no coverage judgement backs it.
 * - `failed` — the run settled with a stable error; it carries no measurement.
 * - `cancelled` — the caller aborted the run; a retry is a new tool call.
 * - `running` — a durable call exists with no result yet.
 */
export type TaoluLitStatus = 'completed' | 'no_results' | 'conditional' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run.
 *
 * `interrupted` is a reading of `running` for a Session that is no longer
 * running, so it belongs to the presentation type rather than to the durable
 * record: no tool result ever stores it.
 */
export type TaoluLitPresentedStatus = TaoluLitStatus | 'interrupted'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. The PubMed endpoint and the retry count carry defaults because
 * they are protocol terms; every bound is required, so a deployment states its
 * own limits rather than inheriting hidden ones.
 */
export interface TaoluLitConfig {
  /** PubMed E-utilities base URL; the request paths are protocol-owned. */
  pubmedBaseUrl: string
  /**
   * Optional NCBI API key. It raises the request rate limit and is never
   * persisted: no result field, locator, or message carries it.
   */
  pubmedApiKey: string
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: number
  /** Automatic retries after a temporary PubMed failure; at most 1. */
  pubmedMaxRetries: number
  /** Upper bound on candidate articles one run reads. */
  pubmedMaxTopArticles: number
  /** Upper bound on similar topics one run measures. */
  pubmedMaxSimilarTopics: number
  /** Upper bound on characters retained from one article title. */
  pubmedMaxTitleChars: number
  /** Upper bound on characters retained from one journal name. */
  pubmedMaxSourceChars: number
  /** Upper bound on characters read from one PubMed response body. */
  pubmedMaxResponseChars: number
  /** Upper bound on the disease or topic text one call may carry, in characters. */
  maxQueryChars: number
}

/**
 * Model-facing result of one literature feasibility run, and the canonical
 * value the tool declares through `output.schema`.
 *
 * Every field is present on every settled outcome: a reader never reads a
 * placeholder for a field the outcome does not define, and a run that measured
 * nothing carries an empty expression, zero counts, and limitations that say so.
 */
export interface TaoluLitResult {
  /** The outcome this run reached; a successful value never carries `failed`. */
  outcome: TaoluLitOutcome
  /** Envelope version; always {@link TAOLU_LIT_META_VERSION}. */
  metaVersion: typeof TAOLU_LIT_META_VERSION
  /** Producing tool; always {@link TAOLU_LIT_TOOL_NAME}. */
  tool: typeof TAOLU_LIT_TOOL_NAME
  /** The request as normalized, and the topic this run is about. */
  topic: string
  /** The PubMed expression the volume search used, or `''` when none was issued. */
  query: string
  /** The volume this run measured. */
  volume: TaoluLitVolume
  /** The repetition pre-check this run reached. */
  duplicateCheck: TaoluLitDuplicateCheck
  /** Candidate articles, in the order the source ranked them. */
  topArticles: TaoluLitArticle[]
  /** Measured neighbouring topics, widest bibliometric count first. */
  similarTopics: TaoluLitSimilarTopic[]
  /** The conclusion, traceable to `volume` and `duplicateCheck`. */
  conclusion: string
  /** What this run did not establish; never empty. */
  limitations: string[]
  /** The source descriptor, with the expression and the dates it covers. */
  source: TaoluLitSource
}

/** The wire value one client reads for the `taoluLit` projection key. */
export interface TaoluLitProjection {
  /** Tool name this value folds; always {@link TAOLU_LIT_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluLitPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

/** One literature tool call as the durable record stores it. */
export interface TaoluLitRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: { diseaseOrTopic: string }
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluLitStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /**
   * Session time of the settling result event, ms since epoch. The explicit
   * `| undefined` matches `exactOptionalPropertyTypes` so the wire schema's
   * inferred type and this state type agree.
   */
  completedAt?: number | undefined
  outcome?: TaoluLitOutcome | undefined
  topic?: string | undefined
  query?: string | undefined
  volume?: TaoluLitVolume | undefined
  duplicateCheck?: TaoluLitDuplicateCheck | undefined
  topArticles?: TaoluLitArticle[] | undefined
  similarTopics?: TaoluLitSimilarTopic[] | undefined
  source?: TaoluLitSource | undefined
  conclusion?: string | undefined
  limitations?: string[] | undefined
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session that
 * is no longer running.
 */
export interface TaoluLitPresentedRun extends Omit<TaoluLitRun, 'status'> {
  status: TaoluLitPresentedStatus
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluLit: TaoluLitProjectionState
  }

  interface SessionProjectionMap {
    taoluLit: TaoluLitProjection
  }
}

/**
 * Fold state of the `taoluLit` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluLitProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluLitRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
