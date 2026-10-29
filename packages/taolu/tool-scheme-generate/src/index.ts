/**
 * `@deepseek-ai/dsh-tool-scheme-generate`: the model-facing
 * `taolu_scheme_generate` tool that fills one manifest template's declared
 * slots with caller values and AI materials, self-checks the product through
 * four gates, and writes the draft docx — plus the `taoluScheme` Session
 * projection a client reads.
 *
 * The engine is the run-aware slot fill ported from
 * `scripts/template-standardize.ts`: markers Word split across `<w:t>` runs
 * are matched on concatenated paragraph text and rewritten in place, so every
 * character outside a slot stays byte-identical. Injected values are
 * XML-escaped (`&` `<` `>`), newlines become run-internal `<w:br/>` breaks,
 * and per-value length is bounded by configuration. Missing slots carry the
 * canonical pending placeholder 「待定——需人工补充」 — the engine never
 * invents a value to make the zero-residue gate pass — and the draft is
 * marked 「含待定项」 with the pending slots listed in the self-check report.
 *
 * Activation validates its configuration and inspects the configured assets
 * (manifest loads, paths exist, every template file matches its declared byte
 * size), so a deployment that cannot run fails at load; the per-call read
 * re-verifies each template's SHA-256. The tool generates no pricing,
 * timeline, or commitment text — those come verbatim from the template — and
 * the draft is an internal review artifact that is never sent anywhere.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`; this package's own modules and
 * specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-scheme-generate
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { assertConfigBounds } from './config.ts'
import { taoluSchemeProjectionDefinition } from './projection.ts'
import { inspectSchemeAssets } from './templates.ts'
import { applyTaoluSchemeGenerateTool } from './tool.ts'
import type { TaoluSchemeConfig } from './types.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export { PENDING_PLACEHOLDER, TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from './constants.ts'
export { TaoluSchemeError, type TaoluSchemeErrorCode } from './errors.ts'
export type {
  TaoluSchemeConfig,
  TaoluSchemeGateReport,
  TaoluSchemePresentedRun,
  TaoluSchemePresentedStatus,
  TaoluSchemeProjection,
  TaoluSchemeProjectionState,
  TaoluSchemeReport,
  TaoluSchemeResult,
  TaoluSchemeRun,
  TaoluSchemeRunInput,
  TaoluSchemeSettledStatus,
  TaoluSchemeSlotApplication,
  TaoluSchemeStatus,
  TemplateManifestEntry,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-scheme-generate'

/** The services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the scheme-generation tool and its projection.
 *
 * The configured assets are inspected here, so a missing manifest, directory,
 * or template file — or a byte-size drift — fails at load with its stable
 * code. The per-call read then proves each template's SHA-256 before the fill
 * consumes it.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluSchemeConfig}.
 * @throws {TaoluSchemeError} when a configured asset cannot be used at all.
 * @throws {Error} when a configured bound cannot produce a usable result.
 */
export function apply(ctx: Context, config: TaoluSchemeConfig): void {
  assertConfigBounds(config)
  inspectSchemeAssets(config)
  ctx.sessionProjections.register(taoluSchemeProjectionDefinition)
  applyTaoluSchemeGenerateTool(ctx, config)
}
