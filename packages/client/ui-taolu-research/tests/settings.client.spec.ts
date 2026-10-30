// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace } from '@deepseek-ai/dsh-client-ui-settings/client'
import { createProductSettings, loadSessionSkills } from '../src/client/settings/store.ts'
import { CONNECTOR_IDS } from '../src/client/settings/catalog.ts'
import { DEFAULT_CONNECTORS } from '../../../taolu/connector-bridge/src/constants.ts'

function settingsBench() {
  const ctx = new Context()
  const mutate = vi.fn(async () => ({ ok: true as const, value: { ns: 'connector-bridge', value: {}, revision: 1, schema: {}, applies: 'live' as const } }))
  ctx.provide('remote', { settings: { mutate } } as never)
  const view = { namespaces: [{ ns: 'session-log-deepseek', value: { enabled: false }, revision: 0, schema: {}, applies: 'live' as const }, { ns: 'session-telemetry-otel', value: { mode: 'DISABLED' }, revision: 0, schema: {}, applies: 'live' as const }], writable: true, hasDocument: true }
  const store = createSnapshotStore({ status: 'ready' as const, view, error: null })
  const face: SettingsDescribeFace = { ...store, ensure: async () => {}, acceptView: () => {} }
  return { ctx, mutate, source: createProductSettings(ctx, face) }
}

describe('product settings', () => {
  it('defaults both upload paths off and offers the connector directory', async () => {
    const b = settingsBench()
    await b.source.load()
    expect(b.source.getSnapshot().officialLogUpload).toBe(false)
    expect(b.source.getSnapshot().telemetryUpload).toBe(false)
    expect(b.source.getSnapshot().enabled).toEqual(CONNECTOR_IDS)
    expect(CONNECTOR_IDS).toEqual(DEFAULT_CONNECTORS)
  })

  it('writes the actual enabled connector set through settings.mutate', async () => {
    const b = settingsBench()
    await b.source.load()
    await b.source.save('connector-bridge', ['pubmed'])
    expect(b.mutate).toHaveBeenCalledWith('connector-bridge', [{ op: 'set', path: ['enabledConnectors'], value: ['pubmed'] }], undefined)
  })

  it('reads the current session skills rather than a static list', async () => {
    const ctx = new Context()
    const list = vi.fn(async () => ({ ok: true as const, value: { skills: [{ name: 'scheme-qa-workflow', description: '方案答疑', modelInvocable: true }] } }))
    ctx.provide('remote', { skills: { list } } as never)
    await expect(loadSessionSkills(ctx, 's1')).resolves.toHaveLength(1)
    await expect(loadSessionSkills(ctx, undefined)).resolves.toEqual([])
    expect(list).toHaveBeenCalledOnce()
  })
})
