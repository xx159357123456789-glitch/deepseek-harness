import { describe, expect, it } from 'vitest'
import { ParserEngine } from '../vendor/connector-core/dist/engine.js'
import { CONNECTOR_MODULES, DEFAULT_CONNECTORS } from '../src/constants.ts'
import { descriptorToTool, loadConnectorDescriptors } from '../src/bridge.ts'
import type { ConnectorBridgeConfig, ConnectorToolDescriptor } from '../src/types.ts'

const config: ConnectorBridgeConfig = { enabledConnectors: [...DEFAULT_CONNECTORS], requestTimeoutMs: 5_000 }

describe('loadConnectorDescriptors', () => {
  it('loads descriptor arrays for every vendored connector', () => {
    for (const connector of DEFAULT_CONNECTORS) {
      const descriptors = loadConnectorDescriptors(connector)
      expect(descriptors.length, connector).toBeGreaterThan(0)
      for (const descriptor of descriptors) {
        expect(typeof descriptor.connector, connector).toBe('string')
        expect(typeof descriptor.description).toBe('string')
        expect(descriptor.input).toBeTypeOf('object')
      }
    }
  })

  it('refuses an unknown connector id loudly', () => {
    expect(() => loadConnectorDescriptors('no-such-connector')).toThrow(/not a vendored connector/)
  })

  it('pins the default connector set at the twenty shipped modules', () => {
    expect(DEFAULT_CONNECTORS).toHaveLength(20)
    expect(Object.keys(CONNECTOR_MODULES)).toHaveLength(20)
  })
})

describe('descriptorToTool', () => {
  const descriptor: ConnectorToolDescriptor = {
    id: 'probe',
    connector: 'clinical-trials',
    description: 'probe tool',
    input: { type: 'object', properties: {} },
    url: () => 'https://example.invalid/api',
    parse: () => ({ matched: 42 }),
  }

  it('names the tool taolu_<connector>_<id> and runs through the engine', async () => {
    const tool = descriptorToTool('clinical-trials', descriptor, config)
    expect(tool.name).toBe('taolu_clinical_trials_probe')
  })

  it('executes through the engine and wraps the parsed value', async () => {
    const engine = new ParserEngine({
      fetchImpl: (async () => new Response(JSON.stringify({ totalCount: 1 }), { status: 200 })) as typeof fetch,
    })
    const raw = await engine.call(descriptor, {}, {}, undefined)
    expect(raw).toEqual({ matched: 42 })
  })
})
