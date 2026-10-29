/**
 * The `full-library-research` skill file: the frontmatter carries exactly the
 * three keys, the four-part structure is complete, and the three-layer funnel's
 * per-library verdict-line format is pinned in the text alongside the
 * honesty rules the report envelope relies on.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** The skill file that drives the report format this tool validates. */
const SKILL_PATH = '../../../../assets/taolu/skills/full-library-research.md'

/** The file's full text, read once. */
const SKILL_TEXT = readFileSync(new URL(SKILL_PATH, import.meta.url), 'utf8')

/** The frontmatter block between the two `---` fences. */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(SKILL_TEXT)?.[1]

/** The frontmatter's key-value lines, keyed by the literal key. */
function frontmatterValue(key: string): string | undefined {
  return FRONTMATTER?.split(/\r?\n/u).find(line => line.startsWith(`${key}:`))?.slice(key.length + 1).trim()
}

describe('the full-library-research skill file', () => {
  it('carries exactly the three frontmatter keys, with name pinned to full-library-research', () => {
    expect(FRONTMATTER).toBeDefined()
    expect(frontmatterValue('name')).toBe('full-library-research')
    for (const key of ['description', 'whenToUse']) {
      expect(frontmatterValue(key)?.length ?? 0).toBeGreaterThan(10)
    }
    // No fourth key: the skill catalog reads exactly name/description/whenToUse.
    const keys = FRONTMATTER?.split(/\r?\n/u).map(line => line.split(':', 1)[0] ?? '').filter(line => line.length > 0)
    expect(keys).toEqual(['name', 'description', 'whenToUse'])
  })

  it('carries the four-part structure', () => {
    for (const heading of ['## 何时用', '## 怎么做', '## 绝不说什么', '## 示例问句']) {
      expect(SKILL_TEXT).toContain(heading)
    }
  })

  it('pins the fixed per-library verdict line format and its evidence anchors', () => {
    expect(SKILL_TEXT).toContain('可行性：…。查重：…。建议：…。证据：…')
    // The 证据 segment names the admissible anchor kinds.
    for (const anchor of ['GSE', 'PMID', '行号', 'SHA-256']) {
      expect(SKILL_TEXT).toContain(anchor)
    }
  })

  it('carries the three judgement-layer tools, each gated on the actual tool catalog', () => {
    for (const tool of ['taolu_route_screening', 'taolu_topic_recommendation', 'taolu_product_match']) {
      expect(SKILL_TEXT).toContain(tool)
    }
    // A judgement tool absent from the round's catalog is skipped and stated,
    // never filled from memory.
    expect(SKILL_TEXT).toContain('未执行（工具未接入）')
  })

  it('carries the compressed Top-3 rule for the conclusion', () => {
    expect(SKILL_TEXT).toContain('Top3')
  })

  it('keeps the honesty rules the envelope relies on', () => {
    for (const status of ['完成', '部分完成', '失败', '未执行']) {
      expect(SKILL_TEXT).toContain(status)
    }
    // 失败/未执行 must carry a reason, and the envelope is never forged.
    expect(SKILL_TEXT).toContain('必须带 `reason`')
    expect(SKILL_TEXT).toContain('绝不伪造报告信封')
  })

  it('carries the out-of-bounds counter-example', () => {
    expect(SKILL_TEXT).toContain('越界反例')
  })
})
