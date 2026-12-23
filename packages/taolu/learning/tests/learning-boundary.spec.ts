import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog, loadLesson, loadLessonVideo, MAX_MATERIAL_BYTES } from '../src/catalog.ts'
import { LearningError } from '../src/errors.ts'
import { validateEmbedUrl } from '../src/video.ts'

const CATALOG = {
  chapters: [
    { id: 'ch-01', title: '第一章', summary: '草案', lessons: [
      { id: 'dsh-intro', title: 'DSH 入门', evidence: 'probed', material: true },
      { id: 'ch01-l1', title: '1.1', evidence: 'todo', material: false },
    ] },
  ],
}

async function assetRoot(lessonBody: object): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'learning-'))
  await mkdir(join(root, 'lessons'), { recursive: true })
  await writeFile(join(root, 'catalog.json'), JSON.stringify(CATALOG))
  await writeFile(join(root, 'lessons', 'dsh-intro.json'), JSON.stringify(lessonBody))
  return root
}

describe('learning catalog boundaries', () => {
  it('refuses an unknown lesson id', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [] })
    const catalog = await loadCatalog(root)
    await expect(loadLesson(root, catalog, 'nope')).rejects.toMatchObject({ code: 'learning/unknown-lesson' })
  })

  it('refuses a todo lesson even when the id is known', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [] })
    const catalog = await loadCatalog(root)
    await expect(loadLesson(root, catalog, 'ch01-l1')).rejects.toMatchObject({ code: 'learning/no-material' })
  })

  it('refuses a lesson id that resolves outside the asset root', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [] })
    const catalog = await loadCatalog(root)
    await expect(loadLesson(root, catalog, '..%2f..%2fsecret')).rejects.toMatchObject({ code: 'learning/unknown-lesson' })
  })

  it('refuses an oversized material document', async () => {
    const root = await assetRoot({ title: 't', markdown: 'x'.repeat(MAX_MATERIAL_BYTES + 1), todo: [] })
    const catalog = await loadCatalog(root)
    await expect(loadLesson(root, catalog, 'dsh-intro')).rejects.toMatchObject({ code: 'learning/oversized' })
  })
})

describe('video shares the lesson-id-only bounded path', () => {
  it('refuses an unknown id without touching the filesystem', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [], video: 'https://player.bilibili.com/player.html?bvid=BV1' })
    const catalog = await loadCatalog(root)
    await expect(loadLessonVideo(root, catalog, 'nope')).rejects.toMatchObject({ code: 'learning/unknown-lesson' })
  })

  it('refuses a todo lesson with the no-material code', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [] })
    const catalog = await loadCatalog(root)
    await expect(loadLessonVideo(root, catalog, 'ch01-l1')).rejects.toMatchObject({ code: 'learning/no-material' })
  })

  it('refuses an oversized lesson file on the video path too', async () => {
    const root = await assetRoot({ title: 't', markdown: 'x'.repeat(MAX_MATERIAL_BYTES + 1), todo: [], video: 'https://player.bilibili.com/player.html?bvid=BV1' })
    const catalog = await loadCatalog(root)
    await expect(loadLessonVideo(root, catalog, 'dsh-intro')).rejects.toMatchObject({ code: 'learning/oversized' })
  })

  it('never carries an absolute path in a refusal message', async () => {
    const root = await assetRoot({ title: 't', markdown: 'm', todo: [] })
    const catalog = await loadCatalog(root)
    try {
      await loadLesson(root, catalog, 'dsh-intro')
      expect.unreachable('expected a refusal')
    } catch (error: unknown) {
      expect((error as Error).message).not.toContain(root)
    }
  })
})

describe('video allowlist', () => {
  it('accepts the player.bilibili.com embed origin', () => {
    expect(validateEmbedUrl('https://player.bilibili.com/player.html?bvid=BV1xx').origin).toBe('https://player.bilibili.com')
  })
  it('refuses http and non-embed origins', () => {
    expect(() => validateEmbedUrl('http://player.bilibili.com/player.html')).toThrow(LearningError)
    expect(() => validateEmbedUrl('https://www.bilibili.com/video/BV1xx')).toThrow(LearningError)
    expect(() => validateEmbedUrl('https://evil.example/player.html')).toThrow(LearningError)
    expect(() => validateEmbedUrl('not a url')).toThrow(LearningError)
  })
})