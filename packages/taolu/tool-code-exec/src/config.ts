/**
 * Validated configuration of the sandboxed code runner. Every field is a
 * required Config field changeable from `cordis.yml`, checked against its
 * security ceiling at activation so a deployment cannot configure a call its
 * own runner would refuse to bound.
 * @module @deepseek-ai/dsh-tool-code-exec/config
 */

import z from '@deepseek-ai/schemastery'
import type { CodeExecConfig } from './types.ts'
import { MAX_CODE_CHARS, TIMEOUT_MS_CEILING } from './constants.ts'

/** Config schema; every field is required, and activation validates every bound. */
export const Config: z<CodeExecConfig> = z.object({
  timeoutMs: z.natural().required()
    .description(`Cooperative timeout of one call in ms; the child process is force-killed at it.
Ceiling: ${String(TIMEOUT_MS_CEILING)}. Default ${String(TIMEOUT_MS_CEILING)}.`),
  maxCodeChars: z.natural().required()
    .description(`Character bound on the `+`code`+` argument. Ceiling: ${String(MAX_CODE_CHARS)}.
Default ${String(MAX_CODE_CHARS)}.`),
}) as z<CodeExecConfig>

/** Defaults the schema expresses; activation re-checks every bound. */
export const CONFIG_DEFAULTS: CodeExecConfig = {
  timeoutMs: TIMEOUT_MS_CEILING,
  maxCodeChars: MAX_CODE_CHARS,
}

/**
 * Re-check a schema-validated configuration against the security ceilings.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a bounded run.
 */
export function assertConfigBounds(config: CodeExecConfig): void {
  const problems: string[] = []
  if (!Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 1 || config.timeoutMs > TIMEOUT_MS_CEILING) {
    problems.push(`timeoutMs must be a positive integer not exceeding ${String(TIMEOUT_MS_CEILING)}, got ${String(config.timeoutMs)}`)
  }
  if (!Number.isSafeInteger(config.maxCodeChars) || config.maxCodeChars < 1 || config.maxCodeChars > MAX_CODE_CHARS) {
    problems.push(`maxCodeChars must be a positive integer not exceeding ${String(MAX_CODE_CHARS)}, got ${String(config.maxCodeChars)}`)
  }
  if (problems.length > 0) throw new Error(`invalid taolu-code-exec config: ${problems.join('; ')}`)
}