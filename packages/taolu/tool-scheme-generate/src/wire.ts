/**
 * The wire validation of one scheme-generation result and its self-check
 * report, the manifest schema, and the protocol and safety bounds every value
 * crossing a durable or wire boundary is held to.
 *
 * A tool result is persisted as session state and re-read on replay, where
 * static typing proves nothing, so its shape is validated here and its size is
 * bounded by the protocol rather than by whichever configuration produced the
 * value. The configuration ceiling lives beside the bounds so the producer,
 * the reader, and the deployment check derive from one table.
 * @module @deepseek-ai/dsh-tool-scheme-generate/wire
 */

import { z } from 'zod'
import { TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * writes. These are not deployment tunables: a persisted payload is
 * re-validated on every replay, so a mistyped configuration must not become an
 * unbounded payload. A deployment configures its own value bound inside
 * {@link CONFIG_CEILINGS}, and `assertConfigBounds` rejects a configuration
 * above it at activation.
 */
export const WIRE_BOUNDS = {
  /** Characters in a template id from the manifest. */
  templateId: 256,
  /** Characters in a template file name. */
  fileName: 256,
  /** Characters in a template relative path or an output path. */
  path: 512,
  /** Characters in a SHA-256 hex digest. */
  sha256Hex: 64,
  /** Characters in one marker text or slot name. */
  marker: 128,
  /** Declared slots one template may carry, and keys one input map may carry. */
  slots: 32,
  /** Pending slots one report may list. */
  pendingSlots: 32,
  /** Self-check gates one report carries. */
  gates: 4,
  /** Characters in one gate's detail line. */
  gateDetail: 512,
  /** Distinct comment-residue tokens one report may list. */
  commentsResidue: 16,
  /** Characters in an ISO-8601 timestamp. */
  timestamp: 32,
  /** Characters in a conclusion message. */
  conclusion: 1024,
  /** Distinct limitations one result may report. */
  limitations: 16,
  /** Characters in an error or limitation message. */
  errorMessage: 1024,
  /** Characters in an error code. */
  errorCode: 64,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/**
 * Safety ceilings for the configuration fields whose value drives real work.
 * The value ceiling admits a full AI-generated materials section with
 * headroom, and exists so a mistyped field cannot become an unbounded write
 * into a document.
 */
export const CONFIG_CEILINGS = {
  /** Characters one injected value may carry. */
  maxValueChars: 8192,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/** One manifest entry as the template manifest declares it. */
export const manifestEntrySchema = z.object({
  id: boundedString(WIRE_BOUNDS.templateId).min(1),
  level1: boundedString(WIRE_BOUNDS.marker).min(1),
  level2: boundedString(WIRE_BOUNDS.marker).min(1).nullable(),
  relativePath: boundedString(WIRE_BOUNDS.path).min(1),
  fileName: boundedString(WIRE_BOUNDS.fileName).min(1),
  sha256: boundedString(WIRE_BOUNDS.sha256Hex).regex(/^[0-9a-f]{64}$/u),
  bytes: z.number().int().positive(),
  curlyVars: z.array(boundedString(WIRE_BOUNDS.marker).min(1)).max(WIRE_BOUNDS.slots),
  userMarkers: z.array(boundedString(WIRE_BOUNDS.marker).min(1)).max(WIRE_BOUNDS.slots),
  aiMarkers: z.array(boundedString(WIRE_BOUNDS.marker).min(1)).max(WIRE_BOUNDS.slots),
}).strict()

/** The manifest: a non-empty list of entries. */
export const manifestSchema = z.array(manifestEntrySchema).min(1)

/** One manifest entry as the engine consumes it. */
export type TemplateManifestEntry = z.infer<typeof manifestEntrySchema>

/** The input source one slot is filled from. */
export const slotSourceSchema = z.enum(['values', 'aiMaterials'])

/** One filled slot as the self-check report records it. */
export const slotApplicationSchema = z.object({
  /** The slot key as it appears in `values` / `aiMaterials`. */
  slot: boundedString(WIRE_BOUNDS.marker),
  source: slotSourceSchema,
  /** True when the slot carries the pending placeholder instead of a real value. */
  pending: z.boolean(),
  /** Occurrences of the slot's marker the fill rewrote. */
  replacements: z.number().int().nonnegative(),
}).strict()

/** The four self-check gates, in report order. */
export const gateIdSchema = z.enum(['structure', 'zero_residue', 'slot_closure', 'count_alignment'])

/** One gate's verdict with its evidence line. */
export const gateReportSchema = z.object({
  id: gateIdSchema,
  ok: z.boolean(),
  detail: boundedString(WIRE_BOUNDS.gateDetail),
}).strict()

/** The self-check report one generation produces, as the result carries it. */
export const reportSchema = z.object({
  gates: z.array(gateReportSchema).length(WIRE_BOUNDS.gates),
  slots: z.array(slotApplicationSchema).max(WIRE_BOUNDS.slots),
  /** Slots that carry the pending placeholder; empty for a fully supplied call. */
  pendingSlots: z.array(boundedString(WIRE_BOUNDS.marker)).max(WIRE_BOUNDS.pendingSlots),
  /**
   * Marker tokens left in `word/comments.xml`, if the template carries
   * comments. The residue gates cover the body only (F3); comment markers are
   * reported here, never silently filled or silently dropped.
   */
  commentsResidue: z.array(boundedString(WIRE_BOUNDS.marker)).max(WIRE_BOUNDS.commentsResidue),
  paragraphsOriginal: z.number().int().nonnegative(),
  paragraphsOutput: z.number().int().nonnegative(),
}).strict()

/** The terminal statuses one settled call reports. */
export const statusSchema = z.enum(['generated', 'generated_with_pending'])

/** One settled scheme-generation result as the durable record carries it. */
export const resultSchema = z.object({
  status: statusSchema,
  metaVersion: z.literal(TAOLU_SCHEME_META_VERSION),
  tool: z.literal(TAOLU_SCHEME_TOOL_NAME),
  /** When the generation ran, ISO-8601 UTC to second precision. */
  generatedAt: boundedString(WIRE_BOUNDS.timestamp),
  templateId: boundedString(WIRE_BOUNDS.templateId),
  templateFile: boundedString(WIRE_BOUNDS.fileName),
  /** SHA-256 of the template bytes the fill consumed. */
  templateSha256: boundedString(WIRE_BOUNDS.sha256Hex),
  /** Absolute path of the written draft docx. */
  outputPath: boundedString(WIRE_BOUNDS.path),
  outputBytes: z.number().int().nonnegative(),
  /** Slots filled with a real value (pending slots excluded). */
  filledSlots: z.number().int().nonnegative(),
  pendingSlots: z.array(boundedString(WIRE_BOUNDS.marker)).max(WIRE_BOUNDS.pendingSlots),
  /** True when at least one slot carries the pending placeholder. */
  hasPending: z.boolean(),
  report: reportSchema,
  conclusion: boundedString(WIRE_BOUNDS.conclusion),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations),
}).strict()

/** The canonical result value one settled call returns. */
export type TaoluSchemeResult = z.infer<typeof resultSchema>

/** One filled slot as a report records it. */
export type TaoluSchemeSlotApplication = z.infer<typeof slotApplicationSchema>

/** One gate verdict as a report records it. */
export type TaoluSchemeGateReport = z.infer<typeof gateReportSchema>

/** The self-check report one generation produces. */
export type TaoluSchemeReport = z.infer<typeof reportSchema>

/**
 * The durable status of a run as the `taoluScheme` projection stores it. A
 * draft with pending slots is a successful generation and never folds into
 * `failed`.
 */
export const durableStatusSchema = z.enum(['generated', 'generated_with_pending', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['generated', 'generated_with_pending', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One scheme generation as the durable record carries it.
 *
 * `result` is optional because one closed object covers all states: a running
 * or thrown-failure run carries none.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    templateId: z.string().max(WIRE_BOUNDS.templateId),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: resultSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One scheme generation as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluScheme` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_SCHEME_TOOL_NAME),
  metaVersion: z.literal(TAOLU_SCHEME_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluScheme` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
