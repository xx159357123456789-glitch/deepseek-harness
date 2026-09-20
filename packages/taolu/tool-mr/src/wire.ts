/**
 * The wire validation of one catalog-search result, and the protocol and
 * safety bounds every value crossing a durable or wire boundary is held to.
 *
 * A tool result is persisted as session state and re-read on replay, where
 * static typing proves nothing, so its shape is validated here and its size is
 * bounded by the protocol rather than by whichever configuration produced the
 * value. The configuration ceilings live beside them so the producer, the
 * reader, and the deployment check derive from one table.
 * @module @deepseek-ai/dsh-tool-mr/wire
 */

import { z } from 'zod'
import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * writes. These are not deployment tunables: a persisted payload is
 * re-validated on every replay, so a mistyped configuration must not become an
 * unbounded payload. A deployment configures its own values inside
 * {@link CONFIG_CEILINGS}, and `assertConfigBounds` rejects a configuration
 * above one at activation.
 */
export const WIRE_BOUNDS = {
  /** Distinct catalog sources one result may report; this catalog set carries three. */
  sources: 4,
  /** Distinct matches one result may report, and the configured match ceiling. */
  matches: 64,
  /** Distinct limitations one result may report. */
  limitations: 16,
  /** Characters in a catalog accession or phenotype code. */
  accession: 128,
  /** Characters in a retained phenotype or trait text. */
  phenotype: 512,
  /** Characters in a retained publication title. */
  title: 1024,
  /** Characters in a retained raw population/ancestry text. */
  population: 256,
  /** Characters in a file, worksheet name, or ISO-8601 timestamp. */
  file: 128,
  /** Characters in a SHA-256 hex digest. */
  sha256Hex: 64,
  /** Characters in the query text, and the configured query ceiling. */
  requestField: 512,
  /** Characters in an error code. */
  errorCode: 64,
  /** Characters in an error, failure, or conclusion message. */
  errorMessage: 1024,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/**
 * Safety ceilings for the configuration fields whose value drives real work.
 * The ceilings admit the shipped catalog set (UKB.xlsx 7.0 MB, EBI.xlsx 5.5 MB
 * with 96,245 data rows, Finngen-R12.xlsx 94 KB) with headroom, and exist so a
 * mistyped field cannot become an unbounded read or an unbounded payload.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from one configured catalog file. */
  maxFileBytes: 64 * 1024 * 1024,
  /** Data rows examined from one catalog's first worksheet. */
  maxRows: 250_000,
  /** Characters in the query text. */
  maxQueryChars: WIRE_BOUNDS.requestField,
  /** Matches one call reports. */
  maxMatches: WIRE_BOUNDS.matches,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/** The catalog sources a result row can name. */
export const sourceIdSchema = z.enum(['ukb', 'ebi', 'finngen'])

/** The licensing status one catalog row reports. */
export const licenseStatusSchema = z.enum(['cc0-agreed', 'cc0-not-agreed', 'undeclared', 'unknown'])

/** The per-source licensing declaration one result carries. */
export const licenseTallySchema = z.object({
  /** Whether the catalog's first worksheet carried the `agreedToCc0` column. */
  columnPresent: z.boolean(),
  /** Rows read whose value was `yes`; `null` when the column is absent. */
  agreed: z.number().int().nonnegative().nullable(),
  /** Rows read whose value was `no`; `null` when the column is absent. */
  notAgreed: z.number().int().nonnegative().nullable(),
  /** Rows read whose value was blank or unparseable; `null` when the column is absent. */
  undeclared: z.number().int().nonnegative().nullable(),
}).strict()

/** One source stamp: the provenance and count report of one read catalog file. */
export const sourceStampSchema = z.object({
  source: sourceIdSchema,
  file: boundedString(WIRE_BOUNDS.file),
  /** SHA-256 of the file bytes the read consumed. */
  sha256: boundedString(WIRE_BOUNDS.sha256Hex),
  /** Modification time, ISO-8601 to second precision. */
  modifiedAt: boundedString(WIRE_BOUNDS.file),
  byteSize: z.number().int().nonnegative(),
  sheet: boundedString(WIRE_BOUNDS.file),
  /** Data rows the sheet declares below its header, before the row bound. */
  totalDataRows: z.number().int().nonnegative(),
  /** Data rows this read examined, after the row bound. */
  rowsRead: z.number().int().nonnegative(),
  /** True when the sheet declares more data rows than the configured bound. */
  rowsTruncated: z.boolean(),
  /** Examined rows whose accession cell was empty or the catalog's placeholder. */
  rowsWithoutAccession: z.number().int().nonnegative(),
  license: licenseTallySchema,
}).strict()

/** The searchable text fields a match can come from. */
export const matchedFieldSchema = z.enum(['accession', 'phenotype', 'efoTrait'])

/** One candidate outcome GWAS entry as a result reports it. */
export const matchSchema = z.object({
  source: sourceIdSchema,
  file: boundedString(WIRE_BOUNDS.file),
  sheet: boundedString(WIRE_BOUNDS.file),
  /** One-based worksheet row number, counting the header as row 1. */
  rowNumber: z.number().int().positive(),
  accession: boundedString(WIRE_BOUNDS.accession),
  phenotype: boundedString(WIRE_BOUNDS.phenotype),
  /** Publication title where the catalog carries one, else `null`. */
  title: boundedString(WIRE_BOUNDS.title).nullable(),
  /** Raw discovery-ancestry text where the catalog carries it, else `null`. */
  population: boundedString(WIRE_BOUNDS.population).nullable(),
  /** Sample size parsed from the ancestry text's leading count, else `null`. */
  sampleSize: z.number().int().nonnegative().nullable(),
  /** The row's licensing status as the catalog declares it. */
  licenseStatus: licenseStatusSchema,
  /** The text field the query matched. */
  matchedField: matchedFieldSchema,
}).strict()

/** The terminal statuses one settled call reports. */
export const statusSchema = z.enum(['catalog_summary', 'matches', 'no_match', 'need_english_query'])

/** One settled catalog-search result as the durable record carries it. */
export const resultSchema = z.object({
  status: statusSchema,
  metaVersion: z.literal(TAOLU_MR_META_VERSION),
  tool: z.literal(TAOLU_MR_TOOL_NAME),
  /** When the read and scan ran, ISO-8601 UTC to second precision. */
  queriedAt: boundedString(WIRE_BOUNDS.file),
  /** The query as supplied, or `null` for a catalog summary. */
  query: boundedString(WIRE_BOUNDS.requestField).nullable(),
  conclusion: boundedString(WIRE_BOUNDS.errorMessage),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations),
  sources: z.array(sourceStampSchema).max(WIRE_BOUNDS.sources),
  matches: z.array(matchSchema).max(WIRE_BOUNDS.matches),
  /** Matches the catalogs held before the configured match bound was applied. */
  matchedTotal: z.number().int().nonnegative(),
  matchesTruncated: z.boolean(),
}).strict()

/** The canonical result value one settled call returns. */
export type TaoluMrResult = z.infer<typeof resultSchema>

/** One source stamp as a result reports it. */
export type TaoluMrSourceStamp = z.infer<typeof sourceStampSchema>

/** One candidate outcome GWAS entry as a result reports it. */
export type TaoluMrMatch = z.infer<typeof matchSchema>

/** The status of one settled call. */
export type TaoluMrResultStatus = z.infer<typeof statusSchema>

/** The licensing status one row reports. */
export type TaoluMrLicenseStatus = z.infer<typeof licenseStatusSchema>

/** The searchable text field a match came from. */
export type TaoluMrMatchedField = z.infer<typeof matchedFieldSchema>

/**
 * The durable status of a run as the `taoluMr` projection stores it.
 *
 * It keeps the envelope's own settlement for the three readings a client
 * presents distinctly — `no_match` and `need_english_query` are answers, not
 * failures — and folds `catalog_summary` and `matches` into `completed`.
 */
export const durableStatusSchema = z.enum(['completed', 'no_match', 'need_english_query', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'need_english_query', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One MR run as the durable record carries it.
 *
 * `result` is optional because one closed object covers all states: a running
 * or thrown-failure run carries none.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    query: z.string().max(WIRE_BOUNDS.requestField),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: resultSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One MR run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluMr` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_MR_TOOL_NAME),
  metaVersion: z.literal(TAOLU_MR_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluMr` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
