import { describe, expect, it } from 'vitest'
import { ensureKbAgent } from '../src/runner.ts'
import { SessionQueryError } from '@deepseek-ai/dsh-session-query'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'

/** Minimal fake Agent standing in for the real loop driver. */
const fakeAgent = { session: { seq: 0 }, followup: () => {}, whenIdle: async () => {} } as unknown as Agent

/** Build a context double carrying only what ensureKbAgent touches. */
function fakeCtx(options: {
  persisted?: { cwd?: string } | 'not-found'
  liveAgent?: unknown
  resume?: () => { agent: unknown }
  create?: (args: { sessionId: string; meta?: { cwd: string } }) => { agent: unknown }
}): Context {
  const ctx: Record<string, unknown> = {
    get: (key: string) => (key === 'agents' ? ctx.agentsService : undefined),
    agentsService: {
      get: (_id: string) => options.liveAgent,
      resume: options.resume ?? (async () => { throw new Error('resume should not be called') }),
      create: options.create ?? (async () => { throw new Error('create should not be called') }),
    },
    sessionQuery: {
      observeSession: async () => {
        if (options.persisted === 'not-found') {
          throw new SessionQueryError('session not found', 'SESSION_QUERY_SESSION_NOT_FOUND')
        }
        return {
          header: { id: 'kb-session-local', cwd: options.persisted?.cwd },
          [Symbol.dispose]() {},
        }
      },
    },
  }
  // ensureKbAgent reads the live-agent registry as the `agents` property as well.
  ctx.agents = ctx.agentsService
  return ctx as unknown as Context
}

const SELECTION = { provider: 'deepseek-official', model: 'deepseek-chat' }

describe('ensureKbAgent (create-or-adopt seam)', () => {
  it('adopts a live agent without touching persistence', async () => {
    let observed = false
    const ctx = fakeCtx({ liveAgent: fakeAgent })
    const sessionQuery = ctx.sessionQuery as unknown as { observeSession: () => Promise<unknown> }
    sessionQuery.observeSession = (async () => { observed = true; throw new Error('must not observe') })
    const agent = await ensureKbAgent(ctx, { sessionId: 'kb-session-local', workspaceDir: 'D:/w' }, SELECTION)
    expect(agent).toBe(fakeAgent)
    expect(observed).toBe(false)
  })

  it('resumes a persisted session with matching cwd', async () => {
    let resumedWith: unknown
    const ctx = fakeCtx({
      persisted: { cwd: 'D:/w' },
      resume: () => {
        resumedWith = 'called'
        return { agent: fakeAgent }
      },
    })
    const agent = await ensureKbAgent(ctx, { sessionId: 'kb-session-local', workspaceDir: 'D:/w' }, SELECTION)
    expect(agent).toBe(fakeAgent)
    expect(resumedWith).toBe('called')
  })

  it('refuses a persisted session from a different workspace (cwd conflict)', async () => {
    const ctx = fakeCtx({ persisted: { cwd: 'D:/other' } })
    await expect(ensureKbAgent(ctx, { sessionId: 'kb-session-local', workspaceDir: 'D:/w' }, SELECTION))
      .rejects.toThrow('persists workspace D:/other')
  })

  it('creates a session when the id is unknown, recording the workspace', async () => {
    let created: { sessionId?: string; meta?: { cwd: string } } | undefined
    const ctx = fakeCtx({
      persisted: 'not-found',
      create: async (args) => {
        created = args
        return { agent: fakeAgent }
      },
    })
    const agent = await ensureKbAgent(ctx, { sessionId: 'kb-session-local', workspaceDir: 'D:/w' }, SELECTION)
    expect(agent).toBe(fakeAgent)
    expect(created?.sessionId).toBe('kb-session-local')
    expect(created?.meta?.cwd).toBe('D:/w')
  })

  it('propagates unrelated persistence errors instead of masking them', async () => {
    const services: Record<string, unknown> = {
      agentsService: { get: () => undefined },
      agents: { get: () => undefined },
      sessionQuery: {
        observeSession: async () => {
          throw new SessionQueryError('db corrupt', 'SESSION_QUERY_DB_UNAVAILABLE')
        },
      },
    }
    services.get = (key: string) => (key === 'agents' ? services.agentsService : undefined)
    const ctx = services as unknown as Context
    await expect(ensureKbAgent(ctx, { sessionId: 'kb-session-local', workspaceDir: 'D:/w' }, SELECTION))
      .rejects.toThrow('db corrupt')
  })
})
