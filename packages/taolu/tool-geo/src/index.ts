/**
 * `@deepseek-ai/dsh-tool-geo`: the model-facing `taolu_geo_feasibility` tool
 * over the NCBI Gene Expression Omnibus, plus the `taoluGeo` Session
 * projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles
 * of its capability: one bounded series-matrix reader, the deterministic
 * grouping kernel migrated from the archived GEOAI implementation, and one
 * tool that consumes both. The reader speaks directly to the two allowed NCBI
 * origins because the matrix is a gzip binary the `ctx.web` seam does not
 * carry; every request is allowlist-checked, timeout-fused, and byte-bounded
 * in this package.
 *
 * Activation validates its configuration, so a deployment that cannot run
 * fails at load. It issues no NCBI request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants a deployment or a reader
 * names. Client aggregates read shapes from `./types`; this package's own
 * modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-geo
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TaoluGeoConfig } from './types.ts'
import { assertConfigBounds } from './config.ts'
import { taoluGeoProjectionDefinition } from './projection.ts'
import { applyTaoluGeoTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export {
  ALLOWED_OUTBOUND_PREFIXES,
  CONTROL_INDICATORS,
  GSE_ID_PATTERN,
  GPL_ID_PATTERN,
  MAX_CACHE_ENTRIES,
  NO_CONTROL_LIMITATION,
  NO_GROUPING_LIMITATION,
  STANDING_LIMITATION,
  TAOLU_GEO_META_VERSION,
  TAOLU_GEO_TOOL_NAME,
} from './constants.ts'
export { TaoluGeoError, type TaoluGeoErrorCode } from './errors.ts'
export type {
  TaoluGeoConfig,
  TaoluGeoGroupRole,
  TaoluGeoGroupSummary,
  TaoluGeoMappedResult,
  TaoluGeoOutcome,
  TaoluGeoPresentedRun,
  TaoluGeoPresentedStatus,
  TaoluGeoProjection,
  TaoluGeoProjectionState,
  TaoluGeoResult,
  TaoluGeoRun,
  TaoluGeoRunInput,
  TaoluGeoSampleRecord,
  TaoluGeoSettledStatus,
  TaoluGeoStatus,
  TaoluGeoUnavailableOutcome,
  TaoluGeoUnavailableResult,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-geo'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the GEO tool and its projection.
 *
 * The configuration is checked here, so a bound no reader could honour fails
 * at load with its stable message. A non-empty `gatewayUrl` skips the
 * local-reader fields (they are remote-irrelevant) and keeps the gateway
 * timeout check. Retrieval then runs per tool call, which is what reports a
 * source unusable at that moment.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluGeoConfig}.
 * @throws {Error} when a configured bound cannot produce a readable request.
 */
export function apply(ctx: Context, config: TaoluGeoConfig): void {
  assertConfigBounds(config)
  ctx.sessionProjections.register(taoluGeoProjectionDefinition)
  applyTaoluGeoTool(ctx, config)
}
