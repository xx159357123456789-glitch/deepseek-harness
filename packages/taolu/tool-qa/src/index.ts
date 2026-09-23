/**
 * `@deepseek-ai/dsh-tool-qa`: the four model-facing scheme-answer tools — the
 * `qa_answer` pipeline, `qa_triage`, `qa_phenotype_source`, and `qa_knowledge`
 * — over a deployment-configured qa-service local rule path, plus the `taoluQa`
 * Session projection a client reads.
 *
 * This package is an adapter. Classification, retrieval, boundary gating,
 * answer assembly, and phenotype lookup stay in qa-service, which is their only
 * authority; every tool here is one existing endpoint's function behind a
 * validated boundary, and no knowledge, rule, or data file is copied into this
 * repository. The service's model path is not exposed — see
 * {@link import('./service.ts')}.
 *
 * Activation validates its configuration and the configured checkout, so a
 * deployment that cannot run fails at load. It imports no service module and
 * reads no request until the model calls a tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * @module @deepseek-ai/dsh-tool-qa
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TaoluQaConfig } from './types.ts'
import { assertConfigBounds, isRemoteMode } from './config.ts'
import { inspectServiceRoot } from './service.ts'
import { taoluQaProjectionDefinition } from './projection.ts'
import { applyTaoluQaTools } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config, CONFIG_CEILINGS, WIRE_BOUNDS, assertConfigBounds, isRemoteMode, withinConfigCeiling } from './config.ts'
export { TaoluQaError, type TaoluQaErrorCode } from './errors.ts'
export {
  QA_ANSWER_TOOL_NAME,
  QA_KNOWLEDGE_TOOL_NAME,
  QA_PHENOTYPE_SOURCE_TOOL_NAME,
  QA_TRIAGE_TOOL_NAME,
  TAOLU_QA_META_VERSION,
  TAOLU_QA_TOOL_NAMES,
} from './constants.ts'
export type { TaoluQaToolName } from './constants.ts'
export type { TaoluQaConfig } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-qa'

/** Services the tools and their projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the four qa tools and their projection.
 *
 * In local mode the configured checkout is checked here, so a missing,
 * mistyped, or incomplete qa-service directory fails at load. In remote mode
 * (`gatewayUrl` non-blank) the checkout checks are skipped: `qa_answer` runs
 * through the gateway and the other three tools fail per call with
 * `GATEWAY_ERROR`, because the gateway exposes no endpoint for them.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluQaConfig}.
 * @throws {Error} when a configured bound is outside its ceiling.
 * @throws {import('./errors.ts').TaoluQaError} when the configured checkout cannot be used at all.
 */
export function apply(ctx: Context, config: TaoluQaConfig): void {
  assertConfigBounds(config)
  if (!isRemoteMode(config)) inspectServiceRoot(config.qaServiceRoot)
  ctx.sessionProjections.register(taoluQaProjectionDefinition)
  applyTaoluQaTools(ctx, config)
}
