/**
 * `@deepseek-ai/dsh-tool-code-exec`: the one model-facing sandboxed
 * R/Python statistical-code execution tool, `taolu_code_run`.
 *
 * Exports follow the plugin protocol the Loader needs — `name`, `inject`,
 * `Config`, `apply` — with deliberately no default export: mixing the forms
 * makes the Loader discard the function plugin's namespace.
 * @module @deepseek-ai/dsh-tool-code-exec
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import { CODE_EXEC_PLUGIN_NAME } from './constants.ts'
import { assertConfigBounds, Config } from './config.ts'
import { applyTaoluCodeExecTool } from './tool.ts'
import type { CodeExecConfig } from './types.ts'

export { Config, CONFIG_DEFAULTS, assertConfigBounds } from './config.ts'
export {
  CODE_EXEC_LANGUAGES,
  CODE_EXEC_PLUGIN_NAME,
  CODE_EXEC_TOOL_NAME,
  INTERPRETERS,
  MAX_CODE_CHARS,
  MAX_OUTPUT_BYTES,
  TIMEOUT_MS_CEILING,
} from './constants.ts'
export type { CodeExecLanguage } from './constants.ts'
export { CodeExecError, childEnvironment, defaultSpawn, launchPlan, runCode, truncateOutput } from './runner.ts'
export { applyTaoluCodeExecTool, renderCodeExecResult } from './tool.ts'
export type { CodeExecConfig, CodeExecResult } from './types.ts'

/** Stable Cordis plugin name. */
export const name = CODE_EXEC_PLUGIN_NAME

/** Services the tool contributes to. */
export const inject = ['tools']

/**
 * Register the sandboxed code execution tool.
 *
 * Activation validates the configuration bounds, so a deployment whose bounds
 * exceed the security ceilings fails at load. The child spawns nothing at
 * activation; interpreters are resolved per call.
 * @param ctx - context carrying `tools`.
 * @param config - validated {@link CodeExecConfig}.
 * @throws {Error} when a configured bound is outside its ceiling.
 */
export function apply(ctx: Context, config: CodeExecConfig): void {
  assertConfigBounds(config)
  applyTaoluCodeExecTool(ctx, config)
}
// Config re-export satisfies loaders that read the schema from the module namespace.
export { Config as _ConfigSchema }
