/**
 * `@deepseek-ai/dsh-tool-literature`: the model-facing
 * `taolu_literature_decompose_topic`, `taolu_literature_expand_plan`, and
 * `taolu_literature_execute_query` tools over PubMed, plus the `taoluLit`
 * Session projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles of
 * its capability: one PubMed path through the existing `ctx.web` seam, the
 * product rules that turn a request into expressions, and three tools that
 * consume both. A general research-module registry is deferred until a second
 * module needs a shared operation.
 *
 * Activation validates its configuration, so a deployment that cannot run fails
 * at load. It issues no PubMed request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`; this package's own modules and
 * specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-literature
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-web'
import type { TaoluLitConfig } from './types.ts'
import { assertConfigBounds } from './config.ts'
import { taoluLitProjectionDefinition } from './projection.ts'
import { applyTaoluLitTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config, MAX_PUBMED_RETRIES, PUBMED_EUTILS_BASE_URL } from './config.ts'
export { TaoluLitError, type TaoluLitErrorCode } from './errors.ts'
export {
  DEFAULT_DOI_VERIFY_CONFIG,
  crossrefLookup,
  encodeDoiPath,
  verifyDois,
  type CrossrefLookup,
  type DoiVerification,
  type DoiVerifyConfig,
} from './doi-verify.ts'
/**
 * The three tool names this capability registers, in flow order — draft,
 * expand, run — beside the aggregate list a consumer iterates and
 * {@link TAOLU_LIT_TOOL_NAME}, the name it registered before the split, which
 * the `taoluLit` projection still folds for historical sessions.
 */
export {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TAOLU_LIT_TOOL_NAME,
  TAOLU_LIT_TOOL_NAMES,
  TRANSLATION_UNAVAILABLE,
} from './constants.ts'
export type { TaoluLitConfig } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-literature'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'web', 'sessionProjections']

/**
 * Register the literature tool and its projection.
 *
 * The configuration is checked here, so a bound no reader could honour fails at
 * load with its stable message. Retrieval then runs per tool call, which is what
 * reports a source or credential unusable at that moment.
 * @param ctx - context carrying `tools`, `web`, and `sessionProjections`.
 * @param config - validated {@link TaoluLitConfig}.
 * @throws {Error} when a configured bound cannot produce a readable record.
 */
export function apply(ctx: Context, config: TaoluLitConfig): void {
  assertConfigBounds(config)
  ctx.sessionProjections.register(taoluLitProjectionDefinition)
  applyTaoluLitTool(ctx, config, { web: ctx.web })
}
