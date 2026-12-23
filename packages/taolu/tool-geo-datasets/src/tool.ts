/**
 * The `taolu_geo_dataset_search` tool: one bounded search over the deployed GEO
 * dataset index by disease terms and optional species, tissue, sequencing,
 * clinical, and prognosis filters.
 *
 * The tool owns the run's status: `matches` and `no_match` are search outcomes,
 * and every failure the capability can produce is returned as a stable code
 * rather than thrown, so a caller can correlate it with the call. The returned
 * record's `分组` text is shown verbatim, because the workbook registers group
 * composition as free text and nothing here counts samples.
 * @module @deepseek-ai/dsh-tool-geo-datasets/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import {
  GEO_SEQUENCING_TYPES,
  GEO_SPECIES,
  GEO_TERM_COVERAGE_LIMIT,
  GEO_TOOL_DESCRIPTION,
  GEO_TUMOR_TYPES,
  TAOLU_GEO_DATASET_META_VERSION,
  TAOLU_GEO_DATASET_TOOL_NAME,
} from './constants.ts'
import { isCuratedConfig, isRemoteConfig } from './config.ts'
import type { GeoCuratedIndex, GeoCuratedLimits } from './curated.ts'
import { TaoluGeoDatasetError, type TaoluGeoDatasetErrorCode } from './errors.ts'
import type { GeoLibraryIndex, GeoLibraryLimits } from './library.ts'
import { matchesFilters, mergeSelections, selectMatches } from './match.ts'
import { buildResult, renderResult } from './result.ts'
import type { TaoluGeoDatasetConfig, TaoluGeoDatasetFilters, GeoDatasetRecord } from './types.ts'
import { resultSchema, type TaoluGeoDatasetExecutableResult, type TaoluGeoDatasetResult } from './wire.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type GeoDatasetOutcome =
  | { kind: 'settled'; result: TaoluGeoDatasetExecutableResult }
  | { kind: 'failure'; code: TaoluGeoDatasetErrorCode; message: string }

/** The tool arguments as the model supplies them; every field is validated before use. */
export interface GeoDatasetArguments {
  /** The disease terms to match; required, and unknown until validation. */
  readonly diseaseTerms?: unknown
  /** One of `人`, `小鼠`, `大鼠`. */
  readonly species?: unknown
  /** A case-insensitive substring of the record's `组织来源` text. */
  readonly tissueKeyword?: unknown
  /** One `测序类型` vocabulary member. */
  readonly seqType?: unknown
  /** The record's complete `测序技术` text. */
  readonly seqTech?: unknown
  /** One of `肿瘤`, `非肿瘤`. */
  readonly tumorType?: unknown
  /** Whether the record must carry clinical information. */
  readonly hasClinical?: unknown
  /** Whether the record must carry prognosis information. */
  readonly hasPrognosis?: unknown
}

/** A library reader the tool reads through; specs supply a fixture implementation. */
export type GeoLibraryLoader = (path: string, limits: GeoLibraryLimits) => Promise<GeoLibraryIndex>

/** A curated-library reader the tool reads through; specs supply a fixture implementation. */
export type GeoCuratedLoader = (path: string, limits: GeoCuratedLimits) => Promise<GeoCuratedIndex>

/** Everything one run needs beyond its request. */
export interface RunGeoDatasetSearchDeps {
  /** Reads and caches the configured index. */
  readonly loadLibrary: GeoLibraryLoader
  /** Reads and caches the configured curated library; consulted only while `curatedPath` is set. */
  readonly loadCurated?: GeoCuratedLoader | undefined
  /** Validated deployment configuration. */
  readonly config: TaoluGeoDatasetConfig
}

/** One request's terms and filters, after validation. */
export interface GeoValidatedRequest {
  /** The disease terms, trimmed, in request order. */
  readonly terms: string[]
  /** The filters the request stated, each absent when the model omitted it. */
  readonly filters: TaoluGeoDatasetFilters
}

/** The failure of a request field that cannot drive a search. */
function invalidInput(message: string): TaoluGeoDatasetError {
  return new TaoluGeoDatasetError('INVALID_INPUT', message)
}

/**
 * Read one optional filter value.
 * @param field - the request field's name, for the failure message.
 * @param value - the value as the model supplied it.
 * @param admitted - the values the field admits, or `undefined` for free text.
 * @returns the value, or `undefined` when the model omitted the filter.
 * @throws {TaoluGeoDatasetError} `INVALID_INPUT` when the value is not admitted text.
 */
function optionalFilter(field: string, value: unknown, admitted: readonly string[] | undefined): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw invalidInput(`${field} must be a string`)
  const trimmed = value.trim()
  if (trimmed === '') throw invalidInput(`${field} must not be blank`)
  if (admitted !== undefined && !admitted.includes(trimmed)) {
    throw invalidInput(`${field} must be one of ${admitted.join(', ')}, got ${trimmed}`)
  }
  return trimmed
}

/**
 * Read one optional boolean filter value.
 * @param field - the request field's name, for the failure message.
 * @param value - the value as the model supplied it.
 * @returns the value, or `undefined` when the model omitted the filter.
 * @throws {TaoluGeoDatasetError} `INVALID_INPUT` when the value is not a boolean.
 */
function optionalFlag(field: string, value: unknown): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw invalidInput(`${field} must be a boolean`)
  return value
}

/**
 * Validate one request against the configured term bounds.
 * @param request - the arguments as the model supplied them.
 * @param config - the validated deployment configuration.
 * @returns the trimmed terms and the resolved filters.
 * @throws {TaoluGeoDatasetError} `INVALID_INPUT` naming the field that cannot drive a search.
 */
export function validateRequest(request: GeoDatasetArguments, config: TaoluGeoDatasetConfig): GeoValidatedRequest {
  const supplied = request.diseaseTerms
  if (!Array.isArray(supplied)) throw invalidInput('diseaseTerms must be an array of disease terms')
  if (supplied.length === 0) throw invalidInput('diseaseTerms must carry at least one disease term')
  if (supplied.length > config.maxTerms) {
    throw invalidInput(`diseaseTerms must carry at most ${String(config.maxTerms)} terms, got ${String(supplied.length)}`)
  }
  const terms: string[] = []
  for (const entry of supplied) {
    if (typeof entry !== 'string') throw invalidInput('every diseaseTerms entry must be a string')
    const term = entry.trim()
    if (term === '') throw invalidInput('every diseaseTerms entry must not be blank')
    if (term.length > config.maxTermChars) {
      throw invalidInput(`every diseaseTerms entry must be at most ${String(config.maxTermChars)} characters`)
    }
    terms.push(term)
  }
  const species = optionalFilter('species', request.species, GEO_SPECIES)
  const tissueKeyword = optionalFilter('tissueKeyword', request.tissueKeyword, undefined)
  const seqType = optionalFilter('seqType', request.seqType, GEO_SEQUENCING_TYPES)
  const seqTech = optionalFilter('seqTech', request.seqTech, undefined)
  const tumorType = optionalFilter('tumorType', request.tumorType, GEO_TUMOR_TYPES)
  const hasClinical = optionalFlag('hasClinical', request.hasClinical)
  const hasPrognosis = optionalFlag('hasPrognosis', request.hasPrognosis)
  const filters: TaoluGeoDatasetFilters = {}
  if (species !== undefined) filters.species = species
  if (tissueKeyword !== undefined) filters.tissueKeyword = tissueKeyword
  if (seqType !== undefined) filters.seqType = seqType
  if (seqTech !== undefined) filters.seqTech = seqTech
  if (tumorType !== undefined) filters.tumorType = tumorType
  if (hasClinical !== undefined) filters.hasClinical = hasClinical
  if (hasPrognosis !== undefined) filters.hasPrognosis = hasPrognosis
  return { terms, filters }
}

/** The failure of one settled call that carried no result. */
function failure(code: TaoluGeoDatasetErrorCode, message: string): GeoDatasetOutcome {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome. */
function fromThrown(error: unknown): GeoDatasetOutcome {
  if (error instanceof TaoluGeoDatasetError) return failure(error.code, error.message)
  return failure('INVALID_LIBRARY', error instanceof Error ? error.message : String(error))
}

/**
 * Run one Geo dataset search.
 *
 * Filters are applied before the terms are scored, the ranked datasets are
 * deduplicated by GSE keeping the best relevance, and the result carries the
 * three truncation disclosures separately. A deployment that configured a
 * curated path has the curated selection lead the merged list, and the result
 * discloses the curated source beside the index one. A deployment without one
 * produces exactly the envelope the capability has always produced. Cancellation
 * is returned like every other failure, so the body stops without throwing and
 * the caller keeps one way to read an answer.
 * @param request - the arguments exactly as the model supplied them.
 * @param deps - the index reader, the curated reader, and the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 */
export async function runGeoDatasetSearch(
  request: GeoDatasetArguments,
  deps: RunGeoDatasetSearchDeps,
  signal: AbortSignal,
): Promise<GeoDatasetOutcome> {
  let validated: GeoValidatedRequest
  try {
    validated = validateRequest(request, deps.config)
  } catch (error: unknown) {
    return fromThrown(error)
  }
  if (signal.aborted) return cancelled()
  if (isRemoteConfig(deps.config)) return runRemoteGeoDatasetSearch(validated, deps.config, signal)
  const curatedEnabled = isCuratedConfig(deps.config)
  let curatedIndex: GeoCuratedIndex | undefined
  if (curatedEnabled) {
    if (deps.loadCurated === undefined) {
      return failure('INVALID_LIBRARY', 'the curated library path is configured but no curated reader is mounted')
    }
    try {
      curatedIndex = await deps.loadCurated((deps.config.curatedPath as string).trim(), {
        maxCuratedBytes: deps.config.maxCuratedBytes ?? 0,
        maxRecords: deps.config.maxRecords,
      })
    } catch (error: unknown) {
      return fromThrown(error)
    }
    if (signal.aborted) return cancelled()
  }
  let index: GeoLibraryIndex
  try {
    index = await deps.loadLibrary(deps.config.libraryPath, {
      maxLibraryBytes: deps.config.maxLibraryBytes,
      maxRecords: deps.config.maxRecords,
    })
  } catch (error: unknown) {
    return fromThrown(error)
  }
  if (signal.aborted) return cancelled()
  const eligible = (record: GeoDatasetRecord): boolean => matchesFilters(record, validated.filters)
  const limits = { maxMatches: deps.config.maxMatches, coverageLimit: GEO_TERM_COVERAGE_LIMIT }
  const curatedSelection = curatedIndex === undefined
    ? undefined
    : selectMatches(validated.terms, curatedIndex.records, curatedIndex.termIndex, eligible, limits)
  const selection = curatedSelection === undefined
    ? selectMatches(validated.terms, index.records, index.termIndex, eligible, limits)
    : mergeSelections(
      curatedSelection,
      selectMatches(validated.terms, index.records, index.termIndex, eligible, limits),
      deps.config.maxMatches,
    )
  try {
    const curatedGses = curatedSelection === undefined ? undefined : new Set(curatedSelection.allRanked.map(entry => entry.gse))
    return { kind: 'settled', result: buildResult({
      selection,
      index,
      ...curatedIndex === undefined || curatedGses === undefined ? {} : {
        curatedSource: {
          path: curatedIndex.path,
          bytes: curatedIndex.bytes,
          mtimeMs: curatedIndex.mtimeMs,
          sha256: curatedIndex.sha256,
          recordsRead: curatedIndex.records.length,
          skippedLines: curatedIndex.skippedLines,
          sourceTruncated: curatedIndex.sourceTruncated,
          curatedMatches: selection.ranked.filter(entry => curatedGses.has(entry.gse)).length,
        },
      },
    }) }
  } catch (error: unknown) {
    // The index parsed but holds a value the wire schema rejects, so the call
    // fails as a library defect rather than returning an unreadable payload.
    return fromThrown(error)
  }
}

/** The outcome of a call the caller aborted. */
function cancelled(): GeoDatasetOutcome {
  return failure('CANCELLED', 'the Geo dataset search call was cancelled')
}

/**
 * The search URL one remote run calls: the terms comma-joined under `q`, plus
 * every filter the request stated. `URLSearchParams` encodes both.
 * @param gatewayUrl - the configured gateway base URL, trailing slashes trimmed.
 * @param validated - the validated request.
 * @returns the absolute endpoint URL.
 */
function remoteSearchUrl(gatewayUrl: string, validated: GeoValidatedRequest): string {
  const base = gatewayUrl.trim().replace(/\/+$/u, '')
  const params = new URLSearchParams()
  params.set('q', validated.terms.join(','))
  const filters = validated.filters
  if (filters.species !== undefined) params.set('species', filters.species)
  if (filters.tissueKeyword !== undefined) params.set('tissueKeyword', filters.tissueKeyword)
  if (filters.seqType !== undefined) params.set('seqType', filters.seqType)
  if (filters.seqTech !== undefined) params.set('seqTech', filters.seqTech)
  if (filters.tumorType !== undefined) params.set('tumorType', filters.tumorType)
  if (filters.hasClinical !== undefined) params.set('hasClinical', String(filters.hasClinical))
  if (filters.hasPrognosis !== undefined) params.set('hasPrognosis', String(filters.hasPrognosis))
  return `${base}/api/geo-datasets/search?${params.toString()}`
}

/** One error message for a gateway answer this run cannot use. */
function gatewayFailure(message: string): GeoDatasetOutcome {
  return failure('GATEWAY_ERROR', `the GEO dataset gateway request failed: ${message}`)
}

/**
 * Run one Geo dataset search through the taolu gateway.
 *
 * The gateway runs the same search server-side and returns this package's own
 * result JSON, so the settled value crosses the same wire validation a local
 * result crosses. Every other answer — a non-200, a network failure, a payload
 * the wire schema refuses — settles as one stable `GATEWAY_ERROR` failure.
 * @param validated - the validated request.
 * @param config - the validated deployment configuration; its `gatewayUrl` is non-empty.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's settled result, or the failure that replaced it.
 */
async function runRemoteGeoDatasetSearch(
  validated: GeoValidatedRequest,
  config: TaoluGeoDatasetConfig,
  signal: AbortSignal,
): Promise<GeoDatasetOutcome> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.gatewayRequestTimeoutMs ?? 60_000)
  const abortWithCaller = () => controller.abort()
  signal.addEventListener('abort', abortWithCaller, { once: true })
  try {
    let response: Response
    try {
      response = await fetch(remoteSearchUrl(config.gatewayUrl ?? '', validated), { signal: controller.signal })
    } catch (error: unknown) {
      if (signal.aborted) return cancelled()
      return gatewayFailure(error instanceof Error ? error.message : String(error))
    }
    if (response.status !== 200) {
      const body: unknown = await response.json().catch(() => undefined)
      const detail = typeof body === 'object' && body !== null && 'error' in body
        && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `status ${String(response.status)}`
      return gatewayFailure(detail)
    }
    const payload: unknown = await response.json().catch(() => undefined)
    const parsed = resultSchema.safeParse(payload)
    if (!parsed.success) return gatewayFailure('the answer is not one readable Geo dataset result')
    // The gateway answered with this package's own wire-validated JSON; see the
    // executable-result note in ./wire for the exactOptionalPropertyTypes seam.
    return { kind: 'settled', result: parsed.data as TaoluGeoDatasetExecutableResult }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abortWithCaller)
  }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so a caller can correlate them with
 * the call; this is the one place they become the error identity a settled tool
 * result carries.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluGeoDatasetError} for a failure outcome, carrying its stable code.
 */
export function valueOrThrow(outcome: GeoDatasetOutcome): TaoluGeoDatasetExecutableResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluGeoDatasetError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the requested disease terms.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluGeoDatasetCall(args: { diseaseTerms?: readonly string[] }): GenericCallView {
  const terms = args.diseaseTerms ?? []
  return { card: 'generic', title: terms.join('、') || 'GEO datasets', kind: 'search', rawInput: terms.join('、') }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluGeoDatasetResult(_args: unknown, result: ToolResult): GenericCallView | undefined {
  const meta = geoDatasetResultMeta(result.isError ? undefined : result.meta)
  if (meta === undefined) return undefined
  return {
    card: 'generic',
    title: meta.conclusion,
    kind: 'search',
    rawInput: meta.datasets.map(dataset => dataset.gse).join(', '),
  }
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 * Malformed, foreign, or version-mismatched metadata returns `undefined`, so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function geoDatasetResultMeta(meta: unknown): TaoluGeoDatasetResult | undefined {
  const parsed = resultSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/** One returned dataset as the output schema declares it. */
const datasetSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    gse: { type: 'string', required: true },
    disease: { type: 'string', required: true },
    species: { type: 'array', items: { type: 'string' }, required: true },
    tissue: { type: 'string', required: true },
    tumorType: { type: 'string', required: true },
    seqTech: { type: 'string', required: true },
    seqType: { type: 'array', items: { type: 'string' }, required: true },
    hasClinical: { type: 'boolean', required: true },
    hasPrognosis: { type: 'boolean', required: true },
    groups: { type: 'string', required: true },
    groupsTruncated: { type: 'boolean', required: true },
    geoLink: { type: 'string', required: true },
    geo2rLink: { type: 'string', required: true },
    pubmedLink: { type: 'string', required: true },
    score: { type: 'integer', required: true },
    matchLevel: { type: 'integer', required: true },
    matchedTerms: { type: 'array', items: { type: 'string' }, required: true },
  },
} as const

/** One request term's count report as the output schema declares it. */
const termReportSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    term: { type: 'string', required: true },
    matched: { type: 'integer', required: true },
  },
} as const

/**
 * The output schema of one settled run. The registry validates the body against
 * it before render, so a value here is already canonical; the zod schema in
 * `./wire` is the reading side and the specs' drift check.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['matches', 'no_match'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_GEO_DATASET_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_GEO_DATASET_TOOL_NAME },
    conclusion: { type: 'string', required: true },
    datasets: { type: 'array', required: true, items: datasetSchema },
    totalMatched: { type: 'integer', required: true },
    matchTruncated: { type: 'boolean', required: true },
    sourceTruncated: { type: 'boolean', required: true },
    recordsTruncated: { type: 'integer', required: true },
    terms: { type: 'array', required: true, items: termReportSchema },
    provenance: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        path: { type: 'string', required: true },
        bytes: { type: 'integer', required: true },
        mtimeMs: { type: 'number', required: true },
        sha256: { type: 'string', required: true },
        recordsRead: { type: 'integer', required: true },
      },
    },
    // Present only while the deployment configured a curated path, so a search
    // without one produces the envelope the capability has always produced.
    curatedSource: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', required: true },
        bytes: { type: 'integer', required: true },
        mtimeMs: { type: 'number', required: true },
        sha256: { type: 'string', required: true },
        recordsRead: { type: 'integer', required: true },
        skippedLines: { type: 'integer', required: true },
        sourceTruncated: { type: 'boolean', required: true },
        curatedMatches: { type: 'integer', required: true },
      },
    },
  },
} as const

/**
 * Register the `taolu_geo_dataset_search` tool.
 *
 * The index is read on every call, so activation does not block on 132 MB and a
 * library replaced after activation is read through its new version.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the index reader.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluGeoDatasetTool(
  ctx: Context,
  config: TaoluGeoDatasetConfig,
  deps: { loadLibrary: GeoLibraryLoader; loadCurated?: GeoCuratedLoader | undefined },
): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_GEO_DATASET_TOOL_NAME,
    description: GEO_TOOL_DESCRIPTION,
    parameters: {
      diseaseTerms: {
        type: 'array',
        items: { type: 'string' },
        required: true,
        description: `疾病词条，1 到 ${String(config.maxTerms)} 个，每个不超过 ${String(config.maxTermChars)} 个字符。`,
      },
      species: {
        type: 'string',
        enum: GEO_SPECIES,
        description: '物种，取值：人、小鼠、大鼠。省略表示不限物种。',
      },
      tissueKeyword: {
        type: 'string',
        description: '组织来源关键词，按子串匹配（不区分大小写）。省略表示不限组织。',
      },
      seqType: {
        type: 'string',
        enum: GEO_SEQUENCING_TYPES,
        description: '测序类型，按完整分段精确匹配。省略表示不限测序类型。',
      },
      seqTech: {
        type: 'string',
        description: '测序技术，按登记值精确匹配。省略表示不限测序技术。',
      },
      tumorType: {
        type: 'string',
        enum: GEO_TUMOR_TYPES,
        description: '肿瘤或非肿瘤，按登记值精确匹配。省略表示不限。',
      },
      hasClinical: {
        type: 'boolean',
        description: '是否要求登记了临床信息。省略表示不限。',
      },
      hasPrognosis: {
        type: 'boolean',
        description: '是否要求登记了预后信息。省略表示不限。',
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => value,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const runDeps: RunGeoDatasetSearchDeps = deps.loadCurated === undefined
        ? { loadLibrary: deps.loadLibrary, config }
        : { loadLibrary: deps.loadLibrary, loadCurated: deps.loadCurated, config }
      const outcome = await runGeoDatasetSearch(args, runDeps, exec.signal)
      return valueOrThrow(outcome)
    },
    presentCall: args => presentTaoluGeoDatasetCall(args),
    presentResult: (args, result) => presentTaoluGeoDatasetResult(args, result),
  }))
}
