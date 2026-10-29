/**
 * The wire validation of one product-match call and of its persisted envelope,
 * and the protocol and safety bounds every value crossing a durable or wire
 * boundary is held to.
 *
 * The profile argument crosses the model/tool-JSON boundary, and the settled
 * result is persisted on `tool/result.meta`, where static typing proves
 * nothing. This module is the single home of those schemas and of the ceilings
 * they enforce: the tool body validates through them, while the
 * registry-facing parameter and output schemas restate the field set the
 * schema dialect can express — it carries no length or count keyword, so those
 * bounds live here alone.
 *
 * {@link profileSchema} mirrors the `@deepseek-ai/dsh-product-matching`
 * `ClientProfile` contract field by field: the six required fields of the
 * upstream V1 core, every later field optional because the upstream dataclass
 * defaults it (`''`, or `null` for `grant_deadline_days`). The strict object
 * rejects a key the contract does not know, so a profile field added upstream
 * fails here — loudly — until this schema learns it.
 * @module @deepseek-ai/dsh-tool-product-matching/wire
 */

import { z } from 'zod'
import { TAOLU_PRODUCT_MATCH_META_VERSION, TAOLU_PRODUCT_MATCH_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * persists. These are not deployment tunables: the package takes no
 * configuration, and a durable payload is re-validated on every replay, so its
 * size is bounded by this protocol rather than by whichever call produced it.
 */
export const WIRE_BOUNDS = {
  /** Characters in a tag-like profile field (an enumerated or short answer). */
  profileTag: 256,
  /** Characters in a free-text or multi-select profile field. */
  profileText: 2048,
  /** Days until a grant deadline; the bound admits any plannable horizon. */
  grantDeadlineDays: 36500,
  /** Characters in a product or fund-category id. */
  entryId: 64,
  /** Characters in a product or fund-category display name. */
  entryName: 128,
  /** Characters in a product quotation text. */
  priceText: 256,
  /** Characters in a priority label. */
  priority: 32,
  /** Characters in a match reason. */
  reason: 1024,
  /** Characters in a deliverable, selling-point, or constraint sentence. */
  productCopy: 512,
  /** Characters in one capability tag or suggested role. */
  tag: 64,
  /** Capability tags one match may carry. */
  capabilities: 8,
  /** Matches one result may carry; the tree appends at most one primary and two alternatives. */
  matches: 8,
  /** Characters in a fund level or fit text. */
  fundCopy: 256,
  /** Characters in one fund eligibility condition. */
  condition: 512,
  /** Conditions or suggested roles one fund category may carry. */
  fundList: 8,
  /** Fund categories one result may carry; the longest compiled path holds three. */
  fundPath: 5,
  /** Characters in one limitation line. */
  limitation: 512,
  /** Limitation lines one result may carry. */
  limitations: 8,
  /** Characters in an INVALID_INPUT message naming the violated rules. */
  errorMessage: 1024,
} as const

/** A bounded tag-like profile field: an enumerated or short answer. */
const tagField = z.string().max(WIRE_BOUNDS.profileTag)

/** A bounded free-text profile field: prose or a comma-separated multi-select. */
const textField = z.string().max(WIRE_BOUNDS.profileText)

/**
 * The client profile, mirrored field by field from the library's
 * `ClientProfile` contract. The six required fields accept an empty string
 * because the upstream decision tree reads it (the fixture set exercises one);
 * optional fields are absent-or-value, matching the upstream dataclass
 * defaults.
 */
export const profileSchema = z.object({
  role: tagField,
  disease: tagField,
  goal: tagField,
  data_situation: tagField,
  budget: tagField,
  timeline: tagField,
  experiment_condition: tagField.optional(),
  product_preference: tagField.optional(),
  degree_type: tagField.optional(),
  institution_type: tagField.optional(),
  hospital_level: tagField.optional(),
  department: tagField.optional(),
  professional_title: tagField.optional(),
  research_field: tagField.optional(),
  sci_if: tagField.optional(),
  sci_status: tagField.optional(),
  has_project: tagField.optional(),
  current_stage: tagField.optional(),
  proposal_status: tagField.optional(),
  graduation_requirement: tagField.optional(),
  clinical_sample: tagField.optional(),
  bioinfo_basis: tagField.optional(),
  difficulties: textField.optional(),
  sample_models: textField.optional(),
  funding_source: tagField.optional(),
  weekly_hours: tagField.optional(),
  full_time_status: tagField.optional(),
  learning_preference: tagField.optional(),
  evaluation_products: tagField.optional(),
  has_degree_delivery: tagField.optional(),
  research_problem: textField.optional(),
  research_foundation: textField.optional(),
  hypothesis_status: tagField.optional(),
  hypothesis_text: textField.optional(),
  grant_year: tagField.optional(),
  grant_type: tagField.optional(),
  grant_deadline_days: z.number().int().min(0).max(WIRE_BOUNDS.grantDeadlineDays).nullable().optional(),
  grant_materials: textField.optional(),
  grant_support_items: textField.optional(),
  network_research_type: tagField.optional(),
  chinese_medicines: textField.optional(),
  western_drugs: textField.optional(),
  toxicants: textField.optional(),
  compound_molecular_weight: tagField.optional(),
  planned_experiments: textField.optional(),
  snowball_routes: textField.optional(),
}).strict()

/** The client profile as the tool boundary validates it. */
export type TaoluProductMatchProfile = z.infer<typeof profileSchema>

/**
 * The model's product-match arguments, validated at the tool boundary. The
 * registry's parameter root is an implicit open object, so the strict object
 * here is what rejects an unknown top-level key.
 */
export const requestSchema = z.object({
  profile: profileSchema,
}).strict()

/** The model's product-match arguments. */
export type TaoluProductMatchRequest = z.infer<typeof requestSchema>

/** One product match as a result reports it, with the library's field names verbatim. */
export const productMatchSchema = z.object({
  product_id: z.string().max(WIRE_BOUNDS.entryId),
  name: z.string().max(WIRE_BOUNDS.entryName),
  price_text: z.string().max(WIRE_BOUNDS.priceText),
  priority: z.string().max(WIRE_BOUNDS.priority),
  reason: z.string().max(WIRE_BOUNDS.reason),
  deliverable: z.string().max(WIRE_BOUNDS.productCopy),
  selling_point: z.string().max(WIRE_BOUNDS.productCopy),
  constraint: z.string().max(WIRE_BOUNDS.productCopy),
  capabilities: z.array(z.string().max(WIRE_BOUNDS.tag)).max(WIRE_BOUNDS.capabilities),
}).strict()

/** One product match as a result reports it. */
export type TaoluProductMatch = z.infer<typeof productMatchSchema>

/** One fund category as a result reports it, with the library's field names verbatim. */
export const fundCategorySchema = z.object({
  id: z.string().max(WIRE_BOUNDS.entryId),
  name: z.string().max(WIRE_BOUNDS.entryName),
  level: z.string().max(WIRE_BOUNDS.fundCopy),
  fit_text: z.string().max(WIRE_BOUNDS.fundCopy),
  conditions: z.array(z.string().max(WIRE_BOUNDS.condition)).max(WIRE_BOUNDS.fundList),
  suggest_when: z.array(z.string().max(WIRE_BOUNDS.tag)).max(WIRE_BOUNDS.fundList),
}).strict()

/** One fund category as a result reports it. */
export type TaoluProductFundCategory = z.infer<typeof fundCategorySchema>

/**
 * The settlement of one call: `matched` when the tree recommended at least one
 * product, `manual_review` when every match is the manual-research-review
 * fallback. The fallback is a reading of its own — a hand-off, never a "no
 * product fits" verdict — so it keeps its own status rather than folding into
 * `matched`.
 */
export const statusSchema = z.enum(['matched', 'manual_review'])

/** The settlement of one call. */
export type TaoluProductMatchStatus = z.infer<typeof statusSchema>

/**
 * One settled product match as the tool's canonical value and as the payload
 * persisted on `tool/result.meta`: one payload, one schema, one home for the
 * reading. `matches` carries at least one entry because the tree always
 * returns one (the unknown-goal branch yields the manual review).
 */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_PRODUCT_MATCH_TOOL_NAME),
  metaVersion: z.literal(TAOLU_PRODUCT_MATCH_META_VERSION),
  status: statusSchema,
  matches: z.array(productMatchSchema).min(1).max(WIRE_BOUNDS.matches),
  fund_path: z.array(fundCategorySchema).max(WIRE_BOUNDS.fundPath),
  limitations: z.array(z.string().max(WIRE_BOUNDS.limitation)).max(WIRE_BOUNDS.limitations),
}).strict()

/** One settled product match, as the durable envelope carries it. */
export type TaoluProductMatchResult = z.infer<typeof resultMetaSchema>
