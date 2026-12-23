import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
// Gateway invocation-path regression: a cross-package source import rather
// than a package dependency — this package does not depend on api-gateway.
// What the spec proves is that the real proxied receiver (the Cordis
// traceable proxy's rebound this) serves Remote methods through a Gateway
// invoke, which is the exact path where #private fields failed before.
import TypertGatewayService from '../../../api/gateway/src/index.ts'
import { TaoluLearningService } from '../src/service.ts'
import { loadCatalog } from '../src/catalog.ts'

const ASSET_ROOT = join(import.meta.dirname, '..', '..', '..', '..', 'assets', 'taolu', 'learning')

async function setup(): Promise<Context> {
  const catalog = await loadCatalog(ASSET_ROOT)
  expect(catalog.chapters).toHaveLength(16)
  const ctx = new Context()
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(TypertGatewayService)
  await ctx.plugin(TaoluLearningService, { assetRoot: ASSET_ROOT, catalog })
  // The service registration is synchronous, but a Cordis plugin call returns
  // a fiber; awaiting it guarantees the receiver is live before any invoke.
  return ctx
}

describe('taoluLearning through the real Gateway invocation path', () => {
  it('serves the 16-chapter catalog through a Gateway invoke on the proxied receiver', async () => {
    const ctx = await setup()
    const gateway = ctx.get('typertGateway') as { invoke(request: { namespace: string; method: string; args: unknown }): Promise<unknown> }
    const catalog = await gateway.invoke({ namespace: 'taoluLearning', method: 'catalog', args: { _request: {} } }) as {
      readonly chapters: readonly { readonly id: string }[]
    }
    expect(catalog.chapters).toHaveLength(16)
    expect(catalog.chapters[0]?.id).toBe('ch-01')
    await ctx.fiber.dispose()
  })

  it('reads the probed lesson and resolves the pinned embed URL through the same path', async () => {
    const ctx = await setup()
    const gateway = ctx.get('typertGateway') as { invoke(request: { namespace: string; method: string; args: unknown }): Promise<unknown> }
    const lesson = await gateway.invoke({ namespace: 'taoluLearning', method: 'lesson', args: { request: { lessonId: 'dsh-intro' } } }) as {
      readonly lessonId: string
      readonly markdown: string
    }
    expect(lesson.lessonId).toBe('dsh-intro')
    expect(lesson.markdown).toContain('视频工具元数据')
    const video = await gateway.invoke({ namespace: 'taoluLearning', method: 'video', args: { request: { lessonId: 'dsh-intro' } } }) as {
      readonly embedUrl: string
    }
    expect(video.embedUrl).toBe('https://player.bilibili.com/player.html?bvid=BV1y6b16CE1d&autoplay=0')
    await ctx.fiber.dispose()
  })

  it('serves a material asset through the Gateway and refuses an unknown asset id', async () => {
    const ctx = await setup()
    const gateway = ctx.get('typertGateway') as { invoke(request: { namespace: string; method: string; args: unknown }): Promise<unknown> }
    const asset = await gateway.invoke({ namespace: 'taoluLearning', method: 'asset', args: { request: { lessonId: 'dsh-minimal-usage', assetId: 'handout' } } }) as {
      readonly lessonId: string
      readonly assetId: string
      readonly mediaType: string
      readonly downloadName: string
      readonly content: string
    }
    expect(asset.lessonId).toBe('dsh-minimal-usage')
    expect(asset.assetId).toBe('handout')
    expect(asset.mediaType).toBe('text/markdown')
    expect(asset.downloadName).toBe('dsh-minimal-usage.handout.md')
    expect(asset.content).toContain('学习目标')
    await expect(gateway.invoke({ namespace: 'taoluLearning', method: 'asset', args: { request: { lessonId: 'dsh-minimal-usage', assetId: 'nope' } } }))
      .rejects.toMatchObject({ code: 'learning/unknown-asset' })
    await ctx.fiber.dispose()
  })

  it('refuses an unknown lesson id with the stable code through the same path', async () => {
    const ctx = await setup()
    const gateway = ctx.get('typertGateway') as { invoke(request: { namespace: string; method: string; args: unknown }): Promise<unknown> }
    await expect(gateway.invoke({ namespace: 'taoluLearning', method: 'lesson', args: { request: { lessonId: 'nope' } } }))
      .rejects.toMatchObject({ code: 'learning/unknown-lesson' })
    await ctx.fiber.dispose()
  })
})