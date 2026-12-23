// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace, SettingsMirrorSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { createProductSettings, loadSessionSkills } from '../src/client/settings/store.ts'
import { CONNECTOR_IDS } from '../src/client/settings/catalog.ts'
import { DEFAULT_CONNECTORS } from '../../../taolu/connector-bridge/src/constants.ts'

function settingsBench() {
  const ctx = new Context()
  const namespaces: SettingsNamespaceView[] = [
    { ns: 'connector-bridge', value: { enabledConnectors: [...CONNECTOR_IDS] }, revision: 7, schema: {}, applies: 'live', secrets: [] },
    { ns: 'session-log-deepseek', value: { enabled: false }, revision: 0, schema: {}, applies: 'live', secrets: [] },
  ]
  const mirror = createSnapshotStore<SettingsMirrorSnapshot>({ status: 'ready', view: { namespaces, writable: true, hasDocument: true }, error: null })
  const mutate = vi.fn(async () => ({ ok: true as const, value: { ...namespaces[0]!, value: { enabledConnectors: ['pubmed'] }, revision: 8 } }))
  ctx.provide('remote', { settings: { mutate } } as never)
  const face: SettingsDescribeFace = {
    ...mirror, ensure: async () => {},
    acceptView: (row) => { mirror.update(state => { if (state.view !== undefined) state.view.namespaces = state.view.namespaces.map(ns => ns.ns === row.ns ? row : ns) }) },
  }
  return { ctx, mutate, mirror, source: createProductSettings(ctx, face) }
}

describe('product settings', () => {
  it('reads a mirror already loaded before subscription and keeps official uploads off', async () => {
    const b = settingsBench()
    try {
      expect(b.source.getSnapshot()).toMatchObject({ status: 'ready', officialLogUpload: false, enabled: CONNECTOR_IDS, connectorAvailable: true })
      expect(CONNECTOR_IDS).toEqual(DEFAULT_CONNECTORS)
    } finally { b.source.dispose(); await b.ctx.fiber.dispose() }
  })

  it('revision-fences saves, folds the accepted answer, and announces success', async () => {
    const b = settingsBench()
    try {
      b.source.setEnabled(['pubmed'])
      await b.source.save('connector-bridge', ['pubmed'])
      expect(b.mutate).toHaveBeenCalledWith('connector-bridge', [{ op: 'set', path: ['enabledConnectors'], value: ['pubmed'] }], 7)
      expect(b.source.getSnapshot()).toMatchObject({ status: 'ready', enabled: ['pubmed'], saved: true })
      b.mirror.update(state => { if (state.view !== undefined) state.view.hasDocument = false })
      expect(b.source.getSnapshot().saved).toBe(true)
      b.mutate.mockRejectedValueOnce(new Error('Disconnected'))
      await b.source.save('connector-bridge', [])
      expect(b.source.getSnapshot()).toMatchObject({ status: 'error', saved: false, message: 'Disconnected' })
    } finally { b.source.dispose(); await b.ctx.fiber.dispose() }
  })

  it('does not claim missing namespaces are enabled or writable', async () => {
    const b = settingsBench()
    try {
      b.mirror.update(state => { if (state.view !== undefined) state.view.namespaces = [] })
      expect(b.source.getSnapshot()).toMatchObject({ enabled: [], connectorAvailable: false, officialAvailable: false })
      await b.source.save('connector-bridge', ['pubmed'])
      expect(b.mutate).not.toHaveBeenCalled()
    } finally { b.source.dispose(); await b.ctx.fiber.dispose() }
  })

  it('reads the current Session skills instead of a static list', async () => {
    const ctx = new Context()
    try {
      const list = vi.fn(async () => ({ ok: true as const, value: { skills: [{ name: 'scheme-qa-workflow', description: '方案答疑', modelInvocable: true }] } }))
      ctx.provide('remote', { skills: { list } } as never)
      await expect(loadSessionSkills(ctx, 's1')).resolves.toHaveLength(1)
      await expect(loadSessionSkills(ctx, undefined)).resolves.toEqual([])
      expect(list).toHaveBeenCalledOnce()
    } finally { await ctx.fiber.dispose() }
  })
})
