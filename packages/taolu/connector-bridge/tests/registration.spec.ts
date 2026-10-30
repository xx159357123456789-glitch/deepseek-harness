import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'
import { DEFAULT_CONNECTORS } from '../src/constants.ts'
import { loadConnectorDescriptors } from '../src/bridge.ts'
import type { ConnectorBridgeConfig } from '../src/types.ts'

const config: ConnectorBridgeConfig = { enabledConnectors: [...DEFAULT_CONNECTORS], requestTimeoutMs: 1_000 }

/** A minimal fake of the host tools registry surface apply() touches. */
function fakeToolsRegistry() {
  const definitions = new Map<string, unknown>()
  return {
    register: vi.fn((definition: { name: string }) => {
      definitions.set(definition.name, definition)
      return () => { definitions.delete(definition.name) }
    }),
    definitions,
  }
}

/** A minimal fake of the Cordis context apply() reads. */
function fakeCtx() {
  const registry = fakeToolsRegistry()
  let current: ConnectorBridgeConfig = config
  let change = (_next: ConnectorBridgeConfig): void => {}
  return { ctx: { tools: registry, settings: {
    installSection: (_ctx: unknown, _ns: string, _schema: unknown, _config: unknown, hooks: { onChange(): void; setSource(source: () => ConnectorBridgeConfig): void }) => {
      hooks.setSource(() => current)
      change = hooks.onChange
      change()
    },
  } }, registry, update: (next: ConnectorBridgeConfig) => { current = next; change(next) } }
}

describe('apply', () => {
  it('registers one tool per descriptor of every enabled connector', () => {
    const { ctx, registry } = fakeCtx()
    const dispose = apply(ctx as never, config)
    const expected = DEFAULT_CONNECTORS.flatMap(c => loadConnectorDescriptors(c)).length
    expect(registry.register).toHaveBeenCalledTimes(expected)
    expect(registry.definitions.size).toBe(expected)
    for (const connector of DEFAULT_CONNECTORS.slice(0, 3)) {
      const first = loadConnectorDescriptors(connector)[0]!
      expect(registry.definitions.has(`taolu_${connector.replaceAll('-', '_')}_${first.id}`), connector).toBe(true)
    }
    dispose()
    expect(registry.definitions.size).toBe(0)
  })

  it('returns a disposer that removes every registration', () => {
    const { ctx, registry } = fakeCtx()
    const dispose = apply(ctx as never, config)
    dispose()
    expect(registry.definitions.size).toBe(0)
  })

  it('replaces registered tools when the settings owner changes the enabled set', () => {
    const { ctx, registry, update } = fakeCtx()
    const dispose = apply(ctx as never, config)
    expect(registry.definitions.size).toBeGreaterThan(0)
    update({ enabledConnectors: [], requestTimeoutMs: 1_000 })
    expect(registry.definitions.size).toBe(0)
    dispose()
  })

  it('fails loud before any registration on an unknown connector', () => {
    const { ctx, registry } = fakeCtx()
    expect(() => apply(ctx as never, { ...config, enabledConnectors: ['ghost'] })).toThrow(/ghost/)
    expect(registry.register).not.toHaveBeenCalled()
  })
})
