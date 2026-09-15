/**
 * The two boundaries the entry step does not own, as test doubles.
 *
 * Every suite that mounts this package's browser half now boots the entry
 * registration too, so each needs the Workspace UI's navigation verbs and the
 * AgentPresets Remote namespace present or the fiber would suspend. Suites that
 * exercise the entry step replace these with their own recording doubles; the
 * rest only need them to exist.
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
  ctx.provide('remote', { agentPresets } as never)
  ctx.provide('remote.agentPresets', agentPresets as never)
}
