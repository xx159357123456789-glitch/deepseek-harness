/**
 * The `taolu_gbd_feasibility` tool: one bounded run that matches a request
 * against the configured classification workbook and verifies the match
 * through PubMed.
 *
 * The tool is the only caller of the workbook reader and the PubMed verifier.
 * It owns the run's status: `completed` requires an exact worksheet match and
 * an abstract-backed literature reading, `conditional` states an unresolved
 * verification, and `no_match` is a limited success about the configured
 * workbook alone.
 * @module @deepseek-ai/dsh-tool-gbd/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME } from './constants.ts'
import type {
  TaoluGbdConfig,
  TaoluGbdMatch,
  TaoluGbdQueryRecord,
  TaoluGbdProvenance,
  TaoluGbdReadingScope,
  TaoluGbdResult,
} from './types.ts'
import { TaoluGbdError, type TaoluGbdErrorCode } from './errors.ts'
import { DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS } from './config.ts'
import { matchRows } from './match.ts'
import { verifyWithPubmed } from './pubmed.ts'
import { gbdMetaFromResult, gbdMetaFromValue, type TaoluGbdSettledStatus } from './result.ts'
import type { TaoluGbdWorkbook, TaoluGbdWorkbookReadPolicy } from './workbook.ts'

/** A run that settled with a record, or with the stable failure that replaced it. */
export type TaoluGbdOutcome =
  | { kind: 'settled'; result: TaoluGbdResult }
  | { kind: 'failure'; code: TaoluGbdErrorCode; message: string }

/** A workbook reader the tool reads through; specs supply a fixture implementation. */
export type WorkbookReader = (policy: TaoluGbdWorkbookReadPolicy) => Promise<TaoluGbdWorkbook>

/** Everything one run needs beyond its request. */
export interface RunFeasibilityDeps {
  /** The `ctx.web` runtime the PubMed verifier fetches through. */
  web: WebRuntime
  /** Reads the configured workbook. */
  readWorkbook: WorkbookReader
  /** Validated deployment configuration. */
  config: TaoluGbdConfig
}

/**
 * Run one feasibility check.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity and never rewrites a previous terminal record.
 * @param request - the request text exactly as the model supplied it.
 * @param deps - the web runtime, workbook reader, and configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runFeasibility(
  request: string,
  deps: RunFeasibilityDeps,
  signal: AbortSignal,
): Promise<TaoluGbdOutcome> {
  const { config } = deps
  const topic = request.trim()
  if (topic.length === 0) return failure('INVALID_INPUT', 'the disease or topic must be a non-empty string')
  if (topic.length > config.maxQueryChars) {
    return failure('INVALID_INPUT', `the disease or topic must be at most ${String(config.maxQueryChars)} characters`)
  }
  if (signal.aborted) throw abortError()
  const gatewayUrl = (config.gatewayUrl ?? '').trim()
  if (gatewayUrl !== '') return await runThroughGateway(topic, gatewayUrl, config, signal)
  let workbook: TaoluGbdWorkbook
  try {
    workbook = await deps.readWorkbook(readPolicy(config))
  } catch (error: unknown) {
    return fromThrown(error)
  }
  if (signal.aborted) throw abortError()
  let matches: TaoluGbdMatch[]
  try {
    matches = matchRows(
      topic,
      { workbook: workbook.workbook, modifiedAt: workbook.modifiedAt, sheet: workbook.sheet },
      workbook.rows,
      config.maxMatchCandidates,
    )
  } catch (error: unknown) {
    return fromThrown(error)
  }
  if (matches.length === 0) return { kind: 'settled', result: noMatch(topic, workbook) }
  // A settled table reading always reports the row it matched; the empty case
  // returned above as `no_match`.
  const first = matches[0] as TaoluGbdMatch

  const verified = await verifyWithPubmed(deps.web, topic, config, signal)
  const baseLimitations = tableLimitations(workbook)
  if (verified.kind === 'unavailable') {
    return {
      kind: 'settled',
      result: tableResult(topic, workbook, matches, first, {
        status: 'conditional',
        readingScope: 'none',
        queries: [],
        limitations: [
          ...baseLimitations,
          `PubMed was unavailable (${verified.reason.code}), so no literature verification was obtained.`,
        ],
      }),
    }
  }
  const query = verified.record
  // The reading scope decides the status: an abstract-backed reading completes
  // the verification, and every narrower reading states what it did not reach.
  if (query.readingScope === 'titles-abstracts') {
    return {
      kind: 'settled',
      result: tableResult(topic, workbook, matches, first, {
        status: 'completed',
        readingScope: 'titles-abstracts',
        queries: [query],
        limitations: baseLimitations,
      }),
    }
  }
  return {
    kind: 'settled',
    result: tableResult(topic, workbook, matches, first, {
      status: 'conditional',
      readingScope: query.readingScope,
      queries: [query],
      limitations: [...baseLimitations, unresolvedReadingLimitation(query)],
    }),
  }
}

/**
 * Run one feasibility check through the remote-mode gateway.
 *
 * The gateway executes this same package's `runFeasibility` server-side, so a
 * 200 body is the settled result JSON verbatim and a non-200 body is
 * `{ error, code }`. Both the gateway timeout and the caller's signal abort
 * the one fetch; an aborted caller still surfaces as caller cancellation.
 * @param topic - the validated, trimmed request text.
 * @param gatewayUrl - the non-blank gateway base URL.
 * @param config - validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's settled record, or the `GATEWAY_ERROR` failure.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runThroughGateway(
  topic: string,
  gatewayUrl: string,
  config: TaoluGbdConfig,
  signal: AbortSignal,
): Promise<TaoluGbdOutcome> {
  const timeoutMs = config.gatewayRequestTimeoutMs ?? DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS
  const url = `${gatewayUrl.replace(/\/+$/u, '')}/api/gbd/check?q=${encodeURIComponent(topic)}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const forwardAbort = (): void => { controller.abort() }
  signal.addEventListener('abort', forwardAbort, { once: true })
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (response.status !== 200) {
      const body: unknown = await response.json().catch(() => null)
      const reason = body !== null && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${String(response.status)}`
      return failure('GATEWAY_ERROR', `the taolu gateway answered ${String(response.status)} for this check: ${reason}`)
    }
    return { kind: 'settled', result: await response.json() as TaoluGbdResult }
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    const message = error instanceof Error ? error.message : String(error)
    return failure('GATEWAY_ERROR', `the taolu gateway request did not settle: ${message}`)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

/** The workbook read policy one configuration describes. */
function readPolicy(config: TaoluGbdConfig): TaoluGbdWorkbookReadPolicy {
  return {
    dataPath: config.dataPath,
    maxWorkbookBytes: config.maxWorkbookBytes,
    maxWorkbookRows: config.maxWorkbookRows,
    maxRowColumns: config.maxRowColumns,
    maxCellChars: config.maxCellChars,
  }
}

/** One settled failure envelope with no evidence. */
function failure(code: TaoluGbdErrorCode, message: string): TaoluGbdOutcome {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome. */
function fromThrown(error: unknown): TaoluGbdOutcome {
  if (error instanceof TaoluGbdError) return failure(error.code, error.message)
  const message = error instanceof Error ? error.message : String(error)
  return failure('INVALID_WORKBOOK', message)
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the GBD feasibility call was cancelled', 'AbortError')
}

/**
 * What no run of this capability can establish, whatever it matched. These
 * limitations are a statement about the configured source, not a measurement,
 * so they accompany every table reading.
 * @param workbook - the workbook the run read.
 * @returns the standing limitation list.
 */
function tableLimitations(workbook: TaoluGbdWorkbook): string[] {
  return [
    `The configured workbook ${workbook.workbook} (${workbook.sheet}) classifies diseases and risk factors only; it holds no country, year, age, sex, incidence, mortality, or DALY values.`,
    'Matching is exact after normalization: partial, prefix, and substring labels are not matches.',
    ...workbook.rowsTruncated
      ? ['Only the first rows of the worksheet were read; the source declares more rows than the configured bound.']
      : [],
  ]
}

/**
 * The limitation that states why a literature reading did not complete.
 *
 * The record's own scope decides the phrasing. Two scopes never reach here: the
 * caller returns the completed record before this, and a query record whose
 * reading did not run reports the search-response scope instead, so neither an
 * abstract reading nor `none` is among the values this reads.
 * @param query - the settled query record this run obtained.
 * @returns the limitation naming what the run did not establish.
 */
function unresolvedReadingLimitation(query: TaoluGbdQueryRecord): string {
  const reported = query.totalCount === null
    ? 'PubMed reported matching records'
    : `PubMed reported ${String(query.totalCount)} matching records`
  // An unresolved reading is one of two things: the article step did not
  // settle, or the step did settle and read a narrower scope than an abstract.
  if (query.unavailableReason !== null) {
    return `${reported}, but the article request did not settle (${query.unavailableReason.code}), so no article was read.`
  }
  if (query.readingScope === 'titles-only') {
    return 'PubMed returned article records without abstracts, so no abstract-level literature verification was obtained.'
  }
  return `${reported} without reading an article, so the count is an index result rather than a literature verification.`
}

/** A settled record carrying table evidence and an explicit verification state. */
function tableResult(
  topic: string,
  workbook: TaoluGbdWorkbook,
  matches: TaoluGbdMatch[],
  first: TaoluGbdMatch,
  settled: {
    status: Extract<TaoluGbdSettledStatus, 'completed' | 'conditional'>
    readingScope: TaoluGbdReadingScope
    queries: TaoluGbdQueryRecord[]
    limitations: string[]
  },
): TaoluGbdResult {
  const provenance = ` at ${first.sheet} row ${String(first.rowNumber)} (${first.matchedField})`
  const abstracts = (settled.queries.at(-1)?.articles ?? []).filter(article => article.abstractRead).length
  const conclusion = settled.status === 'completed'
    ? `Workbook ${workbook.workbook} holds an exact match for "${topic}"${provenance}, and PubMed verified ${String(abstracts)} matching ${abstracts === 1 ? 'article' : 'articles'} for this topic with a GBD title/abstract term.`
    : `Workbook ${workbook.workbook} holds an exact match for "${topic}"${provenance}. The literature verification is unresolved, so this run does not establish a GBD literature base for the topic.`
  return {
    status: settled.status,
    metaVersion: TAOLU_GBD_META_VERSION,
    tool: TAOLU_GBD_TOOL_NAME,
    conclusion,
    limitations: settled.limitations,
    matches,
    ...settled.queries.length === 0 ? {} : { queries: settled.queries },
    readingScope: settled.readingScope,
    provenance: provenanceOf(topic, workbook, settled.queries.at(-1)?.retrievedAt),
  }
}

/**
 * The provenance block every settled result carries.
 * @param topic - the request text this run checked.
 * @param workbook - the workbook this run read.
 * @param queriedAt - the literature query's settle time, when one settled.
 * @returns the provenance block.
 */
function provenanceOf(topic: string, workbook: TaoluGbdWorkbook, queriedAt: string | undefined): TaoluGbdProvenance {
  return {
    sourceId: workbook.workbook,
    query: topic,
    queriedAt: queriedAt ?? workbook.modifiedAt,
    dataVersion: workbook.modifiedAt,
    toolName: TAOLU_GBD_TOOL_NAME,
  }
}

/** The limited result for a request the configured workbook does not carry. */
function noMatch(topic: string, workbook: TaoluGbdWorkbook): TaoluGbdResult {
  return {
    status: 'no_match',
    metaVersion: TAOLU_GBD_META_VERSION,
    tool: TAOLU_GBD_TOOL_NAME,
    conclusion: `The configured workbook ${workbook.workbook} has no verified exact match for "${topic}". This states only that this workbook does not list the request as its own entry.`,
    limitations: [
      `Workbook ${workbook.workbook} (${workbook.sheet}) holds ${String(workbook.rows.length)} read rows; a different spelling, translation, or a broader or narrower entry may still exist in the sheet.`,
      'This result makes no claim about global GBD coverage or about any GBD estimate for the topic.',
      ...tableLimitations(workbook),
    ],
    readingScope: 'none',
    provenance: provenanceOf(topic, workbook, undefined),
  }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so the projection can correlate them
 * with the call; only cancellation throws, because the registry owns that
 * terminal identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluGbdError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: TaoluGbdOutcome): TaoluGbdResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluGbdError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the request.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluGbdCall(args: { diseaseOrTopic: string }): GenericCallView {
  return { card: 'generic', title: args.diseaseOrTopic, kind: 'search', rawInput: args.diseaseOrTopic }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluGbdResult(_args: { diseaseOrTopic: string }, result: ToolResult): GenericCallView | undefined {
  const meta = gbdMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion ?? `GBD feasibility: ${meta.status}`, kind: 'search' }
}

/** One evidence row as the output schema declares it. */
const evidenceRowSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    workbook: { type: 'string', required: true },
    workbookModifiedAt: { type: 'string', required: true },
    sheet: { type: 'string', required: true },
    rowNumber: { type: 'integer', required: true },
    label: { type: 'string', required: true },
    matchedField: { type: 'string', required: true, enum: ['label', 'nameZh', 'nameEn', 'nameEnAbbreviation'] },
    matchType: { type: 'string', required: true, const: 'exact' },
    cells: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          column: { type: 'string', required: true },
          value: { type: 'string', required: true },
        },
      },
    },
  },
} as const

/**
 * One article as the output schema declares it.
 *
 * `abstract`, `journal`, and `publishedAt` are required-and-nullable: the same
 * envelope is persisted on `tool/result.meta`, the reader writes a present
 * `null` for a field PubMed did not return, and `null` — unlike an explicit
 * `undefined` — survives the lossless-JSON check `Session.append` applies.
 */
const articleSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    pmid: { type: 'string', required: true },
    title: { type: 'string', required: true },
    abstract: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    journal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    publishedAt: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    abstractRead: { type: 'boolean', required: true },
  },
} as const

/**
 * One PubMed query record as the output schema declares it. A step field is
 * required-and-nullable when the step did not run or PubMed did not report it,
 * for the same durable reason as the article fields.
 */
const querySpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    database: { type: 'string', required: true },
    term: { type: 'string', required: true },
    requestUrl: { type: 'string', required: true },
    articlesRequestUrl: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    searchAttempts: { type: 'integer', required: true },
    articleAttempts: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
    totalCount: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
    pmidsTruncated: { type: 'boolean', required: true },
    statusCode: { type: 'integer', required: true },
    retrievedAt: { type: 'string', required: true },
    articles: { type: 'array', required: true, items: articleSpec },
    articlesTruncated: { type: 'boolean', required: true },
    readingScope: { type: 'string', required: true, enum: ['titles-abstracts', 'titles-only', 'search-result-count'] },
    unavailableReason: {
      required: true,
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            code: { type: 'string', required: true },
            message: { type: 'string', required: true },
          },
        },
        { type: 'null' },
      ],
    },
  },
} as const

/**
 * The output schema of one settled run.
 *
 * The status-specific fields are optional so one closed object covers every
 * legal terminal status, and `additionalProperties: false` rejects any field
 * this capability never produces. Which fields a status actually carries is
 * decided by the body (`tableResult` / `noMatch`) and pinned by the tool spec,
 * not restated as a schema branch TypeScript could not check against the
 * declared value type.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['completed', 'no_match', 'conditional'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_GBD_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_GBD_TOOL_NAME },
    // Every successful status carries a reading and its limits: the schema
    // requires both, so a body that forgot one fails at the registry instead of
    // returning a value a reader would have to interpret.
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    matches: { type: 'array', items: evidenceRowSchema },
    queries: { type: 'array', items: querySpec },
    readingScope: { type: 'string', required: true, enum: ['titles-abstracts', 'titles-only', 'search-result-count', 'none'] },
    provenance: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        sourceId: { type: 'string', required: true },
        query: { type: 'string', required: true },
        queriedAt: { type: 'string', required: true },
        dataVersion: { type: 'string', required: true },
        toolName: { type: 'string', required: true },
      },
    },
  },
} as const

/**
 * Register the `taolu_gbd_feasibility` tool.
 *
 * The body reads the workbook on every call, so activation does not block on
 * the file and a source replaced afterwards is read through its new version.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the web runtime and the workbook reader.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluGbdTool(
  ctx: Context,
  config: TaoluGbdConfig,
  deps: { web: WebRuntime; readWorkbook: WorkbookReader },
): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_GBD_TOOL_NAME,
    description: 'Check whether a disease or health topic is a verified entry in the configured GBD classification workbook and verify matching GBD literature through PubMed. Returns the workbook row provenance, the PubMed query record, the articles read, and the actual reading scope; it does not return incidence, mortality, or DALY values.',
    parameters: {
      diseaseOrTopic: {
        type: 'string',
        required: true,
        description: `Disease or research topic to check, at most ${String(config.maxQueryChars)} characters.`,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => gbdMetaFromValue(value) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { diseaseOrTopic: string }
      const outcome = await runFeasibility(request.diseaseOrTopic, {
        web: deps.web,
        readWorkbook: deps.readWorkbook,
        config,
      }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // tool spec drives a value of each status through the registry, so a
      // drift between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluGbdCall,
    presentResult: (args, result) => presentTaoluGbdResult(args as { diseaseOrTopic: string }, result),
  }))
}

/**
 * The model-facing text of one result: the conclusion, the provenance the run
 * actually read, and its limitations. Only fields the run holds are printed, so
 * the model never reads a scope the run did not reach.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluGbdResult): string {
  const lines = [value.conclusion]
  const matches = value.matches ?? []
  if (matches.length > 0) {
    lines.push('', 'Workbook matches:')
    for (const match of matches) {
      lines.push(`- ${match.label} (${match.sheet} row ${String(match.rowNumber)}, matched by ${match.matchedField})`)
    }
  }
  for (const query of value.queries ?? []) {
    lines.push('', `PubMed query: ${query.term}`)
    lines.push(`- reading scope: ${query.readingScope}`)
    if (query.unavailableReason !== null) {
      lines.push(`- article request unavailable: ${query.unavailableReason.code}`)
    } else if (query.totalCount !== null) {
      lines.push(`- matching records reported: ${String(query.totalCount)}`)
    }
    for (const article of query.articles) {
      lines.push(`- ${article.pmid}: ${article.title}${article.abstractRead ? ' (abstract read)' : ' (title only)'}`)
    }
  }
  if (value.limitations.length > 0) {
    lines.push('', 'Limitations:')
    for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  }

  return lines.join('\n')
}
