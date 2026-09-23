/**
 * The HTTP error and request-reading helpers the gateway routes share. Ported
 * from the retired standalone gateway (`apps/gateway/src/gateway.ts`), so the
 * wire contract — `{ error, code }` bodies, stable codes, honest 503/empty
 * distinction — is byte-identical for callers that move from 3181 to the
 * product process's webServer.
 *
 * @module @deepseek-ai/dsh-host-taolu-gateway/http
 */

import type { IncomingMessage, ServerResponse } from 'node:http'

/** Upper bound on one request body. */
export const MAX_BODY_BYTES = 1024 * 1024

/** A failure with an HTTP status and a stable code; the body is `{ error, code }`. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

/**
 * Convert a thrown business error into an {@link HttpError}: a thrown error
 * carrying a non-empty string `code` keeps it (`INVALID_INPUT` answers 400,
 * every other code 500), and anything else becomes `500 INTERNAL`.
 * @param error - the value a tool function raised.
 * @returns the HTTP failure to answer with.
 */
export function httpFromThrown(error: unknown): HttpError {
  if (error instanceof HttpError) return error
  const message = error instanceof Error ? error.message : String(error)
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code !== '') {
    return new HttpError(code === 'INVALID_INPUT' ? 400 : 500, code, message)
  }
  return new HttpError(500, 'INTERNAL', message)
}

/** A settled outcome's failure branch, mapped with the same rule as a raise. */
export function failOutcome(code: string, message: string): never {
  throw new HttpError(code === 'INVALID_INPUT' ? 400 : 500, code, message)
}

/**
 * Send one JSON response with the retired gateway's headers.
 * @param res - the response the route owns.
 * @param status - the HTTP status.
 * @param payload - the JSON value to serialize.
 */
export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('access-control-allow-origin', '*')
  res.end(JSON.stringify(payload))
}

/** Answer the route's one supported method with 405. */
export function sendMethodNotAllowed(res: ServerResponse, allow: 'GET' | 'POST'): void {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.setHeader('access-control-allow-origin', '*')
  res.end()
}

/** Answer a preflight the same permissive way the retired gateway did. */
export function sendPreflight(res: ServerResponse): void {
  res.statusCode = 204
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
  res.setHeader('access-control-allow-headers', 'Content-Type')
  res.end()
}

/**
 * Read one query parameter table off a request URL.
 * @param req - the request the route received.
 * @returns the decoded query parameters.
 */
export function queryOf(req: IncomingMessage): Record<string, string> {
  return Object.fromEntries(new URL(req.url ?? '/', 'http://localhost').searchParams)
}

/**
 * Read the request's pathname.
 * @param req - the request the route received.
 * @returns the decoded pathname.
 */
export function pathnameOf(req: IncomingMessage): string {
  return new URL(req.url ?? '/', 'http://localhost').pathname
}

/**
 * Require the `q` query parameter; whether an empty string is admissible stays
 * with each endpoint's business semantics.
 * @param query - the decoded query table.
 * @returns the raw `q` value.
 * @throws {HttpError} `400 MISSING_PARAM` when `q` is absent.
 */
export function requireQ(query: Record<string, string>): string {
  if (query.q === undefined) throw new HttpError(400, 'MISSING_PARAM', 'missing required query parameter: q')
  return query.q
}

/**
 * Read one JSON request body, bounded by {@link MAX_BODY_BYTES}.
 * @param req - the request whose body is read once.
 * @returns the parsed JSON value, or `undefined` for an empty body.
 * @throws {HttpError} `413 BODY_OVER_BOUND`, `400 INVALID_JSON`.
 */
export function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'BODY_OVER_BOUND', `request body exceeds ${String(MAX_BODY_BYTES)} bytes`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf-8')
      if (text.trim() === '') {
        resolve(undefined)
        return
      }
      try {
        resolve(JSON.parse(text) as unknown)
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'request body is not valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * Answer one route invocation with the handler's JSON value or its mapped
 * error; a per-call timeout raises `504 UPSTREAM_TIMEOUT`.
 * @param res - the response the route owns.
 * @param run - the business call.
 */
export async function respond(res: ServerResponse, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    sendJson(res, 200, await run())
  } catch (error) {
    const http = httpFromThrown(error)
    if (http !== error) {
      const name = (error as { name?: unknown } | null)?.name
      if (name === 'TimeoutError' || name === 'AbortError') {
        http.status = 504
        http.code = 'UPSTREAM_TIMEOUT'
      }
    }
    sendJson(res, http.status, { error: http.message, code: http.code })
  }
}

/**
 * One per-call cancellation budget, as the retired gateway injected.
 * @param ms - the budget in milliseconds.
 * @returns the abort signal.
 */
export function abortOf(ms: number): AbortSignal {
  return AbortSignal.timeout(ms)
}
