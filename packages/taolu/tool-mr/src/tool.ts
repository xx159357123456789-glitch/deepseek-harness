/**
 * The `taolu_mr_catalog_search` tool: one bounded run that reads the three
 * configured MR outcome catalogs and scans them for one disease or phenotype
 * keyword, or reports the catalogs themselves when no keyword is given.
 *
 * The tool is the only caller of the catalog reader. It owns the run's status:
 * `matches` and `no_match` are scan outcomes, `need_english_query` is the
 * explicit CJK-language response that never reads as "no data", and
 * `catalog_summary` is the keyword-free count report. Every failure except
 * caller cancellation is returned as a stable code.
 * @module @deepseek-ai/dsh-tool-mr/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import { catalogPolicy, type CatalogRead } from './catalog.ts'
import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from './constants.ts'
import { TaoluMrError, type TaoluMrErrorCode } from './errors.ts'
import { containsCjk, normalizeTerm, scanRows } from './match.ts'
import { buildResult } from './result.ts'
import type { TaoluMrConfig } from './types.ts'
import { resultSchema, type TaoluMrResult, WIRE_BOUNDS } from './wire.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type TaoluMrOutcome =
  | { kind: 'settled'; result: TaoluMrResult }
  | { kind: 'failure'; code: TaoluMrErrorCode; message: string }

/** A catalog reader the tool reads through; specs supply a fixture implementation. */
export type CatalogReader = (policy: ReturnType<typeof catalogPolicy>) => Promise<CatalogRead>

/** Everything one run needs beyond its request. */
export interface RunCatalogSearchDeps {
  /** Reads the configured catalogs. */
  readCatalog: CatalogReader
  /** Validated deployment configuration. */
  config: TaoluMrConfig
}

/**
 * Run one catalog search, locally or through the configured gateway.
 *
 * With a non-empty `gatewayUrl` the run goes through the gateway endpoint;
 * otherwise the configured catalogs are read in place.
 *
 * Every failure this capability can produce is returned as a stable code
 * rather than thrown, except caller cancellation: an aborted call must reach
 * the tool registry as an abort so it settles with the registry's own
 * cancellation identity.
 * @param request - the query exactly as the model supplied it, or `undefined`
 * for the keyword-free catalog summary.
 * @param deps - the catalog reader and configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runCatalogSearch(
  request: string | undefined,
  deps: RunCatalogSearchDeps,
  signal: AbortSignal,
): Promise<TaoluMrOutcome> {
  const query = request?.trim() ?? ''
  if (query.length > deps.config.maxQueryChars) {
    return failure('INVALID_INPUT', `the query must be at most ${String(deps.config.maxQueryChars)} characters`)
  }
  assertNotAborted(signal)
  // Gateway mode: every run goes through the gateway endpoint; the local
  // reader below is never reached, and the gateway owns catalog reading.
  if ((deps.config.gatewayUrl ?? '').trim() !== '') {
    return runGatewaySearch(query, deps.config, signal)
  }
  let catalog: CatalogRead
  try {
    catalog = await deps.readCatalog(catalogPolicy(deps.config))
  } catch (error: unknown) {
    return fromThrown(error)
  }
  assertNotAborted(signal)
  const queriedAt = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z')
  // A CJK query can only scan an English-language catalog to zero, so the run
  // asks for an English name instead — with the catalogs' own counts attached,
  // so the response can never be read as "the catalogs hold nothing".
  if (query !== '' && containsCjk(query)) {
    return {
      kind: 'settled',
      result: buildResult({
        status: 'need_english_query',
        query,
        sources: catalog.stamps,
        matches: [],
        matchedTotal: 0,
        matchesTruncated: false,
        queriedAt,
      }),
    }
  }
  if (query === '') {
    return {
      kind: 'settled',
      result: buildResult({
        status: 'catalog_summary',
        query: null,
        sources: catalog.stamps,
        matches: [],
        matchedTotal: 0,
        matchesTruncated: false,
        queriedAt,
      }),
    }
  }
  const { matches, matchedTotal } = scanRows(normalizeTerm(query), catalog.rows, deps.config.maxMatches)
  return {
    kind: 'settled',
    result: buildResult({
      status: matches.length === 0 ? 'no_match' : 'matches',
      query,
      sources: catalog.stamps,
      matches,
      matchedTotal,
      matchesTruncated: matchedTotal > matches.length,
      queriedAt,
    }),
  }
}

/** One settled failure envelope with no evidence. */
function failure(code: TaoluMrErrorCode, message: string): TaoluMrOutcome {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome. */
function fromThrown(error: unknown): TaoluMrOutcome {
  if (error instanceof TaoluMrError) return failure(error.code, error.message)
  const message = error instanceof Error ? error.message : String(error)
  return failure('INVALID_CATALOG', message)
}

/** Whether a JSON-style value is a plain string-keyed object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The gateway's own error envelope: `{ error, code }` on any non-200. */
const GATEWAY_ERROR_BUDGET = WIRE_BOUNDS.errorMessage

/**
 * The message one non-200 gateway response reports: the gateway's own
 * `{ error, code }` detail when the body carries it, else the body verbatim,
 * held to the wire budget a durable failure message must fit.
 */
function gatewayFailureMessage(status: number, bodyText: string): string {
  let detail = bodyText
  try {
    const parsed: unknown = JSON.parse(bodyText)
    if (isRecord(parsed) && typeof parsed['error'] === 'string') {
      const code = typeof parsed['code'] === 'string' ? parsed['code'] : ''
      detail = code === '' ? parsed['error'] : `${parsed['error']} (${code})`
    }
  } catch {
    // bodyText is not the gateway's JSON error envelope; report it verbatim.
  }
  return `the gateway responded ${String(status)}: ${detail}`.slice(0, GATEWAY_ERROR_BUDGET)
}

/**
 * Run one search through the gateway's `GET /api/mr/search?q=` endpoint.
 *
 * The request carries the caller's abort signal and a timeout of
 * `gatewayRequestTimeoutMs`; the gateway's 200 body is this tool's own result
 * plus the two gateway-only fields `results` and `totalCatalogRows`, which are
 * stripped here so the returned value is exactly the wire-validated result.
 * @param query - the trimmed query; empty means the catalog-summary call.
 * @param config - a configuration whose `gatewayUrl` is non-empty.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's result as a settled outcome, or `GATEWAY_ERROR`.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runGatewaySearch(query: string, config: TaoluMrConfig, signal: AbortSignal): Promise<TaoluMrOutcome> {
  const base = (config.gatewayUrl ?? '').trim().replace(/\/+$/u, '')
  const url = `${base}/api/mr/search?q=${encodeURIComponent(query)}`
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 150000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const forwardAbort = (): void => controller.abort()
  signal.addEventListener('abort', forwardAbort, { once: true })
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } })
    const bodyText = await response.text()
    if (!response.ok) return failure('GATEWAY_ERROR', gatewayFailureMessage(response.status, bodyText))
    let body: unknown = bodyText
    try {
      body = JSON.parse(bodyText)
    } catch {
      // bodyText is not JSON; the schema parse below reports it.
    }
    let candidate: unknown = body
    if (isRecord(body)) {
      const { results: _results, totalCatalogRows: _totalCatalogRows, ...rest } = body
      candidate = rest
    }
    const parsed = resultSchema.safeParse(candidate)
    if (!parsed.success) {
      return failure('GATEWAY_ERROR', 'the gateway response did not carry a readable catalog-search result')
    }
    return { kind: 'settled', result: parsed.data }
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    const message = error instanceof Error ? error.message : String(error)
    return failure('GATEWAY_ERROR', `the gateway request failed: ${message}`.slice(0, GATEWAY_ERROR_BUDGET))
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the MR catalog search call was cancelled', 'AbortError')
}

/**
 * Throw the registry's cancellation identity when the caller has aborted.
 * Checked again after every await: the signal can flip while the catalogs read.
 * @param signal - the caller's cancellation signal.
 */
function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError()
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so a caller can correlate them with
 * the call; only cancellation throws, because the registry owns that terminal
 * identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluMrError} for a failure outcome, carrying its stable code.
 */
export function valueOrThrow(outcome: TaoluMrOutcome): TaoluMrResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluMrError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the query.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluMrCall(args: { query?: string }): GenericCallView {
  const query = args.query ?? ''
  return { card: 'generic', title: query === '' ? 'MR outcome catalogs' : query, kind: 'search', rawInput: query }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluMrResult(_args: { query?: string }, result: ToolResult): GenericCallView | undefined {
  const meta = mrMetaFromResult(result)
  if (meta === undefined) return undefined
  // The validated envelope always carries its conclusion; no fallback exists.
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/**
 * The model-facing text of one result: the conclusion, the per-source count
 * report with its SHA-256 and modification time, every match with its
 * provenance and licensing status, and the limitations. Only facts the run
 * actually holds are printed.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluMrResult): string {
  const lines = [value.conclusion, '', `Searched at ${value.queriedAt}.`, '', 'Sources:']
  for (const source of value.sources) {
    lines.push(`- ${source.file} (${source.source}, sheet ${source.sheet}): ${String(source.totalDataRows)} data rows, `
      + `${String(source.byteSize)} bytes, sha256 ${source.sha256}, modified ${source.modifiedAt}`
      + (source.rowsTruncated ? `, read bound applied (${String(source.rowsRead)} rows examined)` : ''))
  }
  if (value.matches.length > 0) {
    lines.push('', 'Matches:')
    for (const match of value.matches) {
      lines.push(`- [${match.source}] ${match.accession} — ${match.phenotype}`
        + ` (population: ${match.population ?? 'not in catalog'}; sample size: ${match.sampleSize === null ? 'not in catalog' : String(match.sampleSize)};`
        + ` license: ${match.licenseStatus}; matched by ${match.matchedField}; ${match.file} ${match.sheet} row ${String(match.rowNumber)})`)
    }
  }
  lines.push('', 'Limitations:')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}

/** One evidence entry as the output schema declares it. */
const matchEntrySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    source: { type: 'string', required: true, enum: ['ukb', 'ebi', 'finngen'] },
    file: { type: 'string', required: true },
    sheet: { type: 'string', required: true },
    rowNumber: { type: 'integer', required: true },
    accession: { type: 'string', required: true },
    phenotype: { type: 'string', required: true },
    title: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    population: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    sampleSize: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
    licenseStatus: {
      type: 'string',
      required: true,
      enum: ['cc0-agreed', 'cc0-not-agreed', 'undeclared', 'unknown'],
    },
    matchedField: { type: 'string', required: true, enum: ['accession', 'phenotype', 'efoTrait'] },
  },
} as const

/** One source's count report as the output schema declares it. */
const sourceStampSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    source: { type: 'string', required: true, enum: ['ukb', 'ebi', 'finngen'] },
    file: { type: 'string', required: true },
    sha256: { type: 'string', required: true },
    modifiedAt: { type: 'string', required: true },
    byteSize: { type: 'integer', required: true },
    sheet: { type: 'string', required: true },
    totalDataRows: { type: 'integer', required: true },
    rowsRead: { type: 'integer', required: true },
    rowsTruncated: { type: 'boolean', required: true },
    rowsWithoutAccession: { type: 'integer', required: true },
    license: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        columnPresent: { type: 'boolean', required: true },
        agreed: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
        notAgreed: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
        undeclared: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
      },
    },
  },
} as const

/**
 * The output schema of one settled run. The schema requires the envelope
 * fields every status carries, so a body that forgot one fails at the
 * registry instead of returning a value a reader would have to interpret.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['catalog_summary', 'matches', 'no_match', 'need_english_query'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_MR_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_MR_TOOL_NAME },
    queriedAt: { type: 'string', required: true },
    query: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    sources: { type: 'array', required: true, items: sourceStampSchema },
    matches: { type: 'array', required: true, items: matchEntrySchema },
    matchedTotal: { type: 'integer', required: true },
    matchesTruncated: { type: 'boolean', required: true },
  },
} as const

/**
 * Register the `taolu_mr_catalog_search` tool.
 *
 * The body reads the catalogs on every call, so activation does not block on
 * the files and a source replaced afterwards is read through its new version.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the catalog reader.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluMrTool(
  ctx: Context,
  config: TaoluMrConfig,
  deps: { readCatalog: CatalogReader },
): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_MR_TOOL_NAME,
    description: 'Search three configured MR outcome catalogs (UKB phenotypes, EBI GWAS Catalog entries, Finngen R12 '
      + 'phenotypes) for candidate outcome GWAS entries by English disease or phenotype keyword, or report the catalogs\' '
      + 'row counts when no keyword is given. Each match carries its accession, phenotype, population and sample size where '
      + 'the catalog holds them, its stored CC0 licensing status, and its file/sheet/row provenance; every result carries '
      + 'each source file\'s SHA-256 and modification time and the search time. The tool never runs an MR analysis, never '
      + 'validates instrumental variables, and never returns causal estimates; a Chinese query returns a request for the '
      + 'English name rather than a scan.',
    parameters: {
      query: {
        // Optional by the `required` field's absence: the compiler rejects a
        // present `required: false`, and omitting the query is the summary call.
        type: 'string',
        description: `English disease or phenotype keyword, at most ${String(config.maxQueryChars)} characters. `
          + 'Omit to get the catalog summary. Text containing Chinese characters is not scanned; the result asks for the English name.',
      },
    },
    output: {
      // The registry validates the body against `outputSchema` before render,
      // so a value here is already canonical; the zod schema in `./wire` is
      // the reading side (`mrResultMeta`) and the specs' drift check.
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => value,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const outcome = await runCatalogSearch(args.query, { readCatalog: deps.readCatalog, config }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // specs drive a value of each status through `resultSchema`, so a drift
      // between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluMrCall,
    presentResult: (args, result) => presentTaoluMrResult(args, result),
  }))
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function mrResultMeta(meta: unknown): TaoluMrResult | undefined {
  const parsed = resultSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for a
 * failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
function mrMetaFromResult(result: ToolResult): TaoluMrResult | undefined {
  return result.isError ? undefined : mrResultMeta(result.meta)
}
