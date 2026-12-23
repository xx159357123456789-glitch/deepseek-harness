import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '../src/catalog.ts'

// import.meta.dirname is packages/taolu/learning/tests: four levels up reach
// the repository root that owns assets/. The Host's real assetRoot stays an
// explicit cordis.yml config; this constant is the test-side fixture path.
const ASSET_ROOT = join(import.meta.dirname, '..', '..', '..', '..', 'assets', 'taolu', 'learning')

describe('learning assets', () => {
  it('serves the AI-development catalog whose first chapter is software collaboration', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    expect(catalog.chapters).toHaveLength(16)
    expect(catalog.chapters[0]?.title).toContain('软件协作基础')
  })

  it('pins the probed demo lesson to the actually probed bilibili video', async () => {
    const raw = await readFile(join(ASSET_ROOT, 'lessons', 'dsh-intro.json'), 'utf8')
    const material = JSON.parse(raw) as { video?: unknown; markdown?: unknown }
    expect(String(material.video)).toBe('https://player.bilibili.com/player.html?bvid=BV1y6b16CE1d&autoplay=0')
    expect(String(material.markdown)).not.toContain('已核实内容')
  })

  it('keeps material on the demo lesson and the three M2 lessons, todo elsewhere', async () => {
    const catalog = await loadCatalog(ASSET_ROOT)
    const withMaterial = catalog.lessons.filter(lesson => lesson.material)
    expect(withMaterial.map(lesson => lesson.id).sort()).toEqual([
      'dsh-intro', 'dsh-minimal-usage', 'dsh-readonly-project-preview', 'skills-reusable-workflow', 'tool-safety-practice',
    ])
    for (const lesson of catalog.lessons) {
      if (!withMaterial.includes(lesson)) {
        expect(lesson.evidence, lesson.id).toBe('todo')
        expect(lesson.material, lesson.id).toBe(false)
      }
    }
  })
})