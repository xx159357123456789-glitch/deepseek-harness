/**
 * Research route rules and verification kernel.
 *
 * A pure library: no Cordis context, no service registration, no network
 * request, and no language model. It decides what a research route is, what
 * evidence a route needs, and whether a generated narrative's numbers trace
 * back to facts.
 *
 * @module
 */

export type {
  RedlineFact,
  RedlineSection,
  ResearchRoute,
  RouteScreening,
  ScreeningArticle,
  ScreeningRule,
  ScreeningSearchResult,
  ScreeningStatus,
} from './types.ts'

export type { RouteId } from './routes.ts'

export {
  MANUAL_REQUIREMENTS,
  REGULAR_DELIVERY_MONTHS,
  RESEARCH_ROUTES,
  ROUTE_IDS,
  SCREENING_RULES,
  findRoute,
  isManualSnowballRequirement,
  isRouteId,
  standardDeliveryMonths,
} from './routes.ts'

export {
  DATABASE_ROUTES,
  NEGATED_ROUTE_USAGE,
  ROUTE_EVIDENCE_TERMS,
  ROUTE_USAGE_AFTER,
  ROUTE_USAGE_BEFORE,
  TITLE_DISEASE_ROUTES,
  classifyRoute,
  extractQueryPhrases,
  filterRelevantArticles,
} from './screening.ts'

export {
  NUMBER_PATTERN,
  PMID_PATTERN,
  RANGE_PATTERN,
  checkReportSections,
  checkSection,
} from './redline.ts'
