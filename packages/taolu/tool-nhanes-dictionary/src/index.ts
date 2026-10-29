/**
 * `@deepseek-ai/dsh-tool-nhanes-dictionary`: the model-facing
 * `taolu_nhanes_dictionary_lookup` tool over the deployment's configured
 * NHANES variable dictionary, plus the `taoluNhanesDictionary` Session
 * projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles of
 * its capability: one deployment-configured dictionary JSON read in place
 * through `@deepseek-ai/dsh-nhanes-dictionary` (or, in gateway mode, through
 * the taolu gateway's `/api/nhanes/search`), and one bounded lookup tool over
 * it. The capability invokes no model; a dictionary read or one gateway HTTP
 * request is the only external input.
 *
 * Activation validates its configuration and, in local mode, that the
 * configured dictionary path names a readable file inside the byte bound, so a
 * deployment that cannot run fails at load. It reads no dictionary content
 * until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary
 */

import { statSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { TaoluNhanesToolError } from './errors.ts'
import type { TaoluNhanesToolConfig } from './types.ts'
import { assertConfigBounds, isGatewayMode } from './config.ts'
import { taoluNhanesProjectionDefinition } from './projection.ts'
import { applyTaoluNhanesTool } from './tool.ts'

export { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'
export { Config, assertConfigBounds, CONFIG_CEILINGS, WIRE_BOUNDS } from './config.ts'
export { TaoluNhanesToolError, type TaoluNhanesToolErrorCode } from './errors.ts'
export type { TaoluNhanesToolConfig } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-nhanes-dictionary'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the NHANES dictionary tool and its projection.
 *
 * In local mode the configured dictionary path is checked here (existence and
 * size inside the byte bound), so a missing or oversized dictionary fails at
 * load with its stable code; the reader then runs per tool call, which is what
 * reports a source removed or replaced after activation. In gateway mode no
 * local dictionary is read, so the inspection is skipped and the tool's HTTP
 * path answers per call.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluNhanesToolConfig}.
 * @throws {TaoluNhanesToolError} when a configured local dictionary cannot be read at all.
 */
export function apply(ctx: Context, config: TaoluNhanesToolConfig): void {
  assertConfigBounds(config)
  if (!isGatewayMode(config)) {
    inspectSource(config)
  }
  ctx.sessionProjections.register(taoluNhanesProjectionDefinition)
  applyTaoluNhanesTool(ctx, config)
}

/**
 * Check that the configured dictionary path names a readable file inside the
 * byte bound.
 * @param config - a local-mode configuration.
 * @throws {TaoluNhanesToolError} `SOURCE_MISSING` or `SOURCE_OVER_BOUND`.
 */
function inspectSource(config: TaoluNhanesToolConfig): void {
  let size: number
  try {
    size = statSync(config.dataPath).size
  } catch (error: unknown) {
    throw new TaoluNhanesToolError(
      'SOURCE_MISSING',
      `the configured dictionary cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (size > config.maxFileBytes) {
    throw new TaoluNhanesToolError(
      'SOURCE_OVER_BOUND',
      `the dictionary is ${String(size)} bytes, over the configured bound of ${String(config.maxFileBytes)}`,
    )
  }
}
