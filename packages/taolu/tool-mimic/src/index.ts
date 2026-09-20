/**
 * `@deepseek-ai/dsh-tool-mimic`: the model-facing `taolu_mimic_cohort_feasibility`
 * tool, a read-only MIMIC-IV cohort feasibility precheck for presales work,
 * plus the `taoluMimic` Session projection a client reads.
 *
 * The package holds the Service Definition, Provider, and Consumer roles of
 * its capability in one place: one deployment-configured read-only PostgreSQL
 * source reached through the package's own protocol client, two knowledge-base
 * locations read in place, and one tool that reports the monotonic count
 * funnel, field availability, and the hashed knowledge-base provenance.
 *
 * Activation validates its configuration bounds, so a deployment that cannot
 * run fails at load. It opens no connection and reads no knowledge-base bytes
 * until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * @module @deepseek-ai/dsh-tool-mimic
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { assertConfigBounds } from './config.ts'
import { applyTaoluMimicTool } from './tool.ts'
import { readKnowledgeBaseSnapshot } from './knowledge-base.ts'
import { taoluMimicProjectionDefinition } from './projection.ts'
import { withMimicReadOnlySource } from './source.ts'
import type { TaoluMimicConfig } from './types.ts'

export type {
  TaoluMimicConfig,
  TaoluMimicFeasibilityResult,
  TaoluMimicMeta,
  TaoluMimicPresentedRun,
  TaoluMimicPresentedStatus,
  TaoluMimicProjection,
  TaoluMimicProjectionState,
  TaoluMimicRun,
  TaoluMimicRunInput,
  TaoluMimicSettledStatus,
  TaoluMimicStatus,
  TaoluMimicToolArgs,
} from './types.ts'
export { mimicMetaFromValue, mimicResultMeta } from './result.ts'
export {
  TAOLU_MIMIC_META_VERSION,
  TAOLU_MIMIC_TOOL_NAME,
  MIMIC_COHORT_COUNT_THRESHOLD,
} from './constants.ts'
export { Config, CONFIG_CEILINGS } from './config.ts'
export { TaoluMimicError, type TaoluMimicErrorCode } from './errors.ts'
export { deriveCohortCountVerdict, cohortDefinitionHash, parseCohortDefinitionInput } from './contracts.ts'
export { aggregateFunnelRows, parseMimicCohortCountResult, unexecutedFunnelSteps } from './funnel.ts'
export { buildMimicCohortCountQuery, resolveMimicIcdCode } from './query.ts'
export { parseMimicBaselineResult } from './baseline.ts'
export { readMimicConnectionConfig, MimicReadonlyPgClient } from './pg-client.ts'
export { openMimicReadOnlySource, withMimicReadOnlySource } from './source.ts'
export { readKnowledgeBaseSnapshot } from './knowledge-base.ts'
export { requiredSourceFields, buildFieldAvailabilityProbes, decodeFieldAvailability } from './availability.ts'
export { runFeasibility, MimicCallGate } from './tool.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-mimic'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the MIMIC feasibility tool and its projection.
 *
 * Only configuration bounds are checked here; the knowledge base is read per
 * call, which is what reports a source removed after activation, and the
 * connection is opened per call from the configured environment prefix.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluMimicConfig}.
 * @throws {Error} when the configuration cannot produce a usable run.
 */
export function apply(ctx: Context, config: TaoluMimicConfig): void {
  assertConfigBounds(config)
  ctx.sessionProjections.register(taoluMimicProjectionDefinition)
  applyTaoluMimicTool(ctx, config, {
    env: process.env,
    now: () => new Date(),
    readKnowledgeBase: policy => readKnowledgeBaseSnapshot(policy),
    withSource: (connection, signal, body) => withMimicReadOnlySource(connection, signal, body),
  })
}
