import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { loadManifest } from '@deepseek-ai/dsh-tool-scheme-generate/templates'
import { taoluSchemeTaskProjectionDefinition } from './projection.ts'
import { TaoluSchemeTaskService } from './service.ts'
import type {} from './index.ts'
export const name = 'taolu-scheme-task-host'
export const inject = ['agents', 'sessions', 'sessionProjections'] as const
export const Config = z.object({ manifestPath: z.string().required().description('Template manifest used to validate AI and human scheme drafts.') })
/** Load the authoritative template catalog before accepting draft writes. */
export function apply(ctx: Context, config: { manifestPath: string }): void {
  if (config.manifestPath.trim() === '') throw new Error('taolu-scheme-task requires TAOLU_SCHEME_MANIFEST_PATH')
  ctx.sessionProjections.register(taoluSchemeTaskProjectionDefinition)
  ctx.plugin(TaoluSchemeTaskService, { catalog: loadManifest(config.manifestPath) })
}
