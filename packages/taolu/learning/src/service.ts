/**
 * The `taoluLearning` Host Remote: `catalog`, `lesson`, and `video`, the
 * read-only operations a product surface calls through. Learning content is
 * global: every operation reads the versioned asset directory and none of them
 * touches a Session, a projection, or a model tool.
 * @module @deepseek-ai/dsh-taolu-learning/service
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { loadLesson, loadLessonAsset, loadLessonVideo } from './catalog.ts'
import type {
  LearningAssetRequest, LearningAssetValue, LearningCatalog, LearningCatalogRequest, LearningCatalogValue,
  LearningLessonRequest, LearningLessonValue, LearningVideoRequest, LearningVideoValue,
} from './types.ts'
import { validateEmbedUrl } from './video.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-owned read-only learning content service. */
    taoluLearning: TaoluLearningService
  }
}

/**
 * `ctx.taoluLearning`: the read-only Host Remote the learning workspace calls
 * `catalog`/`lesson`/`video` through.
 */
/** What the host resolved once at startup and the service reads ever after. */
export interface TaoluLearningOptions {
  /** Absolute directory of the versioned learning assets. */
  readonly assetRoot: string
  /** The catalog the host loaded at startup; asset ids never come from callers. */
  readonly catalog: LearningCatalog
}

export class TaoluLearningService extends TypertRemoteService {
  /** No service dependencies: content is read-only and global. */
  static inject = [] as const

  /** Resolved once by the host; visible (not #private) because the Cordis
      traceable proxy rebinds `this`, and #private brand checks would refuse
      every real Remote invocation. Treat as read-only. */
  readonly options: TaoluLearningOptions

  /**
   * @param ctx - Host context.
   * @param options - the asset root and the loaded catalog.
   */
  constructor(ctx: Context, options: TaoluLearningOptions) {
    super(ctx, 'taoluLearning')
    this.options = options
  }

  /** @returns the whole chapter catalog. */
  @Remote
  async catalog(_request: LearningCatalogRequest): Promise<LearningCatalogValue> {
    return this.options.catalog
  }

  /**
   * Read one lesson's material by id.
   * @param request - the lesson id.
   * @returns the material document.
   */
  @Remote
  async lesson(request: LearningLessonRequest): Promise<LearningLessonValue> {
    return loadLesson(this.options.assetRoot, this.options.catalog, request.lessonId)
  }

  /**
   * Resolve one lesson's video embed URL. Only https player.bilibili.com URLs
   * resolve; the refusal means the tab shows 待补充, never an unvalidated URL.
   * @param request - the lesson id.
   * @returns the validated embed URL.
   */
  @Remote
  async video(request: LearningVideoRequest): Promise<LearningVideoValue> {
    const video = await loadLessonVideo(this.options.assetRoot, this.options.catalog, request.lessonId)
    return { lessonId: request.lessonId, embedUrl: validateEmbedUrl(video).toString() }
  }

  /**
   * Read one lesson's material asset by ids, never a path. The download name
   * derives from both ids, so no server path reaches the client.
   * @param request - the lesson id and the asset id.
   * @returns the asset's text with media type and download name.
   */
  @Remote
  async asset(request: LearningAssetRequest): Promise<LearningAssetValue> {
    return loadLessonAsset(this.options.assetRoot, this.options.catalog, request.lessonId, request.assetId)
  }
}