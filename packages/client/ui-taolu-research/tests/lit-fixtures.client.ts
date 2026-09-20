/**
 * Fixtures for the bibliometrics suites: the durable records the three segments
 * of the `taoluLit` projection carry.
 *
 * A record fixture is the whole durable value the Host folded, so a rendering
 * assertion is about the panel, not about a partial object a test invented.
 * Every builder takes the fields its case is about and leaves the rest at values
 * the Host's own wire schema accepts, and the tool names come from the Host's
 * exported constants so a rename there fails these suites instead of shipping a
 * client that reads nothing.
 */
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
} from '@deepseek-ai/dsh-tool-literature/src/constants.ts'
import type {
  TaoluLitArticle, TaoluLitDraftRecord, TaoluLitPlan, TaoluLitPlanRecord, TaoluLitPlanSlot,
  TaoluLitPresentedRun, TaoluLitProjection, TaoluLitSimilarTopic,
} from '@deepseek-ai/dsh-tool-literature/types'

/** The topic every fixture is about, and the three slots the drafting step splits it into. */
export const LIT_TOPIC = '乳腺癌 肝癌和中医'

/** One candidate article. */
export function litArticle(overrides: Partial<TaoluLitArticle> = {}): TaoluLitArticle {
  return {
    pmid: '12345678',
    title: 'A bibliometric study of acupuncture',
    journal: 'Journal of Ethnopharmacology',
    year: '2021',
    ...overrides,
  }
}

/** One measured neighbouring topic. */
export function litSimilarTopic(overrides: Partial<TaoluLitSimilarTopic> = {}): TaoluLitSimilarTopic {
  return { topic: 'acupuncture therapy', totalResults: 120, ratio: 0.75, ...overrides }
}

/** One projected run: a settled completed call unless the case overrides it. */
export function litRun(overrides: Partial<TaoluLitPresentedRun> = {}): TaoluLitPresentedRun {
  return {
    callId: 'call-run-1',
    tool: TAOLU_LIT_EXECUTE_TOOL_NAME,
    input: { topic: LIT_TOPIC, query: 'acupuncture[Title/Abstract]', primaryTerm: 'acupuncture' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    outcome: 'completed',
    topic: LIT_TOPIC,
    query: 'acupuncture[Title/Abstract]',
    volume: { totalResults: 1078, source: 'pubmed', retrievedAt: '2026-09-12T00:00:00.000Z' },
    duplicateCheck: {
      query: 'acupuncture[Title/Abstract] AND bibliometrics[Title/Abstract]',
      totalResults: 812,
      evidenceLevel: 'clear_coverage',
    },
    topArticles: [litArticle()],
    similarTopics: [litSimilarTopic()],
    source: { id: 'pubmed', locator: 'https://pubmed.ncbi.nlm.nih.gov/', version: 1 },
    conclusion: '该主题在 PubMed 有文献量读数，且文献计量覆盖明确。',
    limitations: ['文献量或数量接近不构成重复的充分证据。'],
    ...overrides,
  }
}

/** One projected drafting call: a settled draft over three slots. */
export function litDraft(overrides: Partial<TaoluLitDraftRecord> = {}): TaoluLitDraftRecord {
  return {
    callId: 'call-draft-1',
    tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    input: { topic: LIT_TOPIC, terms: ['乳腺癌', '肝癌', '中医'], relations: ['OR', 'AND'] },
    draft: { topic: LIT_TOPIC, terms: ['乳腺癌', '肝癌', '中医'], relations: ['OR', 'AND'] },
    ...overrides,
  }
}

/** One resolved term slot. */
export function litPlanSlot(overrides: Partial<TaoluLitPlanSlot> = {}): TaoluLitPlanSlot {
  return {
    term: '乳腺癌',
    translated: 'Breast cancer',
    expansions: ['Breast cancer', 'breast carcinoma'],
    resolution: 'resolved',
    ...overrides,
  }
}

/**
 * One settled expansion plan value, as the result's own metadata carries it: two
 * resolved slots joined by `AND`, and the expression they assemble.
 */
export function litPlanValue(overrides: Partial<TaoluLitPlan> = {}): TaoluLitPlan {
  return {
    topic: LIT_TOPIC,
    relations: ['AND'],
    slots: [
      litPlanSlot(),
      litPlanSlot({
        term: '中医',
        translated: 'Traditional Chinese Medicine',
        expansions: ['Traditional Chinese Medicine', 'TCM'],
      }),
    ],
    query: '(("Breast cancer"[Title/Abstract] OR "breast carcinoma"[Title/Abstract]) AND ("Traditional Chinese Medicine"[Title/Abstract] OR "TCM"[Title/Abstract]))',
    unmatchedOmit: [],
    ...overrides,
  }
}

/** One projected expansion call: a settled plan over two slots. */
export function litPlan(overrides: Partial<TaoluLitPlanRecord> = {}): TaoluLitPlanRecord {
  return {
    callId: 'call-plan-1',
    tool: TAOLU_LIT_EXPAND_TOOL_NAME,
    status: 'completed',
    startedAt: 3,
    completedAt: 4,
    input: {
      topic: LIT_TOPIC,
      terms: [
        { text: '乳腺癌', translated: 'Breast cancer', synonyms: ['breast carcinoma'], meshTerms: ['Breast Neoplasms'] },
        { text: '中医', translated: 'Traditional Chinese Medicine', synonyms: ['TCM'], meshTerms: [] },
      ],
      relations: ['AND'],
      omit: [],
    },
    plan: litPlanValue(),
    ...overrides,
  }
}

/** One `taoluLit` projection value: no segment before the case names one. */
export function litProjection(overrides: Partial<TaoluLitProjection> = {}): TaoluLitProjection {
  return {
    metaVersion: 1,
    draft: null,
    plan: null,
    run: null,
    pending: 0,
    settled: 0,
    ...overrides,
  }
}
