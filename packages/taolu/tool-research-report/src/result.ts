/**
 * The result envelope this package persists on `tool/result.meta`.
 *
 * The submitted report IS the canonical value: one payload, one schema, one
 * home for the reading. The tool result text is model-facing prose, so the
 * envelope carries every field the client's session card renders.
 * @module @deepseek-ai/dsh-tool-research-report/result
 */

import type { ToolResult } from '@deepseek-ai/dsh-tools'
import {
  MAX_REPORT_ENVELOPE_BYTES,
  assertWithinEnvelopeBytes,
  reportEnvelopeBytes,
  resultMetaSchema,
} from './wire.ts'
import type { TaoluResearchReportResult } from './wire.ts'

/** The persisted payload one settled research-report call carries; the report itself. */
export type TaoluResearchReportResultMeta = TaoluResearchReportResult

/**
 * Project one canonical tool value into the persisted payload.
 *
 * The protocol ceiling is asserted before the schema re-validation, so a body
 * that produced an over-bound payload reports the size failure rather than a
 * per-field bound failure; a payload inside the ceiling is then re-validated
 * field by field, so a reader never receives a durable record it would refuse.
 * @param value - the canonical `taolu_research_report` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 * @throws {import('./errors.ts').TaoluResearchReportError} `REPORT_OVER_BOUND` when the serialized envelope exceeds the protocol ceiling.
 * @throws {import('zod').ZodError} when the value is outside the envelope schema.
 */
export function researchReportMetaFromValue(value: TaoluResearchReportResult): TaoluResearchReportResultMeta {
  assertWithinEnvelopeBytes(value)
  return resultMetaSchema.parse(value)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, version-mismatched, or over-bound metadata returns
 * `undefined` so a reader reports an unreadable record instead of throwing
 * during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function researchReportResultMeta(meta: unknown): TaoluResearchReportResultMeta | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  if (!parsed.success) return undefined
  return reportEnvelopeBytes(parsed.data) > MAX_REPORT_ENVELOPE_BYTES ? undefined : parsed.data
}

/**
 * The envelope this package's presentation projector reads, or `undefined` for
 * a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function researchReportMetaFromResult(result: ToolResult): TaoluResearchReportResultMeta | undefined {
  return result.isError ? undefined : researchReportResultMeta(result.meta)
}
