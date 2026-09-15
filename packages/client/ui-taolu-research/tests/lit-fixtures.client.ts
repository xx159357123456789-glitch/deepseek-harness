/**
 * Fixtures for the bibliometrics suites: the durable records the `taoluLit`
 * projection carries.
 *
 * A record fixture is the whole durable value the Host folded, so a rendering
 * assertion is about the panel, not about a partial object a test invented.
 * Every builder takes the fields its case is about and leaves the rest at values
 * the Host's own wire schema accepts.
 */
import type {
  TaoluLitArticle, TaoluLitPresentedRun, TaoluLitProjection, TaoluLitSimilarTopic,
} from '@deepseek-ai/dsh-tool-literature/types'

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
    callId: 'call-1',
    input: { diseaseOrTopic: 'acupuncture' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    outcome: 'completed',
    topic: 'acupuncture',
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

/** One `taoluLit` projection value over a latest run. */
export function litProjection(latest: TaoluLitPresentedRun | null, pending = 0): TaoluLitProjection {
  return {
    tool: 'taolu_literature_feasibility',
    metaVersion: 1,
    latest,
    pending,
    settled: latest === null ? 0 : 1,
  }
}
