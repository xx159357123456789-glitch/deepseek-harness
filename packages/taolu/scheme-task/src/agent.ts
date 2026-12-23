/** Preset-scoped manifest-backed template draft submission; no process-global service is published. */
import type { Context } from '@deepseek-ai/cordis'
import { applyTaoluSchemeDraftTool } from './tool.ts'
export const name = 'taolu-scheme-task-agent'
export const inject = ['tools', 'sessionProjections', 'taoluSchemeTask'] as const
/** Register only the model-facing draft tool in the owning preset. */
export function apply(ctx: Context): void {
  applyTaoluSchemeDraftTool(ctx)
}
