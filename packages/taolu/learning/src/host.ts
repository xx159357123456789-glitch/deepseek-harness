/** Host-owned read-only learning content; mounted once per deployment. */
import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { loadCatalog } from './catalog.ts'
import { TaoluLearningService } from './service.ts'
import type { LearningCatalog } from './types.ts'
import type {} from './index.ts'

export const name = 'taolu-learning-host'
export const inject = [] as const

/** One deployment-varying choice: where the versioned learning assets live. */
export interface LearningHostConfig {
  /** Absolute directory of the versioned learning assets. */
  assetRoot: string
}

/** Config schema; activation validates the single required field. */
export const Config: z<LearningHostConfig> = z.object({
  assetRoot: z.string().required().description('Absolute directory holding catalog.json and lessons/.'),
}) as z<LearningHostConfig>

/** Register the read-only catalog service with the configured asset root. */
export async function apply(ctx: Context, config: LearningHostConfig): Promise<void> {
  const assetRoot = resolve(config.assetRoot)
  const catalog: LearningCatalog = await loadCatalog(assetRoot)
  ctx.plugin(TaoluLearningService, { assetRoot, catalog })
}
