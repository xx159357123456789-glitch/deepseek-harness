/**
 * The GBD result card's reading of one settled tool call.
 *
 * The card reads the durable `tool/result` metadata the Host wrote, never the
 * `taoluGbd` projection: that projection keeps one `latest` record, so a card
 * for an earlier run would present a later run's conclusion. Everything here
 * comes from the block the conversation fold froze for one call — the request
 * it names and the envelope it carries — and a payload this reader cannot
 * narrow is reported as unreadable rather than presented in part.
 *
 * Four literals mirror Host-side facts the browser half cannot import:
 * {@link TOOL_NAME}, {@link META_VERSION}, {@link TOOL_FAILED}, and
 * {@link RESULT_UNREADABLE}. A spec drives the Host fold and the Host producer
 * to pin each one, so a Host-side rename fails that spec instead of shipping a
 * client that silently misreads every result.
 * @module
 */

import type {
  TaoluGbdArticle, TaoluGbdEvidenceRow, TaoluGbdPresentedStatus, TaoluGbdQueryRecord,
  TaoluGbdReadingScope, TaoluGbdStatus,
} from '@deepseek-ai/dsh-tool-gbd/types'
import type { TaoluResearchKey } from './locales.ts'

/** The wire Tool name whose result envelope this reader accepts. */
export const TOOL_NAME = 'taolu_gbd_feasibility'

/**
 * The envelope version this reader accepts.
 *
 * The Host refuses an envelope whose version differs, and so does this reader:
 * a payload written by another build is reported as unreadable instead of being
 * read with today's field meanings.
 */
export const META_VERSION = 1

/**
 * The code the Host fold reports for a failure that carries no error identity.
 *
 * `TaoluGbdError` extends `Error` rather than the Harness error base, so the
 * registry attaches no `errorInfo` and the loop writes the result event with no
 * `error` field at all; `gbdStatusFromFailure(undefined)` falls back to this
 * code. It is the dominant GBD failure path.
 */
export const TOOL_FAILED = 'TOOL_FAILED'

/** The code the Host fold reports for a successful result whose metadata it cannot read. */
export const RESULT_UNREADABLE = 'RESULT_UNREADABLE'

/** The code a readable envelope names when it reports a failure without one. */
const UNKNOWN_CODE = 'UNKNOWN'

/** The abort codes the tool registry substitutes for a call the caller cancelled. */
const CANCELLED_CODES = ['ABORTED', 'ABORTED_BEFORE_DISPATCH', 'CANCELLED']

/** The code the conversation fold synthesizes for a call its Session stopped. */
const INTERRUPTED_CODE = 'interrupted'

/** The settlements a readable envelope may state; `running` never reaches a result. */
const SETTLED_STATUSES = ['completed', 'no_match', 'conditional', 'failed', 'cancelled'] as const

/** The literature scopes a record may claim. */
const READING_SCOPES: readonly TaoluGbdReadingScope[] = [
  'titles-abstracts', 'titles-only', 'search-result-count', 'none',
]

/** The literature scopes a query record may claim; `none` states that no query exists. */
const QUERY_READING_SCOPES = ['titles-abstracts', 'titles-only', 'search-result-count'] as const

/** The label fields a workbook row may have matched. */
const MATCH_FIELDS = ['label', 'nameZh', 'nameEn', 'nameEnAbbreviation'] as const

/** The settlements a readable envelope may state. */
export type GbdSettledStatus = Exclude<TaoluGbdStatus, 'running'>

/** What one settlement concludes: the record's own text, or the reason there is none. */
export type GbdConclusionReading =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'no_match' }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }
  | { readonly kind: 'none' }

/** One readable GBD record, as its envelope states it. */
export interface GbdResultRecord {
  /** The settlement the envelope states. */
  readonly status: GbdSettledStatus
  /** What that settlement concludes. */
  readonly conclusion: GbdConclusionReading
  /** The limits the record states; empty when it states none. */
  readonly limitations: readonly string[]
  /** The workbook evidence rows the run matched. */
  readonly sources: readonly TaoluGbdEvidenceRow[]
  /** The PubMed record, absent when the run issued no query. */
  readonly query: TaoluGbdQueryRecord | undefined
  /** The widest literature reading the record claims. */
  readonly readingScope: TaoluGbdReadingScope
}

/**
 * What one settled call presents.
 *
 * Every arm carries the request the call named, which is `undefined` when the
 * conversation window no longer holds the paired `tool/call`.
 */
export type GbdResultReading =
  | { readonly kind: 'result'; readonly topic: string | undefined; readonly record: GbdResultRecord }
  | { readonly kind: 'failed'; readonly topic: string | undefined; readonly code: string }
  | { readonly kind: 'cancelled'; readonly topic: string | undefined }
  | { readonly kind: 'stopped'; readonly topic: string | undefined }
  | { readonly kind: 'unreadable'; readonly topic: string | undefined }

/** The parts of one settled block this reading depends on. */
export interface GbdResultSource {
  /** Whether the durable result event reported an error. */
  readonly isError: boolean
  /** The durable error identity; absent when the failing error carried none. */
  readonly error?: { readonly name: string; readonly code: string } | undefined
  /** The opaque durable result metadata. */
  readonly meta?: unknown
  /** The paired call head, or `null` after window truncation. */
  readonly call: { readonly name: string; readonly argsRaw: string } | null
}

/** How wide a literature reading the card may claim for one scope. */
export const READING_SCOPE_KEYS = {
  'titles-abstracts': 'scope.titlesAbstracts',
  'titles-only': 'scope.titlesOnly',
  'search-result-count': 'scope.searchResultCount',
  none: 'scope.none',
} as const satisfies Record<TaoluGbdReadingScope, TaoluResearchKey>

/** The status each outcome arm presents. */
const OUTCOME_STATUS = {
  failed: 'failed',
  cancelled: 'cancelled',
  stopped: 'interrupted',
  unreadable: 'failed',
} as const satisfies Record<Exclude<GbdResultReading['kind'], 'result'>, TaoluGbdPresentedStatus>

/**
 * Read one settled block.
 * @param source - the settled block's error identity, metadata, and paired call.
 * @returns the record it carries, or the reason it presents none.
 */
export function gbdResultOf(source: GbdResultSource): GbdResultReading {
  const topic = topicOf(source.call)
  if (source.isError) return failureReading(source.error, topic)
  const record = recordOf(source.meta)
  return record === undefined
    ? { kind: 'unreadable', topic }
    : { kind: 'result', topic, record }
}

/**
 * The status one reading presents.
 * @param reading - the reading of a settled block.
 * @returns the presented status, which is the record's own for a readable envelope.
 */
export function readingStatusOf(reading: GbdResultReading): TaoluGbdPresentedStatus {
  return reading.kind === 'result' ? reading.record.status : OUTCOME_STATUS[reading.kind]
}

/**
 * The failure one settled error presents.
 * @param error - the durable error identity, or `undefined` when there is none.
 * @param topic - the request the settled call named.
 * @returns the cancelled, stopped, or failed reading for that identity.
 */
function failureReading(
  error: GbdResultSource['error'],
  topic: string | undefined,
): GbdResultReading {
  if (error === undefined) return { kind: 'failed', topic, code: TOOL_FAILED }
  if (CANCELLED_CODES.includes(error.code)) return { kind: 'cancelled', topic }
  if (error.code === INTERRUPTED_CODE) return { kind: 'stopped', topic }
  return { kind: 'failed', topic, code: error.code }
}

/**
 * The request one settled call named.
 *
 * The arguments are model-produced JSON, so only an object carrying the tool's
 * own request field names a request; a truncated payload names none.
 * @param call - the paired call head, or `null` after window truncation.
 * @returns the request text, or `undefined` when the block cannot name one.
 */
function topicOf(call: GbdResultSource['call']): string | undefined {
  if (call === null) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(call.argsRaw)
  } catch {
    // A truncated or non-JSON argument payload names no request; this module
    // parses no other model-produced text, so nothing else can reach the catch.
    return undefined
  }
  if (!isObject(parsed)) return undefined
  const { diseaseOrTopic } = parsed
  return typeof diseaseOrTopic === 'string' && diseaseOrTopic !== '' ? diseaseOrTopic : undefined
}

/**
 * Narrow one durable envelope to the record the card presents.
 *
 * Only the fields the card renders are read, and a present field of the wrong
 * type refuses the whole envelope: a payload this reader cannot read in full is
 * reported as unreadable rather than as a record that states less than it does.
 * @param meta - the opaque durable result metadata.
 * @returns the narrowed record, or `undefined` when the payload is not one.
 */
function recordOf(meta: unknown): GbdResultRecord | undefined {
  if (!isObject(meta)) return undefined
  const { tool, metaVersion, status, conclusion, limitations, sources, query, readingScope, error } = meta
  if (tool !== TOOL_NAME || metaVersion !== META_VERSION) return undefined
  if (conclusion !== undefined && typeof conclusion !== 'string') return undefined
  const settled = oneOf(SETTLED_STATUSES, status)
  const scope = oneOf(READING_SCOPES, readingScope)
  const lines = optionalList(limitations, textOf)
  const rows = optionalList(sources, evidenceRowOf)
  const record = optionalRecord(query, queryRecordOf)
  const failure = optionalRecord(error, failureIdentityOf)
  if (settled === undefined || scope === undefined) return undefined
  if (lines === null || rows === null || record === null || failure === null) return undefined
  return {
    status: settled,
    conclusion: conclusionOf(settled, conclusion, failure),
    limitations: lines ?? [],
    sources: rows ?? [],
    query: record,
    readingScope: scope,
  }
}

/**
 * What one readable settlement concludes.
 * @param status - the settlement the envelope states.
 * @param text - the record's own conclusion text, when it carries one.
 * @param failure - the failure identity a `failed` envelope carries.
 * @returns the conclusion reading.
 */
function conclusionOf(
  status: GbdSettledStatus,
  text: string | undefined,
  failure: { code: string; message: string } | undefined,
): GbdConclusionReading {
  if (status === 'no_match') return { kind: 'no_match' }
  if (status === 'failed') {
    return { kind: 'failed', code: failure?.code ?? UNKNOWN_CODE, message: failure?.message ?? '' }
  }
  if (text === undefined || text === '') return { kind: 'none' }
  return { kind: 'text', text }
}

/** Whether a durable value is a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** One string, or `undefined` when the value is not one. */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/** One member of a closed token set, or `undefined` when the value is not one. */
function oneOf<T extends string>(options: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' && (options as readonly string[]).includes(value)
    ? value as T
    : undefined
}

/**
 * Narrow one list, refusing the whole list when one member is malformed.
 * @param values - the opaque list value.
 * @param narrow - the member reader.
 * @returns the narrowed list, or `undefined` when any member is not one.
 */
function narrowedList<T>(values: unknown, narrow: (value: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(values)) return undefined
  const narrowed: T[] = []
  for (const value of values) {
    const item = narrow(value)
    if (item === undefined) return undefined
    narrowed.push(item)
  }
  return narrowed
}

/**
 * Read one optional record-valued field.
 * @param value - the field value.
 * @param narrow - the record reader.
 * @returns the narrowed record, `undefined` when absent, or `null` when malformed.
 */
function optionalRecord<T>(value: unknown, narrow: (value: unknown) => T | undefined): T | undefined | null {
  if (value === undefined) return undefined
  return narrow(value) ?? null
}

/**
 * Read one optional list-valued field.
 * @param value - the field value.
 * @param narrow - the member reader.
 * @returns the narrowed list, `undefined` when absent, or `null` when malformed.
 */
function optionalList<T>(value: unknown, narrow: (value: unknown) => T | undefined): T[] | undefined | null {
  if (value === undefined) return undefined
  return narrowedList(value, narrow) ?? null
}

/**
 * Narrow the failure identity a readable envelope carries.
 * @param value - the opaque `error` field.
 * @returns the identity, or `undefined` when it is not one.
 */
function failureIdentityOf(value: unknown): { code: string; message: string } | undefined {
  if (!isObject(value)) return undefined
  const { code, message } = value
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : undefined
}

/**
 * Narrow one evidence row.
 * @param value - the opaque row value.
 * @returns the row, or `undefined` when it is not one.
 */
function evidenceRowOf(value: unknown): TaoluGbdEvidenceRow | undefined {
  if (!isObject(value)) return undefined
  const { workbook, workbookModifiedAt, sheet, rowNumber, label, matchedField, matchType, cells } = value
  if (typeof workbook !== 'string' || typeof workbookModifiedAt !== 'string' || typeof sheet !== 'string') return undefined
  if (typeof rowNumber !== 'number' || !Number.isInteger(rowNumber) || rowNumber < 1) return undefined
  if (typeof label !== 'string' || matchType !== 'exact') return undefined
  const field = oneOf(MATCH_FIELDS, matchedField)
  const narrowed = narrowedList(cells, cellOf)
  if (field === undefined || narrowed === undefined) return undefined
  return {
    workbook,
    workbookModifiedAt,
    sheet,
    rowNumber,
    label,
    matchedField: field,
    matchType: 'exact',
    cells: narrowed,
  }
}

/**
 * Narrow one retained cell.
 * @param value - the opaque cell value.
 * @returns the cell, or `undefined` when it is not one.
 */
function cellOf(value: unknown): { column: string; value: string } | undefined {
  if (!isObject(value)) return undefined
  const { column, value: text } = value
  return typeof column === 'string' && typeof text === 'string' ? { column, value: text } : undefined
}

/**
 * Narrow one PubMed record.
 * @param value - the opaque record value.
 * @returns the record, or `undefined` when it is not one.
 */
function queryRecordOf(value: unknown): TaoluGbdQueryRecord | undefined {
  if (!isObject(value)) return undefined
  const {
    database, term, requestUrl, articlesRequestUrl, searchAttempts, articleAttempts, totalCount,
    pmidsTruncated, statusCode, retrievedAt, articles, articlesTruncated, readingScope, unavailableReason,
  } = value
  if (typeof database !== 'string' || typeof term !== 'string' || typeof requestUrl !== 'string') return undefined
  if (typeof searchAttempts !== 'number' || !Number.isInteger(searchAttempts)) return undefined
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode)) return undefined
  if (typeof pmidsTruncated !== 'boolean' || typeof articlesTruncated !== 'boolean') return undefined
  if (typeof retrievedAt !== 'string') return undefined
  if (articlesRequestUrl !== null && typeof articlesRequestUrl !== 'string') return undefined
  if (articleAttempts !== null && (typeof articleAttempts !== 'number' || !Number.isInteger(articleAttempts))) return undefined
  if (totalCount !== null && (typeof totalCount !== 'number' || !Number.isInteger(totalCount))) return undefined
  const scope = oneOf(QUERY_READING_SCOPES, readingScope)
  // A query that settled without a reason states `null`, and one whose reason is
  // malformed states nothing this reader can present: the two are different
  // facts, so `null` is the absent one and `undefined` is the refusal.
  const reason = unavailableReason === null || unavailableReason === undefined
    ? null
    : unavailableOf(unavailableReason)
  const rows = narrowedList(articles, articleOf)
  if (scope === undefined || reason === undefined || rows === undefined) return undefined
  return {
    database,
    term,
    requestUrl,
    articlesRequestUrl,
    searchAttempts,
    articleAttempts,
    totalCount,
    pmidsTruncated,
    statusCode,
    retrievedAt,
    articles: rows,
    articlesTruncated,
    readingScope: scope,
    unavailableReason: reason ?? null,
  }
}

/**
 * Narrow the reason one query was unavailable.
 * @param value - the opaque reason value.
 * @returns the reason, or `undefined` when it is not one.
 */
function unavailableOf(value: unknown): { code: string; message: string } | undefined {
  if (!isObject(value)) return undefined
  const { code, message } = value
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : undefined
}

/**
 * Narrow one article row.
 * @param value - the opaque article value.
 * @returns the article, or `undefined` when it is not one.
 */
function articleOf(value: unknown): TaoluGbdArticle | undefined {
  if (!isObject(value)) return undefined
  const { pmid, title, abstract, journal, publishedAt, abstractRead } = value
  if (typeof pmid !== 'string' || typeof title !== 'string' || typeof abstractRead !== 'boolean') return undefined
  if (abstract !== null && typeof abstract !== 'string') return undefined
  if (journal !== null && typeof journal !== 'string') return undefined
  if (publishedAt !== null && typeof publishedAt !== 'string') return undefined
  return {
    pmid,
    title,
    abstract,
    journal,
    publishedAt,
    abstractRead,
  }
}
