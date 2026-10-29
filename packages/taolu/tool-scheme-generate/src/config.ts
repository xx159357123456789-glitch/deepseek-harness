/**
 * Validated configuration of the scheme generator.
 *
 * Every field is a `Config` value changeable from `cordis.yml`; none is a
 * code constant a deployment cannot move. The three asset paths and the value
 * bound carry no default: an unusable path or a missing bound fails at
 * activation, never at the first tool call. Activation re-checks the numeric
 * bound against the ceiling the wire validation depends on, so a deployment
 * cannot configure a value its own wire schema would reject.
 * @module @deepseek-ai/dsh-tool-scheme-generate/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluSchemeConfig } from './types.ts'
import { CONFIG_CEILINGS } from './wire.ts'

/** Config schema; every field is required. */
export const Config: z<TaoluSchemeConfig> = z.object({
  templatesDir: z.string().required().description('Directory holding the template docx files at their manifest relative paths, read in place.'),
  manifestPath: z.string().required().description('Path of the template manifest JSON (id, relative path, SHA-256, slot inventory per template).'),
  outputDir: z.string().required().description('Directory the generated draft docx files are written to.'),
  maxValueChars: z.natural().required().description('Upper bound on characters one injected value may carry.'),
})

/**
 * Re-check a validated configuration against the protocol ceiling its own
 * writes depend on.
 *
 * A blank path would fail later with a less readable error, and a bound wider
 * than the ceiling would let a mistyped value drive an unbounded write into a
 * document. Both are configuration errors, so both fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a usable result.
 */
export function assertConfigBounds(config: TaoluSchemeConfig): void {
  const problems: string[] = []
  if (config.templatesDir.trim() === '') problems.push('templatesDir must not be blank')
  if (config.manifestPath.trim() === '') problems.push('manifestPath must not be blank')
  if (config.outputDir.trim() === '') problems.push('outputDir must not be blank')
  if (!Number.isSafeInteger(config.maxValueChars) || config.maxValueChars < 1) {
    problems.push(`maxValueChars must be a positive integer, got ${String(config.maxValueChars)}`)
  }
  if (Number.isSafeInteger(config.maxValueChars) && config.maxValueChars > CONFIG_CEILINGS.maxValueChars) {
    problems.push(`maxValueChars must not exceed ${String(CONFIG_CEILINGS.maxValueChars)}, got ${String(config.maxValueChars)}`)
  }
  if (problems.length > 0) throw new Error(`dsh-tool-scheme-generate: invalid configuration: ${problems.join('; ')}`)
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS }
