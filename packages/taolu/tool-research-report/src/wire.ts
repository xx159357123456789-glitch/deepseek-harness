/**
 * The wire validation of one submitted research report and of its persisted
 * envelope, and the protocol and safety bounds every value crossing a durable
 * or wire boundary is held to.
 *
 * The model's report arguments cross the tool-JSON boundary, and the validated
 * report is persisted on `tool/result.meta`, where static typing proves
 * nothing: the payload may have been written by another build, and a client
 * renders its session card from it. This module is the single home of those
 * schemas and of the ceilings they enforce: the tool body and the reader
 * validate through them, while the registry-facing parameter and output schemas
 * restate the field set and enums the schema dialect can express — it carries
 * no length or count keyword, so those bounds live here alone.
 * @module @deepseek-ai/dsh-tool-research-report/wire
 */

import { z } from 'zod'
import {
  TAOLU_RESEARCH_LIBRARIES,
  TAOLU_RESEARCH_REPORT_META_VERSION,
  TAOLU_RESEARCH_REPORT_TOOL_NAME,
} from './constants.ts'
import { TaoluResearchReportError } from './errors.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * persists.
 *
 * These are not deployment tunables: the package takes no configuration, and a
 * durable payload is re-validated on every replay and rendered by a client, so
 * its size is bounded by this protocol. The per-field bounds cap a maximal
 * legal report far below the serialized-envelope ceiling; the ceiling is
 * asserted at the write and read paths so a future bound change cannot
 * silently grow a durable payload past it.
 */
export const WIRE_BOUNDS = {
  /** Characters in the report topic. */
  topic: 200,
  /** Library entries one report may carry; the roster itself holds eight. */
  libraries: 8,
  /** Evidence items one library entry may report. */
  evidenceCount: 9999,
  /** Characters in one library summary. */
  summary: 500,
  /** Characters in one library reason. */
  reason: 300,
  /** Characters in the cross-library conclusion. */
  conclusion: 1000,
  /** Limitation lines one report may carry. */
  limitationItems: 8,
  /** Characters in one limitation line. */
  limitationChars: 300,
  /** UTF-8 bytes of one serialized envelope. */
  envelopeBytes: 64 * 1024,
} as const

/** The serialized-envelope protocol ceiling; see {@link WIRE_BOUNDS.envelopeBytes}. */
export const MAX_REPORT_ENVELOPE_BYTES = WIRE_BOUNDS.envelopeBytes

/** One taolu research library of the closed roster. */
export type TaoluResearchLibrary = (typeof TAOLU_RESEARCH_LIBRARIES)[number]

/** How far one library's research got in this round. */
export const libraryStatusSchema = z.enum(['完成', '部分完成', '失败', '未执行'])

/** How far one library's research got in this round. */
export type TaoluResearchLibraryStatus = z.infer<typeof libraryStatusSchema>

/** The statuses whose entry must state why it carries no complete reading. */
const REASON_REQUIRED_STATUSES: ReadonlySet<TaoluResearchLibraryStatus> = new Set(['失败', '未执行'])

/** One library's finding: its status, the evidence it contributed, and its summary. */
export const libraryFindingSchema = z.object({
  library: z.enum(TAOLU_RESEARCH_LIBRARIES),
  status: libraryStatusSchema,
  evidenceCount: z.number().int().min(0).max(WIRE_BOUNDS.evidenceCount),
  summary: z.string().min(1).max(WIRE_BOUNDS.summary),
  // A stated reason must carry text: the failure and not-executed statuses
  // answer "why", and a blank reason renders a reason line with nothing after
  // it. The value is judged, not rewritten.
  reason: z.string().max(WIRE_BOUNDS.reason).refine(value => value.trim() !== '', {
    message: 'reason must not be blank',
  }).optional(),
}).strict().refine(
  finding => !REASON_REQUIRED_STATUSES.has(finding.status) || finding.reason !== undefined,
  { path: ['reason'], message: 'reason is required when the status is 失败 or 未执行' },
)

/** One library's finding. */
export type TaoluResearchLibraryFinding = z.infer<typeof libraryFindingSchema>

const librariesSchema = z.array(libraryFindingSchema)
  .min(1)
  .max(WIRE_BOUNDS.libraries)
  .superRefine((libraries, context) => {
    const seen = new Set<TaoluResearchLibrary>()
    for (const [index, finding] of libraries.entries()) {
      if (seen.has(finding.library)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'library'],
          message: `library ${finding.library} is reported more than once`,
        })
      }
      seen.add(finding.library)
    }
  })

const topicSchema = z.string().min(1).max(WIRE_BOUNDS.topic)
const conclusionSchema = z.string().min(1).max(WIRE_BOUNDS.conclusion)
const limitationsSchema = z.array(z.string().max(WIRE_BOUNDS.limitationChars)).max(WIRE_BOUNDS.limitationItems)

/** The report fields, shared verbatim by the input schema and the envelope. */
const reportFields = {
  topic: topicSchema,
  libraries: librariesSchema,
  conclusion: conclusionSchema,
  limitations: limitationsSchema,
} as const

/**
 * The model's structured report submission, validated at the tool boundary.
 * The envelope schema below carries the same fields, so the durable payload is
 * the report itself beside its protocol identity.
 */
export const reportSchema = z.object(reportFields).strict()

/** The model's structured report submission. */
export type TaoluResearchReport = z.infer<typeof reportSchema>

/**
 * One submitted report as the tool's canonical value and as the payload
 * persisted on `tool/result.meta`: one payload, one schema, one home for the
 * reading. This is the contract the client's session card renders from.
 */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_RESEARCH_REPORT_TOOL_NAME),
  metaVersion: z.literal(TAOLU_RESEARCH_REPORT_META_VERSION),
  ...reportFields,
}).strict()

/** One submitted report, as the durable envelope carries it. */
export type TaoluResearchReportResult = z.infer<typeof resultMetaSchema>

/**
 * The UTF-8 byte length of one value's lossless JSON serialization.
 * @param value - any JSON-serializable value; a value with no serialization measures as empty.
 * @returns the byte length of its serialized form.
 */
export function reportEnvelopeBytes(value: unknown): number {
  // `JSON.stringify` returns `undefined` only for values with no JSON form
  // (a function, a symbol, or `undefined` itself); an empty serialization
  // measures as over-nothing and is refused by the caller's schema anyway.
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length
}

/**
 * Assert the serialized-envelope protocol ceiling at a write or read path.
 * @param value - the envelope about to be persisted or served.
 * @throws {TaoluResearchReportError} `REPORT_OVER_BOUND` when the serialization exceeds the ceiling.
 */
export function assertWithinEnvelopeBytes(value: unknown): void {
  if (reportEnvelopeBytes(value) > MAX_REPORT_ENVELOPE_BYTES) {
    throw new TaoluResearchReportError(
      'REPORT_OVER_BOUND',
      `the serialized report envelope exceeds the ${String(MAX_REPORT_ENVELOPE_BYTES)}-byte protocol ceiling`,
    )
  }
}
