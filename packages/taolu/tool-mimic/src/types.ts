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
}
