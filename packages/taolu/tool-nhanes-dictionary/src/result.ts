/**
 * The result envelope this package persists on `tool/result.meta`, and the
 * failure-status mapping both the tool and the projection read.
 *
 * `meta` is the only channel a client reads for structured dictionary facts:
 * the tool result text is model-facing prose, and a client that parsed it
 * would be deriving NHANES facts from prose. The envelope therefore carries
 * the version and every field the right-panel record renders.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/result
 */

import type { z } from 'zod'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'
import type { TaoluNhanesResult, TaoluNhanesStatus } from './types.ts'
import type { TaoluNhanesToolErrorCode } from './errors.ts'
import { resultMetaSchema } from './wire.ts'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluNhanesSettledStatus = Exclude<TaoluNhanesStatus, 'running'>

/** The projection payload one settled NHANES dictionary call persists. */
export type TaoluNhanesResultMeta = z.infer<typeof resultMetaSchema>

/**
 * The settled status of every failure this capability's own vocabulary can
 * produce, and of the two abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluNhanesToolErrorCode}, so adding a
 * failure code without deciding whether it means cancellation fails to
 * compile. Only cancellation maps to `cancelled`; every other failure is a
 * `failed` run.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
  SOURCE_MISSING: 'failed',
  SOURCE_OVER_BOUND: 'failed',
  SOURCE_OVER_RECORDS: 'failed',
  EMPTY_DICTIONARY: 'failed',
  INVALID_DICTIONARY: 'failed',
  INVALID_INPUT: 'failed',
  GATEWAY_ERROR: 'failed',
} as const satisfies Record<TaoluNhanesToolErrorCode | 'ABORTED' | 'ABORTED_BEFORE_DISPATCH', TaoluNhanesSettledStatus>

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
export function nhanesStatusFromFailure(error: { name: string; code: string } | undefined): {
  status: TaoluNhanesSettledStatus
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
 * @param value - the canonical `taolu_nhanes_dictionary_lookup` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function nhanesMetaFromValue(value: TaoluNhanesResult): TaoluNhanesResultMeta {
  return {
    tool: TAOLU_NHANES_TOOL_NAME,
    metaVersion: TAOLU_NHANES_META_VERSION,
    status: value.status,
    conclusion: value.conclusion,
    limitations: value.limitations,
    ...value.matches === undefined || value.matches.length === 0 ? {} : { matches: value.matches },
    matchCount: value.matchCount,
    matchesTruncated: value.matchesTruncated,
    dictionaryFields: [...value.dictionaryFields],
    dictionary: value.dictionary,
  }
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function nhanesResultMeta(meta: unknown): TaoluNhanesResultMeta | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for a
 * failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function nhanesMetaFromResult(result: ToolResult): TaoluNhanesResultMeta | undefined {
  return result.isError ? undefined : nhanesResultMeta(result.meta)
}
