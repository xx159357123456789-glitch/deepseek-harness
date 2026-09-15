/**
 * Fixture fetch face and response builders for the package's specs.
 *
 * The specs drive the real reader and the real tool registry; only the
 * transport is replaced. Every request a run issues lands in `requests`, so a
 * spec can assert both what an answer produced and which requests were — or
 * were not — sent, which is how the allowlist, the cache, and the validation
 * refusals are checked.
 */

import { gzipSync } from 'node:zlib'
import type { TaoluGeoConfig } from '../../src/types.ts'
import type { FetchLike } from '../../src/matrix.ts'

/** One request a stub fetch received. */
export interface StubRequest {
  url: string
  headers: Record<string, string>
  signal: AbortSignal
}

/** What one stub fetch answers with, per request. */
export type StubHandler = (request: StubRequest, call: number) => Response | Promise<Response>

/** A stub fetch plus every request it received, in order. */
export interface StubFetch {
  fetch: FetchLike
  requests: StubRequest[]
}

/**
 * Build a fetch face whose answers come from `handler`.
 * @param handler - produces the response for one request.
 * @returns the fetch face and its request log.
 */
export function stubFetch(handler: StubHandler): StubFetch {
  const requests: StubRequest[] = []
  const fetch: FetchLike = async (url, init) => {
    const entry: StubRequest = { url, headers: init.headers, signal: init.signal }
    requests.push(entry)
    return await handler(entry, requests.length)
  }
  return { fetch, requests }
}

/**
 * One gzip response whose body is the gzip of `text`.
 * @param text - the file content the response carries.
 * @param status - the HTTP status; 200 unless overridden.
 * @returns the response.
 */
export function gzipResponse(text: string, status = 200): Response {
  return new Response(new Uint8Array(gzipSync(Buffer.from(text, 'utf8'))), { status })
}

/**
 * One plain-text response.
 * @param text - the body text.
 * @param status - the HTTP status; 200 unless overridden.
 * @returns the response.
 */
export function textResponse(text: string, status = 200): Response {
  return new Response(text, { status })
}

/**
 * A validated configuration with every bound inside its ceiling, and the
 * cache TTL short enough for expiry specs to wait out.
 * @param overrides - the fields this spec pins.
 * @returns the complete configuration.
 */
export function geoConfig(overrides: Partial<TaoluGeoConfig> = {}): TaoluGeoConfig {
  return {
    ncbiEmail: 'dsh-geo@example.org',
    requestTimeoutMs: 1000,
    cacheTtlMs: 604_800_000,
    maxSamples: 5000,
    maxMatrixBytes: 1 << 20,
    userAgent: 'DSH-Tool-Geo-Test',
    ...overrides,
  }
}

/**
 * One series-matrix metadata section for a tiny two-sample series: the
 * grouping key carries a control indicator for `GSM2`.
 * @returns the metadata text of the synthetic matrix.
 */
export function smallMatrixText(): string {
  return [
    '!Series_title\t"synthetic series"',
    '!Sample_geo_accession\t"GSM1"\t"GSM2"',
    '!Sample_title\t"one"\t"two"',
    '!Sample_source_name_ch1\t"tumor tissue"\t"normal tissue"',
    '!Sample_characteristics_ch1\t"tissue: tumor"\t"tissue: normal"',
    '!Sample_characteristics_ch1\t"age: 55"\t"age: 44"',
    '!series_matrix_table_begin',
    'ID_REF\tGSM1\tGSM2',
    'gene_a\t1.0\t2.0',
  ].join('\n')
}
