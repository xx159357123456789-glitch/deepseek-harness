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

/** Config schema; `dataDir` is required in local mode only. */
export const Config: z<TaoluTcgaConfig> = z.object({
  dataDir: z.string().default('').description('Directory whose first subdirectory holds the TCGA clinical .xlsx workbooks, read in place at call time. Unused in remote mode (non-empty gatewayUrl).'),
  gatewayUrl: z.string().default('').description('Base URL of the taolu-gateway host plugin; empty selects local mode, non-empty routes every run through /api/tcga/availability.'),
  gatewayRequestTimeoutMs: z.natural().default(60000).description('Request budget for one remote-mode availability call, in milliseconds.'),
})

/**
 * Re-check a validated configuration against the shape its reads depend on.
 * Remote mode (non-empty `gatewayUrl`) checks only its request budget: no
 * local TCGA path is read or required. Local mode keeps the blank-root check
 * so a blank root fails at load.
 * @param config - the schema-validated configuration.
 * @throws {Error} when the mode's required values cannot produce a run.
 */
export function assertConfigBounds(config: TaoluTcgaConfig): void {
  if ((config.gatewayUrl ?? '').trim() !== '') {
    const timeoutMs = config.gatewayRequestTimeoutMs ?? 60000
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error(`dsh-tool-tcga: invalid configuration: gatewayRequestTimeoutMs must be a positive integer, got ${String(timeoutMs)}`)
    }
    return
  }
  if (config.dataDir.trim() === '') {
    throw new Error(`dsh-tool-tcga: invalid configuration: dataDir must not be blank, got ${JSON.stringify(config.dataDir)}`)
  }
}
