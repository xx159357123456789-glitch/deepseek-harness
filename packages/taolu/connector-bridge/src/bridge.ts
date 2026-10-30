import { createRequire } from 'node:module'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ParserEngine } from '../vendor/connector-core/dist/engine.js'
import { CONNECTOR_MODULES, TOOL_NAME_PREFIX } from './constants.ts'
import { readCredentials } from './credentials.ts'
import { registryInputSchema } from './schema.ts'
import type { ConnectorBridgeConfig, ConnectorToolDescriptor } from './types.ts'

/** Vendored builtins are CommonJS; ESM reaches them through a require hook. */
const requireVendored = createRequire(import.meta.url)

/** One connector call's model-facing result: the JSON value or a stable failure. */
export type ConnectorCallOutcome =
  | { readonly ok: true; readonly value: JsonValue }
  | { readonly truncated: true; readonly head: string }

/** `taolu_<module>_<id>`; dashes fold to underscores. The MODULE id (the
 * enabledConnectors key) names the tool, not descriptor.connector: three
 * upstream descriptor pairs collide across modules, and the module id is what
 * the configuration enables. */
export function toolLocalName(moduleId: string, descriptor: ConnectorToolDescriptor): string {
  return `${moduleId.replaceAll('-', '_')}_${descriptor.id}`
}

/** Character budget of one model-facing result. */
const MAX_RESULT_CHARS = 200_000

/**
 * Load one vendored connector module's descriptor list.
 * @param connector - the id in {@link CONNECTOR_MODULES}.
 * @returns the module's exported `*_TOOLS` descriptor array.
 */
export function loadConnectorDescriptors(connector: string): readonly ConnectorToolDescriptor[] {
  const exportName = CONNECTOR_MODULES[connector as keyof typeof CONNECTOR_MODULES]
  if (exportName === undefined) {
    throw new Error(`connector-bridge: "${connector}" is not a vendored connector`)
  }
  const modulePath = `../vendor/connector-builtins/dist/${connector}.js`
  const mod = requireVendored(modulePath) as Record<string, unknown>
  const tools = mod[exportName]
  if (!Array.isArray(tools)) {
    throw new Error(`connector-bridge: vendored module ${connector} exports no ${exportName} array`)
  }
  return tools as readonly ConnectorToolDescriptor[]
}

/** Shared engine instance; it owns pacing, retries, deadlines, and response bounds. */
const engine = new ParserEngine()

/**
 * Convert one descriptor into a DSH tool definition that runs through the
 * vendored engine. The descriptor's JSON Schema travels as the registry-facing
 * parameters unchanged — the upstream connector tests pin its validity — and
 * the engine's own argument validation stays authoritative for connector
 * semantics.
 * @param descriptor - the vendored descriptor.
 * @param config - the plugin configuration.
 * @returns a registry-ready tool definition named `taolu_<connector>_<id>`.
 */
export function descriptorToTool(
  moduleId: string,
  descriptor: ConnectorToolDescriptor,
  config: ConnectorBridgeConfig,
): ToolDefinition {
  const name = TOOL_NAME_PREFIX + toolLocalName(moduleId, descriptor)
  return {
    name,
    description: descriptor.description,
    parameters: registryInputSchema(descriptor) as unknown as Record<string, unknown>,
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: descriptor.totalTimeoutMs ?? config.requestTimeoutMs,
    async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
      const credentials = readCredentials(descriptor, process.env)
      const raw = await engine.call(descriptor as never, args as Record<string, unknown>, credentials, exec.signal)
      const text = JSON.stringify(raw)
      if (text.length > MAX_RESULT_CHARS) {
        return { truncated: true, head: text.slice(0, MAX_RESULT_CHARS) } satisfies ConnectorCallOutcome
      }
      return { ok: true, value: raw as JsonValue } satisfies ConnectorCallOutcome
    },
  }
}

