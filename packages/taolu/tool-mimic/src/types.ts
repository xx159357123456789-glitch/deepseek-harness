/**
 * The type-only faces a deployment names: the configuration shape and the
 * settled result envelope. This module holds no runtime code.
 * @module @deepseek-ai/dsh-tool-mimic/types
 */

import type { CohortBasePopulation, CohortCriterion, CohortCountVerdict } from './contracts.ts'
import type { FieldAvailability } from './availability.ts'
import type { KnowledgeBaseSnapshot } from './knowledge-base.ts'
import type { MimicCohortSourceSnapshot, MimicFunnelStep } from './funnel.ts'

export type {
  CohortBasePopulation,
  CohortCode,
  CohortCriterion,
  CohortCountVerdict,
} from './contracts.ts'
export type { FieldAvailability } from './availability.ts'
export type { KnowledgeBaseSnapshot } from './knowledge-base.ts'
export type { MimicCohortSourceSnapshot, MimicFunnelStep } from './funnel.ts'

/** Deployment configuration of the MIMIC feasibility capability; every field is required. */
export interface TaoluMimicConfig {
  /** Environment variable prefix the connection is read from, e.g. `MIMIC_PG`. */
  connectionEnvPrefix: string
  /** Stable identity of the configured MIMIC source. */
  sourceId: string
  /** Locator of the configured MIMIC source. */
  sourceLocator: string
  /** Declared version of the configured MIMIC source. */
  sourceVersion: string
  /** Path of the ICD code list, read in place. */
  icdCodesPath: string
  /** Directory of the SQL query templates, read in place. */
  sqlTemplateDir: string
  /** Connection encryption: `disable` or `require`. */
  sslMode: 'disable' | 'require'
  /** Cooperative timeout of one connection attempt, ms. */
  connectTimeoutMs: number
  /** Server-side statement timeout applied to every statement, ms. */
  statementTimeoutMs: number
  /** Concurrent runs one mounted plugin executes. */
  maxConcurrentCalls: number
  /** Upper bound on the configured ICD code list size in bytes. */
  maxIcdCodesBytes: number
  /** Upper bound on disease names retained from the ICD code list. */
  maxIcdDiseaseNames: number
  /** Upper bound on SQL templates one snapshot may hash. */
  maxSqlTemplateFiles: number
  /** Upper bound on one SQL template file size in bytes. */
  maxSqlTemplateBytes: number
  /**
   * Base URL of the remote taolu gateway, e.g. `http://192.168.90.77:3180`.
   * Empty (the schema default) means local mode: the knowledge base and the
   * PostgreSQL source are used in this process.
   */
  gatewayUrl?: string
  /** Timeout of one remote gateway request, ms; schema default 60000. */
  gatewayRequestTimeoutMs?: number
}

/** The parameters one `taolu_mimic_cohort_feasibility` call carries. */
export interface TaoluMimicToolArgs {
  cohortId: string
  basePopulation: CohortBasePopulation
  criteria: readonly CohortCriterion[]
}

/** One settled feasibility run: an observed count, or an explicit degradation. */
export interface TaoluMimicFeasibilityResult {
  status: 'observed' | 'incomplete_source'
  metaVersion: 1
  tool: 'taolu_mimic_cohort_feasibility'
  conclusion: string
  limitations: string[]
  cohortId: string
  basePopulation: CohortBasePopulation
  definitionHash: string
  source: MimicCohortSourceSnapshot
  knowledgeBase: KnowledgeBaseSnapshot
  fieldAvailability: FieldAvailability[]
  funnel: MimicFunnelStep[]
  finalCount?: number
  verdict: CohortCountVerdict
  threshold: { operator: 'gt'; value: 1000 }
  observedAt: string
  /** Where this result's counts came from: source, request, time, and version. */
  provenance: TaoluMimicProvenance
}

/** The provenance block every settled MIMIC result carries. */
export interface TaoluMimicProvenance {
  /** Stable identity of the queried MIMIC source. */
  sourceId: string
  /** The cohort definition id this run executed. */
  query: string
  /** When the counts were observed, ISO-8601. */
  queriedAt: string
  /** Declared version of the queried source. */
  dataVersion: string
  /** Producing tool name. */
  toolName: string
}

/**
 * The durable presentation envelope one settled call persists on
 * `tool/result.meta`, and the value the `taoluMimic` Session projection folds.
 *
 * It is the tool value's aggregate facts: the funnel, the verdict with its
 * fixed threshold, the source identity, the observation time, and the
 * limitations. The knowledge-base snapshot, the field-availability report, and
 * the definition hash stay on the tool value the model reads, because no page
 * presents them.
 */
export interface TaoluMimicMeta {
  /** `observed` counted the funnel, `incomplete_source` degraded before it. */
  status: 'observed' | 'incomplete_source'
  /** Envelope version; always {@link TAOLU_MIMIC_META_VERSION}. */
  metaVersion: typeof import('./constants.ts').TAOLU_MIMIC_META_VERSION
  /** Producing tool; always {@link TAOLU_MIMIC_TOOL_NAME}. */
  tool: typeof import('./constants.ts').TAOLU_MIMIC_TOOL_NAME
  /** The cohort definition id this run prechecked. */
  cohortId: string
  /** The baseline population the funnel started from. */
  basePopulation: CohortBasePopulation
  /** The run's own conclusion, verbatim. */
  conclusion: string
  /** The configured source's identity. */
  source: MimicCohortSourceSnapshot
  /** When the run observed its counts, ISO-8601. */
  observedAt: string
  /** The monotonic funnel, in definition order. */
  funnel: MimicFunnelStep[]
  /** The last executed step's count; absent on a degraded run. */
  finalCount?: number | undefined
  /** The feasibility verdict, never a negative verdict for an unavailable count. */
  verdict: CohortCountVerdict
  /** The fixed presales threshold, exactly as users see it. */
  threshold: { operator: 'gt'; value: typeof import('./constants.ts').MIMIC_COHORT_COUNT_THRESHOLD }
  /** What this run did not establish; never empty. */
  limitations: string[]
}

/**
 * Status of one run as the durable record and the projection store it.
 *
 * `unavailable` is the explicit degradation of a source missing the fields the
 * definition needs. `legacy` is a successful call whose result carries no
 * readable envelope — a record written before this release stored one, or a
 * nested call, which never does. It is a fact about the record rather than a
 * failure of the run, so it is not folded into `failed`.
 */
export type TaoluMimicStatus = 'completed' | 'unavailable' | 'legacy' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluMimicPresentedStatus = TaoluMimicStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluMimicSettledStatus = Exclude<TaoluMimicStatus, 'running'>

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluMimicRunInput {
  /** The cohort definition id, or `''` when the arguments are not readable. */
  cohortId: string
  /** The baseline population as supplied, or `''` when not readable. */
  basePopulation: string
  /** How many criteria the definition carried, or `0` when not readable. */
  criteriaCount: number
}

/** One MIMIC tool call as the durable record stores it. */
export interface TaoluMimicRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluMimicRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluMimicStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled envelope, absent while `running`, on a failure, or on a legacy result. */
  result?: TaoluMimicMeta | undefined
  /** The durable error identity of a thrown failure or a cancellation. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluMimicPresentedRun extends Omit<TaoluMimicRun, 'status'> {
  status: TaoluMimicPresentedStatus
}

/** The wire value one client reads for the `taoluMimic` projection key. */
export interface TaoluMimicProjection {
  /** Tool name this value folds; always {@link TAOLU_MIMIC_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluMimicPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluMimic: TaoluMimicProjectionState
  }

  interface SessionProjectionMap {
    taoluMimic: TaoluMimicProjection
  }
}

/**
 * Fold state of the `taoluMimic` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluMimicProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluMimicRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
