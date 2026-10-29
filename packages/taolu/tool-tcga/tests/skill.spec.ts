/**
 * The `tcga` skill file (V4): the frontmatter carries exactly the three keys,
 * the four-part structure is complete, and the three "never say" rules are in
 * the text.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** The skill file this package ships beside its tool. */
const SKILL_PATH = '../../../../assets/taolu/skills/tcga.md'

/** The file's full text, read once. */
const SKILL_TEXT = readFileSync(new URL(SKILL_PATH, import.meta.url), 'utf8')

/** The frontmatter block between the two `---` fences. */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(SKILL_TEXT)?.[1]

/** The frontmatter's key-value lines, keyed by the literal key. */
function frontmatterValue(key: string): string | undefined {
  return FRONTMATTER?.split(/\r?\n/u).find(line => line.startsWith(`${key}:`))?.slice(key.length + 1).trim()
}

describe('the tcga skill file (V4)', () => {
  it('carries exactly the three frontmatter keys, with name pinned to tcga', () => {
    expect(FRONTMATTER).toBeDefined()
    expect(frontmatterValue('name')).toBe('tcga')
    for (const key of ['description', 'whenToUse']) {
      expect(frontmatterValue(key)?.length ?? 0).toBeGreaterThan(10)
    }
    // No fourth key: the skill catalog reads exactly name/description/whenToUse.
    const keys = FRONTMATTER?.split(/\r?\n/u).map(line => line.split(':', 1)[0] ?? '').filter(line => line.length > 0)
    expect(keys).toEqual(['name', 'description', 'whenToUse'])
  })

  it('carries the four-part structure', () => {
    for (const heading of ['## 一、何时用', '## 二、怎么解读', '## 三、绝不说什么', '## 四、示例问句（含 1 条越界反例）']) {
      expect(SKILL_TEXT).toContain(heading)
    }
  })

  it('carries the three never-say rules', () => {
    expect(SKILL_TEXT).toContain('绝不返回患者级行')
    expect(SKILL_TEXT).toContain('绝不声称患者级行可以出界面')
    expect(SKILL_TEXT).toContain('绝不说报告文件数')
    // The file-count qualifier the tool's own text carries is echoed here.
    expect(SKILL_TEXT).toContain('可行样本量')
  })

  it('carries the out-of-bounds counter-example', () => {
    expect(SKILL_TEXT).toContain('越界反例')
  })
})
