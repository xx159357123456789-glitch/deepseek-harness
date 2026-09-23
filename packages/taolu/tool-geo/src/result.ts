/**
 * The result envelope this package persists on `tool/result.meta`, and the
 * status mappings both the tool and the projection read.
 *
 * `meta` is the only channel a client reads for structured sample facts: the
 * tool result text is model-facing prose, and a client that parsed it would be
 * deriving sample structures from prose. The envelope is the settled result
 * value itself, so the union the model reads and the union a client folds are
 * one value, and the four source-failure outcomes stay distinct on the wire.
 * @module @deepseek-ai/dsh-tool-geo/result
 */

import type { z } from 'zod'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import type { TaoluGeoOutcome, TaoluGeoResult, TaoluGeoSettledStatus } from './types.ts'
import type { TaoluGeoErrorCode } from './errors.ts'
import { resultMetaSchema } from './wire.ts'

/**
 * The durable status of every failure this capability's own vocabulary can
 * produce, and of the two abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluGeoErrorCode}, so adding a failure
 * code without deciding whether it means cancellation fails to compile. Only
 * cancellation maps to `cancelled`; every other failure is a `failed` run.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
  INVALID_INPUT: 'failed',
  GATEWAY_ERROR: 'failed',
} as const satisfies Record<TaoluGeoErrorCode | 'ABORTED' | 'ABORTED_BEFORE_DISPATCH', TaoluGeoSettledStatus>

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
export function geoStatusFromFailure(error: { name: string; code: string } | undefined): {
  status: TaoluGeoSettledStatus
  code: string
} {
  const code: string = error?.code ?? 'TOOL_FAILED'
  const status = Object.hasOwn(FAILURE_STATUS, code)
    ? FAILURE_STATUS[code as keyof typeof FAILURE_STATUS]
    : 'failed'
  return { status, code }
}

/**
 * The durable status of one settled outcome: `mapped` completes the run, and
 * every source failure folds to `unavailable` while keeping its distinct
 * outcome on the run's `result`.
 * @param outcome - the settled run's outcome.
 * @returns the settled status.
 */
export function geoStatusFromOutcome(outcome: TaoluGeoOutcome): TaoluGeoSettledStatus {
  return outcome === 'mapped' ? 'completed' : 'unavailable'
}

/**
 * Project one canonical tool value into its persisted presentation payload.
 * The envelope is the value itself, so this is the identity the projection
 * and the presenter both read.
 * @param value - the canonical `taolu_geo_feasibility` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function geoMetaFromValue(value: TaoluGeoResult): z.infer<typeof resultMetaSchema> {
  return resultMetaSchema.parse(value)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, or otherwise unreadable metadata returns `undefined` so
 * a reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function geoResultMeta(meta: unknown): TaoluGeoResult | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for
 * a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function geoMetaFromResult(result: ToolResult): TaoluGeoResult | undefined {
  return result.isError ? undefined : geoResultMeta(result.meta)
}
