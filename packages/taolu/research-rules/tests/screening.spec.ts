/**
 * Behaviour equivalence against the original Python screening module.
 *
 * `tests/fixtures/equivalence.json` records what `core.snowball_screening`
 * answers for a hand-written input set, produced by
 * `tests/fixtures/generate_fixtures.py`. Each assertion compares the port
 * against that record rather than against a transcription of it, and a mismatch
 * means the port is wrong — the fixture is never edited to match the port.
 *
 * The coverage block refuses a fixture that dropped a screening branch, a
 * `green_minimum` boundary, or a database-route direction, so a fixture that
 * stopped proving equivalence cannot pass.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classifyRoute,
  DATABASE_ROUTES,
  extractQueryPhrases,
  filterRelevantArticles,
  RESEARCH_ROUTES,
  ROUTE_EVIDENCE_TERMS,
  TITLE_DISEASE_ROUTES,
  type ScreeningArticle,
  type ScreeningRule,
  type ScreeningSearchResult,
} from '../src/index.ts'

/** One article as the fixture records it. */
interface FixtureArticle {
  readonly pmid: string
  readonly title: string
  readonly abstract: string
}

/** The verdict the original produced for one classify case. */
interface FixtureVerdict {
  readonly routeId: string
  readonly routeName: string
  readonly status: string
  readonly reason: string
  readonly count: number
  readonly evidencePmids: readonly string[]
}

interface ClassifyCase {
  readonly label: string
  readonly routeId: string
  readonly count: number
  readonly articles: readonly FixtureArticle[]
  readonly expected: FixtureVerdict
}

interface FilterCase {
  readonly label: string
  readonly routeId: string
  readonly diseaseQuery: string
  readonly articles: readonly FixtureArticle[]
  readonly expectedPmids: readonly string[]
}

interface ScreeningFixture {
  readonly meta: {
    readonly classifyCaseCount: number
    readonly filterCaseCount: number
    readonly extractCaseCount: number
  }
  readonly routeEvidenceTerms: Readonly<Record<string, readonly string[]>>
  readonly databaseRoutes: readonly string[]
  readonly titleDiseaseRoutes: readonly string[]
  readonly classify: readonly ClassifyCase[]
  readonly filter: readonly FilterCase[]
  readonly extractQueryPhrases: readonly { readonly query: string; readonly expected: readonly string[] }[]
  readonly unknownRule: { readonly routeId: string; readonly rule: string; readonly expectedMessage: string }
}

const fixture: ScreeningFixture = JSON.parse(
  readFileSync(new URL('./fixtures/equivalence.json', import.meta.url), 'utf8'),
).screening

/** The smallest fixture this suite still accepts as an equivalence proof. */
const MINIMUM_CASES = 60

/** Cases required per screening rule and per `green_minimum` boundary. */
const MIN_CASES_PER_RULE = 3

/** Routes the source catalogue gives a `green_minimum`, in catalogue order. */
const GREEN_MINIMUM_ROUTES = ['mr', 'meta', 'bibliometric'] as const

/**
 * Render only the fields the fixture records.
 *
 * The port also carries `reason` and `routeName`, which the fixture does record;
 * narrowing here keeps the comparison exactly as wide as the recorded answer.
 */
function comparable(verdict: FixtureVerdict): FixtureVerdict {
  return {
    routeId: verdict.routeId,
    routeName: verdict.routeName,
    status: verdict.status,
    reason: verdict.reason,
    count: verdict.count,
    evidencePmids: [...verdict.evidencePmids],
  }
}

function buildResult(articles: readonly FixtureArticle[], count: number): ScreeningSearchResult {
  return { count, articles: articles as readonly ScreeningArticle[] }
}

describe('classify_route equivalence with the Python original', () => {
  it('returns the recorded verdict for every case', () => {
    // Collecting mismatches reports every divergent case at once instead of
    // stopping at the first, so a systematic port error is visible in one run.
    const differences: string[] = []
    for (const testCase of fixture.classify) {
      const actual = classifyRoute(testCase.routeId, buildResult(testCase.articles, testCase.count))
      const expected = comparable(testCase.expected)
      if (JSON.stringify(comparable(actual)) !== JSON.stringify(expected)) {
        differences.push(`${testCase.label}: ${JSON.stringify(comparable(actual))} != ${JSON.stringify(expected)}`)
      }
    }
    expect(differences).toEqual([])
  })

  it('rejects an unknown screening rule with the recorded message', () => {
    // The original raises ValueError; the port raises Error with the same text.
    // The rule is forced by mutating a copy, because no catalogue route declares it.
    const routeId = fixture.unknownRule.routeId
    const route = RESEARCH_ROUTES[routeId as keyof typeof RESEARCH_ROUTES]
    const original = route.screeningRule
    try {
      ;(route as { screeningRule: string }).screeningRule = fixture.unknownRule.rule
      expect(() => classifyRoute(routeId, buildResult([], 1))).toThrowError(fixture.unknownRule.expectedMessage)
    } finally {
      ;(route as { screeningRule: ScreeningRule }).screeningRule = original
    }
  })

  it('rejects a route the catalogue does not declare', () => {
    expect(() => classifyRoute('no_such_route', buildResult([], 1))).toThrowError(/no_such_route/)
  })
})

describe('filter_relevant_articles equivalence with the Python original', () => {
  it('keeps the recorded PMIDs for every case', () => {
    const differences: string[] = []
    for (const testCase of fixture.filter) {
      const result = buildResult(testCase.articles, testCase.articles.length)
      const actual = filterRelevantArticles(testCase.routeId, result, testCase.diseaseQuery)
        .map((article) => article.pmid)
      if (JSON.stringify(actual) !== JSON.stringify(testCase.expectedPmids)) {
        differences.push(`${testCase.label}: ${JSON.stringify(actual)} != ${JSON.stringify(testCase.expectedPmids)}`)
      }
    }
    expect(differences).toEqual([])
  })
})

describe('extract_query_phrases equivalence with the Python original', () => {
  it('returns the recorded phrases for every query', () => {
    for (const testCase of fixture.extractQueryPhrases) {
      expect(extractQueryPhrases(testCase.query), JSON.stringify(testCase.query))
        .toEqual([...testCase.expected])
    }
  })
})

describe('screening constants equivalence with the Python original', () => {
  it('carries the same route evidence terms', () => {
    expect({ ...ROUTE_EVIDENCE_TERMS }).toEqual(
      Object.fromEntries(
        Object.entries(fixture.routeEvidenceTerms).map(([routeId, terms]) => [routeId, [...terms]]),
      ),
    )
  })

  it('carries the same database and title-disease route sets', () => {
    expect([...DATABASE_ROUTES].sort()).toEqual([...fixture.databaseRoutes].sort())
    expect([...TITLE_DISEASE_ROUTES].sort()).toEqual([...fixture.titleDiseaseRoutes].sort())
  })

  it('keeps the title-disease set an extension of the database set', () => {
    for (const routeId of fixture.databaseRoutes) {
      expect(TITLE_DISEASE_ROUTES.has(routeId), routeId).toBe(true)
    }
    expect([...TITLE_DISEASE_ROUTES].filter((routeId) => !DATABASE_ROUTES.has(routeId))).toEqual(['mr'])
  })
})

describe('screening fixture coverage', () => {
  const totalCases = fixture.classify.length + fixture.filter.length + fixture.extractQueryPhrases.length

  it('exercises at least the declared minimum number of cases', () => {
    expect(totalCases).toBeGreaterThanOrEqual(MINIMUM_CASES)
  })

  it('records every case count it declares', () => {
    expect(fixture.classify.length).toBe(fixture.meta.classifyCaseCount)
    expect(fixture.filter.length).toBe(fixture.meta.filterCaseCount)
    expect(fixture.extractQueryPhrases.length).toBe(fixture.meta.extractCaseCount)
    expect(fixture.classify.length).toBeGreaterThan(0)
    expect(fixture.filter.length).toBeGreaterThan(0)
    expect(fixture.extractQueryPhrases.length).toBeGreaterThan(0)
  })

  it('exercises every screening rule at least three times', () => {
    const counts = new Map<string, number>()
    for (const testCase of fixture.classify) {
      const rule = RESEARCH_ROUTES[testCase.routeId as keyof typeof RESEARCH_ROUTES].screeningRule
      counts.set(rule, (counts.get(rule) ?? 0) + 1)
    }
    for (const rule of new Set(Object.values(RESEARCH_ROUTES).map((route) => route.screeningRule))) {
      expect(counts.get(rule) ?? 0, `rule ${rule}`).toBeGreaterThanOrEqual(MIN_CASES_PER_RULE)
    }
  })

  it('exercises every green_minimum below, exactly at, and above the threshold', () => {
    const countsByRoute = new Map<string, number[]>()
    for (const testCase of fixture.classify) {
      countsByRoute.set(testCase.routeId, [...(countsByRoute.get(testCase.routeId) ?? []), testCase.count])
    }
    // Every route the catalogue gives a threshold, named explicitly so a route
    // that lost its boundary cases cannot hide behind a filter.
    expect(GREEN_MINIMUM_ROUTES).toEqual(['mr', 'meta', 'bibliometric'])
    for (const [routeId, minimum] of GREEN_MINIMUM_ROUTES.map(
      (routeId) => [routeId, RESEARCH_ROUTES[routeId as keyof typeof RESEARCH_ROUTES].greenMinimum!] as const,
    )) {
      const counts = countsByRoute.get(routeId) ?? []
      expect(counts.some((count) => count < minimum), `${routeId} below ${minimum}`).toBe(true)
      expect(counts.some((count) => count === minimum), `${routeId} exactly ${minimum}`).toBe(true)
      expect(counts.some((count) => count > minimum), `${routeId} above ${minimum}`).toBe(true)
    }
  })

  it('exercises routes inside and outside the database set', () => {
    const inside = fixture.classify.filter((testCase) => DATABASE_ROUTES.has(testCase.routeId))
    const outside = fixture.classify.filter((testCase) => !DATABASE_ROUTES.has(testCase.routeId))
    expect(inside.length).toBeGreaterThan(0)
    expect(outside.length).toBeGreaterThan(0)
  })

  it('records both directions of the primary-disease-context rule', () => {
    expect(fixture.filter.some((testCase) => testCase.expectedPmids.length > 0)).toBe(true)
    expect(fixture.filter.some((testCase) => testCase.expectedPmids.length === 0)).toBe(true)
  })

  it('records a negated route-usage case', () => {
    const markers = ['did not analy', 'does not analy', 'without using', 'not based on']
    const negated = fixture.filter.filter((testCase) => testCase.articles.some((article) =>
      markers.some((marker) => `${article.title} ${article.abstract}`.toLowerCase().includes(marker))))
    expect(negated.length).toBeGreaterThan(0)
    // The negated case must be rejected by the port, which is the point of it.
    expect(negated.every((testCase) => testCase.expectedPmids.length === 0)).toBe(true)
  })
})
