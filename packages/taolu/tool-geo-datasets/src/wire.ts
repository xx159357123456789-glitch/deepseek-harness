/**
 * The wire validation of one Geo dataset search result, and the protocol and
 * safety bounds every value crossing a durable or wire boundary is held to.
 *
 * A tool result is persisted as session state and re-read on replay, where
 * static typing proves nothing, so its fields are validated here and their size
 * is bounded by the protocol rather than by whichever configuration produced
 * the value. The configured bounds' ceilings live beside them, so the producer,
 * the reader, and the deployment check derive from one table.
 * @module @deepseek-ai/dsh-tool-geo-datasets/wire
 */

import { z } from 'zod'
import {
  GEO_FIELD_BOUNDS,
  GEO_SEQUENCING_TYPES,
  TAOLU_GEO_DATASET_META_VERSION,
  TAOLU_GEO_DATASET_TOOL_NAME,
} from './constants.ts'
import type { GeoBound } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * writes, per record and per result.
 *
 * These are not deployment tunables: a persisted payload is re-validated on
 * every replay, so a mistyped configuration must not become an unbounded
 * payload. A deployment configures its own values inside
 * {@link CONFIG_CEILINGS}, and `assertConfigBounds` rejects a configuration
 * above one at activation. The per-record text bounds are the built record's
 * own bounds, because a returned record is a slice of the index and cannot be
 * narrower than what the index holds.
 */
export const WIRE_BOUNDS = {
  /** Distinct datasets one result may report, and the configured match ceiling. */
  matches: 200,
  /** Disease terms one request may carry, and the configured term ceiling. */
  terms: 8,
  /** One request term, or one term a returned dataset matched. */
  term: { chars: 64, bytes: 192 },
  /** Entries one returned multi-valued field may carry. */
  listValues: 32,
  /** Characters in a SHA-256 hex digest. */
  sha256Hex: { chars: 64, bytes: 64 },
  /** Characters in the configured library path. */
  path: { chars: 4096, bytes: 12288 },
  /** Characters in a result conclusion or a failure message. */
  message: { chars: 1024, bytes: 3072 },
  /** Characters in an error code. */
  errorCode: { chars: 64, bytes: 64 },
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
  /** The record's `数据集` accession. */
  gse: GEO_FIELD_BOUNDS.gse,
  /** The record's `疾病` text. */
  disease: GEO_FIELD_BOUNDS.disease,
  /** One `物种` name of the record. */
  species: GEO_FIELD_BOUNDS.species,
  /** The record's `组织来源` text. */
  tissue: GEO_FIELD_BOUNDS.tissue,
  /** The record's `肿瘤|非肿瘤` value. */
  tumorType: GEO_FIELD_BOUNDS.tumorType,
  /** The record's `测序技术` text. */
  seqTech: GEO_FIELD_BOUNDS.seqTech,
  /** One `测序类型` segment of the record. */
  seqType: GEO_FIELD_BOUNDS.seqType,
  /** The record's joined `分组` text. */
  groups: GEO_FIELD_BOUNDS.groups,
  /** One of the record's three links. */
  link: GEO_FIELD_BOUNDS.link,
} as const

/**
 * Safety ceilings for the configuration fields whose value drives real work.
 * The ceilings admit the shipped index (146,258 records, 132,590,397 bytes)
 * with headroom, and exist so a mistyped field cannot become an unbounded read
 * or an unbounded payload.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from the configured index. */
  maxLibraryBytes: 268_435_456,
  /** Bytes read from the configured curated library; consulted while its path is set. */
  maxCuratedBytes: 67_108_864,
  /** Records examined from the index. */
  maxRecords: 250_000,
  /** Disease terms one request may carry. */
  maxTerms: WIRE_BOUNDS.terms,
  /** Characters in one disease term. */
  maxTermChars: WIRE_BOUNDS.term.chars,
  /** Datasets one call reports. */
  maxMatches: WIRE_BOUNDS.matches,
  /** Lifetime of the retained index. */
  cacheTtlMs: 86_400_000,
} as const

/**
 * A string schema held to one character and UTF-8 byte bound.
 *
 * Both counts are checked because the character bound alone admits a text of
 * four-byte characters several times the bytes a reader budgeted for.
 * @param bound - the character and byte bound the value must satisfy.
 * @returns the string schema.
 */
function boundedText(bound: GeoBound): z.ZodString {
  return z.string().max(bound.chars).refine(value => Buffer.byteLength(value, 'utf8') <= bound.bytes)
}

/** One returned dataset as a result reports it. */
export const datasetMatchSchema = z.object({
  gse: boundedText(WIRE_BOUNDS.gse),
  disease: boundedText(WIRE_BOUNDS.disease),
  species: z.array(boundedText(WIRE_BOUNDS.species)).max(WIRE_BOUNDS.listValues),
  tissue: boundedText(WIRE_BOUNDS.tissue),
  tumorType: boundedText(WIRE_BOUNDS.tumorType),
  seqTech: boundedText(WIRE_BOUNDS.seqTech),
  seqType: z.array(boundedText(WIRE_BOUNDS.seqType)).max(GEO_SEQUENCING_TYPES.length),
  hasClinical: z.boolean(),
  hasPrognosis: z.boolean(),
  groups: boundedText(WIRE_BOUNDS.groups),
  groupsTruncated: z.boolean(),
  geoLink: boundedText(WIRE_BOUNDS.link),
  geo2rLink: boundedText(WIRE_BOUNDS.link),
  pubmedLink: boundedText(WIRE_BOUNDS.link),
  /** Relevance of this dataset under the {@link GEO_SCORE_LEVEL_WEIGHT} rule. */
  score: z.number().int().nonnegative(),
  /** The taxonomy level the relevance was computed from. */
  matchLevel: z.number().int().min(0).max(3),
  /** The request terms this dataset matched, in request order. */
  matchedTerms: z.array(boundedText(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms),
}).strict()

/** The identity of the index one result was answered from. */
export const provenanceSchema = z.object({
  path: boundedText(WIRE_BOUNDS.path),
  /** Bytes of the index file this read consumed. */
  bytes: z.number().int().nonnegative(),
  /** Modification time of the index file, ms since epoch. */
  mtimeMs: z.number().nonnegative(),
  /** SHA-256 of the index bytes this read consumed. */
  sha256: boundedText(WIRE_BOUNDS.sha256Hex),
  /** Records this read parsed, after the record bound. */
  recordsRead: z.number().int().nonnegative(),
}).strict()

/**
 * The identity of the curated library one curated-enabled result was answered
 * from, present only while the deployment configured a curated path. Its
 * absence on a stored result is how a pre-curated record reads: as a search
 * that ran without a curated source.
 */
export const curatedSourceSchema = z.object({
  path: boundedText(WIRE_BOUNDS.path),
  /** Bytes of the curated library file this read consumed. */
  bytes: z.number().int().nonnegative(),
  /** Modification time of the curated library file, ms since epoch. */
  mtimeMs: z.number().nonnegative(),
  /** SHA-256 of the curated bytes this read consumed. */
  sha256: boundedText(WIRE_BOUNDS.sha256Hex),
  /** Entries this read projected, after the record bound. */
  recordsRead: z.number().int().nonnegative(),
  /** Lines that were neither blank nor a gate-accepted entry, each counted. */
  skippedLines: z.number().int().nonnegative(),
  /** Whether the curated file held more entries than the configured record bound. */
  sourceTruncated: z.boolean(),
  /** Returned datasets whose accession the curated selection reached. */
  curatedMatches: z.number().int().nonnegative(),
}).strict()

/** One request term and what the index held for it. */
export const termReportSchema = z.object({
  term: boundedText(WIRE_BOUNDS.term),
  /** Datasets in the filtered set this term reached. */
  matched: z.number().int().nonnegative(),
}).strict()

/** The terminal statuses one settled call reports. */
export const statusSchema = z.enum(['matches', 'no_match'])

/** One settled search result as the durable record carries it. */
export const resultSchema = z.object({
  status: statusSchema,
  metaVersion: z.literal(TAOLU_GEO_DATASET_META_VERSION),
  tool: z.literal(TAOLU_GEO_DATASET_TOOL_NAME),
  conclusion: boundedText(WIRE_BOUNDS.message),
  datasets: z.array(datasetMatchSchema).max(WIRE_BOUNDS.matches),
  /** Datasets the filtered index held, counted in GSEs before the match bound. */
  totalMatched: z.number().int().nonnegative(),
  /** Whether {@link datasets} holds fewer datasets than {@link totalMatched}. */
  matchTruncated: z.boolean(),
  /** Whether the index itself held more records than the configured record bound. */
  sourceTruncated: z.boolean(),
  /** How many of {@link datasets} carry a `分组` text the build cut. */
  recordsTruncated: z.number().int().nonnegative(),
  terms: z.array(termReportSchema).max(WIRE_BOUNDS.terms),
  provenance: provenanceSchema,
  /** The curated source behind this answer, present only when one is configured. */
  curatedSource: curatedSourceSchema.optional(),
}).strict()

/** The canonical result value one settled call returns. */
export type TaoluGeoDatasetResult = z.infer<typeof resultSchema>

/**
 * The result value one execute body returns: the canonical value with
 * `curatedSource` held as a plain option, because the schema literal infers an
 * optional property without an explicit `undefined` and
 * `exactOptionalPropertyTypes` refuses the zod-inferred union. The runtime
 * value is the schema-validated parse output, where a disabled curated source
 * is an absent key, never a present `undefined`.
 */
export type TaoluGeoDatasetExecutableResult = Omit<TaoluGeoDatasetResult, 'curatedSource'> & {
  curatedSource?: TaoluGeoDatasetCuratedSource
}

/** One returned dataset as a result reports it. */
export type TaoluGeoDatasetMatch = z.infer<typeof datasetMatchSchema>

/** The index identity one result carries. */
export type TaoluGeoDatasetProvenance = z.infer<typeof provenanceSchema>

/** The curated-library identity one curated-enabled result carries. */
export type TaoluGeoDatasetCuratedSource = z.infer<typeof curatedSourceSchema>

/** Status of one settled call. */
export type TaoluGeoDatasetResultStatus = z.infer<typeof statusSchema>

/** The durable statuses a reader presents; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running', 'interrupted'])

/** One search run as the durable record carries it. */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode.chars),
  input: z.object({
    diseaseTerms: z.array(boundedText(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms),
    filters: z.object({
      species: boundedText(WIRE_BOUNDS.species).optional(),
      tissueKeyword: boundedText(WIRE_BOUNDS.tissue).optional(),
      seqType: boundedText(WIRE_BOUNDS.seqType).optional(),
      seqTech: boundedText(WIRE_BOUNDS.seqTech).optional(),
      tumorType: boundedText(WIRE_BOUNDS.tumorType).optional(),
      hasClinical: z.boolean().optional(),
      hasPrognosis: z.boolean().optional(),
    }).strict(),
  }).strict(),
  status: z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running']),
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: resultSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode.chars).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode.chars),
    message: boundedText(WIRE_BOUNDS.message),
  }).strict().optional(),
}).strict()

/** One search run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluGeoDatasets` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_GEO_DATASET_TOOL_NAME),
  metaVersion: z.literal(TAOLU_GEO_DATASET_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluGeoDatasets` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode.chars)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
