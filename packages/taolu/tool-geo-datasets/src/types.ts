/**
 * The Geo dataset library's data model.
 *
 * These declarations describe one built record and the intermediate accumulator
 * the merge step fills; they carry no runtime code, so the build and its tests
 * can both name the same two values.
 * @module @deepseek-ai/dsh-tool-geo-datasets/types
 */

/** The sequencing vocabulary a `测序类型` cell may name, split on `、`. */
export type GeoSequencingType = '转录组' | '单细胞转录组' | '空间转录组'

/**
 * One merged Geo dataset, as one JSONL line of the built library.
 *
 * Every record is keyed by {@link gse} alone: the build merges the 171,376
 * source rows down to one record per dataset.
 */
export interface GeoDatasetRecord {
  /** The GEO series accession the source `数据集` column names. */
  gse: string
  /** The source `疾病` text of the record's first row, unmodified. */
  disease: string
  /** Disease terms extracted from the `疾病` column, deduplicated case-insensitively. */
  diseaseKeywords: string[]
  /** Disease terms extracted from the `分组` column's `名称：n例…` segments. */
  terms: string[]
  /** The `物种` values, one entry per name and no duplicates. */
  species: string[]
  /** The union of the source `组织来源` texts. */
  tissue: string
  /** The `肿瘤|非肿瘤` value of the record's first row. */
  tumorType: string
  /** The union of the source `测序技术` texts. */
  seqTech: string
  /** Every `测序类型` the dataset's rows name, each a vocabulary member. */
  seqType: GeoSequencingType[]
  /** Whether any row marked `是否有临床信息` as `是`. */
  hasClinical: boolean
  /** Whether any row marked `是否有预后信息` as `是`, or its clinical text named a survival endpoint. */
  hasPrognosis: boolean
  /** The row `分组` texts joined with `；`, truncated to `GEO_GROUPS_BOUND` characters. */
  groups: string
  /** Whether {@link groups} was cut, so the joined text is not the complete one. */
  groupsTruncated: boolean
  /** The first row's `geo详情页链接`. */
  geoLink: string
  /** The first row's `geo2r链接`. */
  geo2rLink: string
  /** The first row's `pubmed链接`. */
  pubmedLink: string
}

/** One dataset's running merge state, keyed by `数据集` in first-seen order. */
export interface GeoRecordAccumulator {
  gse: string
  disease: string
  tumorType: string
  tissue: string
  seqTech: string
  /**
   * Insertion-ordered: first appearance sets the order, later rows append.
   *
   * Each of these maps a term's trimmed lowercase deduplication key to the
   * first spelling that produced it, so a record deduplicates case-insensitively
   * and still displays the source's casing.
   */
  species: Map<string, string>
  seqType: Set<GeoSequencingType>
  diseaseKeywords: Map<string, string>
  terms: Map<string, string>
  groupParts: string[]
  groupChars: number
  groupsTruncated: boolean
  hasClinical: boolean
  hasPrognosis: boolean
  geoLink: string
  geo2rLink: string
  pubmedLink: string
}

/**
 * Validated deployment configuration of the Geo dataset search.
 *
 * Every local field is required: a deployment states its own library path, its
 * own bounds, and the lifetime of the retained index rather than inheriting a
 * hidden default. The two gateway fields are the remote-mode pair: the Loader
 * schema defaults them, so only a non-`gatewayUrl` deployment needs the local
 * fields to hold.
 */
export interface TaoluGeoDatasetConfig {
  /**
   * Base URL of the taolu gateway that runs the search remotely; empty, `null`,
   * or absent runs the local index. The Loader schema defaults it to `''`.
   */
  gatewayUrl?: string | null
  /**
   * Budget of one remote gateway request, in milliseconds; the Loader schema
   * defaults it to 60,000. Read only when {@link gatewayUrl} is non-empty.
   */
  gatewayRequestTimeoutMs?: number | null
  /**
   * Path of the curated Geo dataset library, one curated line per file line;
   * blank, `null`, or absent runs the search without it. The Loader schema
   * defaults it to `''`.
   */
  curatedPath?: string | null
  /**
   * Upper bound on the curated library file's size in bytes; the Loader schema
   * defaults it to 0. Consulted only while {@link curatedPath} is non-blank,
   * where it must be a positive integer no wider than its ceiling.
   */
  maxCuratedBytes?: number | null
  /** The built JSONL index to read, one `GeoDatasetRecord` per line. */
  libraryPath: string
  /** Upper bound on the index file's size in bytes. */
  maxLibraryBytes: number
  /** Upper bound on records read from the index. */
  maxRecords: number
  /** Upper bound on disease terms one request may carry. */
  maxTerms: number
  /** Upper bound on characters in one disease term. */
  maxTermChars: number
  /** Upper bound on datasets one result reports. */
  maxMatches: number
  /** How long the retained index may be served before it is rebuilt, in milliseconds. */
  cacheTtlMs: number
}

/**
 * Validated request of one search, with every filter the index supports.
 *
 * No sample-count field exists: the source workbook has no such column, and a
 * returned record's `groups` text carries whatever the workbook registered.
 */
export interface TaoluGeoDatasetRequest {
  /** The disease terms to match, as the model supplied them. */
  diseaseTerms?: string | undefined
  /** One of `人`, `小鼠`, `大鼠`. */
  species?: string | undefined
  /** A case-insensitive substring of the record's `组织来源` text. */
  tissueKeyword?: string | undefined
  /** One `测序类型` vocabulary member, matched against the record's segments. */
  seqType?: string | undefined
  /** The record's complete `测序技术` text. */
  seqTech?: string | undefined
  /** One of `肿瘤`, `非肿瘤`. */
  tumorType?: string | undefined
  /** Whether the record must carry clinical information. */
  hasClinical?: boolean | undefined
  /** Whether the record must carry prognosis information. */
  hasPrognosis?: boolean | undefined
}

/** The seven optional filters of one search, each resolved from the request. */
export interface TaoluGeoDatasetFilters {
  species?: string | undefined
  tissueKeyword?: string | undefined
  seqType?: string | undefined
  seqTech?: string | undefined
  tumorType?: string | undefined
  hasClinical?: boolean | undefined
  hasPrognosis?: boolean | undefined
}

/** Status of one run as the durable record and the projection store it. */
export type TaoluGeoDatasetStatus = 'completed' | 'no_match' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluGeoDatasetPresentedStatus = TaoluGeoDatasetStatus | 'interrupted'

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluGeoDatasetRunInput {
  /** The disease terms as supplied, in request order. */
  diseaseTerms: string[]
  /** The filters as supplied, each absent when the model omitted it. */
  filters: TaoluGeoDatasetFilters
}

/** One search call as the durable record stores it. */
export interface TaoluGeoDatasetRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluGeoDatasetRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluGeoDatasetStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled result, absent while `running` or after a thrown failure. */
  result?: import('./wire.ts').TaoluGeoDatasetResult | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluGeoDatasetPresentedRun extends Omit<TaoluGeoDatasetRun, 'status'> {
  status: TaoluGeoDatasetPresentedStatus
}

/** The wire value one client reads for the `taoluGeoDatasets` projection key. */
export interface TaoluGeoDatasetProjection {
  /** Tool name this value folds; always {@link import('./constants.ts').TAOLU_GEO_DATASET_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluGeoDatasetPresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluGeoDatasets: TaoluGeoDatasetProjectionState
  }

  interface SessionProjectionMap {
    taoluGeoDatasets: TaoluGeoDatasetProjection
  }
}

/**
 * Fold state of the `taoluGeoDatasets` unit: the latest run plus the callIds
 * still awaiting a result. Plain JSON per the unit contract, because the
 * registry persists it as a checkpoint row.
 */
export interface TaoluGeoDatasetProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluGeoDatasetRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}

/**
 * The settled result union and one dataset row, re-exported from the wire
 * module so the browser half reads them from this entry rather than reaching
 * the package root.
 */
export type { TaoluGeoDatasetMatch, TaoluGeoDatasetResult } from './wire.ts'
