/** Ordinary registry invocation, preset visibility, confirmed JSON output, and effect disposal. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import BrowserFiles, { Config } from '@deepseek-ai/dsh-client-browser-files'
import type { BrowserFileFrame, BrowserFileValue } from '@deepseek-ai/dsh-client-browser-files/types'
import { createScope } from '@deepseek-ai/dsh-scope'
import type { Scope } from '@deepseek-ai/dsh-scope'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as plugin from '../src/index.ts'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

async function fixture() {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  const service = new BrowserFiles(ctx, Object.assign(Config(), { maxReadBytes: 4, maxWriteBytes: 4 }))
  const agent = { id: 'browser-test' as SessionId, session: { id: 'browser-test' as SessionId, header: {} } } as unknown as Agent
  let scope!: Scope
  await ctx.plugin(Object.assign((inner: Context) => {
    scope = createScope(inner, agent)
    Object.assign(agent, { ctx: scope.ctx })
    const detach = inner.agents.enter(agent, undefined)
    inner.effect(() => detach, 'test: live browser Agent')
  }, { inject: ['tools', 'systemPrompt', 'agents', 'browserFiles'] }))
  const fiber = await scope.ctx.plugin(plugin)
  const channel = service.open()
  const controller = new AbortController()
  ctx.effect(() => () => { controller.abort() }, 'test: browser connection')
  const stream = service.watch(channel.id, channel.secret, controller.signal)[Symbol.asyncIterator]()
  expect((await stream.next()).value).toEqual({ kind: 'ready' })
  const read = service.grant(channel.id, channel.secret, agent.id, 'read', 'Source')
  const write = service.grant(channel.id, channel.secret, agent.id, 'write', 'Export')
  let call = 0
  function execute(name: string, args: Record<string, unknown>, subject: Agent = agent) {
    call += 1
    return ctx.tools.execute({ name, arguments: args, callId: `browser-${String(call)}` as never, agent: subject, signal: controller.signal })
  }
  return { ctx, agent, scope, fiber, service, channel, controller, stream, read, write, execute }
}

async function nextRequest(stream: AsyncIterator<BrowserFileFrame>) {
  const frame = await stream.next()
  if (frame.done || frame.value.kind !== 'request') throw new Error('Expected owner confirmation request')
  return frame.value.request
}

describe('browser-local preset tools', () => {
  it('executes all three tools through private owner confirmation and disposes scoped contributions', async () => {
    const f = await fixture()
    expect('default' in plugin).toBe(false)
    const names = ['browser_local_list', 'browser_local_read', 'browser_local_write_text']
    expect(f.ctx.tools.schemas(f.agent).map(tool => tool.name).sort()).toEqual(names)
    expect(f.ctx.tools.schemas()).toEqual([])
    expect(f.ctx.tools.schemas({ id: 'other' as SessionId } as Agent)).toEqual([])
    const cases: { name: string; args: Record<string, unknown>; expected: BrowserFileValue }[] = [
      { name: names[0]!, args: { grantId: f.read.id, path: '' }, expected: { kind: 'list', path: '', entries: [], truncated: false } },
      { name: names[1]!, args: { grantId: f.read.id, path: 'a.txt' }, expected: { kind: 'read', path: 'a.txt', size: 4,
        modifiedAt: 0, offset: 0, bytes: 4, nextOffset: 4, eof: true, encoding: 'utf8', content: 'text' } },
      { name: names[2]!, args: { grantId: f.write.id, name: 'a.txt', text: 'hi' }, expected: { kind: 'write', name: 'a-00000000-0000-4000-8000-000000000001.txt', bytes: 2 } },
    ]
    for (const test of cases) {
      const result = f.execute(test.name, test.args)
      const request = await Promise.race([nextRequest(f.stream), result.then((settled) => {
        throw new Error(`Tool settled without browser confirmation: ${JSON.stringify(settled)}`)
      })])
      if (test.expected.kind === 'read') expect(request.operation).toEqual({ kind: 'read', path: 'a.txt', offset: 0, length: 4, encoding: 'utf8' })
      expect(f.service.reply(f.channel.id, f.channel.secret, request.id, { ok: true, value: test.expected })).toEqual({ accepted: true })
      const settled = await result
      expect(settled.isError).toBe(false)
      expect(settled.value).toEqual(test.expected)
      expect(settled.content).toEqual([{ type: 'text', text: JSON.stringify(test.expected) }])
      const tool = f.ctx.tools.get(test.name, f.agent)
      expect(tool?.presentCall?.(test.args)).toMatchObject({ card: 'generic' })
      expect(tool?.presentResult?.(test.args, settled)).not.toHaveProperty('locations')
    }
    await f.fiber.dispose()
    for (const name of names) expect(f.ctx.tools.get(name, f.agent)).toBeUndefined()
    expect((await f.execute('browser_local_list', { grantId: f.read.id, path: '' })).isError).toBe(true)
    f.controller.abort()
    await f.stream.next()
  })

  it('rejects unsafe and over-bound model arguments before sending an operation', async () => {
    const f = await fixture()
    const request = vi.spyOn(f.service, 'request')
    const calls = [
      ['browser_local_read', { grantId: f.read.id, path: 'a', length: 5 }],
      ['browser_local_read', { grantId: f.read.id, path: 'a', offset: -1 }],
      ['browser_local_read', { grantId: f.read.id, path: 'a', offset: Number.MAX_SAFE_INTEGER, length: 1 }],
      ['browser_local_read', { grantId: f.read.id, path: 'a', encoding: 'hex' }],
      ['browser_local_list', { grantId: f.read.id, path: '../private' }],
      ['browser_local_list', { path: '' }],
      ['browser_local_write_text', { grantId: f.write.id, name: 'a.txt', text: '你好' }],
      ['browser_local_write_text', { grantId: f.write.id, name: 'run.exe', text: '' }],
      ['browser_local_write_text', { grantId: f.write.id, name: 'child/a.txt', text: '' }],
    ] as const
    for (const [name, args] of calls) expect((await f.execute(name, args)).isError).toBe(true)
    expect(request).not.toHaveBeenCalled()
    request.mockRestore()
    f.controller.abort()
    await f.stream.next()
  })
})
