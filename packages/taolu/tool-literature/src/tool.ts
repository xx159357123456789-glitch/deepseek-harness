/**
 * The three tools of one literature request: draft the term slots, expand them
 * into searchable English terms, and measure the expression the user confirmed.
 *
 * The split exists because a boolean structure is a business decision, not a
 * drafting one. The drafting tool only validates, normalizes, and records what
 * the model proposes; the expansion tool only resolves a structure the user has
 * already confirmed; and the execution tool measures the expression it is
 * handed, verbatim. The model drafts and relays, the user owns the operators,
 * and this package never infers a relation from the words it is given.
 *
 * The execution tool is the only caller of the PubMed reader and the product
 * rules. It owns the run's outcome: `no_results` states only that the
 * configured source answered the expression with nothing, `completed` states
 * that the volume was measured and the repetition pre-check settled, and
 * `conditional` names the one thing the run could not establish.
 * @module @deepseek-ai/dsh-tool-literature/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-llm'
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
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TRANSLATION_UNAVAILABLE,
} from './constants.ts'
import type {
  TaoluLitArticle,
  TaoluLitConfig,
  TaoluLitDraftArgs,
  TaoluLitDraftResult,
  TaoluLitDuplicateCheck,
  TaoluLitEvidenceLevel,
  TaoluLitOutcome,
  TaoluLitPlanArgs,
  TaoluLitPlanResult,
  TaoluLitResult,
  TaoluLitSimilarTopic,
} from './types.ts'
import {
  buildCandidateSeeds,
  candidateTopicQuery,
  duplicateEvidenceLevel,
  duplicateQuery,
  expandPlan,
  normalizeDraft,
  normalizeTopic,
  publicationYearSpan,
  resolveTopicTerms,
} from './analyze.ts'
import { TaoluLitError, type TaoluLitErrorCode } from './errors.ts'
import { readArticleSummaries, searchPubmed, type PubmedFailure } from './pubmed.ts'
import { litMetaFromResult, litMetaFromValue } from './result.ts'
import { WIRE_BOUNDS } from './wire.ts'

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

/**
 * The invocation one execution run measures.
 *
 * `query` is the expression the user confirmed on the panel, including any hand
 * edit, and is the only expression this capability searches with. `primaryTerm`
 * scopes the candidate-topic searches alone; when it is absent the topic itself
 * is resolved for that scope, and a topic whose English term cannot be resolved
 * leaves that one step unresolved instead of being guessed at.
 */
export interface TaoluLitExecution {
  /** The topic this run is about, as the caller stated it. */
  topic: string
  /** The confirmed PubMed expression, measured exactly as given. */
  query: string
  /** The English seed term the candidate searches scope, when the caller names one. */
  primaryTerm?: string | undefined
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
 * Run one literature feasibility check over the expression the caller confirmed.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity and never rewrites a previous terminal record.
 * @param request - the topic and the confirmed expression to measure.
 * @param deps - the web runtime and the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runFeasibility(
  request: TaoluLitExecution,
  deps: RunFeasibilityDeps,
  signal: AbortSignal,
): Promise<TaoluLitRunOutcome> {
  const { config } = deps
  const topic = normalizeTopic(request.topic)
  if (topic.length === 0) return failedOutcome('INVALID_INPUT', 'the topic must be a non-empty string')
  if (topic.length > config.maxQueryChars) {
    return failedOutcome('INVALID_INPUT', `the topic must be at most ${String(config.maxQueryChars)} characters`)
  }
  // The expression is measured exactly as confirmed: it is the user's own text,
  // so this run never rewrites it and never re-plans the structure behind it.
  const query = request.query
  if (query.trim() === '') return failedOutcome('INVALID_INPUT', 'the confirmed query must be a non-empty string')
  if (query.length > WIRE_BOUNDS.query) {
    return failedOutcome('INVALID_INPUT', `the confirmed query must be at most ${String(WIRE_BOUNDS.query)} characters`)
  }
  if (signal.aborted) throw abortError()

  const measured = await searchPubmed(deps.web, query, 0, config, signal)
  if (measured.kind === 'unavailable') return failedOutcome(measured.reason.code, measured.reason.message)
  const retrievedAt = now()
  // The reader redacts the key before an answer leaves it, so this run records
  // the URL it was handed without holding the key at all.
  const requestUrl = measured.requestUrl
  const totalResults = measured.value.totalCount
  const check = duplicateQuery(query)
  const primaryTerm = resolvePrimaryTerm(request.primaryTerm, topic)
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
        ...primaryTerm === undefined ? { seedUnresolved: true } : {},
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
  // Without a resolved seed term the neighbouring topics have no scope to be
  // measured in; that step is reported as not performed rather than guessed at,
  // and every other step still runs over the confirmed expression.
  const similar = primaryTerm === undefined
    ? { topics: [] as TaoluLitSimilarTopic[], failedSeeds: 0 }
    : await measureSimilarTopics(deps.web, primaryTerm, topArticles, totalResults, config, signal)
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
      ...primaryTerm === undefined ? { seedUnresolved: true } : {},
    }),
  }
}

/**
 * The English seed term the candidate-topic searches scope, or `undefined` when
 * this capability has none.
 *
 * A caller-named term wins. Otherwise the topic itself is resolved the way the
 * archived reader resolved one: a Latin topic is its own term, and a topic in
 * Han text needs a curated translation. A Han topic the curated table does not
 * carry has no seed term at all, and this capability reports that rather than
 * inventing an English term for it.
 * @param primaryTerm - the term the caller named, when it named one.
 * @param topic - the normalized topic.
 * @returns the seed term, or `undefined` when the scope is unresolved.
 */
function resolvePrimaryTerm(primaryTerm: string | undefined, topic: string): string | undefined {
  const proposed = primaryTerm?.trim() ?? ''
  if (proposed !== '') return proposed
  const resolution = resolveTopicTerms(topic)
  return resolution.kind === 'resolved' ? resolution.term : undefined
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
   * Whether the caller named neither a seed term nor a topic this capability can
   * resolve to one. The neighbouring-topic step is then not performed, which is
   * a different fact from a search it issued and lost.
   */
  seedUnresolved?: boolean | undefined
  /**
   * Whether the pre-check was issued and returned no result. That is a
   * different fact from a pre-check the run never issued, which the records for
   * a below-threshold request state instead.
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
      ...input.seedUnresolved === true ? [SEED_UNRESOLVED_LIMITATION] : [],
      ...input.failedSeeds === undefined
        ? []
        : [`有 ${String(input.failedSeeds)} 个候选主题的计数检索未完成，未列入 similarTopics。`],
    ],
    locator: locatorOf(
      input.requestUrl,
      input.query,
      input.retrievedAt,
      publicationYearSpan(input.topArticles.map(article => article.year)),
    ),
    retrievedAt: input.retrievedAt,
  })
}

/**
 * The limitation of a run whose neighbouring-topic step had no seed term to
 * scope. It states that the empty list is an absent measurement rather than a
 * finding about the topic, and names why the scope is missing.
 */
const SEED_UNRESOLVED_LIMITATION
  = `${TRANSLATION_UNAVAILABLE}: 未取得可核验的英文主题词，本次未执行相似选题检索；similarTopics 为空表示该步未执行，不是没有相邻方向。`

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
    tool: TAOLU_LIT_EXECUTE_TOOL_NAME,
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
 * @param query - the expression that was measured.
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
 * The thrown error of one structural refusal.
 *
 * A refusal is not a failure of the PubMed path, so it carries its own stable
 * code rather than one of `TaoluLitErrorCode`; the registry attaches it to the
 * result the same way, and the projection settles the step as `failed`.
 * @param code - the stable refusal code.
 * @param message - the message naming the rule the argument broke.
 * @returns never; this function always throws.
 * @throws {HarnessError} always, carrying the refusal code.
 */
function refuse(code: string, message: string): never {
  throw new HarnessError(message, code)
}

/**
 * Pending-call presentation for the drafting step: a card titled by the topic.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluLitDraftCall(args: TaoluLitDraftArgs): GenericCallView {
  return { card: 'generic', title: args.topic, kind: 'search', rawInput: args.topic }
}

/**
 * The expansion tool's arguments. `omit` is optional at the tool boundary — a
 * caller that disables nothing names nothing — while the durable read-back
 * always states the array it applied.
 */
type TaoluLitExpandArgs = Omit<TaoluLitPlanArgs, 'omit'> & { omit?: string[] | undefined }

/**
 * Pending-call presentation for the expansion step: a card titled by the topic.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluLitPlanCall(args: { topic: string }): GenericCallView {
  return { card: 'generic', title: args.topic, kind: 'search', rawInput: args.topic }
}

/**
 * Pending-call presentation for the execution step: a card titled by the topic.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluLitCall(args: TaoluLitExecution): GenericCallView {
  return { card: 'generic', title: args.topic, kind: 'search', rawInput: args.query }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run reached,
 * or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluLitResult(_args: TaoluLitExecution, result: ToolResult): GenericCallView | undefined {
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
 * The output schema of one execution run.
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
    tool: { type: 'string', required: true, const: TAOLU_LIT_EXECUTE_TOOL_NAME },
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

/** The output schema of one drafting call: the normalized structure, and nothing measured. */
const draftOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: TAOLU_LIT_DECOMPOSE_TOOL_NAME },
    metaVersion: { type: 'integer', required: true, const: TAOLU_LIT_META_VERSION },
    topic: { type: 'string', required: true },
    terms: { type: 'array', required: true, items: { type: 'string' } },
    relations: { type: 'array', required: true, items: { type: 'string', enum: ['AND', 'OR', 'NOT'] } },
  },
} as const

/** One resolved term slot as the expansion output schema declares it. */
const planSlotSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    term: { type: 'string', required: true },
    translated: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    expansions: { type: 'array', required: true, items: { type: 'string' } },
    resolution: { type: 'string', required: true, enum: ['resolved', 'unresolved'] },
  },
} as const

/** The output schema of one expansion call: every slot's terms, and the expression they assemble. */
const planOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: TAOLU_LIT_EXPAND_TOOL_NAME },
    metaVersion: { type: 'integer', required: true, const: TAOLU_LIT_META_VERSION },
    topic: { type: 'string', required: true },
    relations: { type: 'array', required: true, items: { type: 'string', enum: ['AND', 'OR', 'NOT'] } },
    slots: { type: 'array', required: true, items: planSlotSpec },
    query: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
    unmatchedOmit: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/**
 * The model-facing text of one drafting answer: the structure that was
 * recorded, and the step that must happen before anything is measured.
 * @param value - the canonical draft value.
 * @returns the bounded text block.
 */
export function renderDraftResult(value: TaoluLitDraftResult): string {
  const lines = [
    '检索式草案已记录；本步不执行任何检索，也不判断词与词之间的业务关系是否正确。',
    '',
    `主题：${value.topic}`,
    `词槽（${String(value.terms.length)} 个，顺序即检索式的从左到右顺序）：`,
  ]
  for (const [index, term] of value.terms.entries()) {
    lines.push(`- 词槽 ${String(index + 1)}：${term}`)
    const relation = value.relations[index]
    if (relation !== undefined) lines.push(`  关系 ${String(index + 1)}：${relation}`)
  }
  if (value.relations.length > 0) {
    lines.push(
      '',
      '括号化规则：同一词槽内的扩展词以 OR 连接；词槽之间按上面的关系左结合拼接，即 ((槽1 关系1 槽2) 关系2 槽3)。',
      '本结构无法表达 A OR (B AND C) 这类右嵌分组；这种需求只能由用户在 Query box 手改检索式后原样执行。',
    )
  }
  lines.push('', `下一步：用户确认或修改词槽与关系之后，调用 ${TAOLU_LIT_EXPAND_TOOL_NAME} 扩展；本步不检索。`)
  return lines.join('\n')
}

/**
 * The model-facing text of one expansion answer: every slot's terms, the
 * assembled expression, and what could not be resolved.
 * @param value - the canonical plan value.
 * @returns the bounded text block.
 */
export function renderPlanResult(value: TaoluLitPlanResult): string {
  const lines = [
    '模型英文扩展词为提案；本步未核验 MeSH 候选词，也不执行任何检索。',
    '',
    `主题：${value.topic}`,
    `检索式（左结合拼装，待用户确认，可在 Query box 手改）：${value.query === null ? '（未生成：存在未解析词槽）' : value.query}`,
    '',
    '词槽明细：',
  ]
  for (const [index, slot] of value.slots.entries()) {
    const relation = value.relations[index]
    if (relation !== undefined) lines.push(`- 关系 ${String(index + 1)}：${relation}`)
    const terms = slot.resolution === 'unresolved'
      ? '（未解析：没有可用英文候选词；不会向 PubMed 发送中文原词）'
      : slot.expansions.map(expansion => `"${expansion}"[Title/Abstract]`).join(' OR ')
    lines.push(`- 词槽 ${String(index + 1)}：${slot.term} -> ${terms}`)
  }
  if (value.unmatchedOmit.length > 0) {
    lines.push('', `未匹配任何扩展词的 omit 条目（未静默忽略）：${value.unmatchedOmit.join('、')}`)
  }
  const unresolved = value.slots.filter(slot => slot.resolution === 'unresolved').map(slot => slot.term)
  if (unresolved.length > 0) {
    lines.push('', `未解析词槽：${unresolved.join('、')}——请用户补充规范英文主题词后重新扩展。`)
  }
  lines.push(
    '',
    '括号化规则：词槽之间左结合拼接；本结构无法表达 A OR (B AND C) 这类右嵌分组，这种需求只能由用户在 Query box 手改。',
    `下一步：只有在用户于面板上确认（含手改）之后，才调用 ${TAOLU_LIT_EXECUTE_TOOL_NAME}，并把确认后的检索式原文作为 query 传入。`,
  )
  return lines.join('\n')
}

/**
 * The model-facing text of one execution result: the conclusion, the expression
 * and retrieval time a planner re-runs and audits, the measured counts, the
 * candidate articles, the neighbouring topics, the rate mode the run used, and
 * every limitation. The configured API key itself never appears. Every settled
 * outcome measured one expression, so the text always states it.
 * @param value - the canonical result value.
 * @param rateMode - the request rate this deployment ran at.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluLitResult, rateMode: TaoluLitRateMode): string {
  const lines = [
    value.conclusion,
    '',
    `检索式：${value.query}`,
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

/** The instruction every tool description ends with, so the gate is stated wherever a tool is read. */
const CONFIRMATION_GATE
  = 'The user owns the boolean structure: never call the execution tool before the user has confirmed the structure on the panel.'

/**
 * Register the three literature tools.
 *
 * The bodies issue requests only in the execution tool, so activation performs
 * no retrieval and a source or credential replaced afterwards is read through
 * its new value.
 * @param ctx - context whose `tools` registry receives the registrations.
 * @param config - validated deployment configuration.
 * @param deps - the web runtime the execution run fetches through.
 * @returns the disposer that unregisters all three tools.
 */
export function applyTaoluLitTool(
  ctx: Context,
  config: TaoluLitConfig,
  deps: { web: WebRuntime },
): () => void {
  const rateMode = rateModeOf(config)
  const disposers = [
    ctx.tools.register(defineTool({
      name: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      description: 'Draft the term slots of one literature request and the AND/OR/NOT relation between each '
        + 'neighbouring pair, from the title or short description the user gave. This tool drafts only: it runs no '
        + 'PubMed search, infers no relation from the wording, and decides nothing about the topic. Pass one term per '
        + 'concept — the words the user wants combined — and exactly one operator fewer than the slots. The user '
        + 'confirms or edits the slots and operators on the panel afterwards; the user, not this tool and not you, owns '
        + 'the boolean structure. Relations are the user\'s business language, so never merge slots to make the array '
        + 'fit, and never guess that a phrase means AND or OR. After the user confirms, relay their structure verbatim '
        + `to ${TAOLU_LIT_EXPAND_TOOL_NAME}.`,
      parameters: {
        topic: {
          type: 'string',
          required: true,
          description: `The title or short description the request is about, at most ${String(config.maxQueryChars)} characters.`,
        },
        terms: {
          type: 'array',
          items: { type: 'string' },
          required: true,
          description: 'One entry per term slot, 1 to 8 entries, each at most 128 characters, in the left-to-right order of the expression. Draft the slots the user asked for; do not merge or split them to fit a relation count.',
        },
        relations: {
          type: 'array',
          items: { type: 'string', enum: ['AND', 'OR', 'NOT'] },
          required: true,
          description: 'Exactly one operator fewer than terms: relations[i] joins terms[i] and terms[i + 1]. A single slot carries an empty array. The operators are the user\'s decision, not a derivation from the words.',
        },
      },
      output: {
        schema: draftOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderDraftResult(value as unknown as TaoluLitDraftResult) }],
        presentationMeta: (_args, value) => {
          const draft = value as unknown as TaoluLitDraftResult
          return {
            tool: draft.tool,
            metaVersion: draft.metaVersion,
            draft: { topic: draft.topic, terms: draft.terms, relations: draft.relations },
          } as unknown as JsonValue
        },
      },
      isConcurrencySafe: () => true,
      async execute(args) {
        const outcome = normalizeDraft(args as TaoluLitDraftArgs, config.maxQueryChars)
        if (outcome.kind === 'refused') refuse(outcome.code, outcome.message)
        const value: TaoluLitDraftResult = {
          tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
          metaVersion: TAOLU_LIT_META_VERSION,
          ...outcome.draft,
        }
        return value
      },
      presentCall: args => presentTaoluLitDraftCall(args as TaoluLitDraftArgs),
    })),
    ctx.tools.register(defineTool({
      name: TAOLU_LIT_EXPAND_TOOL_NAME,
      description: 'Expand each confirmed term slot into the English terms a PubMed search can use, and assemble the '
        + 'confirmed structure into one expression. Relay the structure the user confirmed on the panel exactly: never '
        + 'rewrite a slot, add or drop a slot, change a relation, or "improve" an operator, and never call this tool '
        + 'before the user has confirmed the structure. This tool runs no PubMed search. For each confirmed slot, '
        + 'propose an accurate English term in `translated`, with relevant English synonyms and possible MeSH heading '
        + 'candidates. For a compound slot, every candidate must retain all its core concepts: do not replace a '
        + 'musculoskeletal ultrasound slot with ultrasound alone, imaging in general, or an unrelated term. For a '
        + 'single method, propose names and closely related forms of that method, not diseases it can study; for a '
        + 'disease or topic, avoid generic parent categories and unrelated practices. Keep proposals distinct, and do '
        + 'not write a boolean query yourself. These are unverified model proposals, not validated MeSH headings. '
        + 'Propose an English translation for a non-English slot; if none is available, leave it unresolved rather than '
        + 'sending Han text to PubMed. Valid English proposals take precedence; the existing curated entry supplies '
        + 'terms only when the slot has no searchable English proposal. `omit` disables individual expansion terms, matched exactly '
        + 'and case-sensitively after trimming; an entry that matches nothing is reported back in unmatchedOmit. The '
        + 'returned expression is left-associative and fully parenthesized: it cannot express a right-nested group such '
        + `as A OR (B AND C), and such a request must be hand-written in the Query box and passed verbatim to ${TAOLU_LIT_EXECUTE_TOOL_NAME}.`,
      parameters: {
        topic: {
          type: 'string',
          required: true,
          description: 'The topic the user confirmed, unchanged.',
        },
        terms: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              text: { type: 'string', required: true, description: 'The term slot exactly as the user confirmed it.' },
              translated: { type: 'string', description: 'Proposed English search term for this slot; supply one for non-English text when possible. Preserve all core factors of a compound term.' },
              synonyms: { type: 'array', items: { type: 'string' }, description: 'Up to 8 distinct English alternatives retaining every core factor of this slot.' },
              meshTerms: { type: 'array', items: { type: 'string' }, description: 'Up to 8 candidate English MeSH headings, not verified against the MeSH catalog. Preserve all core factors.' },
            },
          },
          required: true,
          description: 'The confirmed term slots, in the confirmed order, 1 to 8 entries.',
        },
        relations: {
          type: 'array',
          items: { type: 'string', enum: ['AND', 'OR', 'NOT'] },
          required: true,
          description: 'The confirmed operators, exactly one fewer than terms, in the confirmed order. Relay them unchanged.',
        },
        omit: {
          type: 'array',
          items: { type: 'string' },
          description: 'Expansion terms the user disabled, matched exactly and case-sensitively after trimming. Removing a term never removes its slot or changes a relation; a slot that loses every term is refused.',
        },
      },
      output: {
        schema: planOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderPlanResult(value as unknown as TaoluLitPlanResult) }],
        presentationMeta: (_args, value) => {
          const plan = value as unknown as TaoluLitPlanResult
          return {
            tool: plan.tool,
            metaVersion: plan.metaVersion,
            plan: {
              topic: plan.topic,
              relations: plan.relations,
              slots: plan.slots,
              query: plan.query,
              unmatchedOmit: plan.unmatchedOmit,
            },
          } as unknown as JsonValue
        },
      },
      isConcurrencySafe: () => true,
      async execute(args) {
        const request = args as TaoluLitExpandArgs
        const outcome = expandPlan({ ...request, omit: request.omit ?? [] }, config.maxQueryChars)
        if (outcome.kind === 'refused') refuse(outcome.code, outcome.message)
        const value: TaoluLitPlanResult = {
          tool: TAOLU_LIT_EXPAND_TOOL_NAME,
          metaVersion: TAOLU_LIT_META_VERSION,
          ...outcome.plan,
        }
        return value
      },
      presentCall: args => presentTaoluLitPlanCall(args as { topic: string }),
    })),
    ctx.tools.register(defineTool({
      name: TAOLU_LIT_EXECUTE_TOOL_NAME,
      description: 'Measure PubMed for a topic: report how many records the confirmed expression returns, how many of '
        + 'those match a bibliometric query, the most relevant candidate articles, and the neighbouring topics those '
        + 'articles suggest. Call it only after the user has confirmed the structure on the panel: the confirmation is '
        + `the authorisation to spend real requests. ${CONFIRMATION_GATE} Pass the confirmed expression verbatim in `
        + 'query, including any hand edit the user made in the Query box — a hand-written expression is the authoritative '
        + 'one, and this tool measures exactly what it is handed and never re-plans or rewrites it. A right-nested group '
        + 'such as A OR (B AND C) cannot be built by the expansion step; when the user needs one, they write it in the '
        + 'Query box and you pass that text unchanged. primaryTerm scopes the neighbouring-topic searches to the English '
        + 'term this run is about. It returns no full text and no citation counts, and neither a large volume nor a '
        + 'close count is sufficient evidence that the topic is already duplicated.',
      parameters: {
        topic: {
          type: 'string',
          required: true,
          description: `The topic this run is about, at most ${String(config.maxQueryChars)} characters.`,
        },
        query: {
          type: 'string',
          required: true,
          description: `The confirmed PubMed expression, at most ${String(WIRE_BOUNDS.query)} characters, passed unchanged. Do not rewrite, tidy, or re-plan it.`,
        },
        primaryTerm: {
          type: 'string',
          description: 'The English term the neighbouring-topic searches scope, at most 128 characters. Omit it only when the topic is already English; a Han topic with no curated English term is then reported as an unresolved seed scope rather than guessed.',
        },
      },
      output: {
        schema: outputSchema,
        render: (_args, value) => [{ type: 'text', text: renderResult(value, rateMode) }],
        presentationMeta: (_args, value) => litMetaFromValue(value) as unknown as JsonValue,
      },
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const request = args as TaoluLitExecution
        const outcome = await runFeasibility(request, { web: deps.web, config }, exec.signal)
        // The declared schema fixes every field the envelope carries, and the
        // tool spec drives a value of each outcome through the registry, so a
        // drift between the two fails a test rather than a call.
        return valueOrThrow(outcome)
      },
      presentCall: presentTaoluLitCall,
      presentResult: (args, result) => presentTaoluLitResult(args as TaoluLitExecution, result),
    })),
  ]
  return () => {
    for (const dispose of disposers) dispose()
  }
}
