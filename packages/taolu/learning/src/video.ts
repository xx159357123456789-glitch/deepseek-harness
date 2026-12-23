/**
 * The embed-URL allowlist. A video page tab only ever receives an https URL
 * whose host is exactly `player.bilibili.com`; the plain video page
 * (`www.bilibili.com/video`) is never accepted because it cannot be framed.
 * @module @deepseek-ai/dsh-taolu-learning/video
 */

import { LearningError } from './errors.ts'

/** The only allowed origin for a lesson video. */
export const LEARNING_VIDEO_ORIGIN = 'https://player.bilibili.com'

/**
 * Validate one candidate embed URL against the allowlist.
 * @param raw - the URL string the catalog carries.
 * @returns the normalized absolute URL.
 * @throws LearningError for anything that is not an https player.bilibili.com URL.
 */
export function validateEmbedUrl(raw: string): URL {
  let url: URL
  try { url = new URL(raw) } catch {
    throw new LearningError('learning/invalid-video', '视频地址不是合法 URL')
  }
  if (url.protocol !== 'https:') throw new LearningError('learning/invalid-video', '视频地址必须是 https')
  if (url.origin !== LEARNING_VIDEO_ORIGIN) {
    throw new LearningError('learning/invalid-video', '视频地址必须是 player.bilibili.com 的 embed 页')
  }
  return url
}
