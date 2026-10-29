/**
 * The `taolu_route_screening` tool: one bounded run that screens the requested
 * research routes against live PubMed evidence and, when a draft narrative is
 * supplied, refuses it unless every number traces to this run's evidence.
 *
 * The tool is the only caller of the screening run. It owns the call's
 * terminal shape: a settled call always carries one row per requested route —
 * the green/yellow/red verdict the research-rules kernel produced, or the
 * `failed` row with the stable code of the PubMed step that did not settle.
 * @module @deepseek-ai/dsh-tool-route-screening/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import { ROUTE_IDS, type ScreeningStatus } from '@deepseek-ai/dsh-research-rules'
import { TAOLU_ROUTE_SCREENING_META_VERSION, TAOLU_ROUTE_SCREENING_TOOL_NAME } from './constants.ts'
import { TaoluRouteScreeningError } from './errors.ts'
import { runScreening, type TaoluRouteScreeningOutcome } from './screening.ts'
import type { TaoluRouteScreeningConfig, TaoluRouteScreeningResult } from './types.ts'

/** One screened route row as the output schema declares it. */
const screenedEntrySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    routeId: { type: 'string', required: true },
    routeName: { type: 'string', required: true },
    status: { type: 'string', required: true, enum: ['green', 'yellow', 'red'] },
    reason: { type: 'string', required: true },
    count: { type: 'integer', required: true },
    evidencePmids: { type: 'array', required: true, items: { type: 'string' } },
    searchTerm: { type: 'string', required: true },
    retrievedAt: { type: 'string', required: true },
  },
} as const

/**
 * One failed route row as the output schema declares it. `count` is
 * required-and-nullable: the envelope is persisted on the durable result, and
 * `null` — unlike an explicit `undefined` — survives the lossless-JSON check
 * `Session.append` applies.
 */
const failedEntrySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    routeId: { type: 'string', required: true },
    routeName: { type: 'string', required: true },
    status: { type: 'string', required: true, const: 'failed' },
    failureCode: { type: 'string', required: true },
    failureReason: { type: 'string', required: true },
    count: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
    searchTerm: { type: 'string', required: true },
  },
} as const

/**
 * The output schema of one settled call. `draftCheck` is optional so one
 * closed object covers calls with and without a draft, and
 * `additionalProperties: false` rejects any field this capability never
 * produces. Which fields a row carries is decided by the body and pinned by
 * the tool spec, not restated as a schema branch TypeScript could not check.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, const: 'completed' },
    metaVersion: { type: 'integer', required: true, const: TAOLU_ROUTE_SCREENING_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_ROUTE_SCREENING_TOOL_NAME },
    diseaseQuery: { type: 'string', required: true },
    screenedAt: { type: 'string', required: true },
    conclusion: { type: 'string', required: true },
    routes: { type: 'array', required: true, items: { oneOf: [screenedEntrySchema, failedEntrySchema] } },
    draftCheck: {
      type: 'object',
      additionalProperties: false,
      properties: {
        facts: { type: 'integer', required: true },
      },
    },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/** The verdict labels, beside the stable English status tokens. */
const STATUS_TEXT: Readonly<Record<ScreeningStatus, string>> = {
  green: '绿灯',
  yellow: '黄灯',
  red: '红灯',
}

/**
 * The model-facing text of one result: the tally conclusion, one line per
 * route with its verdict or failure and its evidence anchors, and the standing
 * limitations. Only fields the run holds are printed.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluRouteScreeningResult): string {
  const lines = [value.conclusion, '', '路线判定（按目录序）：']
  for (const entry of value.routes) {
    if (entry.status === 'failed') {
      const countNote = entry.count === null ? '' : `定居前 esearch 报告 ${String(entry.count)} 篇命中（未读摘要）。`
      lines.push(`- ${entry.routeName}（${entry.routeId}）：失败（failed）— ${entry.failureCode}：${entry.failureReason}。${countNote}检索式：${entry.searchTerm}`)
      continue
    }
    const pmids = entry.evidencePmids.length === 0 ? '无' : entry.evidencePmids.join('、')
    lines.push(`- ${entry.routeName}（${entry.routeId}）：${STATUS_TEXT[entry.status]}（${entry.status}）— ${entry.reason}。命中 ${String(entry.count)} 篇；证据 PMID：${pmids}。检索式：${entry.searchTerm}；检索时刻：${entry.retrievedAt}`)
  }
  if (value.draftCheck !== undefined) {
    lines.push('', `成文检查：通过（${String(value.draftCheck.facts)} 条事实依据覆盖成文数字）。`)
  }
  lines.push('', '限制：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}

/**
 * Pending-call presentation: a card titled by the disease query.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentRouteScreeningCall(args: { diseaseQuery: string }): GenericCallView {
  return { card: 'generic', title: `路线筛查：${args.diseaseQuery}`, kind: 'search', rawInput: args.diseaseQuery }
}

/**
 * Completed-call presentation: the same card, or `undefined` on failure so the
 * transcript renders the error itself.
 * @param args - the model arguments for the call.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed call.
 */
export function presentRouteScreeningResult(args: { diseaseQuery: string }, result: ToolResult): GenericCallView | undefined {
  if (result.isError) return undefined
  return { card: 'generic', title: `路线筛查：${args.diseaseQuery}`, kind: 'search' }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so the run function stays
 * testable; only cancellation throws through, because the registry owns that
 * terminal identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluRouteScreeningError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: TaoluRouteScreeningOutcome): TaoluRouteScreeningResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluRouteScreeningError(outcome.code, outcome.message)
}

/**
 * Register the `taolu_route_screening` tool.
 *
 * The body reads PubMed on every call through `ctx.web`, so activation never
 * blocks on the network and an unavailable source fails its route rows rather
 * than the composition.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the web runtime the screening run fetches through.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluRouteScreeningTool(
  ctx: Context,
  config: TaoluRouteScreeningConfig,
  deps: { web: WebRuntime },
): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
    description: 'Screen the public-data research routes for one disease against live PubMed evidence: per route a '
      + 'green/yellow/red duplication-screening verdict with its reason, the total PubMed hit count, and the evidence '
      + 'PMIDs actually read, or an explicit per-route failure when PubMed does not settle. When a draft narrative is '
      + 'supplied, every number in it must trace to a count or PMID of this run, otherwise the call is refused with '
      + 'REDLINE_VIOLATION. Screening is evidence triage only: it never promises a route will succeed as a study.',
    parameters: {
      diseaseQuery: {
        type: 'string',
        required: true,
        description: `English disease phrase or quoted expansion (for example '"breast cancer" OR "breast carcinoma"'), at most ${String(config.maxQueryChars)} characters; combined verbatim with each route's evidence expression.`,
      },
      routeIds: {
        type: 'array',
        items: { type: 'string', enum: ROUTE_IDS },
        description: 'Subset of the research route ids to screen; omit to screen all fourteen in catalogue order.',
      },
      draftText: {
        type: 'string',
        description: 'Optional draft narrative; every number in it must trace to a count or PMID of this run, otherwise the call is refused.',
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const outcome = await runScreening(args, { web: deps.web, config }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // tool spec drives a value of each row kind through the registry, so a
      // drift between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: args => presentRouteScreeningCall(args),
    presentResult: (args, result) => presentRouteScreeningResult(args, result),
  }))
}
