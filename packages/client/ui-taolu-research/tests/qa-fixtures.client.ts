/**
 * Shared fixtures for the scheme-answer suites: the real locale seat, and the
 * durable records the `taoluQa` projection carries.
 *
 * A record fixture is the whole durable value the Host folded, so a rendering
 * assertion is about the panel, not about a partial object a test invented.
 * Every builder takes the fields its case is about and leaves the rest at values
 * the adapter's own schemas accept.
 */
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  TaoluQaAnswerItem, TaoluQaAnswerRecord, TaoluQaKnowledgeEntry, TaoluQaKnowledgeRecord,
  TaoluQaPhenotypeRecord, TaoluQaPresentedRun, TaoluQaProjection, TaoluQaTriageRecord,
} from '@deepseek-ai/dsh-tool-qa/types'
import { en, zh } from '../src/client/locales.ts'

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
export function seat(dict: Record<string, string>): PropsLocale<'taoluResearch'>['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as PropsLocale<'taoluResearch'>['t']
}

export const enSeat = seat(en)
export const zhSeat = seat(zh)

/** One retained answer item, answered unless the case overrides it. */
export function answerItem(overrides: Partial<TaoluQaAnswerItem> = {}): TaoluQaAnswerItem {
  return {
    id: 'q-1',
    type: 'A',
    outcome: 'answered',
    rawQuestion: '这个方案能覆盖华东区的样本吗？',
    sourceQuote: 'source quote',
    background: 'background',
    answer: '可以覆盖。',
    answerKind: 'generated',
    sourceEntryIds: ['KE-1'],
    pattern: null,
    evidence: null,
    supportingEntryIds: [],
    boundaries: [],
    advisories: [],
    routeTo: null,
    routeReason: null,
    ...overrides,
  }
}

/** One `qa_answer` reading. */
export function answerRecord(overrides: Partial<TaoluQaAnswerRecord> = {}): TaoluQaAnswerRecord {
  return {
    tool: 'qa_answer',
    metaVersion: 1,
    engine: 'local',
    conclusion: '共 1 个问题，其中 1 个已答复。',
    limitations: ['答复为内部核稿草稿，不是对客户的最终答复。'],
    stats: { total: 1, answered: 1, routed: 0, byType: { A: 1 } },
    items: [answerItem()],
    itemsTruncated: false,
    fieldsTruncated: false,
    ...overrides,
  }
}

/** One `qa_triage` reading. */
export function triageRecord(overrides: Partial<TaoluQaTriageRecord> = {}): TaoluQaTriageRecord {
  return {
    tool: 'qa_triage',
    metaVersion: 1,
    engine: 'local',
    conclusion: 'classified 1 question',
    limitations: [],
    items: [{
      id: 'q-1',
      rawQuestion: '这个方案能覆盖华东区的样本吗？',
      background: 'background',
      type: 'B',
      nextAction: '需要补充文献调研',
      checklist: ['查近三年文献'],
      confidence: 0.8,
      g: null,
    }],
    itemsTruncated: false,
    fieldsTruncated: false,
    ...overrides,
  }
}

/** One `qa_phenotype_source` reading. */
export function phenotypeRecord(overrides: Partial<TaoluQaPhenotypeRecord> = {}): TaoluQaPhenotypeRecord {
  return {
    tool: 'qa_phenotype_source',
    metaVersion: 1,
    engine: 'local',
    conclusion: 'resolved 1 reference for the phenotype',
    limitations: [],
    outcome: 'answered',
    phenotype: '肺腺癌',
    pmids: ['12345678'],
    routeReason: null,
    detail: { total: 1, resolved: 1, ambiguous: 0, notFound: 0 },
    fieldsTruncated: false,
    ...overrides,
  }
}

/** One approved knowledge entry of an audit reading. */
export function knowledgeEntry(overrides: Partial<TaoluQaKnowledgeEntry> = {}): TaoluQaKnowledgeEntry {
  return {
    id: 'KE-1',
    track: '生信',
    questionType: '样本量',
    rawQuestion: '这个方案能覆盖华东区的样本吗？',
    background: 'background',
    terms: ['样本量'],
    minScore: 3,
    approvedAnswer: '可以覆盖。',
    applicability: '适用于华东区',
    boundaries: ['不含海外样本'],
    sourceRefs: [],
    reviewer: 'reviewer',
    reviewedAt: '2026-01-01',
    revision: 7,
    ...overrides,
  }
}

/** One `qa_knowledge` reading. */
export function knowledgeRecord(overrides: Partial<TaoluQaKnowledgeRecord> = {}): TaoluQaKnowledgeRecord {
  return {
    tool: 'qa_knowledge',
    metaVersion: 1,
    engine: 'local',
    conclusion: 'read 1 approved entry at revision 7',
    limitations: [],
    revision: '7',
    entries: [knowledgeEntry()],
    entriesTruncated: false,
    fieldsTruncated: false,
    ...overrides,
  }
}

/** One projected run: a settled completed call unless the case overrides it. */
export function run(overrides: Partial<TaoluQaPresentedRun> = {}): TaoluQaPresentedRun {
  return {
    callId: 'call-1',
    tool: 'qa_answer',
    input: { text: 'scheme text' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    record: answerRecord(),
    ...overrides,
  }
}

/** One `taoluQa` projection value over a latest run. */
export function projection(latest: TaoluQaPresentedRun | null, pending = 0): TaoluQaProjection {
  return { metaVersion: 1, latest, pending, settled: latest === null ? 0 : 1 }
}
