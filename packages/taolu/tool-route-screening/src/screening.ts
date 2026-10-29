/**
 * The screening run: resolve the requested route subset, read each route's
 * bounded PubMed evidence, classify it through the research-rules kernel, and
 * gate an optional draft narrative through the red-line check.
 *
 * The verdict of every route comes from `classifyRoute`; this module only
 * supplies it honest input — the settled search count and the articles the
 * bounded read actually returned. A route whose retrieval did not settle is
 * marked `failed` with its reason and never produces a verdict, and a settled
 * zero-hit search stays strictly distinct from that failure.
 * @module @deepseek-ai/dsh-tool-route-screening/screening
 */

import type { WebRuntime } from '@deepseek-ai/dsh-web'
import {
  checkSection,
  classifyRoute,
  isRouteId,
  RESEARCH_ROUTES,
  ROUTE_IDS,
  type RedlineFact,
  type RouteId,
} from '@deepseek-ai/dsh-research-rules'
import { TAOLU_ROUTE_SCREENING_META_VERSION, TAOLU_ROUTE_SCREENING_TOOL_NAME } from './constants.ts'
import type { TaoluRouteScreeningErrorCode } from './errors.ts'
import { readRouteEvidence, routeSearchExpression } from './pubmed.ts'
import type {
  DraftCheckSummary,
  RouteScreeningEntry,
  TaoluRouteScreeningConfig,
  TaoluRouteScreeningInput,
  TaoluRouteScreeningResult,
} from './types.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type TaoluRouteScreeningOutcome =
  | { kind: 'settled'; result: TaoluRouteScreeningResult }
  | { kind: 'failure'; code: TaoluRouteScreeningErrorCode; message: string }

/** Everything one run needs beyond its request. */
export interface RunScreeningDeps {
  /** The `ctx.web` runtime the PubMed reader fetches through. */
  web: WebRuntime
  /** Validated deployment configuration. */
  config: TaoluRouteScreeningConfig
}

/** The resolved route subset, or the reason it cannot screen. */
export type RouteResolution =
  | { kind: 'ok'; ids: RouteId[] }
  | { kind: 'invalid'; message: string }

/**
 * Resolve the requested route subset against the catalogue.
 *
 * This is the explicit resolve step for the optional `routeIds` argument:
 * `undefined` means the whole catalogue, and a subset is reported in catalogue
 * order so two calls naming the same routes in different orders produce the
 * same result. Repeats collapse. A value naming no declared route resolves to
 * `invalid` rather than being silently dropped.
 * @param routeIds - the requested subset, or `undefined` for the whole catalogue.
 * @returns the resolved route ids in catalogue order, or the invalid input's reason.
 */
export function resolveRouteIds(routeIds: readonly string[] | undefined): RouteResolution {
  if (routeIds === undefined) return { kind: 'ok', ids: [...ROUTE_IDS] }
  const requested = new Set(routeIds)
  for (const id of requested) {
    if (!isRouteId(id)) return { kind: 'invalid', message: `unknown research route id: ${id}` }
  }
  return { kind: 'ok', ids: ROUTE_IDS.filter(id => requested.has(id)) }
}

/**
 * Run one screening.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity.
 * @param input - the model arguments after schema validation.
 * @param deps - the web runtime and the validated configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runScreening(
  input: TaoluRouteScreeningInput,
  deps: RunScreeningDeps,
  signal: AbortSignal,
): Promise<TaoluRouteScreeningOutcome> {
  const { config } = deps
  const diseaseQuery = input.diseaseQuery.trim()
  if (diseaseQuery.length === 0) return failure('INVALID_INPUT', 'the disease query must be a non-empty string')
  if (diseaseQuery.length > config.maxQueryChars) {
    return failure('INVALID_INPUT', `the disease query must be at most ${String(config.maxQueryChars)} characters`)
  }
  // PubMed screens English literature; a CJK query can only produce a
  // misleading all-red board, so it is refused instead of screened.
  if (containsCjk(diseaseQuery)) {
    return failure('INVALID_INPUT', 'the disease query must be an English phrase or quoted expansion; PubMed screening cannot screen a CJK query')
  }
  const draftText = input.draftText
  if (draftText !== undefined && draftText.length > config.maxDraftChars) {
    return failure('INVALID_INPUT', `the draft text must be at most ${String(config.maxDraftChars)} characters`)
  }
  const resolution = resolveRouteIds(input.routeIds)
  if (resolution.kind === 'invalid') return failure('INVALID_INPUT', resolution.message)
  const routeIds = resolution.ids
  if (routeIds.length === 0) return failure('INVALID_INPUT', 'routeIds must name at least one research route')
  if (signal.aborted) throw abortError()

  const entries: RouteScreeningEntry[] = []
  for (const routeId of routeIds) {
    // No per-iteration abort check: the PubMed reader checks the signal before
    // every request, so an abort between routes stops the run one microtask
    // later without issuing a request either way.
    const route = RESEARCH_ROUTES[routeId]
    const searchTerm = routeSearchExpression(diseaseQuery, route.evidenceQuery)
    const outcome = await readRouteEvidence(deps.web, searchTerm, config, signal)
    if (outcome.kind === 'unavailable') {
      entries.push({
        routeId,
        routeName: route.name,
        status: 'failed',
        failureCode: outcome.failure.code,
        failureReason: outcome.failure.message,
        count: outcome.count,
        searchTerm,
      })
      continue
    }
    const screening = classifyRoute(routeId, { count: outcome.evidence.count, articles: outcome.evidence.articles })
    entries.push({
      routeId,
      routeName: route.name,
      status: screening.status,
      reason: screening.reason,
      count: screening.count,
      evidencePmids: [...screening.evidencePmids],
      searchTerm,
      retrievedAt: new Date().toISOString(),
    })
  }

  let draftCheck: DraftCheckSummary | undefined
  if (draftText !== undefined) {
    // The red-line check grades the draft against this run's evidence alone: a
    // number that is no route's count and no read PMID has no source.
    const facts = evidenceFacts(entries)
    const violations = checkSection({ key: 'draft', facts, narrative: draftText, missing: '' })
    if (violations.length > 0) {
      return failure('REDLINE_VIOLATION', `the draft narrative carries numbers with no evidence source: ${violations.join('; ')}`)
    }
    draftCheck = { facts: facts.length }
  }
  return { kind: 'settled', result: buildResult(diseaseQuery, entries, draftCheck, config) }
}

/** The facts a draft's numbers may trace to: each screened route's count and read PMIDs. */
function evidenceFacts(entries: readonly RouteScreeningEntry[]): RedlineFact[] {
  const facts: RedlineFact[] = []
  for (const entry of entries) {
    // A failed route contributes no fact: its count never settled into a
    // verdict, so a draft must not cite numbers in its name.
    if (entry.status === 'failed') continue
    facts.push({ label: `${entry.routeId}.count`, value: String(entry.count), ref: `PubMed search: ${entry.searchTerm}` })
    entry.evidencePmids.forEach((pmid, index) => {
      facts.push({ label: `${entry.routeId}.pmid.${String(index + 1)}`, value: pmid, ref: `PubMed search: ${entry.searchTerm}` })
    })
  }
  return facts
}

/** Build the settled envelope: the tally conclusion, the rows, and the standing limitations. */
function buildResult(
  diseaseQuery: string,
  entries: readonly RouteScreeningEntry[],
  draftCheck: DraftCheckSummary | undefined,
  config: TaoluRouteScreeningConfig,
): TaoluRouteScreeningResult {
  const tally = { green: 0, yellow: 0, red: 0, failed: 0 }
  for (const entry of entries) tally[entry.status] += 1
  const conclusion = `「${diseaseQuery}」完成 ${String(entries.length)} 条路线筛查：绿灯 ${String(tally.green)}、黄灯 ${String(tally.yellow)}、红灯 ${String(tally.red)}、失败 ${String(tally.failed)}。`
    + (tally.failed > 0 ? '失败路线的检索未定居，需人工重试或核查，绝不等于“无人做过”。' : '')
    + (draftCheck !== undefined ? `成文数字溯源检查通过（${String(draftCheck.facts)} 条事实依据）。` : '')
  return {
    status: 'completed',
    metaVersion: TAOLU_ROUTE_SCREENING_META_VERSION,
    tool: TAOLU_ROUTE_SCREENING_TOOL_NAME,
    diseaseQuery,
    screenedAt: new Date().toISOString(),
    conclusion,
    routes: [...entries],
    ...draftCheck !== undefined ? { draftCheck } : {},
    limitations: standingLimitations(config),
  }
}

/** What no run of this capability can establish, whatever it screened. */
function standingLimitations(config: TaoluRouteScreeningConfig): string[] {
  return [
    `每条路线只读 PubMed 相关性最高的前 ${String(config.pubmedMaxArticles)} 篇摘要（每篇摘要至多保留 ${String(config.pubmedMaxAbstractChars)} 字符）；count 是 esearch 报告的总命中数，不等于已读摘要数。`,
    '黄灯一律需人工复核；失败表示该次 PubMed 检索未定居（不可达、超时或响应不可读），不等于“没有人做过”。',
    '网络药理学与网络毒理学是 duplicate_check 路线，恒为黄灯：必须结合具体药物/毒物对象人工查重。',
    '本工具只做查重初筛：不承诺任何路线能做、不发判断文影响因子，也不代替全文精读。',
  ]
}

/** Han, Kana, and Hangul scripts: a query carrying them is never screened. */
const CJK_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** Report whether the query carries CJK text. */
function containsCjk(text: string): boolean {
  return CJK_PATTERN.test(text)
}

/** One settled failure envelope with no evidence. */
function failure(code: TaoluRouteScreeningErrorCode, message: string): TaoluRouteScreeningOutcome {
  return { kind: 'failure', code, message }
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the route screening call was cancelled', 'AbortError')
}
