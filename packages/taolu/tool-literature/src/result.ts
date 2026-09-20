/**
 * The result envelopes this package persists on `tool/result.meta`, and the
 * failure-status mapping both the tools and the projection read.
 *
 * `meta` is the only channel a client reads for structured literature facts:
 * the tool result text is model-facing prose, and a client that parsed it would
 * be deriving scientific counts from prose. Each envelope therefore carries the
 * tool name that produced it and every field its reader renders; the tool name
 * is what tells the drafted structure, the expansion, and the measured run
 * apart, so the three families share one envelope version.
 * @module @deepseek-ai/dsh-tool-literature/result
 */

import type { z } from 'zod'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import {
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
} from './constants.ts'
import type { TaoluLitResult, TaoluLitStatus } from './types.ts'
import type { TaoluLitErrorCode } from './errors.ts'
import { draftMetaSchema, planMetaSchema, resultMetaSchema } from './wire.ts'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluLitSettledStatus = Exclude<TaoluLitStatus, 'running'>

/** The projection payload one settled execution call persists. */
export type TaoluLitResultMeta = z.infer<typeof resultMetaSchema>

/** The payload one settled drafting call persists. */
export type TaoluLitDraftMeta = z.infer<typeof draftMetaSchema>

/** The payload one settled expansion call persists. */
export type TaoluLitPlanMeta = z.infer<typeof planMetaSchema>

/**
 * The settled status of every failure this capability's own vocabulary can
 * produce, and of the two abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluLitErrorCode}, so adding a failure code
 * without deciding whether it means cancellation fails to compile. Only
 * cancellation maps to `cancelled`; every other failure is a `failed` run. A
 * structural refusal code is not part of this vocabulary and settles as
 * `failed` through the same default an unknown code takes.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
  INVALID_INPUT: 'failed',
  PUBMED_UNAVAILABLE: 'failed',
  PUBMED_RATE_LIMITED: 'failed',
  PUBMED_SERVER_ERROR: 'failed',
  PUBMED_INVALID_RESPONSE: 'failed',
  PUBMED_RESPONSE_OVER_BOUND: 'failed',
} as const satisfies Record<TaoluLitErrorCode | 'ABORTED' | 'ABORTED_BEFORE_DISPATCH', TaoluLitSettledStatus>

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
export function litStatusFromFailure(error: { name: string; code: string } | undefined): {
  status: TaoluLitSettledStatus
  code: string
} {
  const code: string = error?.code ?? 'TOOL_FAILED'
  const status = Object.hasOwn(FAILURE_STATUS, code)
    ? FAILURE_STATUS[code as keyof typeof FAILURE_STATUS]
    : 'failed'
  return { status, code }
}

/**
 * Project one canonical tool value into its persisted presentation payload.
 * @param value - the canonical execution tool's result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function litMetaFromValue(value: TaoluLitResult): TaoluLitResultMeta {
  return {
    tool: TAOLU_LIT_EXECUTE_TOOL_NAME,
    metaVersion: TAOLU_LIT_META_VERSION,
    // The outcome is the settled status: `completed`, `no_results`, and
    // `conditional` are the three statuses a successful value can carry, so the
    // envelope states the same fact the model-facing value does.
    status: value.outcome,
    outcome: value.outcome,
    topic: value.topic,
    query: value.query,
    volume: value.volume,
    duplicateCheck: value.duplicateCheck,
    topArticles: value.topArticles,
    similarTopics: value.similarTopics,
    source: value.source,
    conclusion: value.conclusion,
    limitations: value.limitations,
  }
}

/**
 * Narrow a durable `tool/result.meta` value to the execution envelope.
 *
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function litResultMeta(meta: unknown): TaoluLitResultMeta | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * Narrow a durable `tool/result.meta` value to the drafting envelope.
 * @param meta - the opaque durable metadata value.
 * @returns the validated draft, or `undefined` when the payload is not one.
 */
export function litDraftMeta(meta: unknown): TaoluLitDraftMeta | undefined {
  const parsed = draftMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * Narrow a durable `tool/result.meta` value to the expansion envelope.
 * @param meta - the opaque durable metadata value.
 * @returns the validated plan, or `undefined` when the payload is not one.
 */
export function litPlanMeta(meta: unknown): TaoluLitPlanMeta | undefined {
  const parsed = planMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The execution record this package's presentation projector reads, or
 * `undefined` for a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function litMetaFromResult(result: ToolResult): TaoluLitResultMeta | undefined {
  return result.isError ? undefined : litResultMeta(result.meta)
}
