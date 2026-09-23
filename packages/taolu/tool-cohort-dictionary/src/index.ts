/**
 * `@deepseek-ai/dsh-tool-cohort-dictionary`: the model-facing
 * `taolu_cohort_variable_search` tool over the configured CHARLS and CLHLS
 * variable dictionaries, plus the `taoluCohortDictionary` Session projection a
 * client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles of
 * its capability: one deployment-configured dictionary directory read in
 * place, and one local, offline tool that searches it. The capability issues
 * no network request and invokes no model; a dictionary read is the only
 * external input.
 *
 * Activation validates its configuration and both configured dictionaries, so
 * a deployment that cannot run fails at load. It reads no dictionary content
 * until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`; this package's own modules and
 * specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TaoluCohortConfig } from './types.ts'
import { assertConfigBounds, isGatewayMode } from './config.ts'
import { inspectSources, readCharlsDictionary, readClhlsDictionary } from './dictionary.ts'
import { taoluCohortProjectionDefinition } from './projection.ts'
import { applyTaoluCohortTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { CHARLS_DICTIONARY_FILE, CLHLS_DICTIONARY_FILE, TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'
export { Config, assertConfigBounds, CONFIG_CEILINGS, WIRE_BOUNDS } from './config.ts'
export { TaoluCohortError, type TaoluCohortErrorCode } from './errors.ts'
export type { TaoluCohortConfig } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-cohort-dictionary'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the cohort dictionary tool and its projection.
 *
 * In local mode both configured dictionaries are checked here, so a missing
 * or oversized dictionary fails at load with its stable code; the readers
 * then run per tool call, which is what reports a source removed or replaced
 * after activation. In gateway mode no local dictionary is read, so the
 * inspection is skipped and the tool's HTTP path answers per call.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluCohortConfig}.
 * @throws {TaoluCohortError} when a configured local dictionary cannot be used at all.
 * @throws {Error} when a configured bound cannot produce a readable record.
 */
export function apply(ctx: Context, config: TaoluCohortConfig): void {
  assertConfigBounds(config)
  if (!isGatewayMode(config)) {
    inspectSources({
      dataDir: config.dataDir,
      maxFileBytes: config.maxFileBytes,
      maxRecords: config.maxRecords,
    })
  }
  ctx.sessionProjections.register(taoluCohortProjectionDefinition)
  applyTaoluCohortTool(ctx, config, {
    async readDictionaries(policy) {
      const charls = readCharlsDictionary(policy)
      const clhls = await readClhlsDictionary(policy)
      return { charls, clhls }
    },
  })
}
