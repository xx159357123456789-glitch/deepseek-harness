import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { applyTaoluSchemeDraftTool } from './tool.ts'
import { loadManifest } from '@deepseek-ai/dsh-tool-scheme-generate/templates'
import { taoluSchemeTaskProjectionDefinition } from './projection.ts'
import { TaoluSchemeTaskService } from './service.ts'
import type { SchemeDraftedData, SchemeTaskCancelledData, SchemeTaskSelectedData, SchemeTaskStartedData, SchemeTaskProjection, SchemeTaskState } from './types.ts'
export * from './constants.ts'
export { SchemeTaskError, SchemeTaskToolError, type SchemeTaskErrorCode, type SchemeTaskToolErrorCode } from './errors.ts'
export * from './wire.ts'
export type * from './types.ts'
export { taoluSchemeTaskProjectionDefinition } from './projection.ts'
export { TaoluSchemeTaskService, validateSchemeDraft } from './service.ts'
export { applyTaoluSchemeDraftTool } from './tool.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Requirement opening fact; log-only, non-surface. */
    'taolu/scheme-task/started': SchemeTaskStartedData
    /** Request close fact; log-only, non-surface. */
    'taolu/scheme-task/cancelled': SchemeTaskCancelledData
    /** Released route-selection fact; log-only, non-surface. */
    'taolu/scheme-task/selected': SchemeTaskSelectedData
    /** Host-validated template and human slot values; log-only, non-surface. */
    'taolu/scheme-task/drafted': SchemeDraftedData
  }
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap { taoluSchemeTask: SchemeTaskState }
  interface SessionProjectionMap { taoluSchemeTask: SchemeTaskProjection }
}
/** Stable plugin name. */
export const name = 'taolu-scheme-task'
/** Required Host and agent capabilities. */
export const inject = ['agents', 'sessions', 'sessionProjections', 'tools'] as const
/** Standalone composition requires the same manifest path as the host entry.
 * @param ctx - Application context with Session and tool registries.
 * @param config - Template manifest location.
 */
export function apply(ctx: Context, config: { manifestPath: string }): void {
  ctx.sessionProjections.register(taoluSchemeTaskProjectionDefinition)
  ctx.plugin(TaoluSchemeTaskService, { catalog: loadManifest(config.manifestPath) })
  applyTaoluSchemeDraftTool(ctx)
}
