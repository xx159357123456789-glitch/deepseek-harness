/**
 * Screening rules for the public-data research routes, ported from
 * `core/snowball_screening.py`.
 *
 * The source imports `Article`/`SearchResult` from `core.pubmed`. No PubMed
 * client is ported: {@link ScreeningArticle} and {@link ScreeningSearchResult}
 * carry the only fields a rule reads.
 *
 * @module
 */

import { RESEARCH_ROUTES } from './routes.ts'
import type {
  ResearchRoute,
  RouteScreening,
  ScreeningArticle,
  ScreeningSearchResult,
  ScreeningStatus,
} from './types.ts'

/**
 * Terms in a title or abstract that evidence a route, keyed by route id.
 *
 * Only article text proves a route; a retrieval hit does not. A PMID that
 * fails this bar must not reach a client report.
 */
export const ROUTE_EVIDENCE_TERMS: Readonly<Record<string, readonly string[]>> = {
  transcriptomics: ['GEO', 'GSE', 'GSM'],
  single_cell: ['single-cell', 'single cell', 'scRNA', 'snRNA', 'GEO', 'GSE', 'GSM'],
  spatial_transcriptomics: ['spatial transcriptomics', 'spatially resolved transcriptomics'],
  mr: ['Mendelian randomization', 'Mendelian randomisation'],
  mimic: ['MIMIC', 'Medical Information Mart for Intensive Care'],
  nhanes: ['NHANES', 'National Health and Nutrition Examination Survey'],
  seer: ['SEER', 'Surveillance, Epidemiology, and End Results'],
  gbd: ['GBD', 'Global Burden of Disease'],
  faers: ['FAERS', 'FDA Adverse Event Reporting System'],
  meta: ['clinical', 'cohort', 'trial', 'randomized', 'randomised'],
  bibliometric: ['bibliometric', 'scientometric'],
  network_pharmacology: ['network pharmacology'],
  network_toxicology: ['network toxicology'],
}

/**
 * Routes backed by a database that must show disease context in the title.
 *
 * `clinical_ml` declares no evidence terms and is still grouped here, so its
 * screening relies on the title-disease rule alone. The source declares the
 * same set in the same way.
 */
export const DATABASE_ROUTES: ReadonlySet<string> = new Set([
  'mimic',
  'nhanes',
  'seer',
  'gbd',
  'faers',
  'clinical_ml',
])

/** Routes whose disease context must appear in the title. */
export const TITLE_DISEASE_ROUTES: ReadonlySet<string> = new Set([
  ...DATABASE_ROUTES,
  'mr',
])

/**
 * Phrases showing that a database word sits in a study-usage context.
 *
 * A database named only in the background, in a review, or in the reference
 * list is not route evidence.
 */
export const ROUTE_USAGE_BEFORE: readonly string[] = [
  'using', 'used', 'utiliz', 'analys', 'analyz', 'based on', 'data from',
  'came from', 'obtained from', 'retrieved from', 'extracted from',
  'derived from', 'downloaded from', 'identified from', 'included from',
  'participants from', 'records from', 'cohort from', 'enrolled in',
  'included in',
]

/** Phrases that follow a database word in a study-usage context. */
export const ROUTE_USAGE_AFTER: readonly string[] = [
  'data', 'patients', 'cohort', 'records', 'participants', 'sample',
  'population', 'was used', 'were used',
]

/** Phrases marking a database word as explicitly not used as data. */
export const NEGATED_ROUTE_USAGE: readonly string[] = [
  'does not analy', 'did not analy', 'not analy', 'does not use', 'did not use',
  'without using', 'not based on', 'only mention', 'mentioned only',
]

/**
 * Extract the quoted phrases of a disease-expansion query.
 *
 * Without quoted phrases the whole trimmed query is the single phrase, so a
 * plain disease name still screens. Duplicate phrases keep their first
 * position.
 *
 * @param query - Disease-expansion query text.
 * @returns The quoted phrases, or the trimmed query, or an empty list.
 */
export function extractQueryPhrases(query: string): string[] {
  const phrases: string[] = []
  const seen = new Set<string>()
  for (const match of query.matchAll(/"([^"]+)"/g)) {
    const phrase = pyStrip(match[1]!)
    if (phrase && !seen.has(phrase)) {
      seen.add(phrase)
      phrases.push(phrase)
    }
  }
  if (phrases.length > 0) {
    return phrases
  }
  const fallback = pyStrip(query)
  return fallback ? [fallback] : []
}

/**
 * Keep the articles that clear the abstract-level direct-route threshold.
 *
 * This is the automatic first pass, not full-text reading. Database routes
 * additionally require the disease in the title, so a study that mentions the
 * disease only as a secondary outcome is not counted as direct evidence.
 *
 * @param routeId - Route to screen for.
 * @param result - Search result to filter.
 * @param diseaseQuery - Disease-expansion query supplying the disease phrases.
 * @returns The kept articles, in the order they were retrieved.
 */
export function filterRelevantArticles(
  routeId: string,
  result: ScreeningSearchResult,
  diseaseQuery: string,
): ScreeningArticle[] {
  const diseaseTerms = extractQueryPhrases(diseaseQuery)
  if (diseaseTerms.length === 0) {
    return []
  }
  return result.articles.slice(0, 5).filter((article) =>
    hasReadableAbstract(article)
    && hasPrimaryDiseaseContext(routeId, article, diseaseTerms)
    && hasRouteEvidence(routeId, article),
  )
}

/**
 * Decide the traffic-light verdict of one route against one search result.
 *
 * The verdict uses only the retrieved, traceable result. It never adds a study
 * plan or promises an outcome.
 *
 * @param routeId - Route to classify.
 * @param result - Search result to screen.
 * @returns The verdict, with the reason text of the source implementation.
 * @throws RangeError When no route with that id is declared.
 * @throws Error When the route declares a screening rule this package does not implement.
 */
export function classifyRoute(routeId: string, result: ScreeningSearchResult): RouteScreening {
  const route = (RESEARCH_ROUTES as Record<string, ResearchRoute | undefined>)[routeId]
  if (route === undefined) {
    throw new RangeError(`未知雪球路线：${routeId}`)
  }
  const rule = route.screeningRule
  const threshold = route.greenMinimum ?? 1
  const articles = result.articles.slice(0, 5)
  const pmids = articles.map((article) => article.pmid)

  if (rule === 'volume') {
    if (result.count >= threshold) {
      return screening(routeId, route.name, 'green', `相关题目/摘要文献数达到 ${threshold} 篇门槛`, result.count, pmids)
    }
    return screening(routeId, route.name, 'yellow', `相关题目/摘要文献数未达到 ${threshold} 篇门槛，需人工复核`, result.count, pmids)
  }

  if (rule === 'geo_gse') {
    const hasGse = articles.some((article) => /\b(?:GSE|GSM)\d+\b/i.test(articleText(article)))
    if (hasGse) {
      return screening(routeId, route.name, 'green', '前 5 篇直接相关文献中可见 GSE 数据集凭证', result.count, pmids)
    }
    return screening(routeId, route.name, 'yellow', '检索到相关文献，但前 5 篇未见 GSE 数据集凭证，需人工复核', result.count, pmids)
  }

  if (rule === 'direct_literature' || rule === 'database_literature') {
    if (result.count >= threshold) {
      // The source tests the same condition twice; `state` is always "green"
      // here and the yellow branch below is unreachable. Ported unchanged.
      const state: ScreeningStatus = result.count >= threshold ? 'green' : 'yellow'
      const minimumText = threshold > 1 ? `达到 ${threshold} 篇` : '检索到直接相关文献'
      return screening(routeId, route.name, state, `${minimumText}，可作为初筛研究基础`, result.count, pmids)
    }
    if (result.count) {
      return screening(routeId, route.name, 'yellow', `仅检索到 ${result.count} 篇，低于 ${threshold} 篇初筛门槛，需人工复核`, result.count, pmids)
    }
    return screening(routeId, route.name, 'red', '未检索到直接相关文献凭证', result.count, pmids)
  }

  if (rule === 'duplicate_check') {
    return screening(routeId, route.name, 'yellow', '需结合药物/毒物研究对象开展 PubMed 与 CNKI 查重，不能仅凭疾病自动判定', result.count, pmids)
  }

  throw new Error(`未知雪球初筛规则：${rule}`)
}

/** Concatenate the article fields a rule reads. */
function articleText(article: ScreeningArticle): string {
  return `${article.title} ${article.abstract ?? ''}`
}

/**
 * Report whether the disease is an object of the study, not a passing mention.
 *
 * Title-disease routes read the title only; other routes read the title and
 * the first 600 characters of the abstract.
 */
function hasPrimaryDiseaseContext(
  routeId: string,
  article: ScreeningArticle,
  diseaseTerms: readonly string[],
): boolean {
  if (TITLE_DISEASE_ROUTES.has(routeId)) {
    return containsAny(article.title, diseaseTerms)
  }
  return containsAny(diseaseContext(article), diseaseTerms)
}

/** Report whether the article proves the route, not merely the disease. */
function hasRouteEvidence(routeId: string, article: ScreeningArticle): boolean {
  const routeTerms = ROUTE_EVIDENCE_TERMS[routeId] ?? []
  if (routeTerms.length === 0) {
    return true
  }
  const text = articleText(article)
  if (!containsAny(text, routeTerms)) {
    return false
  }

  // A GSE/GSM accession is a transcriptomics data entry on its own; a single
  // cell route must also name a single-cell method.
  if (routeId === 'single_cell') {
    return (
      containsAny(text, ['single-cell', 'single cell', 'scRNA', 'snRNA'])
      && containsAny(text, ['GEO', 'GSE', 'GSM'])
    )
  }
  if (routeId === 'transcriptomics') {
    return containsAny(text, ['GEO', 'GSE', 'GSM'])
  }
  if (DATABASE_ROUTES.has(routeId)) {
    return hasDatabaseUsage(routeTerms, text)
  }
  if (routeId === 'mr') {
    return containsAny(text, ['Mendelian randomization', 'Mendelian randomisation'])
  }
  return true
}

/**
 * Report whether a database term appears in a study-usage context.
 *
 * A match is rejected when a negation marker, or a background-only marker,
 * falls in the 110-character window around it.
 */
function hasDatabaseUsage(routeTerms: readonly string[], text: string): boolean {
  const raw = String(text)
  const lowered = raw.toLowerCase()
  for (const term of routeTerms) {
    const matches = termMatches(term, raw)
    for (const match of matches) {
      const start = Math.max(0, match.start - 110)
      const end = Math.min(raw.length, match.end + 110)
      const window = lowered.slice(start, end)
      if (NEGATED_ROUTE_USAGE.some((marker) => window.includes(marker))) {
        continue
      }
      const before = lowered.slice(Math.max(0, match.start - 90), match.start)
      const after = lowered.slice(match.end, Math.min(raw.length, match.end + 90))
      if (
        ROUTE_USAGE_BEFORE.some((marker) => before.includes(marker))
        || ROUTE_USAGE_AFTER.some((marker) => after.includes(marker))
      ) {
        return true
      }
    }
  }
  return false
}

/**
 * Find every occurrence of one term in the text.
 *
 * An uppercase term of two or more characters must match a whole word, so that
 * the ordinary verb "mimic" cannot stand in for the MIMIC database.
 */
function termMatches(term: string, text: string): Array<{ start: number; end: number }> {
  const pattern = term.length >= 2 && term === term.toUpperCase()
    ? new RegExp(`(?<![A-Za-z])${escapeRegExp(term)}(?![A-Za-z])`, 'g')
    : new RegExp(escapeRegExp(term), 'gi')
  const matches: Array<{ start: number; end: number }> = []
  for (const match of text.matchAll(pattern)) {
    matches.push({ start: match.index, end: match.index + match[0].length })
  }
  return matches
}

/** Take the title plus the opening research-objective portion of the abstract. */
function diseaseContext(article: ScreeningArticle): string {
  const abstract = normalizeWhitespace(article.abstract)
  return `${article.title} ${abstract.slice(0, 600)}`
}

/**
 * Report whether an article carries a readable abstract.
 *
 * A candidate PMID with no abstract, or whose whole abstract is one accession
 * number, does not count as automatic evidence.
 */
function hasReadableAbstract(article: ScreeningArticle): boolean {
  const abstract = normalizeWhitespace(article.abstract)
  return abstract.length > 0
    && !/^(?:GSE|GSM|SRP|PRJNA)?\d+(?:\s+|$)/i.test(abstract)
}

/** Report whether any term occurs in the text. */
function containsAny(text: string, terms: readonly string[]): boolean {
  const normalizedText = normalize(text)
  for (const term of terms) {
    if (!term.trim()) {
      continue
    }
    if (term.length >= 2 && term === term.toUpperCase()) {
      if (new RegExp(`(?<![A-Za-z])${escapeRegExp(term)}(?![A-Za-z])`).test(String(text))) {
        return true
      }
    } else if (normalizedText.includes(normalize(term))) {
      return true
    }
  }
  return false
}

/** Lowercase the text and reduce every run of non-alphanumeric characters to one space. */
function normalize(text: string): string {
  return pyStrip(String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' '))
}

/** Collapse the whitespace of an abstract the way the source does. */
function normalizeWhitespace(text: string): string {
  return String(text ?? '').split(/\s+/).filter(Boolean).join(' ')
}

/** Trim the characters Python's `str.strip()` removes. */
function pyStrip(text: string): string {
  return text.replace(/^[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/, '')
    .replace(/[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/, '')
}

/** Escape every character that is special in a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Build one verdict. */
function screening(
  routeId: string,
  routeName: string,
  status: ScreeningStatus,
  reason: string,
  count: number,
  evidencePmids: readonly string[],
): RouteScreening {
  return { routeId, routeName, status, reason, count, evidencePmids }
}
