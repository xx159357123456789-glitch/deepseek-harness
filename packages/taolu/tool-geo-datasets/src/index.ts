/**
 * `@deepseek-ai/dsh-tool-geo-datasets`: the model-facing
 * `taolu_geo_dataset_search` tool over the deployed GEO dataset index, plus the
 * `taoluGeoDatasets` Session projection a client reads.
 *
 * The package also owns the pure build that turns the reviewed workbook into
 * that index; the build is a separate entry (`scripts/build-geo-library.ts`)
 * and is not part of the plugin's runtime path.
 *
 * Activation validates its configuration and creates the index cache on the
 * plugin fiber. It reads no index content, so a deployment that cannot reach
 * its index fails on the first tool call with `SOURCE_MISSING` rather than at
 * load, and the index is read once per `cacheTtlMs` rather than per call.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * @module @deepseek-ai/dsh-tool-geo-datasets
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { assertConfigBounds, isRemoteConfig } from './config.ts'
import { GeoCuratedCache } from './curated.ts'
import { GeoLibraryCache } from './library.ts'
import { taoluGeoDatasetProjectionDefinition } from './projection.ts'
import { applyTaoluGeoDatasetTool, type GeoCuratedLoader, type GeoLibraryLoader } from './tool.ts'
import type { TaoluGeoDatasetConfig } from './types.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export { isCuratedConfig, isRemoteConfig } from './config.ts'
export { GeoCuratedCache, normalizeCuratedRecord, type GeoCuratedIndex, type GeoCuratedLimits } from './curated.ts'
export { TaoluGeoDatasetError, type TaoluGeoDatasetErrorCode } from './errors.ts'
export {
  GEO_INDEX_MAX_ENTRIES,
  GEO_INDEX_MAX_RETAINED_BYTES,
  GEO_SEQUENCING_TYPES,
  GEO_SPECIES,
  GEO_TERM_COVERAGE_LIMIT,
  GEO_TOOL_DESCRIPTION,
  GEO_TUMOR_TYPES,
  TAOLU_GEO_DATASET_META_VERSION,
  TAOLU_GEO_DATASET_TOOL_NAME,
} from './constants.ts'
export { GEO_INDEX_RETENTION, GeoLibraryCache, type GeoLibraryIndex, type GeoLibraryLimits } from './library.ts'
export type {
  TaoluGeoDatasetCuratedSource,
  TaoluGeoDatasetMatch,
  TaoluGeoDatasetProvenance,
  TaoluGeoDatasetResult,
  TaoluGeoDatasetResultStatus,
} from './wire.ts'
export type {
  GeoDatasetRecord,
  GeoSequencingType,
  TaoluGeoDatasetConfig,
  TaoluGeoDatasetFilters,
  TaoluGeoDatasetPresentedRun,
  TaoluGeoDatasetPresentedStatus,
  TaoluGeoDatasetProjection,
  TaoluGeoDatasetProjectionState,
  TaoluGeoDatasetRequest,
  TaoluGeoDatasetRun,
  TaoluGeoDatasetRunInput,
  TaoluGeoDatasetStatus,
} from './types.ts'
export type { GeoCuratedLoader, GeoLibraryLoader } from './tool.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-geo-datasets'

/** The services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the Geo dataset search tool and its projection.
 *
 * The index cache and the curated-library cache are created here rather than in
 * module scope, because registrations are effects and a module-level cache
 * would outlive the fiber that owns it. Nothing is read until the model calls
 * the tool. A remote (`gatewayUrl`) deployment creates no cache and reads no
 * local source: every call goes to the gateway instead, and the curated fields
 * are the gateway's to configure.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluGeoDatasetConfig}.
 * @throws {Error} when a configured bound cannot produce a readable result.
 */
export function apply(ctx: Context, config: TaoluGeoDatasetConfig): void {
  assertConfigBounds(config)
  let loadLibrary: GeoLibraryLoader
  let loadCurated: GeoCuratedLoader | undefined
  if (isRemoteConfig(config)) {
    loadLibrary = async () => {
      throw new Error('the local GEO dataset index is not read in gateway mode')
    }
  } else {
    const library = new GeoLibraryCache(config.cacheTtlMs)
    loadLibrary = (path: string, limits: Parameters<GeoLibraryLoader>[1]) => library.load(path, limits)
    const curated = new GeoCuratedCache(config.cacheTtlMs)
    loadCurated = (path: string, limits: Parameters<GeoCuratedLoader>[1]) => curated.load(path, limits)
  }
  ctx.sessionProjections.register(taoluGeoDatasetProjectionDefinition)
  applyTaoluGeoDatasetTool(ctx, config, { loadLibrary, ...(loadCurated === undefined ? {} : { loadCurated }) })
}
