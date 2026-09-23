/**
 * `@deepseek-ai/dsh-tool-tcga`: the model-facing `taolu_tcga_availability`
 * tool over the deployment-declared TCGA clinical directory, plus the
 * `taoluTcga` Session projection a client reads.
 *
 * The package combines the Service Definition, Provider, and Consumer roles
 * of its capability: the in-place directory reader, the migrated file-matching
 * kernel, and one tool that consumes both. The real TCGA workbooks stay
 * outside every repository and deployment image — the declared root is read
 * in place at call time, and no activation step touches the filesystem.
 *
 * Activation validates its configuration's shape, so a blank root fails at
 * load. The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants a deployment or a reader
 * names. Client aggregates read shapes from `./types`; this package's own
 * modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-tcga
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TaoluTcgaConfig } from './types.ts'
import { assertConfigBounds } from './config.ts'
import { taoluTcgaProjectionDefinition } from './projection.ts'
import { applyTaoluTcgaTool } from './tool.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export {
  AUTHORIZATION_STATEMENT,
  CLINICAL_FILE_EXTENSION,
  CLINICAL_FILE_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  FILE_COUNT_QUALIFIER,
  FILENAME_TOPIC_MATCH_LABEL,
  HARD_CODED_SHEET_NAME,
  MAX_RECORDS,
  PRIVACY_CLASSIFICATION_STATEMENT,
  RECORD_DATA_KEYS,
  TAOLU_TCGA_META_VERSION,
  TAOLU_TCGA_TOOL_NAME,
  TCGA_SOURCE_LABEL,
  TOPIC_MATCH_CODE_KEY,
  WORKSHEET_KEY,
} from './constants.ts'
export { TaoluTcgaError, type TaoluTcgaErrorCode } from './errors.ts'
export type {
  TaoluTcgaConfig,
  TaoluTcgaPresentedRun,
  TaoluTcgaPresentedStatus,
  TaoluTcgaProjection,
  TaoluTcgaProjectionState,
  TaoluTcgaRecord,
  TaoluTcgaRecordData,
  TaoluTcgaResult,
  TaoluTcgaRun,
  TaoluTcgaRunInput,
  TaoluTcgaRunStatus,
  TaoluTcgaSettledStatus,
  TaoluTcgaSource,
  TaoluTcgaStatus,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-tcga'

/** Services the tool and its projection contribute to. */
export const inject = ['tools', 'sessionProjections']

/**
 * Register the TCGA availability tool and its projection.
 *
 * The configuration's declared value is checked here, so a blank root fails
 * at load with its stable message — unless a non-empty `gatewayUrl` selects
 * remote mode, where only the request budget is checked and no local TCGA
 * path is read. The filesystem (local mode) or the gateway (remote mode) is
 * consulted per tool call, which is what reports a source unusable at that
 * moment.
 * @param ctx - context carrying `tools` and `sessionProjections`.
 * @param config - validated {@link TaoluTcgaConfig}.
 * @throws {Error} when the selected mode's required configuration is blank.
 */
export function apply(ctx: Context, config: TaoluTcgaConfig): void {
  assertConfigBounds(config)
  ctx.sessionProjections.register(taoluTcgaProjectionDefinition)
  applyTaoluTcgaTool(ctx, config)
}
