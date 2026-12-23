// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply as applyHost } from '../src/index.ts'
import { apply as applyClient } from '../src/client/index.ts'
import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'

afterEach(() => { document.documentElement.removeAttribute('data-dsh-remote-settings') })

describe('authenticated deployment persistence', () => {
  it.each([false, true])('passes the Host opt-in %s through page bootstrap to the settings mirror', async (allowed) => {
    const host = new Context()
    const client = new Context()
    try {
      await host.plugin({ apply: applyHost }, { allowRemotePersistence: allowed }).await()
      const injections: IndexInjection[] = []
      host.emit('webserver/index-inject', injections)
      for (const injection of injections) {
        if (injection.kind === 'script' && 'text' in injection) Function(injection.text)()
      }
      const describeSettings = vi.fn(async () => ({ ok: true, value: { writable: true, hasDocument: true, namespaces: [] } }))
      client.provide('remote', { $host: { isLoopback: false }, $on: () => () => {}, settings: { describe: describeSettings } } as never)
      applyClient(client)
      await client.settingsScope.describe().ensure()
      expect(describeSettings).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(client.settingsScope.describe().getSnapshot().status).toBe(allowed ? 'ready' : 'unavailable')
      await host.fiber.dispose()
      const afterDisposal: IndexInjection[] = []
      host.emit('webserver/index-inject', afterDisposal)
      expect(afterDisposal).toHaveLength(0)
    } finally { await client.fiber.dispose(); await host.fiber.dispose() }
  })
})
