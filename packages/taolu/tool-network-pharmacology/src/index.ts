/**
 * `@deepseek-ai/dsh-tool-network-pharmacology`: the model-facing
 * `taolu_network_pharmacology_feasibility` tool over a configured read-only
 * network-pharmacology asset directory, plus the `taoluNetworkPharmacology`
 * Session projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles
 * of its capability: one deployment-configured directory read in place and
 * never copied, and one tool that pre-checks a name against it. A general
 * research-module registry is deferred until a second module needs a shared
 * operation.
 *
 * Activation validates its configuration and the configured directory, so a
 * deployment that cannot run fails at load. It reads no file content and
 * performs no network request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants a deployment or a reader
 * names. Client aggregates read shapes from `./types`; this package's own
 * modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-network-pharmacology
 */

import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TaoluNetworkPharmacologyConfig } from './types.ts'
import { assertConfigBounds, isGatewayMode } from './config.ts'
import { taoluNetworkPharmacologyProjectionDefinition } from './projection.ts'
import { inspectBoundedFile } from './reader.ts'
import { CTD_CACHE_PATH, CTD_SOURCE, locateWorkbook, NETWORK_PHARMACOLOGY_SOURCES } from './sources.ts'
import { applyNetworkPharmacologyTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export { NetworkPharmacologyError, NetworkPharmacologySourceUnavailableError, type NetworkPharmacologySourceState } from './errors.ts'
export { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from './constants.ts'
export { CTD_CACHE_PATH, CTD_SOURCE, NETWORK_PHARMACOLOGY_SOURCES } from './sources.ts'
export type {
  TaoluNetworkPharmacologyConfig,
  TaoluNetworkPharmacologyPresentedRun,
  TaoluNetworkPharmacologyPresentedStatus,
  TaoluNetworkPharmacologyProjection,
  TaoluNetworkPharmacologyProjectionState,
  TaoluNetworkPharmacologyRun,
  TaoluNetworkPharmacologyRunInput,
  TaoluNetworkPharmacologySettledStatus,
  TaoluNetworkPharmacologyStatus,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-network-pharmacology'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the network-pharmacology pre-check tool and its projection.
 *
 * The configured directory and every required file are located and inspected
 * here in local mode, so a missing or over-bound source fails at load with its
 * stable source state. Each file is read again per tool call, which is what
 * reports a source removed or replaced after activation. Gateway mode
 * (`gatewayUrl` non-empty) reads no local file, so it inspects nothing and
 * serves every call over HTTP.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluNetworkPharmacologyConfig}.
 * @throws {NetworkPharmacologySourceUnavailableError} when, in local mode, the
 * configured directory or one required file cannot be used at all.
 * @throws {Error} when a configured bound cannot produce a bounded read.
 */
export function apply(ctx: Context, config: TaoluNetworkPharmacologyConfig): void {
  assertConfigBounds(config)
  if (!isGatewayMode(config)) {
    for (const declaration of NETWORK_PHARMACOLOGY_SOURCES) {
      const { filePath } = locateWorkbook(config.dataRoot, declaration.filenamePart, declaration.source)
      inspectBoundedFile(filePath, config.maxFileBytes, declaration.source)
    }
    inspectBoundedFile(join(config.dataRoot, CTD_CACHE_PATH), config.maxFileBytes, CTD_SOURCE)
  }
  ctx.sessionProjections.register(taoluNetworkPharmacologyProjectionDefinition)
  applyNetworkPharmacologyTool(ctx, config)
}
