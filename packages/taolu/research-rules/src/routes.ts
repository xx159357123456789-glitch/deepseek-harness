/**
 * The research route catalogue, ported from `config/snowball_routes.yaml`.
 *
 * The source loads this YAML at runtime through `core.snowball_catalog`. That
 * loader is not ported: the data becomes this compiled module, so no YAML
 * dependency and no runtime file read remain.
 *
 * @module
 */

import type { ResearchRoute, ScreeningRule } from './types.ts'

/**
 * Route ids in the order the source catalogue declares them.
 *
 * The order is data, not convenience: it fixes the iteration order of
 * {@link RESEARCH_ROUTES} for callers and for the equivalence fixture.
 */
export const ROUTE_IDS = [
  'transcriptomics',
  'single_cell',
  'spatial_transcriptomics',
  'mr',
  'mimic',
  'nhanes',
  'seer',
  'gbd',
  'faers',
  'meta',
  'bibliometric',
  'clinical_ml',
  'network_pharmacology',
  'network_toxicology',
] as const

/** A route id declared by {@link ROUTE_IDS}. */
export type RouteId = (typeof ROUTE_IDS)[number]

/**
 * Every route, keyed by route id.
 *
 * A route whose catalogue entry omits `green_minimum` has no `greenMinimum`
 * here; the screening rule applies the source default of 1.
 */
export const RESEARCH_ROUTES: Readonly<Record<RouteId, ResearchRoute>> = {
  transcriptomics: {
    name: '转录组',
    startPriceWan: 2,
    priceText: '2 万起',
    evidenceQuery: 'GEO',
    screeningRule: 'geo_gse',
  },
  single_cell: {
    name: '单细胞转录组',
    startPriceWan: 3,
    priceText: '3–10 万',
    evidenceQuery: 'GEO AND (scRNA-seq OR single cell RNA)',
    screeningRule: 'geo_gse',
  },
  spatial_transcriptomics: {
    name: '空间转录组',
    startPriceWan: 4,
    priceText: '4 万起',
    evidenceQuery: 'spatial transcriptomics OR spatially resolved transcriptomics',
    screeningRule: 'geo_gse',
  },
  mr: {
    name: '孟德尔随机化',
    startPriceWan: 2,
    priceText: '2–10 万',
    evidenceQuery: 'Mendelian randomization',
    screeningRule: 'direct_literature',
    greenMinimum: 3,
  },
  mimic: {
    name: 'MIMIC',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: 'MIMIC',
    screeningRule: 'database_literature',
  },
  nhanes: {
    name: 'NHANES',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: 'NHANES',
    screeningRule: 'database_literature',
  },
  seer: {
    name: 'SEER',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: 'SEER',
    screeningRule: 'database_literature',
  },
  gbd: {
    name: 'GBD',
    startPriceWan: 5,
    priceText: '5 万起',
    evidenceQuery: 'GBD',
    screeningRule: 'database_literature',
  },
  faers: {
    name: 'FAERS',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: 'FAERS',
    screeningRule: 'database_literature',
  },
  meta: {
    name: 'Meta 分析',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: 'clinical study',
    screeningRule: 'direct_literature',
    greenMinimum: 3,
  },
  bibliometric: {
    name: '文献计量学',
    startPriceWan: 3,
    priceText: '3 万起',
    evidenceQuery: '',
    screeningRule: 'volume',
    greenMinimum: 300,
  },
  clinical_ml: {
    name: '临床数据库 + 机器学习',
    startPriceWan: 6,
    priceText: '6 万起，具体方案人工评估',
    evidenceQuery: 'machine learning',
    screeningRule: 'database_literature',
  },
  network_pharmacology: {
    name: '网络药理学',
    startPriceWan: 2,
    priceText: '2–10 万',
    evidenceQuery: 'network pharmacology AND enrichment analysis',
    screeningRule: 'duplicate_check',
  },
  network_toxicology: {
    name: '网络毒理学',
    startPriceWan: 2,
    priceText: '2–10 万',
    evidenceQuery: 'network toxicology AND enrichment analysis',
    screeningRule: 'duplicate_check',
  },
}

/**
 * Requirements that this package cannot screen from public data alone and that
 * a human must therefore handle.
 */
export const MANUAL_REQUIREMENTS: readonly string[] = [
  '自测转录组',
  '蛋白组',
  '代谢组',
  '临床问卷',
  '影像组学',
  'Shiny 数据库搭建',
  '多中心临床数据库',
]

/** Delivery months keyed by target impact-factor band. */
export const REGULAR_DELIVERY_MONTHS: Readonly<Record<string, string>> = {
  '1-4分': '2 个月',
  '5-6分': '3 个月',
  '7-8分': '3.5–4 个月',
  '9-10分': '4.5–5 个月',
}

/**
 * Report whether a requirement must be handled manually.
 *
 * @param requirement - Requirement text, matched after trimming surrounding whitespace.
 * @returns True when the trimmed text is one of {@link MANUAL_REQUIREMENTS}.
 */
export function isManualSnowballRequirement(requirement: string): boolean {
  return MANUAL_REQUIREMENTS.includes(requirement.trim())
}

/**
 * Report the delivery months for a target impact-factor band.
 *
 * @param targetIf - Band key such as `5-6分`.
 * @returns The declared month range, or an empty string for an unknown band.
 */
export function standardDeliveryMonths(targetIf: string): string {
  return REGULAR_DELIVERY_MONTHS[targetIf] ?? ''
}

/**
 * Look up one route.
 *
 * @param routeId - Route id to resolve.
 * @returns The route entry, or `undefined` when no such route is declared.
 */
export function findRoute(routeId: string): ResearchRoute | undefined {
  return (RESEARCH_ROUTES as Record<string, ResearchRoute | undefined>)[routeId]
}

/**
 * Report whether a value is a declared route id.
 *
 * @param routeId - Value to test.
 * @returns True when the value is one of {@link ROUTE_IDS}.
 */
export function isRouteId(routeId: string): routeId is RouteId {
  return (ROUTE_IDS as readonly string[]).includes(routeId)
}

/** Screening rules the catalogue is allowed to declare, for exhaustiveness checks. */
export const SCREENING_RULES: readonly ScreeningRule[] = [
  'volume',
  'geo_gse',
  'direct_literature',
  'database_literature',
  'duplicate_check',
]
