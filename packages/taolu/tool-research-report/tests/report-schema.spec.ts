/**
 * The persisted report envelope: every rule the dispatch names, one case per
 * rule, through the same schemas the write and read paths run.
 *
 * The report is the model's structured submission, `reportSchema` is its
 * boundary validation, and `resultMetaSchema` is the durable envelope a client
 * card renders from. The byte ceiling is asserted on the serialized envelope,
 * so its cases forge an over-bound value directly instead of trying to reach
 * 64 KiB through the per-field bounds, which sit far below it.
 */

import { describe, expect, it } from 'vitest'
import {
  TAOLU_RESEARCH_LIBRARIES,
  TAOLU_RESEARCH_REPORT_META_VERSION,
  TAOLU_RESEARCH_REPORT_TOOL_NAME,
} from '../src/constants.ts'
import { TaoluResearchReportError } from '../src/errors.ts'
import {
  MAX_REPORT_ENVELOPE_BYTES,
  reportEnvelopeBytes,
  reportSchema,
  resultMetaSchema,
} from '../src/wire.ts'
import { researchReportMetaFromValue, researchReportResultMeta } from '../src/result.ts'
import type { TaoluResearchReportResult } from '../src/types.ts'

/** One library finding at legal default values. */
function finding(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    library: 'gbd',
    status: '完成',
    evidenceCount: 3,
    summary: 'GBD 数据库覆盖该主题的疾病负担估计。',
    ...overrides,
  }
}

/** One report at legal default values. */
function report(overrides: {
  topic?: string
  libraries?: Record<string, unknown>[]
  conclusion?: string
  limitations?: string[]
} = {}): Record<string, unknown> {
  return {
    topic: '铁死亡在结直肠癌中的作用',
    libraries: [finding()],
    conclusion: '多库证据支持该方向的数据可行性。',
    limitations: [],
    ...overrides,
  }
}

/** The durable envelope one submitted report becomes. */
function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tool: TAOLU_RESEARCH_REPORT_TOOL_NAME,
    metaVersion: TAOLU_RESEARCH_REPORT_META_VERSION,
    ...report(),
    ...overrides,
  }
}

describe('report schema', () => {
  it('publishes the closed eight-library roster', () => {
    expect([...TAOLU_RESEARCH_LIBRARIES]).toEqual([
      'gbd',
      'bibliometrics',
      'geo',
      'nhanes',
      'mr',
      'mimic',
      'faers',
      'tcga',
    ])
  })

  it('accepts a report at every exact bound', () => {
    const atBounds = report({
      topic: '题'.repeat(200),
      libraries: TAOLU_RESEARCH_LIBRARIES.map((library, index) => finding({
        library,
        evidenceCount: 9999,
        summary: '证'.repeat(500),
        // Only a failure or not-executed status needs a reason; pin the bound
        // through the one status where the rule applies.
        status: index % 2 === 0 ? '失败' : '完成',
        reason: '由'.repeat(300),
      })),
      conclusion: '结'.repeat(1000),
      limitations: Array.from({ length: 8 }, () => '限'.repeat(300)),
    })
    expect(reportSchema.safeParse(atBounds).success).toBe(true)
    expect(resultMetaSchema.safeParse(envelope(atBounds)).success).toBe(true)
  })

  it('rejects a library outside the closed roster', () => {
    const parsed = reportSchema.safeParse(report({
      libraries: [finding({ library: 'seer' })],
    }))
    expect(parsed.success).toBe(false)
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(['libraries', 0, 'library'])
  })

  it('rejects a status outside the four-word vocabulary', () => {
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: 'success' })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '完成 ' })] })).success).toBe(false)
  })

  it('requires a reason exactly for the 失败 and 未执行 statuses', () => {
    const withoutReason = { evidenceCount: 0, summary: '未发起该库检索。' }
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '失败', ...withoutReason })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '未执行', ...withoutReason })] })).success).toBe(false)
    // The same entries state a reason and pass.
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '失败', reason: '检索源不可用。' })] })).success).toBe(true)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '未执行', reason: '超出本次范围。' })] })).success).toBe(true)
    // A stated reason must carry text: a blank one answers nothing.
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '失败', reason: '   ' })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '未执行', reason: '' })] })).success).toBe(false)
    // A completed or partially completed entry needs no reason.
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '完成' })] })).success).toBe(true)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '部分完成' })] })).success).toBe(true)
  })

  it('rejects a library reported twice', () => {
    const parsed = reportSchema.safeParse(report({
      libraries: [finding(), finding({ status: '未执行', evidenceCount: 0, summary: '另一条 gbd 记录。', reason: '原因' })],
    }))
    expect(parsed.success).toBe(false)
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(['libraries', 1, 'library'])
  })

  it('rejects each string over its bound', () => {
    expect(reportSchema.safeParse(report({ topic: '题'.repeat(201) })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ summary: '证'.repeat(501) })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ status: '失败', reason: '由'.repeat(301) })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ conclusion: '结'.repeat(1001) })).success).toBe(false)
    expect(reportSchema.safeParse(report({ limitations: ['限'.repeat(301)] })).success).toBe(false)
    expect(reportSchema.safeParse(report({
      limitations: Array.from({ length: 9 }, (_, index) => `限制 ${String(index)}`),
    })).success).toBe(false)
    // The roster holds eight libraries, so a ninth entry is necessarily a
    // duplicate; the array bound is still what rejects the oversized list.
    const eightDistinct = TAOLU_RESEARCH_LIBRARIES.map(library => finding({ library }))
    expect(reportSchema.safeParse(report({ libraries: eightDistinct })).success).toBe(true)
    expect(reportSchema.safeParse(report({ libraries: [...eightDistinct, finding()] })).success).toBe(false)
  })

  it('bounds the evidence count to the integer range 0..9999', () => {
    expect(reportSchema.safeParse(report({ libraries: [finding({ evidenceCount: 0 })] })).success).toBe(true)
    expect(reportSchema.safeParse(report({ libraries: [finding({ evidenceCount: -1 })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ evidenceCount: 10_000 })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ evidenceCount: 1.5 })] })).success).toBe(false)
  })

  it('rejects the empty edges of every lower bound', () => {
    expect(reportSchema.safeParse(report({ topic: '' })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ libraries: [finding({ summary: '' })] })).success).toBe(false)
    expect(reportSchema.safeParse(report({ conclusion: '' })).success).toBe(false)
    // An empty limitations list is legal: the bound is an upper bound only.
    expect(reportSchema.safeParse(report({ limitations: [] })).success).toBe(true)
  })

  it('refuses an envelope that is not this tool’s current version', () => {
    expect(researchReportResultMeta(envelope({ tool: 'taolu_other_tool' }))).toBeUndefined()
    expect(researchReportResultMeta(envelope({ metaVersion: 2 }))).toBeUndefined()
    expect(researchReportResultMeta({ tool: TAOLU_RESEARCH_REPORT_TOOL_NAME })).toBeUndefined()
  })
})

describe('serialized envelope byte ceiling', () => {
  it('holds the protocol ceiling at 64 KiB', () => {
    expect(MAX_REPORT_ENVELOPE_BYTES).toBe(64 * 1024)
  })

  it('keeps a report at every field bound under the ceiling', () => {
    const atBounds = envelope({
      topic: '题'.repeat(200),
      libraries: TAOLU_RESEARCH_LIBRARIES.map(library => finding({
        library,
        evidenceCount: 9999,
        summary: '证'.repeat(500),
        reason: '由'.repeat(300),
      })),
      conclusion: '结'.repeat(1000),
      limitations: Array.from({ length: 8 }, () => '限'.repeat(300)),
    })
    const bytes = reportEnvelopeBytes(atBounds)
    expect(bytes).toBeLessThanOrEqual(MAX_REPORT_ENVELOPE_BYTES)
    expect(researchReportResultMeta(atBounds)).toBeDefined()
  })

  it('refuses a serialized envelope over the ceiling at the write path', () => {
    const oversized = envelope({ conclusion: '结'.repeat(70_000) }) as unknown as TaoluResearchReportResult
    expect(reportEnvelopeBytes(oversized)).toBeGreaterThan(MAX_REPORT_ENVELOPE_BYTES)
    expect(() => researchReportMetaFromValue(oversized)).toThrow(TaoluResearchReportError)
    try {
      researchReportMetaFromValue(oversized)
      expect.unreachable('the over-bound envelope must be refused')
    } catch (error: unknown) {
      expect((error as TaoluResearchReportError).code).toBe('REPORT_OVER_BOUND')
    }
  })

  // The read path refuses this envelope at its field bound — `conclusion` is
  // capped at 1000 characters — so the byte ceiling below stands as a sentinel
  // for a future bound change rather than as this case's mechanism.
  it('reads an over-bound durable envelope as unreadable, not a crash', () => {
    const oversized = envelope({ conclusion: '结'.repeat(70_000) })
    expect(researchReportResultMeta(oversized)).toBeUndefined()
  })
})
