/**
 * The deployment-facing types of the route screening capability.
 *
 * This module holds types only: the configuration a deployment authors, the
 * model arguments one call carries, and the settled result envelope the tool
 * declares through `output.schema`.
 * @module @deepseek-ai/dsh-tool-route-screening/types
 */

import type { ScreeningStatus } from '@deepseek-ai/dsh-research-rules'
import type { TAOLU_ROUTE_SCREENING_META_VERSION, TAOLU_ROUTE_SCREENING_TOOL_NAME } from './constants.ts'

/**
 * Validated deployment configuration. Every bound is required: a deployment
 * states its own limits rather than inheriting hidden ones. The PubMed base
 * URL carries a schema default because it is a protocol term (an external
 * service address), not a deployment choice.
 */
export interface TaoluRouteScreeningConfig {
  /** Upper bound on characters one disease query may carry. */
  maxQueryChars: number
  /** Upper bound on characters one draft narrative may carry. */
  maxDraftChars: number
  /** PubMed E-utilities base URL; the request paths are protocol-owned. */
  pubmedBaseUrl: string
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: number
  /** Upper bound on articles read per route; the screening rules read at most five. */
  pubmedMaxArticles: number
  /** Upper bound on characters retained from one article title. */
  pubmedMaxTitleChars: number
  /** Upper bound on characters retained from one article abstract. */
  pubmedMaxAbstractChars: number
  /** Upper bound on characters read from one PubMed response. */
  pubmedMaxResponseChars: number
}

/** The model arguments of one call, after the registry's schema validation. */
export interface TaoluRouteScreeningInput {
  /** English disease phrase or quoted expansion, verbatim as supplied. */
  diseaseQuery: string
  /** Subset of the catalogue's route ids; omitted screens all fourteen in catalogue order. */
  routeIds?: readonly string[] | undefined
  /** Draft narrative to red-line against this run's evidence. */
  draftText?: string | undefined
}

/** One route whose PubMed evidence settled, classified by the research-rules kernel. */
export interface ScreenedRouteEntry {
  /** Route the verdict belongs to. */
  routeId: string
  /** Route name copied from the catalogue. */
  routeName: string
  /** Traffic-light verdict of the screening rule. */
  status: ScreeningStatus
  /** Human-readable explanation of the verdict, from the research-rules kernel. */
  reason: string
  /** Total PubMed hit count of the route's search expression. */
  count: number
  /** PMIDs of the articles actually read, in retrieval order. */
  evidencePmids: string[]
  /** The exact PubMed search expression this route issued. */
  searchTerm: string
  /** Retrieval moment of this route's evidence, ISO-8601. */
  retrievedAt: string
}

/**
 * One route whose PubMed evidence did not settle. `failed` is a statement
 * about the retrieval, never about the literature: the route produced no
 * verdict, and `count` carries the settled search count when the article
 * step alone failed.
 */
export interface FailedRouteEntry {
  /** Route the failure belongs to. */
  routeId: string
  /** Route name copied from the catalogue. */
  routeName: string
  /** Always `failed`: no green/yellow/red verdict was produced. */
  status: 'failed'
  /** Stable failure code of the unsettled PubMed step. */
  failureCode: string
  /** Human-readable failure detail. */
  failureReason: string
  /** The settled search count, or `null` when the search step itself failed. */
  count: number | null
  /** The exact PubMed search expression this route issued. */
  searchTerm: string
}

/** One route row of the screening result: a verdict, or the failure that replaced it. */
export type RouteScreeningEntry = ScreenedRouteEntry | FailedRouteEntry

/** Summary of a passed red-line draft check. */
export interface DraftCheckSummary {
  /** Distinct evidence facts (route counts and PMIDs) the draft's numbers traced against. */
  facts: number
}

/**
 * Model-facing result of one screening call, and the canonical value the tool
 * declares through `output.schema`. A refused call (invalid input, red-line
 * violation) produces no value at all: the registry replaces it with the
 * thrown error's identity.
 */
export interface TaoluRouteScreeningResult {
  /** Always `completed`: the call settled; per-route failures live on `routes`. */
  status: 'completed'
  /** Envelope version; always {@link TAOLU_ROUTE_SCREENING_META_VERSION}. */
  metaVersion: typeof TAOLU_ROUTE_SCREENING_META_VERSION
  /** Producing tool; always {@link TAOLU_ROUTE_SCREENING_TOOL_NAME}. */
  tool: typeof TAOLU_ROUTE_SCREENING_TOOL_NAME
  /** The trimmed disease query as screened. */
  diseaseQuery: string
  /** Screening moment of the whole call, ISO-8601. */
  screenedAt: string
  /** One-line tally of the verdicts, in Chinese to match the route reasons. */
  conclusion: string
  /** Per-route outcomes in catalogue order. */
  routes: RouteScreeningEntry[]
  /** Present only when a draft was supplied and passed the red-line check. */
  draftCheck?: DraftCheckSummary
  /** Standing statements of what this run did not establish. */
  limitations: string[]
}
