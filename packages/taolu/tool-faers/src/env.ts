/**
 * The one place this capability reads credential material from the process
 * environment.
 *
 * The upstream audit's third accident was a fallback chain —
 * `FAERS_PG_*` → `MIMIC_PG_*` → `LOCAL_PG_*` → hardcoded localhost — that made
 * a missing FAERS configuration silently query a neighboring database. This
 * module reads exactly the five variables the configured prefix names, in the
 * caller-supplied environment record, and fails loud when any of them is
 * absent or blank. There is no second read, no default host, and no default
 * port; the port must be an integer in 1–65535.
 *
 * Error messages name the missing variable names and the failing step. They
 * never carry a variable's value, so no credential can reach a log or a
 * durable record through a failure.
 * @module @deepseek-ai/dsh-tool-faers/env
 */

import { FaersError } from './errors.ts'
import type { FaersConfig, FaersConnectionConfig } from './types.ts'

/** The variable suffixes, in the order a failure names them. */
const REQUIRED_SUFFIXES = ['HOST', 'PORT', 'USER', 'PASSWORD', 'DATABASE'] as const

/**
 * The five variable names one prefix expands to.
 * @param prefix - the configured credential-variable prefix.
 * @returns `${prefix}_HOST`, `_PORT`, `_USER`, `_PASSWORD`, and `_DATABASE`.
 */
export function faersEnvVariableNames(prefix: string): readonly string[] {
  return REQUIRED_SUFFIXES.map(suffix => `${prefix}_${suffix}`)
}

/**
 * Resolve the FAERS PostgreSQL endpoint from the environment record a call
 * supplies.
 *
 * Only `${prefix}_HOST`, `${prefix}_PORT`, `${prefix}_USER`,
 * `${prefix}_PASSWORD`, and `${prefix}_DATABASE` are read. Every other
 * variable in the record is invisible to this function, which is what makes
 * the no-fallback rule mechanically true rather than a matter of discipline.
 * @param config - the validated deployment configuration naming the prefix.
 * @param env - the environment record to read (the tool passes `process.env`).
 * @returns the endpoint to connect to.
 * @throws {FaersError} `CONFIGURATION` naming every missing variable when any
 * of the five is absent or blank, or when the port is not an integer in
 * 1–65535.
 */
export function resolveFaersConnection(
  config: FaersConfig,
  env: Readonly<Record<string, string | undefined>>,
): FaersConnectionConfig {
  const prefix = config.connectionEnvPrefix
  const missing: string[] = []
  for (const suffix of REQUIRED_SUFFIXES) {
    const name = `${prefix}_${suffix}`
    const value = env[name]
    if (value === undefined || value === '') missing.push(name)
  }
  if (missing.length > 0) {
    throw new FaersError('CONFIGURATION', `FAERS credential environment variables are not set: ${missing.join(', ')}`)
  }
  const rawPort = env[`${prefix}_PORT`] as string
  const port = Number(rawPort)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new FaersError('CONFIGURATION', `FAERS credential environment variable ${prefix}_PORT must be an integer between 1 and 65535`)
  }
  return {
    host: env[`${prefix}_HOST`] as string,
    port,
    user: env[`${prefix}_USER`] as string,
    password: env[`${prefix}_PASSWORD`] as string,
    database: env[`${prefix}_DATABASE`] as string,
  }
}
