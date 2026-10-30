/**
 * The FAERS precheck vocabulary: the deployment configuration, the connection
 * configuration, and the canonical record one settled call persists.
 *
 * This module holds only types, so a client aggregate can import it without
 * pulling the Cordis context, the PostgreSQL wire client, or the package root.
 * Package tests and Host-internal modules import the sibling modules directly.
 * @module @deepseek-ai/dsh-tool-faers/types
 */

import type { FaersMode } from './constants.ts'
import type { FaersSourceSnapshot } from './faers-drug-search.ts'
import type { FaersReportBucket } from './faers-report-exploration.ts'

export type { FaersMode } from './constants.ts'
export type { FaersSourceSnapshot } from './faers-drug-search.ts'
export type { FaersReportBucket } from './faers-report-exploration.ts'

/**
 * Every deployment-varying value this capability reads, validated at plugin
 * activation. Every field is required: a deployment states its own bounds and
 * names its own credential prefix, rather than inheriting hidden defaults.
 */
export interface FaersConfig {
  /**
   * Prefix of the environment variables that carry the FAERS PostgreSQL
   * credentials: `${connectionEnvPrefix}_HOST`, `_PORT`, `_USER`, `_PASSWORD`,
   * and `_DATABASE`. Required, with no default — the shipped deployments inject
   * `FAERS_PG_*`, and no other prefix is ever read, so a deployment that
   * forgot its variables fails loudly instead of silently querying a
   * neighboring database.
   */
  connectionEnvPrefix: string
  /** Row bound one facet query may return; bound at the server by `LIMIT $n`. */
  maxRows: number
  /** Character bound on one search keyword. */
  maxQueryChars: number
  /** Cooperative timeout of one precheck call, covering connect, auth, and every query, in ms. */
  requestTimeoutMs: number
  /**
   * Base URL of the taolu gateway (`taolu-gateway` host plugin's
   * `/api/faers/search` route). Empty string — the schema default — is local
   * mode: the plugin reads the FAERS PostgreSQL credentials and queries the
   * database itself. A non-empty value is remote mode: every call is one
   * `POST {gatewayUrl}/api/faers/search` request whose JSON body carries the
   * mode, the keyword, and any filters, and no local credential is read.
   * Optional in the interface so pre-gateway literal configs stay valid;
   * the schema always supplies a value.
   */
  gatewayUrl?: string | undefined
  /**
   * Cooperative timeout of one gateway request in remote mode, in ms; the
   * schema default is 60000. Unused in local mode.
   */
  gatewayRequestTimeoutMs?: number | undefined
}

/** One PostgreSQL endpoint. The password never appears in any record or error. */
export interface FaersConnectionConfig {
  /** Host name or IP the deployment's FAERS PostgreSQL listens on. */
  host: string
  /** TCP port, 1–65535. */
  port: number
  /** Database role name. */
  user: string
  /** Role password. Held in memory only; never logged, never persisted. */
  password: string
  /** Database name. */
  database: string
}

/**
 * The optional report-population filters a `drug` mode call may carry.
 *
 * Every field is optional and an absent field filters nothing. Filters narrow
 * the matched reports before any count or facet bucket is computed, mirroring
 * the upstream workbench's drug-analysis filters. They are accepted in `drug`
 * mode only. Values are matched against text columns: array fields compare
 * case-insensitively, `years` matches `demo.year` verbatim, and `indication`
 * is a substring match on `indi.indi_pt`.
 */
export interface FaersFilters {
  /** The demographic record's sex (`Female`/`Male` on this source). */
  sex?: 'Female' | 'Male' | undefined
  /** Lower age bound in years; reports with a non-numeric age drop out once an age filter is set. */
  ageMin?: number | undefined
  /** Upper age bound in years, not below `ageMin`. */
  ageMax?: number | undefined
  /** Reporting years to keep, matched verbatim against `demo.year`. */
  years?: string[] | undefined
  /** Reporter countries to keep, case-insensitive against `demo.reporter_country`. */
  countries?: string[] | undefined
  /** Administration routes to keep, case-insensitive against `drug.route`. */
  routes?: string[] | undefined
  /** Dose forms to keep, case-insensitive against `drug.dose_form`. */
  doseForms?: string[] | undefined
  /** An indication keyword, substring-matched against `indi.indi_pt` for the drug's own rows. */
  indication?: string | undefined
}

/** The facet families one precheck reading can carry. */
export type FaersSectionKind = 'reaction_soc' | 'reaction_pt' | 'indication' | 'drug'

/** One bounded facet family: the label/report-count pairs one query produced. */
export interface FaersSection {
  /** Which facet family these buckets describe. */
  kind: FaersSectionKind
  /** The buckets, ordered by descending report count then label. */
  buckets: FaersReportBucket[]
}

/**
 * The canonical record one settled `taolu_faers_signal_precheck` call
 * persists. The three settlement states are distinguishable by design:
 * `no_match` means the database was reached and the queries succeeded but
 * matched nothing, `completed` means rows came back, and a failed call carries
 * no record at all — its `SOURCE_UNAVAILABLE` error code is what "could not
 * reach the source" looks like.
 */
export interface FaersSignalPrecheckRecord {
  /** The tool that produced this record. */
  tool: typeof import('./constants.ts').FAERS_TOOL_NAME
  /** Envelope version of this record. */
  metaVersion: typeof import('./constants.ts').FAERS_META_VERSION
  /** The engine label: every reading comes from FAERS PostgreSQL. */
  engine: typeof import('./constants.ts').FAERS_ENGINE
  /** The mode the call ran at. */
  mode: FaersMode
  /** The trimmed keyword the call searched for. */
  query: string
  /** `completed` when any row came back, `no_match` when none did. */
  outcome: 'completed' | 'no_match'
  /** Distinct reports naming the keyword in drug mode, `null` in every other mode. */
  matchedReportCount: number | null
  /** The facet families the mode reads, in plan order. */
  sections: FaersSection[]
  /** Where the reading came from, including the server's reported version. */
  source: FaersSourceSnapshot
  /** ISO-8601 retrieval timestamp. */
  retrievedAt: string
  /** The one-sentence reading, including the report-count disclaimer. */
  conclusion: string
  /** The limitation lines every reading must carry beside it. */
  limitations: string[]
  /** Where this reading came from: source, request, time, and version. */
  provenance: FaersProvenance
}

/** The provenance block every settled FAERS record carries. */
export interface FaersProvenance {
  /** Stable identity of the queried FAERS source. */
  sourceId: string
  /** The trimmed keyword this reading searched. */
  query: string
  /** When the reading was retrieved, ISO-8601. */
  queriedAt: string
  /** The server's reported version string. */
  dataVersion: string
  /** Producing tool name. */
  toolName: string
}

/**
 * Status of one run as the durable record and the projection store it.
 *
 * `no_match` is a settlement of its own: the database was reached and the
 * queries succeeded, and they matched nothing. A source that could not be
 * reached is a `SOURCE_UNAVAILABLE` failure and folds to `failed`.
 */
export type TaoluFaersStatus = 'completed' | 'no_match' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluFaersPresentedStatus = TaoluFaersStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluFaersSettledStatus = Exclude<TaoluFaersStatus, 'running'>

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluFaersRunInput {
  /** The precheck mode as supplied, or `''` when the arguments are not readable. */
  mode: string
  /** The keyword as supplied, or `''` when the arguments are not readable. */
  query: string
  /** The drug-mode filters as supplied, absent when the call carried none. */
  filters?: FaersFilters | undefined
}

/** One FAERS tool call as the durable record stores it. */
export interface TaoluFaersRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluFaersRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluFaersStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled record, absent while `running` or after a thrown failure. */
  result?: FaersSignalPrecheckRecord | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluFaersPresentedRun extends Omit<TaoluFaersRun, 'status'> {
  status: TaoluFaersPresentedStatus
}

/** The wire value one client reads for the `taoluFaers` projection key. */
export interface TaoluFaersProjection {
  /** Tool name this value folds; always {@link FAERS_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluFaersPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluFaers: TaoluFaersProjectionState
  }

  interface SessionProjectionMap {
    taoluFaers: TaoluFaersProjection
  }
}

/**
 * Fold state of the `taoluFaers` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluFaersProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluFaersRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
