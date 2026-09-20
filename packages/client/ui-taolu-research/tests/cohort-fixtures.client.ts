/**
 * Fixtures for the cohort-dictionary suites: the durable records the
 * `taoluCohortDictionary` projection carries.
 *
 * A record fixture is the whole durable value the Host folded, so a rendering
 * assertion is about the panel, not about a partial object a test invented.
 * Every builder takes the fields its case is about and leaves the rest at values
 * the Host's own wire schema accepts.
 */
import type {
  TaoluCohortHit, TaoluCohortPresentedRun, TaoluCohortProjection, TaoluCohortSource,
} from '@deepseek-ai/dsh-tool-cohort-dictionary/types'

/** One dictionary hit, in CHARLS unless the case overrides it. */
export function cohortHit(overrides: Partial<TaoluCohortHit> = {}): TaoluCohortHit {
  return {
    queue: 'CHARLS',
    variable: 'bmi',
    meaning: '体质量指数',
    file: 'CHARLS.csv',
    sha256: 'aabbccdd',
    rowNumber: 42,
    ...overrides,
  }
}

/** One dictionary read, in CHARLS unless the case overrides it. */
export function cohortSource(overrides: Partial<TaoluCohortSource> = {}): TaoluCohortSource {
  return {
    queue: 'CHARLS',
    file: 'CHARLS.csv',
    sha256: 'aabbccdd',
    byteSize: 4096,
    encoding: 'gbk',
    modifiedAt: '2026-01-01T00:00:00.000Z',
    records: 2,
    recordsTruncated: false,
    ...overrides,
  }
}

/** One projected run: a settled completed call unless the case overrides it. */
export function cohortRun(overrides: Partial<TaoluCohortPresentedRun> = {}): TaoluCohortPresentedRun {
  return {
    callId: 'call-1',
    input: { keyword: 'bmi' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    conclusion: '在 CHARLS 字典中命中 1 个变量条目。',
    limitations: ['字典检索只覆盖 CHARLS 与 CLHLS 两份字典。'],
    hits: [cohortHit()],
    sources: [cohortSource(), cohortSource({ queue: 'CLHLS', file: 'CLHLS.xlsx', encoding: 'utf-8', records: 3 })],
    totalMatches: 1,
    truncated: false,
    ...overrides,
  }
}

/** One `taoluCohortDictionary` projection value over a latest run. */
export function cohortProjection(latest: TaoluCohortPresentedRun | null, pending = 0): TaoluCohortProjection {
  return {
    tool: 'taolu_cohort_variable_search',
    metaVersion: 1,
    latest,
    pending,
    settled: latest === null ? 0 : 1,
  }
}
