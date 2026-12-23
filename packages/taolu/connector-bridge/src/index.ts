/**
 * `@deepseek-ai/dsh-connector-bridge`: registers the vendored Open-Science
 * scientific data connectors as DSH Agent tools under `taolu_<connector>_<id>`
 * names, per the plugin protocol the Loader consumes (`name` / `inject` /
 * `Config` / `apply`; no default export). Connector implementations travel
 * as the Apache-2.0-licensed `vendor/` copies described in the README; this
 * package changes none of their behavior.
 * @module @deepseek-ai/dsh-connector-bridge
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-settings'
import { assertKnownConnectors } from './config.ts'
import { Config } from './config.ts'
import { descriptorToTool, loadConnectorDescriptors } from './bridge.ts'
import type { ConnectorBridgeConfig } from './types.ts'

export { Config } from './config.ts'
export { CONNECTOR_MODULES, DEFAULT_CONNECTORS, TOOL_NAME_PREFIX } from './constants.ts'
export { readCredentials } from './credentials.ts'
export { descriptorToTool, loadConnectorDescriptors } from './bridge.ts'
export { registryInputSchema } from './schema.ts'
export type { ConnectorBridgeConfig, ConnectorToolDescriptor } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'connector-bridge'

/** Services the tools contribute to; settings keeps the enabled set live. */
export const inject = ['tools' as const, 'settings' as const]

/**
 * Register one tool per descriptor of every enabled connector.
 * @param ctx - context carrying the host `tools` registry.
 * @param config - validated {@link ConnectorBridgeConfig}.
 * @returns the composite disposer removing every registered tool.
 * @throws {Error} when `enabledConnectors` names an unknown connector id.
 */
export function apply(ctx: Context, config: ConnectorBridgeConfig): () => void {
  assertKnownConnectors(config)
  const scope = ctx.settings.register(name, Config, { base: config })
  let disposers: (() => void)[] = []
  const register = (next: ConnectorBridgeConfig): void => {
    for (const dispose of disposers.splice(0).reverse()) dispose()
    assertKnownConnectors(next)
    for (const connector of next.enabledConnectors) {
      for (const descriptor of loadConnectorDescriptors(connector)) {
        disposers.push(ctx.tools.register(descriptorToTool(connector, descriptor, next)))
      }
    }
  }
  register(scope?.get() ?? config)
  scope?.watch(register)
  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose()
  }
}

