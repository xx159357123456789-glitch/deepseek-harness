/**
 * `@deepseek-ai/dsh-tool-product-matching`: the model-facing
 * `taolu_product_match` tool over `@deepseek-ai/dsh-product-matching`'s
 * pre-sales decision tree, relevance catalogue, and fund paths.
 *
 * This is the wiring slice of the judgment layer's product-matching
 * component: the library stays a pure decision-tree package, and this tool
 * puts it on the model's tool list. The tool takes one client profile, runs
 * the deterministic tree over the compiled-in catalogue, and settles with the
 * library's output verbatim — product recommendations with their reasons, and
 * the role's fund-application path with its conditions — plus the standing
 * boundary statements. It never rewrites, completes, or invents a
 * recommendation; the manual-review fallback settles as the `manual_review`
 * status, stated as a hand-off.
 *
 * The package is zero-configuration: the catalogue and fund rules compile
 * into the library (its upstream YAML loader is deliberately not ported), so
 * there is no directory path, bound, or endpoint for a deployment to set.
 * Every value bound is a protocol constant in `./wire`, not a tunable.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `apply` — beside the constants and error identity a deployment or
 * a reader names. Client aggregates read shapes from `./types`; this
 * package's own modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-product-matching
 */

import type { Context } from '@deepseek-ai/cordis'
import { applyTaoluProductMatchTool } from './tool.ts'

export { TAOLU_PRODUCT_MATCH_META_VERSION, TAOLU_PRODUCT_MATCH_TOOL_NAME } from './constants.ts'
export { TaoluProductMatchError, type TaoluProductMatchErrorCode } from './errors.ts'
export { WIRE_BOUNDS } from './wire.ts'
export type {
  TaoluProductFundCategory,
  TaoluProductMatch,
  TaoluProductMatchProfile,
  TaoluProductMatchRequest,
  TaoluProductMatchResult,
  TaoluProductMatchStatus,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-product-matching'

/** The service the tool contributes to. */
export const inject = ['tools']

/**
 * Register the `taolu_product_match` tool.
 *
 * There is nothing to validate at activation: the catalogue compiles into the
 * library, so a deployment that can load the package can serve the tool.
 * @param ctx - context carrying `tools`.
 */
export function apply(ctx: Context): void {
  applyTaoluProductMatchTool(ctx)
}
