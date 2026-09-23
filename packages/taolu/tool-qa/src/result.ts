/**
 * The result envelope this package persists on `tool/result.meta`, and the
 * failure-status mapping both the tool and the projection read.
 *
 * `meta` IS the canonical value: one payload, one schema, one home for the
 * reading. The tool result text is model-facing prose, so a client that parsed
 * it would be deriving routed answers and PMIDs from prose; the envelope
 * therefore carries every field the record renders.
 * @module @deepseek-ai/dsh-tool-qa/result
 */

import type { ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { TaoluQaErrorCode } from './errors.ts'
import type { TaoluQaStatus } from './types.ts'
import { recordSchema, type TaoluQaRecord } from './wire.ts'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluQaSettledStatus = Exclude<TaoluQaStatus, 'running'>

/** The projection payload one settled qa call persists; the record itself. */
export type TaoluQaResultMeta = TaoluQaRecord

/**
 * The settled status of every failure this package's own vocabulary can
 * produce, and of the two abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluQaErrorCode}, so adding a failure code
 * without deciding whether it means cancellation fails to compile. Only
 * cancellation maps to `cancelled`; every other failure is a `failed` run.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
  SERVICE_ROOT_MISSING: 'failed',
  SERVICE_UNLOADABLE: 'failed',
  SERVICE_FAILED: 'failed',
  SERVICE_RESULT_INVALID: 'failed',
  FEISHU_CREDENTIALS_MISSING: 'failed',
  MODEL_PATH_UNSUPPORTED: 'failed',
  INVALID_INPUT: 'failed',
  FILE_TYPE_UNSUPPORTED: 'failed',
  FILE_UNREADABLE: 'failed',
  FILE_TOO_LARGE: 'failed',
  PMID_OVER_BOUND: 'failed',
  GATEWAY_ERROR: 'failed',
} as const satisfies Record<TaoluQaErrorCode | 'ABORTED' | 'ABORTED_BEFORE_DISPATCH', TaoluQaSettledStatus>

/**
 * The status a settled failure carries, read from its durable error identity.
 *
 * The registry replaces an aborted call's result wholesale, so a cancelled run
 * has no `meta` at all: its status is derivable only from the error code, and
 * this mapping is the one place that decision lives. An unknown code — one
 * written by a build this reader does not know — is a failure.
 * @param error - the durable `tool/result.error` identity, when the tool attached one.
 * @returns the settled status and the stable code to report.
 */
export function qaStatusFromFailure(error: { name: string; code: string } | undefined): {
  status: TaoluQaSettledStatus
  code: string
} {
  const code: string = error?.code ?? 'TOOL_FAILED'
  const status = Object.hasOwn(FAILURE_STATUS, code)
    ? FAILURE_STATUS[code as keyof typeof FAILURE_STATUS]
    : 'failed'
  return { status, code }
}

/**
 * Project one canonical tool value into the persisted payload.
 *
 * The value is re-validated here, so a body that produced a field outside the
 * declared bounds fails at the tool boundary instead of writing a durable
 * payload a reader would later refuse.
 * @param value - the canonical result value of any of this package's tools.
 * @returns the versioned envelope stored on `tool/result.meta`.
 * @throws {import('zod').ZodError} when the value is outside the record schema.
 */
export function qaMetaFromValue(value: TaoluQaRecord): TaoluQaResultMeta {
  return recordSchema.parse(value)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function qaResultMeta(meta: unknown): TaoluQaResultMeta | undefined {
  const parsed = recordSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for a
 * failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function qaMetaFromResult(result: ToolResult): TaoluQaResultMeta | undefined {
  return result.isError ? undefined : qaResultMeta(result.meta)
}

/**
 * The presentation payload one value contributes, verified as lossless JSON.
 * @param value - the canonical result value.
 * @returns the same record as a JSON value a client renderer can replay.
 */
export function qaPresentationMeta(value: TaoluQaRecord): JsonValue {
  return qaMetaFromValue(value) as unknown as JsonValue
}
