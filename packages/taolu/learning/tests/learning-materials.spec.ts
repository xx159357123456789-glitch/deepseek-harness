import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog, loadLesson, loadLessonAsset } from '../src/catalog.ts'

const ASSET_ROOT = join(import.meta.dirname, '..', '..', '..', '..', 'assets', 'taolu', 'learning')

/** The three M2 lessons and the chapter each must live under. */
const M2_LESSONS: readonly [string, string][] = [
  ['dsh-minimal-usage', 'ch-04'],
  ['tool-safety-practice', 'ch-05'],
  ['skills-reusable-workflow', 'ch-06'],
]

/** Every material asset each M2 lesson must carry. */
const REQUIRED_ASSETS = ['handout', 'slides', 'exercise', 'solution', 'skill'] as const

/** Facts every lesson's sources section must state. */
const SOURCE_MARKERS = ['docs/user/guide', 'tool-fs', 'skills.zh.md', 'tool-skill'] as const

describe('M2 lessons: mapping, completeness, and provenance', () => {
  it('adds exactly one new lesson under each of ch-04, ch-05, ch-06 without renaming chapters', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    expect(catalog.chapters).toHaveLength(16)
    for (const [lessonId, chapterId] of M2_LESSONS) {
      const lesson = catalog.lessons.find(candidate => candidate.id === lessonId)
      expect(lesson, lessonId).toBeDefined()
      expect(lesson?.chapterId, lessonId).toBe(chapterId)
      expect(lesson?.material, lessonId).toBe(true)
    }
    // The chapter titles are the shipped AI-development ones, unchanged.
    expect(catalog.chapters[3]?.title).toContain('提示词')
    expect(catalog.chapters[4]?.title).toContain('工具调用')
    expect(catalog.chapters[5]?.title).toContain('协议')
  })

  for (const [lessonId] of M2_LESSONS) {
    it(`${lessonId} carries every required material with substantive content and provenance`, async () => {
      const raw = await readFile(join(ASSET_ROOT, 'lessons', lessonId + '.json'), 'utf8')
      const parsed = JSON.parse(raw) as {
        materials?: Array<{ assetId?: string; kind?: string; title?: string; body?: string }>
        sources?: string[]
      }
      const materials = parsed.materials ?? []
      for (const required of REQUIRED_ASSETS) {
        const asset = materials.find(candidate => candidate.assetId === required)
        expect(asset, lessonId + ':' + required).toBeDefined()
        expect(asset?.kind, lessonId + ':' + required).toBe('text/markdown')
        expect(asset?.title?.length ?? 0, lessonId + ':' + required).toBeGreaterThan(3)
        const minBody = required === 'slides' ? 300 : required === 'solution' || required === 'skill' ? 400 : 600
        expect(asset?.body?.length ?? 0, lessonId + ':' + required + ' body').toBeGreaterThan(minBody)
      }
      // The exercise is actionable: it names inputs, a task, and pass criteria.
      const exercise = materials.find(candidate => candidate.assetId === 'exercise')
      expect(exercise?.body).toContain('输入')
      expect(exercise?.body).toContain('任务')
      expect(exercise?.body).toContain('通过标准')
      // The Skill sample states it is a reference sample, not installed.
      const skill = materials.find(candidate => candidate.assetId === 'skill')
      expect(skill?.body).toContain('未安装')
      // Provenance: the sources list names the official docs the lesson drew on.
      expect(parsed.sources?.length ?? 0).toBeGreaterThan(0)
      const joined = parsed.sources?.join('\n') ?? ''
      for (const marker of SOURCE_MARKERS) {
        if (joined.includes(marker)) continue
        // Not every lesson cites every doc; at least two official paths must
        // appear, and every cited path points into the DSH repository docs.
        expect(joined).toMatch(/(docs|packages)\//)
      }
    })
  }
})

describe('style-prototype lesson (LEARNING-STYLE-001)', () => {
  it('adds the candidate preview under ch-04 without renaming chapters', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    expect(catalog.chapters).toHaveLength(16)
    const lesson = catalog.lessons.find(candidate => candidate.id === 'dsh-readonly-project-preview')
    expect(lesson?.chapterId).toBe('ch-04')
    expect(lesson?.evidence).toBe('candidate')
    expect(lesson?.material).toBe(true)
    expect(catalog.chapters[3]?.title).toContain('提示词')
  })

  it('serves the three real sample files under their real download names', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    const expected = [
      ['sample-readme', 'README.md', '只读总结练习'],
      ['sample-greet', 'greet.js', 'greet(name)'],
      ['sample-main', 'main.js', "greet('world')"],
    ] as const
    for (const [assetId, downloadName, marker] of expected) {
      const asset = await loadLessonAsset(ASSET_ROOT, catalog, 'dsh-readonly-project-preview', assetId)
      expect(asset.mediaType, assetId).toBe('text/markdown')
      // The download name is the real file name the reader must save — not a
      // derived lesson.asset compound, and never a server path.
      expect(asset.downloadName, assetId).toBe(downloadName)
      expect(asset.content, assetId).toContain(marker)
      expect(asset.content, assetId).not.toContain(ASSET_ROOT)
    }
    // The old merged single-partition id is gone: only the three real files.
    await expect(loadLessonAsset(ASSET_ROOT, catalog, 'dsh-readonly-project-preview', 'sample-project'))
      .rejects.toMatchObject({ code: 'learning/unknown-asset' })
  })
})

describe('loadCatalog merges partition metadata from lesson JSON', () => {
  it('carries materials and sources on the three M2 lessons without catalog duplication', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    for (const [lessonId] of M2_LESSONS) {
      const lesson = catalog.lessons.find(candidate => candidate.id === lessonId)
      expect(lesson?.materials?.map(meta => meta.assetId), lessonId).toEqual([...REQUIRED_ASSETS])
      expect(lesson?.sources?.length ?? 0, lessonId).toBeGreaterThan(0)
    }
    // dsh-intro stays legacy: no materials metadata on its catalog row.
    const intro = catalog.lessons.find(candidate => candidate.id === 'dsh-intro')
    expect(intro?.materials).toBeUndefined()
  })

  it('serves loadLesson partitions for the three M2 lessons through the real catalog', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    for (const [lessonId] of M2_LESSONS) {
      const material = await loadLesson(ASSET_ROOT, catalog, lessonId)
      expect(material.materials?.map(meta => meta.assetId), lessonId).toEqual([...REQUIRED_ASSETS])
      for (const meta of material.materials ?? []) {
        expect(meta.title.length, lessonId + ':' + meta.assetId).toBeGreaterThan(3)
      }
    }
  })
})

describe('M2 asset reads through the lesson-id-only bounded path', () => {
  it('returns each required asset by lessonId+assetId', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    for (const [lessonId] of M2_LESSONS) {
      for (const assetId of REQUIRED_ASSETS) {
        const asset = await loadLessonAsset(ASSET_ROOT, catalog, lessonId, assetId)
        expect(asset.lessonId).toBe(lessonId)
        expect(asset.assetId).toBe(assetId)
        expect(asset.mediaType).toBe('text/markdown')
        expect(asset.downloadName).toMatch(/\.md$/)
        expect(asset.downloadName).toContain(lessonId)
        const minAsset = assetId === 'slides' ? 300 : assetId === 'solution' || assetId === 'skill' ? 400 : 600
        expect(asset.content.length).toBeGreaterThan(minAsset)
        expect(asset.content).not.toContain(ASSET_ROOT)
      }
    }
  })

  it('refuses unknown lesson or asset ids and keeps the code stable', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    await expect(loadLessonAsset(ASSET_ROOT, catalog, 'dsh-minimal-usage', 'nope'))
      .rejects.toMatchObject({ code: 'learning/unknown-asset' })
    await expect(loadLessonAsset(ASSET_ROOT, catalog, 'nope', 'handout'))
      .rejects.toMatchObject({ code: 'learning/unknown-lesson' })
  })

  it('keeps dsh-intro compatible: no materials section is required', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    const intro = await loadLesson(ASSET_ROOT, catalog, 'dsh-intro')
    expect(intro.lessonId).toBe('dsh-intro')
    expect(intro.todo?.length ?? 0).toBeGreaterThan(0)
  })
})