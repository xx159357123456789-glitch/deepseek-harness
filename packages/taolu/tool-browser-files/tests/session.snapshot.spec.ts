/** Keyless Session output for one owner-confirmed browser-local UTF-8 read. */
import { expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import BrowserFiles, { Config } from '@deepseek-ai/dsh-client-browser-files'
import type { BrowserFileValue } from '@deepseek-ai/dsh-client-browser-files/types'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as BrowserFileTools from '../src/index.ts'

it('records the read schema, owner-confirmed tool result, and assistant answer in a Session', async () => {
  const ctx = new Context()
  try {
    await mountAgentLoopTestDependencies(ctx)
    const service = new BrowserFiles(ctx, Object.assign(Config(), { maxReadBytes: 6 }))
    const harness = await mountAgentLoopTestHarness(ctx)
    const agent = await harness.create(SessionId('browser-read-snapshot'), { provider: 'mock', model: 'mock' })
    await agent.ctx.plugin(BrowserFileTools)

    const channel = service.open()
    const controller = new AbortController()
    const stream = service.watch(channel.id, channel.secret, controller.signal)[Symbol.asyncIterator]()
    ctx.effect(() => async () => {
      controller.abort()
      await stream.return?.()
    }, 'test: private owning browser')
    expect((await stream.next()).value).toEqual({ kind: 'ready' })
    const grant = service.grant(channel.id, channel.secret, agent.id, 'read', 'Research notes')
    const task = 'Read the first six bytes of greeting.txt as UTF-8 and tell me what it says.'
    const authorization = `In this browser I authorized local reading of folder "${grant.label}" with grant ID ${grant.id}. `
      + 'Use browser_local_list or browser_local_read for directory metadata or bounded byte windows and wait for my local confirmation. This is not a server path.'
    const prompt = createUserMessage({
      source: { kind: 'user' },
      content: [{ type: 'text', text: authorization }, { type: 'text', text: task }],
    })
    const args = { grantId: grant.id, path: 'greeting.txt', offset: 0, length: 6, encoding: 'utf8' }
    const adapter = new MockAdapter([
      toolCallResponse('read-window', 'browser_local_read', args),
      textResponse('The file says “你好”.'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)

    agent.followup(prompt)
    const idle = agent.whenIdle()
    const frame = await Promise.race([
      stream.next(),
      idle.then(() => { throw new Error('Agent settled without requesting browser confirmation') }),
    ])
    if (frame.done || frame.value.kind !== 'request') throw new Error('Expected a private browser request')
    expect(frame.value.request.grant).toEqual(grant)
    expect(frame.value.request.operation).toEqual({ kind: 'read', path: 'greeting.txt', offset: 0, length: 6, encoding: 'utf8' })
    const value: Extract<BrowserFileValue, { kind: 'read' }> = {
      kind: 'read', path: 'greeting.txt', size: 6, modifiedAt: 0, offset: 0,
      bytes: 6, nextOffset: 6, eof: true, encoding: 'utf8', content: '你好',
    }
    expect(service.reply(channel.id, channel.secret, frame.value.request.id, { ok: true, value })).toEqual({ accepted: true })
    await idle

    const events = agent.session.snapshotEvents()
    const user = events.find(event => event.type === 'user/message')
    const header = events.find(event => event.type === 'request/header')
    const calls = events.filter(event => event.type === 'tool/call')
    const results = events.filter(event => event.type === 'tool/result')
    const answer = events.findLast(event => event.type === 'assistant/message')
    expect(calls).toHaveLength(1)
    expect(results).toHaveLength(1)
    expect(adapter.requests).toHaveLength(2)
    const call = calls[0]
    const result = results[0]
    if (user?.type !== 'user/message' || header?.type !== 'request/header'
      || call?.type !== 'tool/call' || result?.type !== 'tool/result'
      || answer?.type !== 'assistant/message') throw new Error('Incomplete Session transcript')
    expect(user.data).toEqual(prompt)
    expect(adapter.requests[0]?.messages).toContainEqual(user.data)
    const schema = header.data.header.tools?.find(tool => tool.name === 'browser_local_read')
    expect(schema).toBeDefined()
    expect(adapter.requests[0]?.tools?.find(tool => tool.name === 'browser_local_read')).toEqual(schema)
    expect(call.data.name).toBe('browser_local_read')
    expect(JSON.parse(call.data.arguments)).toEqual(args)
    const block = result.data.message.content[0]
    expect(block.toolCallId).toBe(call.data.callId)
    expect(block.isError).not.toBe(true)
    expect(block.content).toEqual([{ type: 'text', text: JSON.stringify(value) }])
    expect(adapter.requests[1]?.messages).toContainEqual(result.data.message)
    expect(agent.session.deriveMessages().at(-1)).toEqual(answer.data.message)

    const loggedArgs = JSON.parse(call.data.arguments) as typeof args
    const text = block.content[0]
    if (text?.type !== 'text') throw new Error('Expected model-visible JSON read result')
    const read = JSON.parse(text.text) as typeof value
    // Select semantic fields from the actual log; grant/channel ids and timestamps stay ephemeral.
    expect({
      authorization: { mode: frame.value.request.grant.mode, label: frame.value.request.grant.label },
      task: user.data.content[1],
      schema,
      call: {
        name: call.data.name, path: loggedArgs.path, offset: loggedArgs.offset, length: loggedArgs.length, encoding: loggedArgs.encoding,
      },
      result: { kind: read.kind, path: read.path, size: read.size, offset: read.offset, bytes: read.bytes,
        nextOffset: read.nextOffset, eof: read.eof, encoding: read.encoding, content: read.content },
      answer: answer.data.message.content,
    }).toMatchInlineSnapshot(`
      {
        "answer": [
          {
            "text": "The file says “你好”.",
            "type": "text",
          },
        ],
        "authorization": {
          "label": "Research notes",
          "mode": "read",
        },
        "call": {
          "encoding": "utf8",
          "length": 6,
          "name": "browser_local_read",
          "offset": 0,
          "path": "greeting.txt",
        },
        "result": {
          "bytes": 6,
          "content": "你好",
          "encoding": "utf8",
          "eof": true,
          "kind": "read",
          "nextOffset": 6,
          "offset": 0,
          "path": "greeting.txt",
          "size": 6,
        },
        "schema": {
          "description": "Read one bounded byte window from a browser-local file with a read grant. The byte offset and nextOffset support later individually confirmed windows. The browser must stay open. Its owner must grant access and confirm EVERY operation. Paths address browser-local files, never the server filesystem. Returned data is sent to the server/model and recorded in the shared session log. Use small portions, not whole multi-GB files or raw sequencing analysis.",
          "name": "browser_local_read",
          "parameters": {
            "properties": {
              "encoding": {
                "description": "UTF-8 text (default), or base64 for a bounded binary window.",
                "enum": [
                  "utf8",
                  "base64",
                ],
                "type": "string",
              },
              "grantId": {
                "description": "Exact grantId explicitly shared by the folder owner for this session; never infer or discover grants.",
                "type": "string",
              },
              "length": {
                "description": "Positive byte-window length, at most 6 bytes; defaults to 6.",
                "type": "integer",
              },
              "offset": {
                "description": "Nonnegative safe byte offset; defaults to 0.",
                "type": "integer",
              },
              "path": {
                "description": "Slash-delimited relative path inside the authorized browser folder; never an absolute or server path.",
                "type": "string",
              },
            },
            "required": [
              "grantId",
              "path",
            ],
            "type": "object",
          },
        },
        "task": {
          "text": "Read the first six bytes of greeting.txt as UTF-8 and tell me what it says.",
          "type": "text",
        },
      }
    `)
  } finally {
    await ctx.fiber.dispose()
  }
})
