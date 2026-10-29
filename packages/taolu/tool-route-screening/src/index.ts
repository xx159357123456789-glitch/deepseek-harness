/**
 * `@deepseek-ai/dsh-tool-route-screening`: the model-facing
 * `taolu_route_screening` tool — per-route green/yellow/red duplication
 * screening of the fourteen public-data research routes over live PubMed
 * evidence, plus the red-line check for a draft narrative.
 *
 * The package wraps the accepted `dsh-research-rules` kernel: every verdict
 * comes from its `classifyRoute`, and every refused draft from its red-line
 * check. This package owns only the wiring — the bounded PubMed reading
 * through the existing `ctx.web` seam (esearch for the count and identifiers,
 * efetch for the bounded abstracts) and the tool registration. It adds no
 * network capability of its own and never fabricates a verdict: a route whose
 * retrieval does not settle is reported `failed` with its reason, and a
 * settled zero-hit search stays strictly distinct from that failure.
 *
 * Activation validates its configuration, so a deployment that cannot run
 * fails at load. It issues no PubMed request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants a deployment or a reader
 * names. Client aggregates read shapes from `./types`; this package's own
 * modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-route-screening
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-web'
import { assertConfigBounds } from './config.ts'
import { applyTaoluRouteScreeningTool } from './tool.ts'
import type { TaoluRouteScreeningConfig } from './types.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config, CONFIG_CEILINGS, PUBMED_EUTILS_BASE_URL } from './config.ts'
export { TaoluRouteScreeningError, type TaoluRouteScreeningErrorCode } from './errors.ts'
export { TAOLU_ROUTE_SCREENING_META_VERSION, TAOLU_ROUTE_SCREENING_TOOL_NAME } from './constants.ts'
export type {
  DraftCheckSummary,
  FailedRouteEntry,
  RouteScreeningEntry,
  ScreenedRouteEntry,
  TaoluRouteScreeningConfig,
  TaoluRouteScreeningInput,
  TaoluRouteScreeningResult,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-route-screening'

/** Services the tool contributes to. */
export const inject = ['tools', 'web']

/**
 * Register the route screening tool.
 *
 * The configuration is checked here, so a bound no reader could honour fails
 * at load with its stable message. Retrieval then runs per tool call, which is
 * what reports a source unusable at that moment.
 * @param ctx - context carrying `tools` and `web`.
 * @param config - validated {@link TaoluRouteScreeningConfig}.
 * @throws {Error} when a configured bound cannot produce a readable record.
 */
export function apply(ctx: Context, config: TaoluRouteScreeningConfig): void {
  assertConfigBounds(config)
  applyTaoluRouteScreeningTool(ctx, config, { web: ctx.web })
}
