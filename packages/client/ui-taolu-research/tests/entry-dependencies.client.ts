/**
 * The two boundaries the entry step does not own, as test doubles.
 *
 * Every suite that mounts this package's browser half now boots the entry
 * registration too, so each needs the Workspace UI's navigation verbs and the
 * two Remote namespaces the entry step reads — AgentPresets and the directory
 * picker — present or the fiber would suspend. Suites that exercise the entry
 * step replace these with their own recording doubles; the rest only need them
 * to exist, so the picker double accepts by default and is never asserted on.
 */
import { vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'

/** The `select` verb of the AgentPresets Remote namespace. */
export type AgentPresetsSelect = (sessionId: string, presetId: string) => Promise<
  { ok: true; value: string } | { ok: false; error: { code: string; message: string; details: unknown } }
>

/**
 * Provide the entry step's dependencies on a test context.
 * @param ctx - the runtime's client context.
 * @param select - preset-selection behavior; defaults to recording nothing and accepting.
 */
export function provideEntryDependencies(ctx: Context, select?: AgentPresetsSelect): void {
  ctx.provide('settingsScope', { describe: () => ({ getSnapshot: () => ({ status: 'ready', view: { namespaces: [], writable: true }, error: null }), subscribe: () => () => {}, ensure: async () => {}, acceptView: () => {} }) } as never)
  ctx.provide('uiWorkspace', {
    openWorkspace: vi.fn(async () => {}),
    startSession: vi.fn(),
    pickDirectory: vi.fn(async () => null),
  } as never)
  const agentPresets = {
    select: select === undefined
      ? vi.fn(async () => ({ ok: true, value: '' }))
      : vi.fn(select),
  }
  // The directory-picker namespace the zero-Workspace provisioning reads. The
  // reusing suites never render the entry surface, so these accepting defaults
  // are inert; the entry suites drive their own recording doubles.
  const directoryPicker = {
    list: vi.fn(async () => ({
      ok: true,
      value: { path: '/home/user', home: '/home/user', crumbs: [], entries: [], truncated: false },
    })),
    createDirectory: vi.fn(async () => ({ ok: true, value: '/home/user/taolu-workspace' })),
    pick: vi.fn(async () => ({ ok: true, value: null })),
  }
  ctx.provide('remote', { agentPresets, directoryPicker, settings: {}, skills: {} } as never)
  ctx.provide('remote.settings', {} as never)
  ctx.provide('remote.skills', {} as never)
  ctx.provide('remote.agentPresets', agentPresets as never)
  ctx.provide('remote.directoryPicker', directoryPicker as never)
}
