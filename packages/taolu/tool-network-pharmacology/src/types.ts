/**
 * The network-pharmacology vocabulary: the deployment configuration, the
 * two-level result envelope, and the client metadata value shared by the tool,
 * the projection, and every client reader.
 *
 * This module holds only types, so a client aggregate can import it without
 * pulling the Host file readers or the Cordis context merges of the package
 * root. Package tests and Host-internal modules import their sibling sources
 * directly.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/types
 */

import { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from './constants.ts'

export { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from './constants.ts'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. The local-mode fields are required and none has a machine or
 * repository default: a deployment that omits one fails to load rather than
 * guessing. The two gateway fields are optional with schema defaults; absent
 * means the local in-place mode.
 */
export interface TaoluNetworkPharmacologyConfig {
  /**
   * Absolute path of the read-only asset directory this deployment reads in
   * place. Required. The path stays on the Host: results carry file names
   * relative to this directory, never the configured path itself.
   */
  dataRoot: string
  /** Upper bound on the bytes read from any one configured file. */
  maxFileBytes: number
  /** Upper bound on rows read per source scan — worksheet rows including the header row, and cache entries. */
  maxRows: number
  /** Upper bound on the query text one call may carry, in characters. */
  maxQueryChars: number
  /** Upper bound on matched rows retained per source scan. */
  maxMatches: number
  /** Cooperative timeout budget of one call, ms; enforced through `exec.signal`. */
  requestTimeoutMs: number
  /**
   * Base URL of the remote taolu gateway, e.g. `http://192.168.90.77:3180`.
   * Absent or empty selects the local in-place mode; a non-empty value routes
   * every call to the gateway's `/api/netpharm/search` endpoint and skips all
   * local-field validation and directory inspection.
   */
  gatewayUrl?: string | undefined
  /** Timeout of one remote gateway request, ms; bounds the fetch's abort controller. Schema default 120000. */
  gatewayRequestTimeoutMs?: number | undefined
}

/** The herb name sources this capability reads. */
export type NetworkPharmacologySourceName = 'TCMSP' | 'HERB' | 'SymMap' | 'BATMAN-TCM'

/**
 * One herb name source's name-level hit.
 *
 * A `matched` hit states only that the name appears in this source's rows. It
 * is never target evidence: whether this source can carry targets is the
 * separate `hasTargetColumn` fact measured from the file's own header row.
 */
export interface NetworkPharmacologyNameSourceHit {
  /** The herb name source. */
  source: NetworkPharmacologySourceName
  /** Whether the normalized query matched a row in this source. */
  matched: boolean
  /** Whether the source's header row carries a recognized ingredient column. */
  hasIngredientColumn: boolean
  /** Whether the source's header row carries a recognized target column. */
  hasTargetColumn: boolean
}

/**
 * One herb name source's target-level hit.
 *
 * Only a source whose measured header carries a target column can appear
 * here; the canonical result is built from that filtered set alone, so a
 * name-level hit without a target column cannot be promoted to target
 * evidence by construction.
 */
export interface NetworkPharmacologyTargetSourceHit {
  /** The herb name source; the same source carries a name-level hit. */
  source: NetworkPharmacologySourceName
  /** Distinct target values found in the matched rows' target columns. */
  targetCount: number
  /** Up to the protocol bound of the distinct targets, in first-seen order. */
  sampleTargets: string[]
}

/**
 * The CTD compound-target hit for the query, read from the configured cache
 * index that the deployment derived from `CTD-Drug-Target.csv`.
 */
export interface NetworkPharmacologyCtdHit {
  /** Whether the normalized query matched a cache entry. */
  matched: boolean
  /** Distinct gene symbols of the matched entry. */
  targetCount: number
  /** Up to the protocol bound of the distinct gene symbols, in first-seen order. */
  sampleTargets: string[]
}

/** The two evidence levels of one run; level two is populated only from sources level one proves carry target columns. */
export interface NetworkPharmacologyLevels {
  /** Name-level hits: the name appears in the source's rows, no more. */
  nameLevel: { sources: NetworkPharmacologyNameSourceHit[] }
  /** Target-level hits: only sources with a measured target column, plus the CTD cache hit. */
  targetLevel: { sources: NetworkPharmacologyTargetSourceHit[]; ctd: NetworkPharmacologyCtdHit }
}

/** One consulted file's identity and content fingerprint. */
export interface NetworkPharmacologySourceFile {
  /** The backing source's declared name, or `'CTD'` for the compound-target cache. */
  source: string
  /** File name relative to the configured data root; the configured path itself is never retained. */
  path: string
  /** SHA-256 of the bytes this run read. */
  sha256: string
  /** Modification time of the bytes this run read, ISO-8601 to second precision. */
  modifiedAt: string
}

/**
 * Model-facing result of one pre-check run, and the canonical value the tool
 * declares through `output.schema`.
 *
 * `limitations` is required and never empty: every run states the standing
 * boundaries of the capability, whatever it matched.
 */
export interface NetworkPharmacologyResult {
  /** The query exactly as requested. */
  query: string
  /** Envelope version; always {@link TAOLU_NETWORK_PHARMACOLOGY_META_VERSION}. */
  metaVersion: typeof TAOLU_NETWORK_PHARMACOLOGY_META_VERSION
  /** Producing tool; always {@link TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME}. */
  tool: typeof TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME
  /** The two evidence levels. */
  nameLevel: { sources: NetworkPharmacologyNameSourceHit[] }
  targetLevel: { sources: NetworkPharmacologyTargetSourceHit[]; ctd: NetworkPharmacologyCtdHit }
  /** What this run did not establish; never empty. */
  limitations: string[]
  /** Every file this run consulted, with its content fingerprint. */
  sourceFiles: NetworkPharmacologySourceFile[]
  /** When the sources were read, ISO-8601 to second precision. */
  retrievedAt: string
}

/**
 * The client metadata value one settled call persists on `tool/result.meta`
 * and the presentation projector reads. It carries the two levels and the
 * limits; the per-file fingerprints stay in the tool value, which the client
 * card does not render.
 */
export interface NetworkPharmacologyMeta {
  /** Producing tool; always {@link TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME}. */
  tool: typeof TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME
  /** Envelope version; always {@link TAOLU_NETWORK_PHARMACOLOGY_META_VERSION}. */
  metaVersion: typeof TAOLU_NETWORK_PHARMACOLOGY_META_VERSION
  /** The query exactly as requested. */
  query: string
  /** The two evidence levels. */
  nameLevel: { sources: NetworkPharmacologyNameSourceHit[] }
  targetLevel: { sources: NetworkPharmacologyTargetSourceHit[]; ctd: NetworkPharmacologyCtdHit }
  /** What this run did not establish; never empty. */
  limitations: string[]
  /** When the sources were read, ISO-8601 to second precision. */
  retrievedAt: string
}

/**
 * Status of one run as the durable record and the projection store it.
 *
 * This envelope carries no outcome discriminator: a run either settled with a
 * reading or it did not, so `completed` and `failed` are the whole settled
 * vocabulary beside cancellation.
 */
export type TaoluNetworkPharmacologyStatus = 'completed' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluNetworkPharmacologyPresentedStatus = TaoluNetworkPharmacologyStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluNetworkPharmacologySettledStatus = Exclude<TaoluNetworkPharmacologyStatus, 'running'>

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluNetworkPharmacologyRunInput {
  /** The herb or compound name as supplied, or `''` when the arguments are not readable. */
  query: string
}

/** One pre-check call as the durable record stores it. */
export interface TaoluNetworkPharmacologyRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluNetworkPharmacologyRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluNetworkPharmacologyStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled envelope, absent while `running` or after a thrown failure. */
  result?: NetworkPharmacologyMeta | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluNetworkPharmacologyPresentedRun extends Omit<TaoluNetworkPharmacologyRun, 'status'> {
  status: TaoluNetworkPharmacologyPresentedStatus
}

/** The wire value one client reads for the `taoluNetworkPharmacology` projection key. */
export interface TaoluNetworkPharmacologyProjection {
  /** Tool name this value folds; always {@link TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluNetworkPharmacologyPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluNetworkPharmacology: TaoluNetworkPharmacologyProjectionState
  }

  interface SessionProjectionMap {
    taoluNetworkPharmacology: TaoluNetworkPharmacologyProjection
  }
}

/**
 * Fold state of the `taoluNetworkPharmacology` unit: the latest run plus the
 * callIds still awaiting a result. Plain JSON per the unit contract, because
 * the registry persists it as a checkpoint row.
 */
export interface TaoluNetworkPharmacologyProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluNetworkPharmacologyRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
