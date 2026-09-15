/**
 * The read-only source session: the transaction statements it issues on open,
 * and its close-on-failure path when the transaction cannot start.
 */

import { describe, expect, it } from 'vitest'
import { openMimicReadOnlySource } from '../src/source.ts'
import type { MimicConnectionConfig } from '../src/pg-client.ts'
import { createScriptedPg, frame, ready, rowDescription, dataRow, type ReceivedMessage } from './pg-testkit.ts'

const CONFIG: MimicConnectionConfig = {
  host: 'db.internal',
  port: 5432,
  user: 'mimic_ro',
  password: 'secret',
  database: 'mimiciv',
  sslMode: 'disable',
  connectTimeoutMs: 5_000,
  statementTimeoutMs: 30_000,
}

/** An Authentication-Ok message, framed from the resolvable testkit primitives. */
function authOk(): Buffer {
  const code = Buffer.alloc(4)
  code.writeUInt32BE(0)
  return frame('R', code)
}

/** An ErrorResponse naming a severity, code, and message. */
function errorReply(code: string, message: string): Buffer {
  const fields: Buffer[] = []
  for (const [tag, value] of [['S', 'FATAL'], ['C', code], ['M', message]] as const) {
    fields.push(Buffer.from(tag), Buffer.from(`${value}\0`, 'utf8'))
  }
  fields.push(Buffer.from([0]))
  return frame('E', Buffer.concat(fields))
}

const AUTH_OK_AND_READY = [authOk(), ready()]
const SET_ACKNOWLEDGED = [frame('C', Buffer.from('SET\0', 'utf8')), ready()]

describe('openMimicReadOnlySource', () => {
  it('opens a READ ONLY transaction with the statement timeout and runs queries inside it', async () => {
    const statements: string[] = []
    const server = createScriptedPg((message: ReceivedMessage, { send }: { send: (buffers: Buffer[]) => void }) => {
      if (message.type === 'startup') {
        send(AUTH_OK_AND_READY)
        return
      }
      if (message.type === 'P') {
        const raw = message.payload.toString('utf8')
        const text = raw.slice(raw.indexOf('\0') + 1)
        statements.push(text.slice(0, text.indexOf('\0')))
        return
      }
      if (message.type === 'S') {
        const statement = statements.at(-1) ?? ''
        if (statement.includes('probe_mark')) {
          send([rowDescription(['present']), dataRow(['1']), frame('C', Buffer.from('SELECT 1\0', 'utf8')), ready()])
          return
        }
        send(SET_ACKNOWLEDGED)
      }
    })
    const source = await openMimicReadOnlySource(CONFIG, new AbortController().signal, { openSocket: async () => server.socket })
    const rows = await source.query('SELECT 1 AS probe_mark', [])
    expect(rows).toEqual([{ present: '1' }])
    expect(statements[0]).toContain('BEGIN TRANSACTION READ ONLY')
    expect(statements[1]).toContain('statement_timeout')
    await source.close()
  })

  it('closes the session when the transaction cannot start', async () => {
    const server = createScriptedPg((message: ReceivedMessage, { send }: { send: (buffers: Buffer[]) => void }) => {
      if (message.type === 'startup') {
        send(AUTH_OK_AND_READY)
        return
      }
      if (message.type === 'S') {
        send([errorReply('XX000', 'read-only session refused'), ready()])
      }
    })
    await expect(openMimicReadOnlySource(CONFIG, new AbortController().signal, { openSocket: async () => server.socket }))
      .rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })
})
