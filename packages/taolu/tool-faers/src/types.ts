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
}
