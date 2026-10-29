/**
 * The `taolu_topic_recommendation` tool: one bounded run that validates and
 * normalizes the model's request, asks the topic-recommendation engine for a
 * Top3 of route cards over the activation-loaded catalog snapshot, and returns
 * either the cards or the honest guidance state that names what is missing.
 *
 * The engine's business copy — recommendation reasons, talking points,
 * guidance lines, the standing notice — is catalog data, and the tool passes
 * it through verbatim: the render adds field labels only, and a guidance state
 * is never filled in with a default text. Every failure except caller
 * cancellation is thrown as a stable coded error for the registry to
 * normalize; an aborted call propagates the registry's own cancellation
 * identity.
 * @module @deepseek-ai/dsh-tool-topic-recommendation/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolDefinition, ToolResult } from '@deepseek-ai/dsh-tools'
import { RecommendationEngine, type RecommendInput } from '@deepseek-ai/dsh-topic-recommendation'
import { TAOLU_TOPIC_META_VERSION, TAOLU_TOPIC_TOOL_NAME } from './constants.ts'
import { TaoluTopicError } from './errors.ts'
import { requestSchema, resultSchema, WIRE_BOUNDS, type TaoluTopicResult } from './wire.ts'

/**
 * Run one recommendation over the activation-loaded catalog.
 *
 * The request is validated and normalized by the wire schema before the
 * engine sees it; the engine's result is then wrapped in the envelope
 * identity fields without touching a single business string. The run always
 * serves the formal (customer-ready) card contract, matching the pre-sale
 * deployment's use: with no budget the engine answers `needs_budget_confirmation`
 * instead of guessing.
 * @param request - the model's arguments, however malformed.
 * @param engine - the recommendation engine over the verified snapshot.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result envelope.
 * @throws {TaoluTopicError} `INVALID_INPUT` when the request fails the schema.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export function runRecommendation(request: unknown, engine: RecommendationEngine, signal: AbortSignal): TaoluTopicResult {
  const parsed = requestSchema.safeParse(request)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map(issue => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ')
      .slice(0, WIRE_BOUNDS.errorMessage)
    throw new TaoluTopicError('INVALID_INPUT', `the request did not match the input schema: ${issues}`)
  }
  assertNotAborted(signal)
  const input: RecommendInput = { ...parsed.data, formal_only: true }
  const result = engine.recommend(input)
  return {
    metaVersion: TAOLU_TOPIC_META_VERSION,
    tool: TAOLU_TOPIC_TOOL_NAME,
    mode: result.mode,
    catalog_source: result.catalog_source,
    notice: result.notice,
    guidance: result.guidance,
    cards: result.cards.map(card => ({ ...card, data_quality_requirements: [...card.data_quality_requirements] })),
  }
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the topic recommendation call was cancelled', 'AbortError')
}

/**
 * Throw the registry's cancellation identity when the caller has aborted.
 * @param signal - the caller's cancellation signal.
 */
function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError()
}

/**
 * The model-facing text of one result: the guidance line when the engine
 * wrote one, then every card's catalog copy verbatim under structural field
 * labels, then the standing notice. Optional card lines appear only when the
 * catalog fills them.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluTopicResult): string {
  const lines: string[] = []
  if (value.guidance !== '') lines.push(value.guidance, '')
  for (const card of value.cards) {
    lines.push(`${card.rank}. ${card.route_name}（${card.price} / ${card.delivery_cycle}）`)
    lines.push(`推荐理由：${card.recommendation_reason}`)
    lines.push(`客户话术：${card.customer_talking_point}`)
    if (card.reference_pmid !== '') lines.push(`基准文献 PMID：${card.reference_pmid}`)
    if (card.activity !== '') lines.push(`活动：${card.activity}`)
    if (card.data_quality_requirements.length > 0) {
      lines.push(`数据质量要求：${card.data_quality_requirements.join('、')}`)
    }
    lines.push('')
  }
  lines.push(value.notice)
  return lines.join('\n')
}

/**
 * Pending-call presentation: a card titled by the requested disease.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluTopicCall(args: { disease: string }): GenericCallView {
  const disease = args.disease.trim()
  return { card: 'generic', title: disease === '' ? 'Topic recommendation' : disease, kind: 'search' }
}

/**
 * Completed-call presentation: a card titled by the disease and the mode the
 * run settled in, or `undefined` when the record is unreadable.
 * @param args - the model arguments; the title carries the requested disease.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluTopicResult(args: { disease: string }, result: ToolResult): GenericCallView | undefined {
  const meta = topicMetaFromResult(result)
  if (meta === undefined) return undefined
  const disease = args.disease.trim()
  const label = disease === '' ? 'Topic recommendation' : disease
  return { card: 'generic', title: `${label} — ${meta.mode}`, kind: 'search' }
}

/**
 * The record this package's presentation projector reads, or `undefined` for a
 * failed call or an unreadable payload. Malformed, foreign, or
 * version-mismatched metadata narrows to `undefined` so a reader reports an
 * unreadable record instead of throwing during a replay.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
function topicMetaFromResult(result: ToolResult): TaoluTopicResult | undefined {
  if (result.isError) return undefined
  const parsed = resultSchema.safeParse(result.meta)
  return parsed.success ? parsed.data : undefined
}

/** One Top3 card as the output schema declares it. */
const cardSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    rank: { type: 'integer', required: true },
    disease: { type: 'string', required: true },
    route_name: { type: 'string', required: true },
    method_highlight: { type: 'string', required: true },
    route_family: { type: 'string', required: true },
    price: { type: 'string', required: true },
    delivery_cycle: { type: 'string', required: true },
    activity: { type: 'string', required: true },
    data_quality_requirements: { type: 'array', required: true, items: { type: 'string' } },
    reference_pmid: { type: 'string', required: true },
    recommendation_reason: { type: 'string', required: true },
    customer_talking_point: { type: 'string', required: true },
    customer_solution: { type: 'string', required: true },
    operator_solution: { type: 'string', required: true },
  },
} as const

/**
 * The output schema of one settled run. The schema requires the envelope
 * fields every mode carries, so a body that forgot one fails at the registry
 * instead of returning a value a reader would have to interpret.
 */
const outputSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    metaVersion: { type: 'integer', required: true, const: TAOLU_TOPIC_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_TOPIC_TOOL_NAME },
    mode: {
      type: 'string',
      required: true,
      enum: [
        'routine_recommendation',
        'needs_data_confirmation',
        'needs_budget_confirmation',
        'needs_manual_consultation',
        'needs_catalog_completion',
        'needs_disease_library',
        'needs_disease_confirmation',
      ],
    },
    catalog_source: { type: 'string', required: true },
    notice: { type: 'string', required: true },
    guidance: { type: 'string', required: true },
    cards: { type: 'array', required: true, items: cardSchemaSpec },
  },
} as const

/**
 * Build the `taolu_topic_recommendation` tool definition over one engine.
 * @param engine - the recommendation engine over the verified snapshot.
 * @returns the registry-ready definition.
 */
export function topicToolDefinition(engine: RecommendationEngine): ToolDefinition {
  return defineTool({
    name: TAOLU_TOPIC_TOOL_NAME,
    description: 'Recommend up to three taolu route cards for one customer request from the deployment\'s '
      + 'manifest-verified catalog snapshot, or answer with the honest guidance state naming what is missing '
      + '(budget, disease mapping, evidence, catalog cards, or human consultation). Each card carries the '
      + 'catalog\'s own price, delivery cycle, recommendation reason, customer talking point, and benchmark '
      + 'PMIDs verbatim; a guidance state explains what to confirm instead of recommending. The tool never '
      + 'invents routes, never rewrites catalog copy, and never promises publication or data fit.',
    parameters: {
      disease: {
        type: 'string',
        required: true,
        description: 'Standard disease name in Chinese, such as 肺癌; join several with 、. Required.',
      },
      department: {
        type: 'string',
        description: 'Department name in Chinese, such as 呼吸科. Omit when unknown.',
      },
      intent: {
        type: 'string',
        enum: ['clinical', 'bioinformatics', 'ai', 'unspecified'],
        description: 'Request intent label; accepted and ignored by the engine. Default unspecified.',
      },
      direction_hint: {
        type: 'string',
        description: 'Direction the customer explicitly asked for, such as 单细胞; formal cards that do not '
          + 'match it are filtered out.',
      },
      target_if: {
        oneOf: [{ type: 'number' }, { type: 'null' }],
        description: 'Target impact factor the customer aims at, or null.',
      },
      budget_w: {
        oneOf: [{ type: 'number' }, { type: 'null' }],
        description: 'Customer budget in 万元, such as 4.5, or null. Without a budget the answer is the '
          + 'budget-confirmation guidance instead of cards; a budget of 10 or more routes to human consultation.',
      },
      has_own_data: {
        oneOf: [{ type: 'boolean' }, { type: 'null' }],
        description: 'Whether the customer owns data, or null when unknown.',
      },
      data_quality_flags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Confirmed data-quality flags, such as drug_study or human_data.',
      },
      customer_message: {
        type: 'string',
        description: 'The customer\'s original message text.',
      },
      mvp_only: {
        type: 'boolean',
        description: 'Restrict output to the legacy FAERS MVP whitelist contract. Default false.',
      },
      mvp_route_type: {
        type: 'string',
        enum: ['', 'single_drug_signal', 'multi_drug_soc', 'multi_drug_timeline'],
        description: 'Structured MVP route type requested; empty means no preference.',
      },
      study_drugs: {
        type: 'array',
        items: { type: 'string' },
        description: 'Study drugs for MVP scenarios.',
      },
      comparison_drugs: {
        type: 'array',
        items: { type: 'string' },
        description: 'Comparison drugs for MVP scenarios.',
      },
      target_event: {
        type: 'string',
        description: 'Target adverse event for MVP scenarios.',
      },
      target_soc: {
        type: 'string',
        description: 'Target SOC for MVP scenarios.',
      },
    },
    output: {
      // The registry validates the body against `outputSchemaSpec` before
      // render, so a value here is already canonical; the zod schema in
      // `./wire` is the reading side and the specs' drift check.
      schema: outputSchemaSpec,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => value,
    },
    isConcurrencySafe: () => true,
    execute(args, exec) {
      return Promise.resolve(runRecommendation(args, engine, exec.signal))
    },
    presentCall: presentTaoluTopicCall,
    presentResult: presentTaoluTopicResult,
  })
}

/**
 * Register the `taolu_topic_recommendation` tool.
 *
 * The engine reads the verified snapshot held in memory, so a call performs no
 * file I/O; the snapshot on disk is only read once, at activation.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param engine - the recommendation engine over the verified snapshot.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluTopicTool(ctx: Context, engine: RecommendationEngine): () => void {
  return ctx.tools.register(topicToolDefinition(engine))
}
