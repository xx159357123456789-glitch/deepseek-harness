/**
 * `@deepseek-ai/dsh-science-package`: the .science research-package format —
 * export to one JSON string with a SHA-256 artifact manifest, and import with
 * format-version validation — behind the two model-facing tools
 * `taolu_science_export` and `taolu_science_import`.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the pure format functions a caller
 * can use directly. There is deliberately no default export.
 * @module @deepseek-ai/dsh-science-package
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { SCIENCE_PLUGIN_NAME } from './constants.ts'
import { applyScienceTools } from './tool.ts'

export { SCIENCE_EXPORT_TOOL_NAME, SCIENCE_IMPORT_TOOL_NAME, SCIENCE_PACKAGE_VERSION, SCIENCE_PLUGIN_NAME } from './constants.ts'
export { SciencePackageError, type SciencePackageErrorCode } from './errors.ts'
export { exportSciencePackage, importSciencePackage } from './format.ts'
export type {
  ScienceArtifact,
  ScienceArtifactFile,
  ScienceEvent,
  SciencePackage,
  SciencePackageValidated,
  ScienceToolCall,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = SCIENCE_PLUGIN_NAME

/** Services the tools contribute to. */
export const inject = ['tools']

/**
 * The plugin config schema. The capability has no deployment-varying choice —
 * the format version is fixed by the package format — so the schema is empty.
 */
export const Config = z.object({})

/**
 * Register the .science export and import tools.
 * @param ctx - context carrying `tools`.
 */
export function apply(ctx: Context): void {
  applyScienceTools(ctx)
}
