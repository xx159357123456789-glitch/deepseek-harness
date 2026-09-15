/**
 * The drug-search side of the FAERS pure logic, adapted from the upstream
 * `packages/taolu-business/src/faers-drug-search.ts`.
 *
 * Upstream this file guarded a browser-facing provider boundary: an aggregate
 * result was validated before any field was read, and no report, case, or
 * query identifier crossed it. This adaptation keeps the same validation
 * discipline but points it at this package's own boundary — the PostgreSQL
 * reading a precheck call assembles — so a malformed server response fails as
 * `INVALID_RESULT` instead of publishing a shape the record schema refuses.
 * The upstream `FaersProviderError` vocabulary survives as the stable codes in
 * {@link import('./errors.ts')}; the candidate-list ceiling survives as
 * {@link WIRE_BOUNDS.facetValues}.
 * @module @deepseek-ai/dsh-tool-faers/faers-drug-search
 */

import { FaersError } from './errors.ts'
import { WIRE_BOUNDS } from './wire.ts'

/**
 * Where one reading came from. It intentionally exposes no report, case,
 * patient, or query identifier — the upstream boundary decision, kept.
 */
export interface FaersSourceSnapshot {
  /** Stable identifier of the source kind. */
  id: string
  /** Human-auditable locator, here `host:port/database`. Credential-free. */
  locator: string
  /** The server's reported version string, as the server reported it. */
  version: string
}

/**
 * Validate one source snapshot from a reading.
 * @param value - the untrusted `source` value a reading carries.
 * @returns the snapshot with its three fields copied.
 * @throws {FaersError} `INVALID_RESULT` when the shape, the non-blank text
 * bound, or the key set is wrong.
 */
export function parseFaersSourceSnapshot(value: unknown): FaersSourceSnapshot {
  const record = exactObject(value, ['id', 'locator', 'version'], 'FAERS source snapshot')
  return {
    id: safeReadingText(record.id, 'source.id', WIRE_BOUNDS.snapshotText),
    locator: safeReadingText(record.locator, 'source.locator', WIRE_BOUNDS.snapshotText),
    version: safeReadingText(record.version, 'source.version', WIRE_BOUNDS.snapshotText),
  }
}

/**
 * Whether one value is a timestamp in the shape the upstream boundary
 * accepted: an ISO-8601 prefix plus a parseable date.
 * @param value - the value to check.
 * @returns true when the value is a usable retrieval timestamp.
 */
export function isFaersTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= WIRE_BOUNDS.timestamp
    && /^\d{4}-\d{2}-\d{2}T/u.test(value)
    && Number.isFinite(Date.parse(value))
}

/**
 * Check one search keyword the way the upstream boundary checked candidate
 * text: non-blank after trimming, inside the character bound, and trimmed
 * before it is used further.
 * @param value - the keyword the model supplied.
 * @param maxChars - the configured keyword bound.
 * @returns the trimmed keyword.
 * @throws {FaersError} `INVALID_INPUT` when the keyword is empty, blank, or
 * longer than the bound.
 */
export function parseFaersKeyword(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') throw new FaersError('INVALID_INPUT', 'the search keyword must be a string')
  const keyword = value.trim()
  if (keyword === '') throw new FaersError('INVALID_INPUT', 'the search keyword must not be blank')
  if (keyword.length > maxChars) {
    throw new FaersError('INVALID_INPUT', `the search keyword must be at most ${String(maxChars)} characters`)
  }
  return keyword
}

/**
 * Check one free-text reading field the way the upstream boundary did: a
 * non-blank string whose trimmed form fits the bound.
 * @param value - the untrusted field value.
 * @param name - the field path a failure names.
 * @param maxLength - the bound the field carries.
 * @returns the trimmed text.
 * @throws {FaersError} `INVALID_RESULT` when the field is not a usable string.
 */
export function safeReadingText(value: unknown, name: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '' || text.length > maxLength) {
    throw new FaersError('INVALID_RESULT', `FAERS reading field ${name} is invalid`)
  }
  return text
}

/** One exact-key object view, or the failure the boundary reports. */
function exactObject(value: unknown, keys: readonly string[], name: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new FaersError('INVALID_RESULT', `${name} is invalid`)
  }
  const record = value as Record<string, unknown>
  const actualKeys = Object.keys(record)
  if (actualKeys.length !== keys.length || actualKeys.some(key => !keys.includes(key))) {
    throw new FaersError('INVALID_RESULT', `${name} has an unexpected key set`)
  }
  return record
}
