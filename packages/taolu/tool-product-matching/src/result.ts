/**
 * The result envelope this package persists on `tool/result.meta`.
 *
 * The settled match IS the canonical value: one payload, one schema, one home
 * for the reading. The tool result text is model-facing prose, so the envelope
 * carries every field a reader needs to re-render the match.
 * @module @deepseek-ai/dsh-tool-product-matching/result
 */

import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { resultMetaSchema } from './wire.ts'
import type { TaoluProductMatchResult } from './wire.ts'

/** The persisted payload one settled product-match call carries; the match itself. */
export type TaoluProductMatchResultMeta = TaoluProductMatchResult

/**
 * Project one canonical tool value into the persisted payload.
 * @param value - the canonical `taolu_product_match` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 * @throws {import('zod').ZodError} when the value is outside the envelope schema.
 */
export function productMatchMetaFromValue(value: TaoluProductMatchResult): TaoluProductMatchResultMeta {
  return resultMetaSchema.parse(value)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function productMatchResultMeta(meta: unknown): TaoluProductMatchResultMeta | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The envelope this package's presentation projector reads, or `undefined` for
 * a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function productMatchMetaFromResult(result: ToolResult): TaoluProductMatchResultMeta | undefined {
  return result.isError ? undefined : productMatchResultMeta(result.meta)
}
