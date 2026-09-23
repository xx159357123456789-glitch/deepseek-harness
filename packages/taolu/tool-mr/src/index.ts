/**
 * `@deepseek-ai/dsh-tool-mr`: the model-facing `taolu_mr_catalog_search` tool
 * over the three configured MR outcome catalogs (UKB.xlsx, EBI.xlsx,
 * Finngen-R12.xlsx), plus the `taoluMr` Session projection a client reads.
 *
 * This is the minimum slice of the research-workbench MR module: searching
 * candidate outcome GWAS entries by disease or phenotype keyword. It performs
 * no MR analysis, validates no instrumental variables, and returns no causal
 * estimate; every result states that boundary and declares each entry's
 * licensing status.
 *
 * Activation validates its configuration and, in local mode, the three
 * configured catalog paths, so a deployment that cannot run fails at load; a
 * non-empty `gatewayUrl` routes every run through the gateway endpoint and
 * inspects no local file. It reads no catalog content and performs no network
 * request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`; this package's own modules and
 * specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-mr
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { catalogPolicy, inspectCatalogs, readCatalog } from './catalog.ts'
import { assertConfigBounds } from './config.ts'
import { taoluMrProjectionDefinition } from './projection.ts'
import { applyTaoluMrTool } from './tool.ts'
import type { TaoluMrConfig } from './types.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export { TaoluMrError, type TaoluMrErrorCode } from './errors.ts'
export { CATALOG_FILES, REQUIRED_HEADERS, TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from './constants.ts'
export type {
  CatalogFileRef,
  TaoluMrConfig,
  TaoluMrPresentedRun,
  TaoluMrPresentedStatus,
  TaoluMrProjection,
  TaoluMrProjectionState,
  TaoluMrRun,
  TaoluMrRunInput,
  TaoluMrSettledStatus,
  TaoluMrStatus,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-mr'

/** The services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the MR catalog search tool and its projection.
 *
 * The three configured catalogs are checked here, so a missing or oversized
 * path fails at load with its stable code. The reader then runs per tool call,
 * which is what reports a source removed after activation.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluMrConfig}.
 * @throws {TaoluMrError} when a configured catalog cannot be used at all.
 * @throws {Error} when a configured bound cannot produce a readable result.
 */
export function apply(ctx: Context, config: TaoluMrConfig): void {
  assertConfigBounds(config)
  // Gateway mode reads no local catalogs, so the load-time directory
  // inspection is local-only; every run goes through the gateway endpoint.
  if ((config.gatewayUrl ?? '').trim() === '') inspectCatalogs(catalogPolicy(config))
  ctx.sessionProjections.register(taoluMrProjectionDefinition)
  applyTaoluMrTool(ctx, config, { readCatalog })
}
