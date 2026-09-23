/**
 * `@deepseek-ai/dsh-tool-faers`: the one model-facing FAERS signal precheck
 * tool, `taolu_faers_signal_precheck`, over a deployment-configured FAERS
 * PostgreSQL source, plus the `taoluFaers` Session projection a client reads.
 *
 * This package adapts the upstream `taolu-business` FAERS pure logic — drug
 * matching and report exploration validation — into one tool whose database
 * access is parameterized end to end. The four failures the W0-B audit
 * recorded upstream are structurally impossible here: statements are
 * compile-time constants whose inputs travel as bound values, a source that
 * cannot be reached settles as a `SOURCE_UNAVAILABLE` failure rather than a
 * successful zero-row record, the credential environment is read through the
 * configured `FAERS_PG` prefix alone with no fallback and no defaults, and
 * every settled conclusion declares that report counts are neither incidence
 * rates nor evidence of causation.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants a deployment or a reader
 * names. There is deliberately no default export: mixing the forms makes the
 * Loader discard the function plugin's namespace.
 * @module @deepseek-ai/dsh-tool-faers
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { FaersConfig } from './types.ts'
import { assertConfigBounds } from './config.ts'
import { FAERS_PLUGIN_NAME } from './constants.ts'
import { taoluFaersProjectionDefinition } from './projection.ts'
import { applyTaoluFaersTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config, CONFIG_CEILINGS, WIRE_BOUNDS, assertConfigBounds, withinConfigCeiling } from './config.ts'
export { FaersError, type FaersErrorCode } from './errors.ts'
export {
  FAERS_META_VERSION,
  FAERS_MODES,
  FAERS_PLUGIN_NAME,
  FAERS_SOURCE_ID,
  FAERS_TOOL_NAME,
} from './constants.ts'
export type { FaersMode } from './constants.ts'
export type {
  FaersConfig,
  TaoluFaersPresentedRun,
  TaoluFaersPresentedStatus,
  TaoluFaersProjection,
  TaoluFaersProjectionState,
  TaoluFaersRun,
  TaoluFaersRunInput,
  TaoluFaersSettledStatus,
  TaoluFaersStatus,
} from './types.ts'
export { faersResultMeta } from './wire.ts'
export {
  faersEnvVariableNames,
  resolveFaersConnection,
} from './env.ts'

/** Stable Cordis plugin name. */
export const name = FAERS_PLUGIN_NAME

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the FAERS signal precheck tool and its projection.
 *
 * Activation validates the configuration bounds, so a deployment whose bounds
 * cannot produce a valid reading fails at load; in remote mode (a non-empty
 * `gatewayUrl`) the credential-prefix check is skipped as remote-irrelevant.
 * The credentials and the source are read per call, so activation opens no
 * socket.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link FaersConfig}.
 * @throws {Error} when a configured bound is outside its ceiling.
 */
export function apply(ctx: Context, config: FaersConfig): void {
  assertConfigBounds(config)
  ctx.sessionProjections.register(taoluFaersProjectionDefinition)
  applyTaoluFaersTool(ctx, config)
}
