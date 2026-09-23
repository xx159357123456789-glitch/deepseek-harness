/**
 * `@deepseek-ai/dsh-gbd`: the model-facing `taolu_gbd_feasibility` tool
 * over a configured GBD classification workbook and PubMed verification, plus
 * the `taoluGbd` Session projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles of
 * its capability: one deployment-configured workbook, one PubMed path through
 * the existing `ctx.web` seam, and one tool that consumes both. A general
 * research-module registry is deferred until a second module needs a shared
 * operation.
 *
 * Activation validates its configuration and the configured workbook, so a
 * deployment that cannot run fails at load. It reads no workbook content and
 * performs no network request until the model calls the tool.
 *
 * The exports here are the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — beside the two constants a deployment or a reader names.
 * Client aggregates read shapes from `./types`; this package's own modules and
 * specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-gbd
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-web'
import type { TaoluGbdConfig } from './types.ts'
import { assertConfigBounds } from './config.ts'
import { taoluGbdProjectionDefinition } from './projection.ts'
import { applyTaoluGbdTool } from './tool.ts'
import { inspectSource, readWorkbook } from './workbook.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config, MAX_PUBMED_RETRIES, PUBMED_EUTILS_BASE_URL } from './config.ts'
export { TaoluGbdError, type TaoluGbdErrorCode } from './errors.ts'
export { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME } from './constants.ts'
export type { TaoluGbdConfig } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-gbd'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'web', 'sessionProjections']

/**
 * Register the GBD tool and its projection.
 *
 * In local mode (`gatewayUrl` blank) the configured workbook is checked here,
 * so a missing, oversized, or non-file path fails at load with its stable code;
 * the reader then runs per tool call, which is what reports a source removed
 * after activation. In remote mode the gateway owns the workbook, so
 * activation skips the local source check and every call goes through
 * `GET {gatewayUrl}/api/gbd/check`.
 * @param ctx - context carrying `tools`, `web`, and `sessionProjections`.
 * @param config - validated {@link TaoluGbdConfig}.
 * @throws {TaoluGbdError} when the configured workbook cannot be used at all.
 * @throws {Error} when a configured bound cannot produce a readable record.
 */
export function apply(ctx: Context, config: TaoluGbdConfig): void {
  assertConfigBounds(config)
  if ((config.gatewayUrl ?? '').trim() === '') {
    inspectSource({
      dataPath: config.dataPath,
      maxWorkbookBytes: config.maxWorkbookBytes,
      maxWorkbookRows: config.maxWorkbookRows,
      maxRowColumns: config.maxRowColumns,
      maxCellChars: config.maxCellChars,
    })
  }
  ctx.sessionProjections.register(taoluGbdProjectionDefinition)
  applyTaoluGbdTool(ctx, config, { web: ctx.web, readWorkbook })
}
