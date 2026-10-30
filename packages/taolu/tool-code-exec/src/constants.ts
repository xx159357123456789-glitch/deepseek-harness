/**
 * Stable names and bounds of the R/Python code execution capability.
 *
 * The tool name and the plugin name are protocol surfaces: a deployment's
 * `cordis.yml` and a model's tool catalog both name them, so neither may move
 * without a migration. The sandbox bounds here are security invariants, not
 * deployment tunables, so they are pinned constants; the cooperative timeout
 * stays a validated Config field bounded by the same invariant ceiling.
 * @module @deepseek-ai/dsh-tool-code-exec/constants
 */

/** The one model-facing tool this package registers. */
export const CODE_EXEC_TOOL_NAME = 'taolu_code_run'

/** Stable Cordis plugin name. */
export const CODE_EXEC_PLUGIN_NAME = 'taolu-code-exec'

/** The closed set of languages one call may run. */
export const CODE_EXEC_LANGUAGES = ['python', 'r'] as const

/** One executable language. */
export type CodeExecLanguage = (typeof CODE_EXEC_LANGUAGES)[number]

/** Security ceiling on the cooperative per-call timeout, in ms. */
export const TIMEOUT_MS_CEILING = 60_000

/** Hard byte bound on each captured stream, truncation applied after it. */
export const MAX_OUTPUT_BYTES = 100 * 1024

/** Hard character bound on the `code` argument. */
export const MAX_CODE_CHARS = 200_000

/**
 * The interpreter command per language, resolved on `PATH` at spawn time.
 * Python uses `-I` (isolated mode: no user site, no PYTHON* env variables),
 * R uses `-e` with `--no-save --no-restore` so one call touches no workspace.
 */
export const INTERPRETERS: Readonly<Record<CodeExecLanguage, { command: string; note: string }>> = {
  python: { command: 'python', note: 'system Python 3 on PATH' },
  r: { command: 'Rscript', note: 'Rscript (R) on PATH' },
}