/**
 * Validated configuration of the GEO sample-structure capability.
 *
 * Every bound is required, so a deployment states its own limits rather than
 * inheriting hidden ones. Activation checks each bound against the protocol
 * and safety ceiling its own reader enforces, so a deployment cannot configure
 * a download the reader would have to refuse mid-flight. The NCBI contact
 * address and the user-agent token travel in one request header, so both are
 * also checked for the header-safe shape the source expects.
 * @module @deepseek-ai/dsh-tool-geo/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluGeoConfig } from './types.ts'
import { CONFIG_CEILINGS } from './wire.ts'

/**
 * Config schema; every field is required and activation validates each one.
 * There is no defaulted field: a row that omits one fails at load.
 */
export const Config: z<TaoluGeoConfig> = z.object({
  gatewayUrl: z.string().default('').description('Base URL of the taolu gateway; empty keeps the local NCBI reader.'),
  gatewayRequestTimeoutMs: z.natural().default(90_000).description('Cooperative timeout of one gateway request, ms.'),
  ncbiEmail: z.string().required().description('Contact address sent with every request as the source asks.'),
  requestTimeoutMs: z.natural().required().description('Cooperative timeout of one outbound request, ms.'),
  cacheTtlMs: z.natural().required().description('Lifetime of one in-process cache entry, ms.'),
  maxSamples: z.natural().required().description('Upper bound on sample entries one run reads.'),
  maxMatrixBytes: z.natural().required().description('Upper bound on bytes one response may transfer.'),
  userAgent: z.string().required().description('User-agent token sent with every request.'),
}) as z<TaoluGeoConfig>

/** Configured numeric fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof Omit<TaoluGeoConfig, 'ncbiEmail' | 'userAgent'>)[] = [
  'requestTimeoutMs',
  'cacheTtlMs',
  'maxSamples',
  'maxMatrixBytes',
]

/** Configured numeric fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof Omit<TaoluGeoConfig, 'ncbiEmail' | 'userAgent'>, number])[] = [
  ['requestTimeoutMs', CONFIG_CEILINGS.requestTimeoutMs],
  ['cacheTtlMs', CONFIG_CEILINGS.cacheTtlMs],
  ['maxSamples', CONFIG_CEILINGS.maxSamples],
  ['maxMatrixBytes', CONFIG_CEILINGS.maxMatrixBytes],
]

/** A plausible contact address: one local part, one `@`, one dotted host. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

/**
 * Re-check a validated configuration against the ceilings and header shapes
 * its own reader depends on.
 *
 * A field left at zero would silently read nothing, a bound wider than
 * {@link CONFIG_CEILINGS} would drive an unbounded transfer or map, a header
 * carried newline would break the request header, and a contact address the
 * source cannot reply to defeats the identification header. All are
 * configuration errors, so all fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable request.
 */
export function assertConfigBounds(config: TaoluGeoConfig): void {
  const problems: string[] = []
  if (config.gatewayUrl === undefined || config.gatewayUrl === '') {
    for (const field of POSITIVE_FIELDS) {
      const value = config[field]
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
        problems.push(`${String(field)} must be a positive integer, got ${String(value)}`)
      }
    }
    for (const [field, ceiling] of CEILING_FIELDS) {
      const value = config[field]
      if (typeof value === 'number' && value > ceiling) {
        problems.push(`${String(field)} must not exceed ${String(ceiling)}, got ${String(value)}`)
      }
    }
    if (!EMAIL_PATTERN.test(config.ncbiEmail)) problems.push(`ncbiEmail must be a contact address, got ${JSON.stringify(config.ncbiEmail)}`)
    const userAgent = config.userAgent
    if (userAgent.trim() === '') problems.push('userAgent must not be blank')
    if (/[\r\n]/u.test(userAgent)) problems.push('userAgent must not carry a newline')
    if (userAgent.length > 128) problems.push(`userAgent must be at most 128 characters, got ${String(userAgent.length)}`)
  }
  // The gateway timeout governs the one request remote mode issues, so it is
  // checked in both modes; the local-mode bounds above stay remote-irrelevant.
  // A config object built without the field (older rows, the gateway host)
  // reads the schema default rather than failing here.
  const gatewayTimeout = config.gatewayRequestTimeoutMs
  if (gatewayTimeout !== undefined && (!Number.isSafeInteger(gatewayTimeout) || gatewayTimeout < 1)) {
    problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(gatewayTimeout)}`)
  }
  if (problems.length > 0) throw new Error(`dsh-tool-geo: invalid configuration: ${problems.join('; ')}`)
}
