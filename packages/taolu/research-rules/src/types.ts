/**
 * Types for the public-data research route catalogue, its screening rules, and
 * the red-line check.
 *
 * @module
 */

/** The screening rule a route dispatches to. */
export type ScreeningRule =
  | 'volume'
  | 'geo_gse'
  | 'direct_literature'
  | 'database_literature'
  | 'duplicate_check'

/** One entry of the research route catalogue. */
export interface ResearchRoute {
  /** Human-readable route name. */
  readonly name: string
  /** Starting price in units of 10,000 CNY. */
  readonly startPriceWan: number
  /** Displayed price text. */
  readonly priceText: string
  /** Route-specific query fragment used for evidence retrieval. */
  readonly evidenceQuery: string
  /** Screening rule this route dispatches to. */
  readonly screeningRule: ScreeningRule
  /**
   * Minimum relevant-article count, defaulting to 1 when the source catalogue
   * declares no `green_minimum`.
   */
  readonly greenMinimum?: number
}

/** The verdict of a route screening. */
export type ScreeningStatus = 'green' | 'yellow' | 'red'

/** The outcome of screening one route against one search result. */
export interface RouteScreening {
  /** Route the verdict belongs to. */
  readonly routeId: string
  /** Route name copied from the catalogue. */
  readonly routeName: string
  /** Traffic-light verdict. */
  readonly status: ScreeningStatus
  /** Human-readable explanation of the verdict. */
  readonly reason: string
  /** Article count of the screened result, not the number of evidence PMIDs. */
  readonly count: number
  /** PMIDs of the first five articles of the screened result. */
  readonly evidencePmids: readonly string[]
}

/**
 * The article fields the screening rules read.
 *
 * The source implementation also declares `journal` and `pubdate`, which no
 * rule reads, so they are absent here.
 */
export interface ScreeningArticle {
  /** PubMed identifier. */
  readonly pmid: string
  /** Article title. */
  readonly title: string
  /** Article abstract; an empty value means no readable abstract. */
  readonly abstract: string
}

/** The search result a route is screened against. */
export interface ScreeningSearchResult {
  /** Total number of articles the query matched. */
  readonly count: number
  /**
   * Matched articles in retrieval order. Only the first five are screened; the
   * rest are ignored rather than rejected.
   */
  readonly articles: readonly ScreeningArticle[]
}

/**
 * One traceable fact backing a report section.
 *
 * The source implementation attaches a `FactSource` enum to every fact. That
 * enum classifies provenance for the report renderer, which is not ported, and
 * no red-line rule reads it, so it is absent here.
 */
export interface RedlineFact {
  /** Display name, such as `2025IF`; its digits also legitimize narrative digits. */
  readonly label: string
  /** Value exactly as the data source produced it. */
  readonly value: string
  /** Traceability reference: PMID, library record id, or config key. */
  readonly ref: string
}

/** The section input the red-line check reads. */
export interface RedlineSection {
  /** Machine identifier, such as `direction`. */
  readonly key: string
  /** Facts backing the section. */
  readonly facts: readonly RedlineFact[]
  /** Narrative text produced by a language model. */
  readonly narrative: string
  /**
   * Reason the section has no usable narrative. A non-empty value skips the
   * check, because placeholder text written by this package is not graded.
   */
  readonly missing: string
}
