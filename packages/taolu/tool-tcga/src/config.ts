/**
 * Validated configuration of the TCGA clinical file-level availability
 * capability.
 *
 * The one field is required and carries no default: a deployment declares its
 * own clinical data root, because the real TCGA workbooks stay outside every
 * repository and deployment image and are read in place at call time.
 * Activation checks the declared value's shape, so a blank root fails at load;
 * whether the root and its subdirectory currently exist is a source state that
 * can change after activation, so it is reported at the call that needs it,
 * with the stable `SOURCE_MISSING` code.
 * @module @deepseek-ai/dsh-tool-tcga/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluTcgaConfig } from './types.ts'

/** Config schema; every field is required. */
export const Config: z<TaoluTcgaConfig> = z.object({
  dataDir: z.string().required().description('Directory whose first subdirectory holds the TCGA clinical .xlsx workbooks, read in place.'),
})

/**
 * Re-check a validated configuration against the shape its reads depend on.
 * @param config - the schema-validated configuration.
 * @throws {Error} when the declared data root cannot produce a readable path.
 */
export function assertConfigBounds(config: TaoluTcgaConfig): void {
  if (config.dataDir.trim() === '') {
    throw new Error(`dsh-tool-tcga: invalid configuration: dataDir must not be blank, got ${JSON.stringify(config.dataDir)}`)
  }
}
