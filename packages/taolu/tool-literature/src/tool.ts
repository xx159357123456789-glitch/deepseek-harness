/**
 * The `taolu_literature_feasibility` tool: one bounded run that measures how
 * much PubMed literature a disease or topic has, whether a bibliometric
 * literature already covers it, and which candidate articles carry that
 * evidence.
 *
 * The tool is the only caller of the PubMed reader and the product rules. It
 * owns the run's outcome: `no_results` states only that the configured source
 * answered the expression with nothing, `completed` states that the volume was
 * measured and the repetition pre-check settled, and `conditional` names the
 * one thing the run could not establish.
 * @module @deepseek-ai/dsh-tool-literature/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import {
  DUPLICATE_VOLUME_THRESHOLD,
  NOT_PERFORMED_LIMITATION,
  NO_RESULT_LIMITATION,
  PUBMED_SOURCE_ID,
  PUBMED_SOURCE_VERSION,
  STANDING_LIMITATION,
  TAOLU_LIT_META_VERSION,
  TAOLU_LIT_TOOL_NAME,
  TRANSLATION_UNAVAILABLE,
} from './constants.ts'
import type {
  TaoluLitArticle,
  TaoluLitConfig,
  TaoluLitDuplicateCheck,
  TaoluLitEvidenceLevel,
  TaoluLitOutcome,
  TaoluLitResult,
  TaoluLitSimilarTopic,
} from './types.ts'
import {
  buildCandidateSeeds,
  candidateTopicQuery,
  createLiteratureQuery,
  duplicateEvidenceLevel,
  duplicateQuery,
  normalizeTopic,
  publicationYearSpan,
  resolveTopicTerms,
} from './analyze.ts'
import { TaoluLitError, type TaoluLitErrorCode } from './errors.ts'
import { readArticleSummaries, searchPubmed, type PubmedFailure } from './pubmed.ts'
import { litMetaFromResult, litMetaFromValue } from './result.ts'

/** A run that settled with a record, or with the stable failure that replaced it. */
export type TaoluLitRunOutcome =
  | { kind: 'settled'; result: TaoluLitResult }
  | { kind: 'failure'; code: TaoluLitErrorCode; message: string }

/** Everything one run needs beyond its request. */
export interface RunFeasibilityDeps {
  /** The `ctx.web` runtime the PubMed reader fetches through. */
  web: WebRuntime
  /** Validated deployment configuration. */
  config: TaoluLitConfig
}

/** The request rate one deployment runs PubMed at. */
export type TaoluLitRateMode = 'authenticated' | 'unauthenticated'

/** The evidence label one coverage judgement prints in Chinese. */
const EVIDENCE_LABEL: Readonly<Record<TaoluLitEvidenceLevel, string>> = {
  no_coverage_found: '未发现文献计量学覆盖',
  possible_coverage: '可能存在文献计量学覆盖',
  clear_coverage: '存在明确的文献计量学覆盖',
  indeterminate: '未确定',
}

/**
 * The rate mode the configured credential produces: an absent key is the
 * unauthenticated rate, which the model-facing text states so the model can
 * explain a rate-limited or retried request.
 * @param config - validated deployment configuration.
 * @returns the rate mode; the key itself is never read into any record.
 */
export function rateModeOf(config: TaoluLitConfig): TaoluLitRateMode {
  return config.pubmedApiKey === '' ? 'unauthenticated' : 'authenticated'
}

/**
 * Run one literature feasibility check.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity and never rewrites a previous terminal record.
 * @param request - the request text exactly as the model supplied it.
 * @param deps - the web runtime and the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runFeasibility(
  request: string,
  deps: RunFeasibilityDeps,
  signal: AbortSignal,
): Promise<TaoluLitRunOutcome> {
  const { config } = deps
  const topic = normalizeTopic(request)
  if (topic.length === 0) return failedOutcome('INVALID_INPUT', 'the disease or topic must be a non-empty string')
  if (topic.length > config.maxQueryChars) {
    return failedOutcome('INVALID_INPUT', `the disease or topic must be at most ${String(config.maxQueryChars)} characters`)
  }
  if (signal.aborted) throw abortError()
  const resolution = resolveTopicTerms(topic)
  // A request in Han text with no curated English topic is never sent to
  // PubMed: the run reports what it did not establish instead of searching text
  // the source cannot index.
  if (resolution.kind === 'untranslated') return { kind: 'settled', result: untranslatedResult(topic, now()) }

  const query = createLiteratureQuery(resolution.terms)
  const measured = await searchPubmed(deps.web, query, 0, config, signal)
  if (measured.kind === 'unavailable') return failedOutcome(measured.reason.code, measured.reason.message)
  const retrievedAt = now()
  // The reader redacts the key before an answer leaves it, so this run records
  // the URL it was handed without holding the key at all.
  const requestUrl = measured.requestUrl
  const totalResults = measured.value.totalCount
  const check = duplicateQuery(query)
  const shared = { topic, query, check, requestUrl, retrievedAt }
  if (totalResults === 0) return { kind: 'settled', result: noResultsResult({ ...shared, totalResults }) }
  if (totalResults <= DUPLICATE_VOLUME_THRESHOLD) {
    return { kind: 'settled', result: belowThresholdResult({ ...shared, totalResults }) }
  }

  const duplicated = await searchPubmed(deps.web, check, config.pubmedMaxTopArticles, config, signal)
  if (duplicated.kind === 'unavailable') {
    return {
      kind: 'settled',
      result: measuredResult({
        ...shared,
        totalResults,
        duplicateCount: 0,
        evidenceLevel: 'indeterminate',
        topArticles: [],
        similarTopics: [],
        preCheckNoResult: true,
        failure: duplicated.reason,
      }),
    }
  }
  const duplicateCount = duplicated.value.totalCount
  let evidenceLevel: TaoluLitEvidenceLevel = duplicateEvidenceLevel(totalResults, duplicateCount)
  let topArticles: TaoluLitArticle[] = []
  let articleFailure: PubmedFailure | undefined
  const identifiersMissing = duplicateCount > 0 && duplicated.value.pmids.length === 0
  if (duplicated.value.pmids.length > 0) {
    const summaries = await readArticleSummaries(deps.web, duplicated.value.pmids, config, signal)
    if (summaries.kind === 'unavailable') {
      evidenceLevel = 'indeterminate'
      articleFailure = summaries.reason
    } else {
      topArticles = summaries.value
    }
  }
  const similar = await measureSimilarTopics(
    deps.web,
    resolution.term,
    topArticles,
    totalResults,
    config,
    signal,
  )
  return {
    kind: 'settled',
    result: measuredResult({
      ...shared,
      totalResults,
      duplicateCount,
      evidenceLevel,
      topArticles,
      similarTopics: similar.topics,
      ...articleFailure === undefined ? {} : { failure: articleFailure },
      ...similar.failedSeeds === 0 ? {} : { failedSeeds: similar.failedSeeds },
      ...identifiersMissing ? { identifiersMissing } : {},
    }),
  }
}

/** What measuring the neighbouring topics produced. */
interface MeasuredTopics {
  /** The topics whose count search settled, in seed order. */
  topics: TaoluLitSimilarTopic[]
  /** Seeds whose count search did not settle, and which the list therefore omits. */
  failedSeeds: number
}

/**
 * Measure the neighbouring topics the candidate articles suggest.
 *
 * A seed whose count search does not settle is left out of the list rather than
 * reported with a count it does not have, and the record's limitations state
 * how many seeds were left out. Requests are issued one at a time, so an
 * unauthenticated deployment stays inside the source's request rate.
 * @param web - the `ctx.web` runtime.
 * @param term - the primary English term the candidate expression scopes.
 * @param articles - the candidate articles the run read.
 * @param userCount - the topic's own record count, at least 1.
 * @param config - validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the measured topics and how many seeds were left out.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function measureSimilarTopics(
  web: WebRuntime,
  term: string,
  articles: readonly TaoluLitArticle[],
  userCount: number,
  config: TaoluLitConfig,
  signal: AbortSignal,
): Promise<MeasuredTopics> {
  const seeds = buildCandidateSeeds(articles.map(article => article.title), config.pubmedMaxSimilarTopics)
  const topics: TaoluLitSimilarTopic[] = []
  let failedSeeds = 0
  for (const seed of seeds) {
    const answer = await searchPubmed(web, candidateTopicQuery(term, seed), 0, config, signal)
    if (answer.kind === 'unavailable') {
      failedSeeds += 1
      continue
    }
    const count = answer.value.totalCount
    topics.push({ topic: seed, totalResults: count, ratio: count / userCount })
  }
  return { topics, failedSeeds }
}

/** The parts every measured outcome shares. */
interface SharedParts {
  topic: string
  query: string
  check: string
  requestUrl: string
  retrievedAt: string
}

/** One settled measurement and everything its envelope states. */
interface MeasuredInput extends SharedParts {
  totalResults: number
  duplicateCount: number
  evidenceLevel: TaoluLitEvidenceLevel
  topArticles: TaoluLitArticle[]
  similarTopics: TaoluLitSimilarTopic[]
  failure?: PubmedFailure | undefined
  failedSeeds?: number | undefined
  identifiersMissing?: boolean | undefined
  /**
   * Whether the pre-check was issued and returned no result. That is a
   * different fact from a pre-check the run never issued, which the records for
   * a below-threshold or untranslated request state instead.
   */
  preCheckNoResult?: boolean | undefined
}

/**
 * The record of a measured volume, with or without a settled pre-check.
 *
 * An unresolved pre-check — a bibliometric search that did not settle, or
 * candidate articles that could not be read — reports `conditional`: the volume
 * answer stands, and no coverage judgement backs it.
 * @param input - the measurement and the steps that did or did not settle.
 * @returns the settled record.
 */
function measuredResult(input: MeasuredInput): TaoluLitResult {
  const resolved = input.evidenceLevel !== 'indeterminate'
  const conclusion = resolved
    ? `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇；文献计量检索式命中 ${String(input.duplicateCount)} 篇（覆盖判定：${EVIDENCE_LABEL[input.evidenceLevel]}）。该初判基于文献量 ${String(input.totalResults)} 与命中数 ${String(input.duplicateCount)}，不构成选题重复的充分证据。`
    : `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇；重复性初判为未确定，本次未完成文献计量覆盖判定。`
  return envelope({
    outcome: resolved ? 'completed' : 'conditional',
    topic: input.topic,
    query: input.query,
    totalResults: input.totalResults,
    duplicateCheck: { query: input.check, totalResults: input.duplicateCount, evidenceLevel: input.evidenceLevel },
    topArticles: input.topArticles,
    similarTopics: input.similarTopics,
    conclusion,
    limitations: [
      STANDING_LIMITATION,
      ...input.preCheckNoResult === true ? [NO_RESULT_LIMITATION] : [],
      ...input.failure === undefined
        ? []
        : [`文献计量覆盖检索或候选文献读取未完成（${input.failure.code}），重复性检查为未决。`],
      ...input.identifiersMissing === true
        ? ['文献计量检索式有命中，但来源未返回标识，因此未读取候选文献。']
        : [],
      ...input.failedSeeds === undefined
        ? []
        : [`有 ${String(input.failedSeeds)} 个候选主题的计数检索未完成，未列入 similarTopics。`],
    ],
    locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, publicationYearSpan(input.topArticles.map(article => article.year))),
    retrievedAt: input.retrievedAt,
  })
}

/**
 * The record of a request the capability never sent: Han text with no curated
 * English topic.
 * @param topic - the normalized request text.
 * @param retrievedAt - the time the record was produced.
 * @returns the settled conditional record.
 */
function untranslatedResult(topic: string, retrievedAt: string): TaoluLitResult {
  return envelope({
    outcome: 'conditional',
    topic,
    query: '',
    totalResults: 0,
    duplicateCheck: { query: '', totalResults: 0, evidenceLevel: 'indeterminate' },
    topArticles: [],
    similarTopics: [],
    conclusion: `未找到「${topic}」的策展英文主题词，本次未向 PubMed 发送任何检索，文献量与重复性检查均为未决。`,
    limitations: [
      `${TRANSLATION_UNAVAILABLE}: 该请求为中文且无策展译名，因此未向任何来源发出检索。`,
      NOT_PERFORMED_LIMITATION,
      STANDING_LIMITATION,
    ],
    locator: `pubmed:esearch not-issued reason=${TRANSLATION_UNAVAILABLE} publication-date-range=unknown retrieved-at=${retrievedAt}`,
    retrievedAt,
  })
}

/** One outcome that measured a volume, and the expression that produced it. */
interface VolumeInput extends SharedParts {
  totalResults: number
}

/**
 * The record of an expression the source answered with nothing.
 * @param input - the request, the expression, and the retrieval instant.
 * @returns the settled `no_results` record.
 */
function noResultsResult(input: VolumeInput): TaoluLitResult {
  return envelope({
    outcome: 'no_results',
    topic: input.topic,
    query: input.query,
    totalResults: input.totalResults,
    duplicateCheck: { query: input.check, totalResults: 0, evidenceLevel: 'no_coverage_found' },
    topArticles: [],
    similarTopics: [],
    conclusion: `PubMed 在检索式 ${input.query} 下没有命中任何记录。这只说明所配置来源在该检索式下无命中，不代表现实中不存在相关研究。`,
    limitations: [
      '文献计量检索式是本次检索式的合取，其命中集合是本次结果的子集，命中数必然为 0，因此未单独发出检索。',
      STANDING_LIMITATION,
    ],
    locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, 'unknown'),
    retrievedAt: input.retrievedAt,
  })
}

/**
 * The record of a volume below the repetition pre-check threshold.
 * @param input - the request, the expression, and the measured volume.
 * @returns the settled `completed` record whose pre-check is unresolved.
 */
function belowThresholdResult(input: VolumeInput): TaoluLitResult {
  return envelope({
    outcome: 'completed',
    topic: input.topic,
    query: input.query,
    totalResults: input.totalResults,
    duplicateCheck: { query: input.check, totalResults: 0, evidenceLevel: 'indeterminate' },
    topArticles: [],
    similarTopics: [],
    conclusion: `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇，未超过重复性初判阈值 ${String(DUPLICATE_VOLUME_THRESHOLD)}，本次未执行文献计量覆盖检索，重复性初判为未确定。`,
    limitations: [
      `文献量 ${String(input.totalResults)} 未超过 ${String(DUPLICATE_VOLUME_THRESHOLD)}，未触发文献计量覆盖检索。`,
      NOT_PERFORMED_LIMITATION,
      STANDING_LIMITATION,
    ],
    locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, 'unknown'),
    retrievedAt: input.retrievedAt,
  })
}

/** One settled envelope with its source descriptor. */
interface EnvelopeInput {
  outcome: TaoluLitOutcome
  topic: string
  query: string
  totalResults: number
  duplicateCheck: TaoluLitDuplicateCheck
  topArticles: TaoluLitArticle[]
  similarTopics: TaoluLitSimilarTopic[]
  conclusion: string
  limitations: string[]
  locator: string
  retrievedAt: string
}

/**
 * Assemble one model-facing result from the parts each outcome reached.
 * @param input - the outcome's fields.
 * @returns the canonical result value.
 */
function envelope(input: EnvelopeInput): TaoluLitResult {
  return {
    outcome: input.outcome,
    metaVersion: TAOLU_LIT_META_VERSION,
    tool: TAOLU_LIT_TOOL_NAME,
    topic: input.topic,
    query: input.query,
    volume: { totalResults: input.totalResults, source: 'pubmed', retrievedAt: input.retrievedAt },
    duplicateCheck: input.duplicateCheck,
    topArticles: input.topArticles,
    similarTopics: input.similarTopics,
    conclusion: input.conclusion,
    limitations: input.limitations,
    source: { id: PUBMED_SOURCE_ID, locator: input.locator, version: PUBMED_SOURCE_VERSION },
  }
}

/**
 * The source locator: the request a reader re-runs, its expression, the
 * publication-date range of the candidate articles the run actually read, and
 * the retrieval instant. The range describes the records read, never a filter
 * the expression applied; the request carries no API key.
 * @param requestUrl - the volume request URL, already redacted.
 * @param query - the volume expression.
 * @param retrievedAt - the retrieval instant.
 * @param yearSpan - the ascending publication-year range of the articles read.
 * @returns the locator text.
 */
function locatorOf(requestUrl: string, query: string, retrievedAt: string, yearSpan: string): string {
  return `pubmed:esearch url=${requestUrl} term=${query} publication-date-range=${yearSpan} retrieved-at=${retrievedAt}`
}

/** One settled failure envelope with no measurement. */
function failedOutcome(code: TaoluLitErrorCode, message: string): TaoluLitRunOutcome {
  return { kind: 'failure', code, message }
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the literature feasibility call was cancelled', 'AbortError')
}

/** The current instant, as both the retrieval time and the record's time. */
function now(): string {
  return new Date().toISOString()
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so the projection can correlate them
 * with the call; only cancellation throws, because the registry owns that
 * terminal identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluLitError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: TaoluLitRunOutcome): TaoluLitResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluLitError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the request.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluLitCall(args: { diseaseOrTopic: string }): GenericCallView {
  return { card: 'generic', title: args.diseaseOrTopic, kind: 'search', rawInput: args.diseaseOrTopic }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run reached,
 * or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluLitResult(_args: { diseaseOrTopic: string }, result: ToolResult): GenericCallView | undefined {
  const meta = litMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/** One candidate article as the output schema declares it. */
const articleSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    pmid: { type: 'string', required: true },
    title: { type: 'string', required: true },
    // Required-and-nullable: the same envelope is persisted on
    // `tool/result.meta`, the reader writes a present `null` for a field the
    // source did not report, and `null` — unlike an explicit `undefined` —
    // survives the lossless-JSON check `Session.append` applies.
    journal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    year: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
  },
} as const

/** One measured neighbouring topic as the output schema declares it. */
const similarTopicSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    topic: { type: 'string', required: true },
    totalResults: { type: 'integer', required: true },
    ratio: { type: 'number', required: true },
  },
} as const

/**
 * The output schema of one settled run.
 *
 * Every outcome carries every field, so a reader never reads a placeholder for
 * a field an outcome does not define; `additionalProperties: false` rejects any
 * field this capability never produces.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: { type: 'string', required: true, enum: ['completed', 'no_results', 'conditional'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_LIT_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_LIT_TOOL_NAME },
    topic: { type: 'string', required: true },
    query: { type: 'string', required: true },
    volume: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        totalResults: { type: 'integer', required: true },
        source: { type: 'string', required: true, const: 'pubmed' },
        retrievedAt: { type: 'string', required: true },
      },
    },
    duplicateCheck: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        query: { type: 'string', required: true },
        totalResults: { type: 'integer', required: true },
        evidenceLevel: {
          type: 'string',
          required: true,
          enum: ['no_coverage_found', 'possible_coverage', 'clear_coverage', 'indeterminate'],
        },
      },
    },
    topArticles: { type: 'array', required: true, items: articleSpec },
    similarTopics: { type: 'array', required: true, items: similarTopicSpec },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    source: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        id: { type: 'string', required: true },
        locator: { type: 'string', required: true },
        version: { type: 'integer', required: true },
      },
    },
  },
} as const

/**
 * Register the `taolu_literature_feasibility` tool.
 *
 * The body issues its requests on every call, so activation performs no
 * retrieval and a source or credential replaced afterwards is read through its
 * new value.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the web runtime the run fetches through.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluLitTool(
  ctx: Context,
  config: TaoluLitConfig,
  deps: { web: WebRuntime },
): () => void {
  const rateMode = rateModeOf(config)
  return ctx.tools.register(defineTool({
    name: TAOLU_LIT_TOOL_NAME,
    description: 'Assess whether a disease or research topic can carry a bibliometric study: report how many PubMed records the topic has, how many of those match a bibliometric query, the most relevant candidate articles, and the neighbouring topics those articles suggest. It returns no full text and no citation counts, and neither a large volume nor a close count is sufficient evidence that the topic is already duplicated.',
    parameters: {
      diseaseOrTopic: {
        type: 'string',
        required: true,
        description: `Disease or research topic to assess, at most ${String(config.maxQueryChars)} characters. A Chinese topic must have a curated English term; otherwise the tool reports ${TRANSLATION_UNAVAILABLE} without searching.`,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value, rateMode) }],
      presentationMeta: (_args, value) => litMetaFromValue(value) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { diseaseOrTopic: string }
      const outcome = await runFeasibility(request.diseaseOrTopic, { web: deps.web, config }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // tool spec drives a value of each outcome through the registry, so a
      // drift between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluLitCall,
    presentResult: (args, result) => presentTaoluLitResult(args as { diseaseOrTopic: string }, result),
  }))
}

/**
 * The model-facing text of one result: the conclusion, the expression and
 * retrieval time a planner re-runs and audits, the measured counts, the
 * candidate articles, the neighbouring topics, the rate mode the run used, and
 * every limitation. The configured API key itself never appears.
 * @param value - the canonical result value.
 * @param rateMode - the request rate this deployment ran at.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluLitResult, rateMode: TaoluLitRateMode): string {
  const lines = [
    value.conclusion,
    '',
    `检索式：${value.query === '' ? '（未发出检索）' : value.query}`,
    `来源：${value.source.id}（${value.source.locator}）`,
    `文献量：${String(value.volume.totalResults)} 篇；检索时间：${value.volume.retrievedAt}`,
    `重复性初判：${EVIDENCE_LABEL[value.duplicateCheck.evidenceLevel]}；文献计量检索式命中 ${String(value.duplicateCheck.totalResults)} 篇`,
  ]
  if (value.topArticles.length > 0) {
    lines.push('', '候选文献：')
    for (const article of value.topArticles) {
      lines.push(`- ${article.pmid}: ${article.title}（${article.journal ?? '未报告期刊'}，${article.year ?? '未报告年份'}）`)
    }
  }
  if (value.similarTopics.length > 0) {
    lines.push('', '相似选题：')
    for (const topic of value.similarTopics) {
      lines.push(`- ${topic.topic}: ${String(topic.totalResults)} 篇（比值 ${topic.ratio.toFixed(3)}）`)
    }
  }
  lines.push('', '限制：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  lines.push('', `PubMed 速率模式：${rateMode === 'authenticated' ? '已认证（NCBI_API_KEY 已配置，密钥不落库）' : '未认证（未配置 NCBI_API_KEY）'}`)
  return lines.join('\n')
}
