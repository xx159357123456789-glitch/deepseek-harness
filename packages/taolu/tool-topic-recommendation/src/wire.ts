/**
 * The wire validation of one topic recommendation: the bounded request schema
 * the tool parses model arguments with, and the result envelope schema a
 * replay reader validates durable metadata with.
 *
 * Model arguments arrive as JSON, where static typing proves nothing, so the
 * request is validated and normalized here before the engine runs: every text
 * field is trimmed and bounded, the enums pin their vocabularies, and
 * `data_quality_flags` is sorted and deduped while the drug lists are deduped
 * — the same normalization the upstream pydantic `RecommendationRequest`
 * performs, which the recommendation library trusts its caller to apply. The
 * result envelope mirrors the library's `RecommendationResult` field for
 * field and adds the two identity fields every durable tool record carries.
 * @module @deepseek-ai/dsh-tool-topic-recommendation/wire
 */

import { z } from 'zod'
import { TAOLU_TOPIC_META_VERSION, TAOLU_TOPIC_TOOL_NAME } from './constants.ts'

/**
 * Protocol upper bounds for every value this capability reads or writes.
 * These are not deployment tunables and not business rules: a persisted
 * payload is re-validated on every replay, so a hostile or mistyped argument
 * must not become an unbounded read of the catalog or an unbounded payload.
 * Every bound admits the business's real vocabulary with wide headroom.
 */
export const WIRE_BOUNDS = {
  /** Characters in a department name. */
  department: 64,
  /** Characters in the disease field, which may join several names. */
  disease: 256,
  /** Characters in the direction hint. */
  directionHint: 256,
  /** Characters in the customer's original message. */
  customerMessage: 4096,
  /** Characters in one data-quality flag, including `manual:` entries. */
  qualityFlag: 64,
  /** Distinct data-quality flags one call may carry. */
  qualityFlags: 16,
  /** Characters in one drug name. */
  drugName: 128,
  /** Entries in one drug list. */
  drugList: 16,
  /** Characters in the target adverse event. */
  targetEvent: 256,
  /** Characters in the target SOC. */
  targetSoc: 128,
  /** Customer budget in 万元. */
  budgetWan: 1000,
  /** Target impact factor. */
  targetIf: 1000,
  /** Characters in an error message. */
  errorMessage: 1024,
  /** Characters in a catalog source label. */
  catalogSource: 64,
  /** Characters in the standing notice text. */
  notice: 1024,
  /** Characters in the guidance text. */
  guidance: 4096,
  /** Characters in a route's short catalog fields. */
  routeField: 128,
  /** Characters in a method highlight line. */
  methodHighlight: 512,
  /** Characters in a `+`-joined PMID list. */
  referencePmid: 256,
  /** Characters in a recommendation reason or talking point. */
  cardCopy: 2048,
  /** Characters in a rendered customer or operator solution. */
  solution: 8192,
  /** Cards one result may report; the engine's Top3 slice owns the real limit. */
  cards: 3,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/** The request intents the engine accepts, mirroring the upstream vocabulary. */
const intentSchema = z.enum(['clinical', 'bioinformatics', 'ai', 'unspecified'])

/** The structured MVP route types, mirroring the upstream vocabulary. */
const mvpRouteTypeSchema = z.enum(['', 'single_drug_signal', 'multi_drug_soc', 'multi_drug_timeline'])

/**
 * The model-facing request, mirroring the upstream `RecommendationRequest`
 * field for field. Every field except `disease` defaults the way the engine's
 * own `RecommendInput` defaults it, so an omitted field means "unknown", never
 * an invented value. Normalization mirrors the upstream pydantic model: text
 * is trimmed, `data_quality_flags` is sorted and deduped, and the drug lists
 * are deduped in first-occurrence order.
 */
export const requestSchema = z.object({
  /** Department name in Chinese; empty when unknown. */
  department: z.string().trim().max(WIRE_BOUNDS.department).default(''),
  /** Standard disease name(s); `、`-separated when several. */
  disease: z.string().trim().max(WIRE_BOUNDS.disease),
  /** Request intent; the engine accepts but ignores it, as upstream. */
  intent: intentSchema.default('unspecified'),
  /** Direction the customer explicitly asked for, such as `单细胞`. */
  direction_hint: z.string().trim().max(WIRE_BOUNDS.directionHint).default(''),
  /** Target impact factor, or `null`. */
  target_if: z.number().min(0).max(WIRE_BOUNDS.targetIf).nullable().default(null),
  /** Customer budget in 万元, or `null`. */
  budget_w: z.number().min(0).max(WIRE_BOUNDS.budgetWan).nullable().default(null),
  /** Whether the customer owns data, or `null` when unknown. */
  has_own_data: z.boolean().nullable().default(null),
  /** Confirmed data-quality flags; sorted and deduped as upstream. */
  data_quality_flags: z.array(z.string().trim().max(WIRE_BOUNDS.qualityFlag))
    .max(WIRE_BOUNDS.qualityFlags)
    .default([])
    .transform(flags => [...new Set(flags)].sort()),
  /** The customer's original message. */
  customer_message: z.string().trim().max(WIRE_BOUNDS.customerMessage).default(''),
  /** Restrict output to the legacy FAERS MVP whitelist contract. */
  mvp_only: z.boolean().default(false),
  /** Structured MVP route type requested. */
  mvp_route_type: mvpRouteTypeSchema.default(''),
  /** Study drugs for MVP scenarios; deduped as upstream. */
  study_drugs: z.array(z.string().trim().max(WIRE_BOUNDS.drugName))
    .max(WIRE_BOUNDS.drugList)
    .default([])
    .transform(drugs => [...new Set(drugs)]),
  /** Comparison drugs for MVP scenarios; deduped as upstream. */
  comparison_drugs: z.array(z.string().trim().max(WIRE_BOUNDS.drugName))
    .max(WIRE_BOUNDS.drugList)
    .default([])
    .transform(drugs => [...new Set(drugs)]),
  /** Target adverse event for MVP scenarios. */
  target_event: z.string().trim().max(WIRE_BOUNDS.targetEvent).default(''),
  /** Target SOC for MVP scenarios. */
  target_soc: z.string().trim().max(WIRE_BOUNDS.targetSoc).default(''),
}).strict()

/** One validated, normalized recommendation request. */
export type TaoluTopicRequest = z.infer<typeof requestSchema>

/** The terminal modes of one result: a normal Top3 or one of the six honest guidance states. */
export const modeSchema = z.enum([
  'routine_recommendation',
  'needs_data_confirmation',
  'needs_budget_confirmation',
  'needs_manual_consultation',
  'needs_catalog_completion',
  'needs_disease_library',
  'needs_disease_confirmation',
])

/** One Top3 card as the durable record carries it, mirroring the library's `RecommendationCard`. */
export const cardSchema = z.object({
  /** 1-based rank in the result. */
  rank: z.number().int().min(1).max(WIRE_BOUNDS.cards),
  /** Disease the card was matched against. */
  disease: boundedString(WIRE_BOUNDS.disease),
  /** Catalog name of the route. */
  route_name: boundedString(WIRE_BOUNDS.routeField),
  /** Method-first highlight line of the route. */
  method_highlight: boundedString(WIRE_BOUNDS.methodHighlight),
  /** Route family id, such as `single_cell`. */
  route_family: boundedString(WIRE_BOUNDS.routeField),
  /** Price text: the budget-matched tier when a budget was given. */
  price: boundedString(WIRE_BOUNDS.routeField),
  /** Displayed delivery time. */
  delivery_cycle: boundedString(WIRE_BOUNDS.routeField),
  /** Campaign the route is attached to, or empty. */
  activity: boundedString(WIRE_BOUNDS.routeField),
  /** Human-labeled data-quality requirements. */
  data_quality_requirements: z.array(boundedString(WIRE_BOUNDS.qualityFlag)).max(WIRE_BOUNDS.qualityFlags),
  /** PubMed ids that back the route, `+`-joined; often empty. */
  reference_pmid: boundedString(WIRE_BOUNDS.referencePmid),
  /** Business reason text assembled from catalog facts, verbatim. */
  recommendation_reason: boundedString(WIRE_BOUNDS.cardCopy),
  /** Customer-facing talking point, verbatim. */
  customer_talking_point: boundedString(WIRE_BOUNDS.cardCopy),
  /** Rendered customer solution for formal output, else empty. */
  customer_solution: boundedString(WIRE_BOUNDS.solution),
  /** Rendered operator solution for formal output, else empty. */
  operator_solution: boundedString(WIRE_BOUNDS.solution),
}).strict()

/**
 * One settled recommendation result as the durable record carries it: the
 * library's `RecommendationResult` fields verbatim plus the envelope identity.
 */
export const resultSchema = z.object({
  metaVersion: z.literal(TAOLU_TOPIC_META_VERSION),
  tool: z.literal(TAOLU_TOPIC_TOOL_NAME),
  /** Terminal mode of this result. */
  mode: modeSchema,
  /** Catalog source the result was served from, such as `feishu`. */
  catalog_source: boundedString(WIRE_BOUNDS.catalogSource),
  /** Standing disclaimer text tied to the catalog source, verbatim. */
  notice: boundedString(WIRE_BOUNDS.notice),
  /** Honest guidance text; explains what is missing when no cards are returned. */
  guidance: boundedString(WIRE_BOUNDS.guidance),
  /** Up to three ranked cards; empty unless `mode` is `routine_recommendation`. */
  cards: z.array(cardSchema).max(WIRE_BOUNDS.cards),
}).strict()

/** The canonical result value one settled call returns. */
export type TaoluTopicResult = z.infer<typeof resultSchema>
