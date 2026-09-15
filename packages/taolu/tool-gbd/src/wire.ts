/**
 * The wire validation of one persisted GBD record, and the protocol and safety
 * bounds every value crossing a durable or wire boundary is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce, so the producer, the reader, and the deployment configuration
 * all derive from one table.
 * @module @deepseek-ai/dsh-tool-gbd/wire
 */

import { z } from 'zod'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value and configuration field
 * this capability reads or writes.
 *
 * These are not deployment tunables. A durable payload is re-validated on every
 * replay and a projection value is served to a browser, so their size must be
 * bounded by the protocol rather than by whichever configuration produced the
 * value; and a configuration is a trusted input, not a proof, so a mistyped
 * bound must not become an unbounded allocation. A deployment configures its
 * own values inside these ceilings, and {@link import('./config.ts').assertConfigBounds}
 * rejects a configuration above one at activation.
 */
export const WIRE_BOUNDS = {
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
  /** Distinct matches one run may report, and the configured candidate ceiling. */
  matches: 16,
  /** Distinct limitations one run may report. */
  limitations: 16,
  /** Distinct queries one policy may report; this capability issues one. */
  queries: 4,
  /** Distinct PMIDs one query record may list, and the configured article ceiling. */
  pmids: 32,
  /** Distinct articles one query record may carry, and the configured article ceiling. */
  articles: 32,
  /** Distinct cells one evidence row may carry, and the configured column ceiling. */
  rowCells: 64,
  /** Characters in a workbook file name. */
  workbook: 256,
  /** Characters in a worksheet name. */
  sheet: 128,
  /** Characters in a retained row label, and the configured per-cell ceiling. */
  label: 512,
  /** Characters in a request field, and the configured request ceiling. */
  requestField: 512,
  /** Characters in a retained article title, and the configured title ceiling. */
  title: 1024,
  /** Characters in a retained article abstract, and the configured abstract ceiling. */
  abstract: 8192,
  /** Characters in a journal name, and the configured source-name ceiling. */
  journal: 512,
  /** Characters in a publication date. */
  publishedAt: 64,
  /** Characters in a request URL. */
  url: 2048,
  /** Characters in an error code, a PMID, or a tool callId. */
  errorCode: 64,
  /** Characters in an error, failure, or conclusion message. */
  errorMessage: 1024,
  /** Characters in an artifact kind or label. */
  artifactField: 256,
  /** Characters in an ISO-8601 timestamp or PubMed date text. */
  timestamp: 64,
  /** Characters in a search expression, and the configured expression ceiling. */
  term: 1024,
} as const

/**
 * Safety ceilings for configuration fields whose value drives real work or a
 * real allocation. A deployment picks a value at or below its ceiling; the
 * ceiling exists so a mistyped field cannot become a multi-gigabyte buffer, an
 * unbounded row scan, or a request that never returns.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from the configured workbook. */
  maxWorkbookBytes: 64 * 1024 * 1024,
  /** Worksheet rows read from the configured sheet. */
  maxWorkbookRows: 100_000,
  /** Columns retained per source row. */
  maxRowColumns: 64,
  /** Characters retained from one cell. */
  maxCellChars: WIRE_BOUNDS.label,
  /** Characters in the request text. */
  maxQueryChars: WIRE_BOUNDS.requestField,
  /** Exact matches one run may report. */
  maxMatchCandidates: WIRE_BOUNDS.matches,
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: 120_000,
  /** Articles one verification reads. */
  pubmedMaxArticles: WIRE_BOUNDS.articles,
  /** Characters retained from one article title. */
  pubmedMaxTitleChars: WIRE_BOUNDS.title,
  /** Characters retained from one article abstract. */
  pubmedMaxAbstractChars: WIRE_BOUNDS.abstract,
  /** Characters retained from one journal or source name. */
  pubmedMaxSourceChars: WIRE_BOUNDS.journal,
  /** Characters read from one PubMed response body. */
  pubmedMaxResponseChars: 1024 * 1024,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/**
 * The PubMed request policy the verifier reads, already validated at plugin
 * activation. Declared here beside the ceilings so the verifier and the
 * configuration check describe one set of fields.
 */
export interface PubmedConfig {
  /** PubMed E-utilities base URL; the request paths are protocol-owned. */
  pubmedBaseUrl: string
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: number
  /** Automatic retries after a temporary PubMed failure. */
  pubmedMaxRetries: number
  /** Upper bound on articles one verification reads. */
  pubmedMaxArticles: number
  /** Upper bound on characters retained from one article title. */
  pubmedMaxTitleChars: number
  /** Upper bound on characters retained from one article abstract. */
  pubmedMaxAbstractChars: number
  /** Upper bound on characters retained from one journal or source name. */
  pubmedMaxSourceChars: number
  /** Upper bound on characters read from one PubMed response body. */
  pubmedMaxResponseChars: number
}

/** The scopes a settled record may report, widest first. */
export const readingScopeSchema = z.enum(['titles-abstracts', 'titles-only', 'search-result-count', 'none'])

/** The scopes a settled record may report, widest first. */
export type TaoluGbdReadingScope = 'titles-abstracts' | 'titles-only' | 'search-result-count' | 'none'

/**
 * The scopes a PubMed query record may report.
 *
 * `none` is absent by construction: it states that no query record exists at
 * all, so only a run without one — the table result of an unavailable source —
 * can carry it. Every record this reader writes reports a query it issued.
 */
export const queryReadingScopeSchema = z.enum(['titles-abstracts', 'titles-only', 'search-result-count'])

/** The scopes a PubMed query record may report; see {@link queryReadingScopeSchema}. */
export type TaoluGbdQueryReadingScope = 'titles-abstracts' | 'titles-only' | 'search-result-count'

/**
 * One retained cell of an evidence row: a worksheet column letter and its
 * bounded text. The tool-output schema subset cannot express an open-keyed
 * object, so a cell is this closed pair rather than a column-to-text map.
 */
export interface TaoluGbdCell {
  column: string
  value: string
}

/** Validates one retained evidence cell: its column letter and bounded text. */
export const cellSchema: z.ZodType<TaoluGbdCell> = z.object({
  column: boundedString(WIRE_BOUNDS.sheet),
  value: boundedString(WIRE_BOUNDS.label),
}).strict()

/** One evidence row: the matched row's provenance, its cells, and the field that matched. */
export interface TaoluGbdEvidenceRow {
  workbook: string
  workbookModifiedAt: string
  sheet: string
  rowNumber: number
  label: string
  matchedField: 'label' | 'nameZh' | 'nameEn' | 'nameEnAbbreviation'
  /** Always `exact`: this capability reports no other match kind. */
  matchType: 'exact'
  cells: TaoluGbdCell[]
}

/** Validates one evidence row: provenance, retained cells, and the matching field. */
export const evidenceRowSchema: z.ZodType<TaoluGbdEvidenceRow> = z.object({
  workbook: boundedString(WIRE_BOUNDS.workbook),
  workbookModifiedAt: boundedString(WIRE_BOUNDS.timestamp),
  sheet: boundedString(WIRE_BOUNDS.sheet),
  rowNumber: z.number().int().positive(),
  label: boundedString(WIRE_BOUNDS.label),
  matchedField: z.enum(['label', 'nameZh', 'nameEn', 'nameEnAbbreviation']),
  matchType: z.literal('exact'),
  cells: z.array(cellSchema).max(WIRE_BOUNDS.rowCells),
}).strict()

/** One evidence row, as the projection and the persisted envelope carry it. */
export type TaoluGbdEvidence = TaoluGbdEvidenceRow

/** A settled status; `running` exists only while a call awaits its result. */
export const settledStatusSchema = z.enum(['completed', 'no_match', 'conditional', 'failed', 'cancelled'])

/** The durable status of a run; `running` until a result lands, never `interrupted`. */
export const durableStatusSchema = z.enum(['completed', 'no_match', 'conditional', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'conditional', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One article the PubMed verification actually read.
 *
 * `abstract`, `journal`, and `publishedAt` are present-but-`null` when PubMed
 * returned none. `null` is what the durable record needs: an explicit
 * `undefined` field is not lossless JSON and `Session.append` rejects it, while
 * `null` survives the same round trip.
 */
export const articleSchema = z.object({
  pmid: boundedString(WIRE_BOUNDS.errorCode),
  title: boundedString(WIRE_BOUNDS.title),
  abstract: boundedString(WIRE_BOUNDS.abstract).nullable(),
  journal: boundedString(WIRE_BOUNDS.journal).nullable(),
  publishedAt: boundedString(WIRE_BOUNDS.publishedAt).nullable(),
  abstractRead: z.boolean(),
}).strict()

/** One article the PubMed verification actually read. */
export type TaoluGbdArticle = z.infer<typeof articleSchema>

/** One PubMed search and article record. */
export const queryRecordSchema = z.object({
  database: boundedString(WIRE_BOUNDS.errorCode),
  term: boundedString(WIRE_BOUNDS.term),
  requestUrl: boundedString(WIRE_BOUNDS.url),
  articlesRequestUrl: boundedString(WIRE_BOUNDS.url).nullable(),
  searchAttempts: z.number().int().nonnegative(),
  articleAttempts: z.number().int().nonnegative().nullable(),
  totalCount: z.number().int().nonnegative().nullable(),
  /** True when the search response listed more identifiers than the configured article bound. */
  pmidsTruncated: z.boolean(),
  statusCode: z.number().int(),
  retrievedAt: boundedString(WIRE_BOUNDS.timestamp),
  articles: z.array(articleSchema).max(WIRE_BOUNDS.articles),
  articlesTruncated: z.boolean(),
  readingScope: queryReadingScopeSchema,
  unavailableReason: z.object({
    code: boundedString(WIRE_BOUNDS.errorCode),
    message: boundedString(WIRE_BOUNDS.errorMessage),
  }).strict().nullable(),
}).strict()

/**
 * What one PubMed search and its article step returned.
 *
 * The search step supplies the exact expression, the total record count, and
 * the identifiers; the article step supplies the bounded articles. A search
 * that settled without an article step reports `search-result-count` and
 * carries no article, so the record never claims a reading it did not perform.
 */
export type TaoluGbdQueryRecord = z.infer<typeof queryRecordSchema>


/** One GBD run as the durable record carries it. */
export const runSchema = z.object({
  callId: boundedString(WIRE_BOUNDS.errorCode),
  input: z.object({ diseaseOrTopic: boundedString(WIRE_BOUNDS.requestField) }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(),
  sources: z.array(evidenceRowSchema).max(WIRE_BOUNDS.matches).optional(),
  query: queryRecordSchema.optional(),
  readingScope: readingScopeSchema,
  error: z.object({
    name: boundedString(WIRE_BOUNDS.errorCode).optional(),
    code: boundedString(WIRE_BOUNDS.errorCode),
    message: boundedString(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One GBD run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluGbd` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_GBD_TOOL_NAME),
  metaVersion: z.literal(TAOLU_GBD_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluGbd` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(boundedString(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_GBD_TOOL_NAME),
  metaVersion: z.literal(TAOLU_GBD_META_VERSION),
  status: settledStatusSchema,
  conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(),
  sources: z.array(evidenceRowSchema).max(WIRE_BOUNDS.matches).optional(),
  query: queryRecordSchema.optional(),
  readingScope: readingScopeSchema,
  error: z.object({
    code: boundedString(WIRE_BOUNDS.errorCode),
    message: boundedString(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()
