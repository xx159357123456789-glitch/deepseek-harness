/**
 * Validated configuration of the MIMIC feasibility capability.
 *
 * Every field is required and carries no default: a deployment states its own
 * source identity, knowledge-base locations, encryption choice, and bounds,
 * and a missing field fails at load instead of inheriting a hidden value.
 * Connection parameters are never configuration values — they are read from
 * the environment under `connectionEnvPrefix` at call time, so no host,
 * user, password, or database name exists anywhere in this repository.
 * @module @deepseek-ai/dsh-tool-mimic/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluMimicConfig } from './types.ts'

/** Safety ceilings for the configuration fields whose value drives real work. */
export const CONFIG_CEILINGS = {
  /** Cooperative connection establishment timeout, ms. */
  connectTimeoutMs: 60_000,
  /** Server-side statement timeout, ms. */
  statementTimeoutMs: 300_000,
  /** Concurrent runs one mounted plugin executes; each run holds one read-only session. */
  maxConcurrentCalls: 4,
  /** Bytes of the configured ICD code list. */
  maxIcdCodesBytes: 33_554_432,
  /** Disease names retained from the ICD code list. */
  maxIcdDiseaseNames: 512,
  /** SQL templates one snapshot may hash. */
  maxSqlTemplateFiles: 64,
  /** Bytes of one SQL template file. */
  maxSqlTemplateBytes: 1_048_576,
} as const

/** Config schema; every field is required. */
export const Config: z<TaoluMimicConfig> = z.object({
  connectionEnvPrefix: z.string().required()
    .description('Environment variable prefix the connection is read from, e.g. MIMIC_PG reads MIMIC_PG_HOST/PORT/USER/PASSWORD/DATABASE.'),
  sourceId: z.string().required().description('Stable identity of the configured MIMIC source, recorded in every result.'),
  sourceLocator: z.string().required().description('Locator of the configured MIMIC source, recorded in every result.'),
  sourceVersion: z.string().required().description('Declared version of the configured MIMIC source, e.g. MIMIC-IV 3.0.'),
  icdCodesPath: z.string().required().description('Absolute or deployment-resolved path of the ICD code list, read in place.'),
  sqlTemplateDir: z.string().required().description('Absolute or deployment-resolved directory of the SQL query templates, read in place.'),
  sslMode: z.string().required().description('Connection encryption: disable, or require (encrypted without server identity verification).'),
  connectTimeoutMs: z.natural().required().description('Cooperative timeout of one connection attempt, ms.'),
  statementTimeoutMs: z.natural().required().description('Server-side statement timeout applied to every statement, ms.'),
  maxConcurrentCalls: z.natural().required().description('Concurrent runs one mounted plugin executes; further calls fail with SOURCE_UNAVAILABLE.'),
  maxIcdCodesBytes: z.natural().required().description('Upper bound on the configured ICD code list size in bytes.'),
  maxIcdDiseaseNames: z.natural().required().description('Upper bound on disease names retained from the ICD code list.'),
  maxSqlTemplateFiles: z.natural().required().description('Upper bound on SQL templates one snapshot may hash.'),
  maxSqlTemplateBytes: z.natural().required().description('Upper bound on one SQL template file size in bytes.'),
  gatewayUrl: z.string().default('').description('Base URL of the remote taolu gateway; empty means local mode (knowledge base and PostgreSQL in this process).'),
  gatewayRequestTimeoutMs: z.natural().default(60_000).description('Timeout of one remote gateway request, ms.'),
}) as z<TaoluMimicConfig>

/** Fields that must be a positive integer at or below their ceiling. */
const BOUNDED_FIELDS: readonly (readonly [keyof TaoluMimicConfig, number])[] = [
  ['connectTimeoutMs', CONFIG_CEILINGS.connectTimeoutMs],
  ['statementTimeoutMs', CONFIG_CEILINGS.statementTimeoutMs],
  ['maxConcurrentCalls', CONFIG_CEILINGS.maxConcurrentCalls],
  ['maxIcdCodesBytes', CONFIG_CEILINGS.maxIcdCodesBytes],
  ['maxIcdDiseaseNames', CONFIG_CEILINGS.maxIcdDiseaseNames],
  ['maxSqlTemplateFiles', CONFIG_CEILINGS.maxSqlTemplateFiles],
  ['maxSqlTemplateBytes', CONFIG_CEILINGS.maxSqlTemplateBytes],
]

/**
 * Re-checks a schema-validated configuration against the bounds its own
 * readers enforce, so a mistyped prefix, path, or bound fails at activation
 * instead of inside a model call.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a usable run.
 */
export function assertConfigBounds(config: TaoluMimicConfig): void {
  const problems: string[] = []
  if (typeof config.gatewayRequestTimeoutMs === 'number'
    && (!Number.isSafeInteger(config.gatewayRequestTimeoutMs) || config.gatewayRequestTimeoutMs < 1)) {
    problems.push('gatewayRequestTimeoutMs must be a positive integer')
  }
  if ((config.gatewayUrl ?? '').trim() !== '') {
    // Remote mode: the knowledge base and the database live behind the gateway,
    // so the local source fields need no usable value here. The gate still
    // throttles client-side concurrency, so its bound holds in both modes.
    if (!Number.isSafeInteger(config.maxConcurrentCalls)
      || config.maxConcurrentCalls < 1 || config.maxConcurrentCalls > CONFIG_CEILINGS.maxConcurrentCalls) {
      problems.push(`maxConcurrentCalls must be an integer between 1 and ${String(CONFIG_CEILINGS.maxConcurrentCalls)}`)
    }
    if (problems.length > 0) throw new Error(`dsh-tool-mimic: invalid configuration: ${problems.join('; ')}`)
    return
  }
  if (!/^[A-Z][A-Z0-9_]{0,31}$/u.test(config.connectionEnvPrefix)) {
    problems.push('connectionEnvPrefix must match ^[A-Z][A-Z0-9_]{0,31}$')
  }
  for (const field of ['sourceId', 'sourceLocator', 'sourceVersion', 'icdCodesPath', 'sqlTemplateDir'] as const) {
    if (config[field].trim() === '') problems.push(`${field} must not be blank`)
  }
  if (!['disable', 'require'].includes(config.sslMode)) {
    problems.push('sslMode must be "disable" or "require"')
  }
  if (config.statementTimeoutMs < 1_000) {
    problems.push('statementTimeoutMs must be at least 1000')
  }
  for (const [field, ceiling] of BOUNDED_FIELDS) {
    const value: unknown = config[field]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > ceiling) {
      problems.push(`${field} must be an integer between 1 and ${String(ceiling)}`)
    }
  }
  if (problems.length > 0) throw new Error(`dsh-tool-mimic: invalid configuration: ${problems.join('; ')}`)
}
