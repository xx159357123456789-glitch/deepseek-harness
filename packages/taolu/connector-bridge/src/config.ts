import z from '@deepseek-ai/schemastery'
import { CONNECTOR_MODULES, DEFAULT_CONNECTORS } from './constants.ts'
import type { ConnectorBridgeConfig } from './types.ts'

/** Config schema; a loader validates each preset row against it. */
export const Config: z<ConnectorBridgeConfig> = z.object({
  enabledConnectors: z.array(z.string()).default([...DEFAULT_CONNECTORS])
    .description('Connector ids whose tools register. An id outside the vendored module table fails '
      + 'activation loudly; a deployment narrows the capability set by naming fewer.'),
  requestTimeoutMs: z.natural().default(120000)
    .description('Cooperative timeout of one connector call in ms. A descriptor may raise it per call.'),
}) as z<ConnectorBridgeConfig>

/**
 * Validate the configured connector ids against the vendored module table.
 * @param config - the validated configuration.
 * @throws {Error} when an id names no vendored connector module.
 */
export function assertKnownConnectors(config: ConnectorBridgeConfig): void {
  const known = new Set(Object.keys(CONNECTOR_MODULES))
  for (const id of config.enabledConnectors) {
    if (!known.has(id)) {
      throw new Error(`connector-bridge: enabledConnectors names "${id}", which is not a vendored connector`)
    }
  }
}
