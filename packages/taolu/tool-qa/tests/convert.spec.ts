/**
 * The conversions: what survives from a validated qa-service return, what a
 * configured bound cuts, and which readings this deployment refuses outright.
 */

import { describe, expect, it } from 'vitest'
import { toAnswerRecord, toKnowledgeRecord, toPhenotypeRecord, toTriageRecord } from '../src/convert.ts'
import { TaoluQaError } from '../src/errors.ts'
import {
  CONFIG_CEILINGS,
  serviceAnswerPackageSchema,
  serviceKnowledgeSchema,
  servicePhenotypeResultSchema,
  serviceTriageResultSchema,
  WIRE_BOUNDS,
} from '../src/wire.ts'
import { SERVICE_ROOT } from './fixtures/service.ts'
import type { TaoluQaConfig } from '../src/types.ts'

/** A validated configuration at the shipped bounds. */
function configFor(overrides: Partial<TaoluQaConfig> = {}): TaoluQaConfig {
  return {
    qaServiceRoot: SERVICE_ROOT,
    maxTextChars: 30_000,
    maxAnswerItems: WIRE_BOUNDS.items,
    maxKnowledgeEntries: WIRE_BOUNDS.entries,
    maxPmids: WIRE_BOUNDS.pmids,
    maxFieldChars: WIRE_BOUNDS.text,
    maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    ...overrides,
  }
}

/**
 * The stable code one refused conversion reports.
 * @param run - the conversion that must fail.
 * @returns the adapter's own code, or a description of the unexpected outcome.
 */
function codeOf(run: () => unknown): string {
  try {
    run()
  } catch (error: unknown) {
    return error instanceof TaoluQaError ? error.code : `not-a-TaoluQaError: ${String(error)}`
  }
  return 'no-error'
}

/** One answer item with every optional field present. */
const FULL_ITEM = {
  id: 'q-1',
  rawQuestion: '暴露变量的界定',
  sourceQuote: '暴露变量的界定',
  background: '方案上下文',
  type: 'A',
  outcome: 'answered',
  answer: '以是否接受肾脏替代治疗作为二分类暴露。',
  answerKind: 'verbatim',
  sourceEntryIds: ['kb-hist-ckd-01'],
  pattern: '回顾性研究',
  evidence: {
    entryId: 'kb-hist-ckd-01',
    sourceRefs: [{ doc: '20260128-慢性肾病.docx', quote: '以是否接受 RRT 为暴露' }],
    reviewer: 'zz',
    reviewedAt: '2026-02-20T00:00:00.000Z',
  },
  supportingEntryIds: ['kb-hist-ckd-02'],
  boundaries: ['不得照搬到其他方案'],
  advisories: ['引用前须确认'],
  routeTo: '人工复核',
  routeReason: '命中条目 kb-hist-ckd-01 的硬拦截边界',
}

/** One answer item carrying only the fields the service always reports. */
const MINIMAL_ITEM = {
  id: 'q-2',
  rawQuestion: 'MIMIC 里 CKD 的数据多吗？',
  sourceQuote: 'MIMIC 里 CKD 的数据多吗？',
  background: '',
  type: 'B',
  outcome: 'routed',
}

/**
 * One validated answer package around the given items.
 * @param items - the items the package reports.
 * @returns the validated package.
 */
function answerValue(items: readonly unknown[]) {
  return serviceAnswerPackageSchema.parse({
    engine: 'local',
    items,
    stats: { total: items.length, answered: 1, routed: items.length - 1, byType: { A: 1 } },
  })
}

describe('answer conversion', () => {
  it('copies every field of a complete item, without deriving any of them', () => {
    const record = toAnswerRecord(answerValue([FULL_ITEM]), configFor())
    expect(record.items[0]).toEqual(FULL_ITEM)
    expect(record.stats).toEqual({ total: 1, answered: 1, routed: 0, byType: { A: 1 } })
    expect(record.tool).toBe('qa_answer')
    expect(record.engine).toBe('local')
    expect(record.metaVersion).toBe(1)
    expect(record.itemsTruncated).toBe(false)
    expect(record.fieldsTruncated).toBe(false)
  })

  it('reports the absent optional fields as null or empty, never as invented values', () => {
    const record = toAnswerRecord(answerValue([MINIMAL_ITEM]), configFor())
    expect(record.items[0]).toMatchObject({
      answer: null,
      answerKind: null,
      pattern: null,
      evidence: null,
      sourceEntryIds: [],
      supportingEntryIds: [],
      boundaries: [],
      advisories: [],
      routeTo: null,
      routeReason: null,
    })
  })

  it('keeps the service totals while reporting a cut item list', () => {
    const record = toAnswerRecord(answerValue([FULL_ITEM, MINIMAL_ITEM]), configFor({ maxAnswerItems: 1 }))
    expect(record.items).toHaveLength(1)
    expect(record.itemsTruncated).toBe(true)
    expect(record.stats.total).toBe(2)
    expect(record.limitations.join(' ')).toMatch(/Only the first 1 of 2 items are retained/u)
  })

  it('retains one field inside the configured bound and states the cut', () => {
    const record = toAnswerRecord(answerValue([FULL_ITEM]), configFor({ maxFieldChars: 4 }))
    expect(record.items[0]?.answer).toBe('以是否接')
    expect(record.items[0]?.id).toBe('q-1')
    expect(record.fieldsTruncated).toBe(true)
  })

  it('cuts a nested list to its protocol maximum', () => {
    const many = Array.from({ length: WIRE_BOUNDS.nested + 1 }, (_, index) => `kb-${String(index)}`)
    const record = toAnswerRecord(answerValue([{ ...FULL_ITEM, sourceEntryIds: many }]), configFor())
    expect(record.items[0]?.sourceEntryIds).toHaveLength(WIRE_BOUNDS.nested)
    expect(record.fieldsTruncated).toBe(true)
  })

  it('refuses a reading the service produced on its model path', () => {
    const value = serviceAnswerPackageSchema.parse({ ...answerValue([FULL_ITEM]), engine: 'model' })
    expect(() => toAnswerRecord(value, configFor())).toThrow(/took its model path/u)
    expect(codeOf(() => toAnswerRecord(value, configFor()))).toBe('MODEL_PATH_UNSUPPORTED')
  })
})

describe('triage conversion', () => {
  /** One triage item with a G-class finding. */
  const G_ITEM = {
    id: 'q-1',
    rawQuestion: '我们假定目的基因一定是高表达',
    background: '本地规则兜底分类',
    type: 'G',
    nextAction: '方案体检',
    checklist: ['补充阴性结果的备选路径'],
    g: {
      riskLevel: 'high',
      presupposedClaims: ['目的基因一定是高表达'],
      fragileSteps: ['单细胞通讯分析'],
      fallbackAdvice: ['改为表达相关性分析'],
      clientMessage: '如果分析结果不理想，也是客观存在的。',
    },
    confidence: 0.9,
  }

  it('copies a G-class finding and its checklist', () => {
    const value = serviceTriageResultSchema.parse({
      engine: 'local',
      modelAvailable: false,
      items: [G_ITEM],
    })
    const record = toTriageRecord(value, configFor())
    expect(record.items[0]).toEqual(G_ITEM)
    expect(record.itemsTruncated).toBe(false)
    expect(record.conclusion).toMatch(/classified 1 item/u)
  })

  it('reports an item without a finding as null and cuts a long field', () => {
    const value = serviceTriageResultSchema.parse({
      engine: 'local',
      modelAvailable: false,
      items: [{ ...G_ITEM, g: undefined, checklist: ['a', 'b'] }],
    })
    const record = toTriageRecord(value, configFor({ maxFieldChars: 1 }))
    expect(record.items[0]?.g).toBeNull()
    expect(record.items[0]?.checklist).toEqual(['a', 'b'])
    expect(record.fieldsTruncated).toBe(true)
  })

  it('keeps two items inside the protocol maximum and refuses a model-path reading', () => {
    const value = serviceTriageResultSchema.parse({
      engine: 'local',
      modelAvailable: false,
      items: [G_ITEM, { ...G_ITEM, id: 'q-2' }],
    })
    const record = toTriageRecord(value, configFor())
    expect(record.items).toHaveLength(2)
    expect(record.itemsTruncated).toBe(false)
    const model = serviceTriageResultSchema.parse({ ...value, engine: 'model' })
    expect(codeOf(() => toTriageRecord(model, configFor()))).toBe('MODEL_PATH_UNSUPPORTED')
  })

  it('reports a cut item list at the protocol maximum', () => {
    const many = Array.from(
      { length: WIRE_BOUNDS.items + 1 },
      (_, index) => ({ ...G_ITEM, id: `q-${String(index)}` }),
    )
    const value = serviceTriageResultSchema.parse({ engine: 'local', modelAvailable: false, items: many })
    const record = toTriageRecord(value, configFor())
    expect(record.items).toHaveLength(WIRE_BOUNDS.items)
    expect(record.itemsTruncated).toBe(true)
    expect(record.conclusion).toMatch(/classified 65 item/u)
    expect(record.limitations.join(' ')).toMatch(/Only the first 64 of 65 items are retained/u)
  })
})

describe('phenotype conversion', () => {
  it('answers with the complete PMID list and the phenotype the service matched', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'answered',
      phenotype: '铁死亡',
      pmids: ['1', '2'],
      detail: { total: 3, resolved: 2, ambiguous: 1, notFound: 0 },
    })
    const record = toPhenotypeRecord(value, configFor())
    expect(record.pmids).toEqual(['1', '2'])
    expect(record.phenotype).toBe('铁死亡')
    expect(record.routeReason).toBeNull()
    expect(record.conclusion).toMatch(/resolved 2 PMID\(s\) for phenotype "铁死亡"/u)
  })

  it('states the route reason a routed reading carries', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'routed',
      phenotype: '量子隧穿效应',
      routeReason: '表型未检索到',
      detail: { total: 0, resolved: 0, ambiguous: 0, notFound: 0 },
    })
    const record = toPhenotypeRecord(value, configFor())
    expect(record.conclusion).toMatch(/returned no PMID for this request: 表型未检索到/u)
  })

  it('reports a routed reading that names neither a phenotype nor a reason', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'routed',
      detail: { total: 0, resolved: 0, ambiguous: 0, notFound: 0 },
    })
    const record = toPhenotypeRecord(value, configFor())
    expect(record.phenotype).toBeNull()
    expect(record.routeReason).toBeNull()
    expect(record.conclusion).toMatch(/it reported no route reason/u)
  })

  it('reports an answered reading that omits the phenotype name', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'answered',
      pmids: ['1'],
      detail: { total: 1, resolved: 1, ambiguous: 0, notFound: 0 },
    })
    expect(toPhenotypeRecord(value, configFor()).conclusion).toBe('qa-service resolved 1 PMID(s).')
  })

  it('fails rather than trimming a PMID list above the configured bound', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'answered',
      phenotype: '铁死亡',
      pmids: ['1', '2'],
      detail: { total: 2, resolved: 2, ambiguous: 0, notFound: 0 },
    })
    expect(codeOf(() => toPhenotypeRecord(value, configFor({ maxPmids: 1 })))).toBe('PMID_OVER_BOUND')
  })

  it('retains a field inside the configured bound', () => {
    const value = servicePhenotypeResultSchema.parse({
      outcome: 'routed',
      phenotype: '量子隧穿效应',
      routeReason: '表型未检索到：问题中未命中表型库中的任何表型名',
      detail: { total: 0, resolved: 0, ambiguous: 0, notFound: 0 },
    })
    const record = toPhenotypeRecord(value, configFor({ maxFieldChars: 3 }))
    expect(record.routeReason).toBe('表型未')
    expect(record.fieldsTruncated).toBe(true)
  })
})

describe('knowledge conversion', () => {
  /** One approved knowledge entry as the endpoint's public projection carries it. */
  const ENTRY = {
    id: 'kb-hist-ckd-01',
    track: '生信',
    questionType: '变量界定',
    rawQuestion: 'RRT 暴露变量如何确定？',
    background: 'CKD 方案',
    terms: ['rrt'],
    minScore: 1,
    approvedAnswer: '以是否接受 RRT 为暴露。',
    applicability: 'MIMIC-IV',
    boundaries: ['不得照搬到其他方案'],
    sourceRefs: [{ doc: 'a.docx', quote: 'quote' }],
    reviewer: 'zz',
    reviewedAt: '2026-02-20T00:00:00.000Z',
    revision: 1,
  }

  it('reads a single entry with its revision and reports the singular count', () => {
    const value = serviceKnowledgeSchema.parse({ revision: 'kb-abcdef', entries: [ENTRY] })
    const record = toKnowledgeRecord(value, configFor())
    expect(record.entries[0]).toEqual(ENTRY)
    expect(record.revision).toBe('kb-abcdef')
    expect(record.conclusion).toBe('The approved knowledge revision kb-abcdef holds 1 entry.')
    expect(record.entriesTruncated).toBe(false)
  })

  it('reports a plural count, a cut list, and an unsigned entry', () => {
    const unsigned = { ...ENTRY, id: 'kb-hist-ckd-02', reviewer: null, reviewedAt: null }
    const value = serviceKnowledgeSchema.parse({ revision: 'kb-abcdef', entries: [ENTRY, unsigned] })
    const record = toKnowledgeRecord(value, configFor({ maxKnowledgeEntries: 1 }))
    expect(record.entries).toHaveLength(1)
    expect(record.entriesTruncated).toBe(true)
    expect(record.conclusion).toMatch(/holds 2 entries/u)
    expect(record.limitations.join(' ')).toMatch(/Only the first 1 of 2 entries are retained/u)

    const both = toKnowledgeRecord(value, configFor())
    expect(both.entries[1]).toMatchObject({ reviewer: null, reviewedAt: null })
    expect(both.entriesTruncated).toBe(false)
  })

  it('retains the revision and every field inside the configured bound', () => {
    const value = serviceKnowledgeSchema.parse({ revision: 'kb-abcdef', entries: [ENTRY] })
    const record = toKnowledgeRecord(value, configFor({ maxFieldChars: 2 }))
    expect(record.revision).toBe('kb')
    expect(record.entries[0]?.rawQuestion).toBe('RR')
    expect(record.entries[0]?.reviewer).toBe('zz')
    expect(record.fieldsTruncated).toBe(true)
  })
})
