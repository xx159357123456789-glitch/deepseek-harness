/**
 * The wire client against a scripted loopback server: every supported
 * authentication method (including a real server-side SCRAM-SHA-256
 * verification), the framing edge cases, the failure taxonomy, and the
 * deadline/abort identities. The role password never appears in any failure.
 */

import * as net from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FakePostgres,
  answerQuery,
  authMd5,
  authOk,
  authRequest,
  authSasl,
  backendKeyData,
  commandComplete,
  dataRow,
  errorResponse,
  expectedMd5Response,
  noticeResponse,
  parameterStatus,
  SCRAM_SESSION,
  readyForQuery,
  rowDescription,
  scramServerFirst,
  scramVerifyServerSide,
  serverMessage,
  unexpectedMessage,
} from './helpers/fake-postgres.ts'
import { FaersError } from '../src/errors.ts'
import { FaersPostgresConnection, MessageStream } from '../src/postgres-client.ts'
import { WIRE_BOUNDS } from '../src/wire.ts'
import type { FakePostgresScript } from './helpers/fake-postgres.ts'
import type { FaersConnectionConfig } from '../src/types.ts'

const PASSWORD = 'wire-spec-password'
const SERVER_VERSION = '16.2 (fake)'

const servers: FakePostgres[] = []

/** Start one tracked fake server. */
async function listen(script: FakePostgresScript): Promise<FakePostgres> {
  const server = await FakePostgres.listen(script)
  servers.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
})

/** The endpoint configuration pointed at one fake server. */
function configFor(server: FakePostgres): FaersConnectionConfig {
  return { host: '127.0.0.1', port: server.port, user: 'faers_reader', password: PASSWORD, database: 'faers' }
}

/** The trusted-auth startup chain with the version parameter. */
function trustChain(): Buffer {
  return Buffer.concat([authOk(), parameterStatus('server_version', SERVER_VERSION), backendKeyData(), readyForQuery()])
}

describe('MessageStream', () => {
  it('holds a frame until every byte arrives, then hands it over exactly once', async () => {
    const payload = rowDescription(['label', 'report_count'])
    const stream = new MessageStream()
    const settled: { type: string; body: Buffer }[] = []
    const pending = stream.next().then((message) => {
      settled.push(message)
      return message
    })
    stream.push(payload.subarray(0, 3))
    expect(settled).toEqual([])
    stream.push(payload.subarray(3, 7))
    // Seven bytes: the header is parseable but the body is short, so the
    // parser must still hold the read open.
    expect(settled).toEqual([])
    stream.push(payload.subarray(7))
    const message = await pending
    expect(message.type).toBe('T')
    expect(settled).toHaveLength(1)
  })

  it('keeps a sticky failure: after one rejection every later read rejects too', async () => {
    const stream = new MessageStream()
    stream.fail(new FaersError('INVALID_RESULT', 'broken'))
    await expect(stream.next()).rejects.toThrow('broken')
    await expect(stream.next()).rejects.toThrow('broken')
  })

  it('records a failure observed by a read already waiting', async () => {
    const stream = new MessageStream()
    const pending = stream.next()
    stream.push(Buffer.from([0x54, 0, 0]))
    stream.fail(new FaersError('SOURCE_UNAVAILABLE', 'died'))
    await expect(pending).rejects.toThrow('died')
  })
})

describe('FaersPostgresConnection.connect', () => {
  it('completes trust authentication and captures the server version', async () => {
    const server = await listen({})
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(connection.serverVersion).toBe(SERVER_VERSION)
    } finally {
      connection.close()
    }
  })

  it('answers cleartext authentication with the password frame', async () => {
    let receivedPassword: string | undefined
    const server = await listen({
      onStartup: (socket, startup) => {
        expect(startup.params.get('user')).toBe('faers_reader')
        expect(startup.params.get('database')).toBe('faers')
        expect(startup.params.get('application_name')).toBe('taolu-faers')
        socket.write(authRequest(3))
      },
      onMessages: (socket, frames) => {
        const passwordFrame = frames.find(frame => frame.type === 'p')
        receivedPassword = passwordFrame?.body.toString('utf8').replace(/\0$/u, '')
        socket.write(trustChain())
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(receivedPassword).toBe(PASSWORD)
      expect(connection.serverVersion).toBe(SERVER_VERSION)
    } finally {
      connection.close()
    }
  })

  it('answers md5 authentication with the salted response the algorithm defines', async () => {
    const salt = Buffer.from([1, 2, 3, 4])
    let receivedResponse: string | undefined
    const server = await listen({
      onStartup: socket => socket.write(authMd5(salt)),
      onMessages: (socket, frames) => {
        const passwordFrame = frames.find(frame => frame.type === 'p')
        if (passwordFrame !== undefined && receivedResponse === undefined) {
          receivedResponse = passwordFrame.body.toString('utf8').replace(/\0$/u, '')
        }
        socket.write(trustChain())
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(receivedResponse).toBe(expectedMd5Response('faers_reader', PASSWORD, salt))
    } finally {
      connection.close()
    }
  })

  it('completes a SCRAM-SHA-256 exchange the server genuinely verifies', async () => {
    let serverFirst = ''
    let clientFirstBare = ''
    let proofVerified: boolean | undefined
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const saslFrames = frames.filter(frame => frame.type === 'p')
        if (saslFrames[0] !== undefined && serverFirst === '') {
          // First SASL frame: mechanism name, then the client-first message.
          const body = saslFrames[0].body
          const mechanismEnd = body.indexOf(0)
          expect(body.toString('utf8', 0, mechanismEnd)).toBe('SCRAM-SHA-256')
          const length = body.readInt32BE(mechanismEnd + 1)
          const clientFirst = body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length)
          expect(clientFirst.startsWith('n,,n=,r=')).toBe(true)
          clientFirstBare = clientFirst.slice(3)
          const built = scramServerFirst(clientFirst)
          serverFirst = built.serverFirst
          socket.write(authRequest(11, Buffer.from(serverFirst, 'utf8')))
          return
        }
        const finalFrame = saslFrames[0]
        if (finalFrame !== undefined && proofVerified === undefined) {
          const length = finalFrame.body.readInt32BE(0)
          const clientFinal = finalFrame.body.toString('utf8', 4, 4 + length)
          const verification = scramVerifyServerSide(PASSWORD, clientFirstBare, serverFirst, clientFinal)
          proofVerified = verification.proofValid
          socket.write(Buffer.concat([
            authRequest(12, Buffer.from(verification.serverFinal, 'utf8')),
            authOk(),
            parameterStatus('server_version', SERVER_VERSION),
            backendKeyData(),
            readyForQuery(),
          ]))
        }
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(proofVerified).toBe(true)
      expect(connection.serverVersion).toBe(SERVER_VERSION)
    } finally {
      connection.close()
    }
  })

  it('rejects a SCRAM exchange whose server signature does not match', async () => {
    let serverFirst = ''
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const saslFrames = frames.filter(frame => frame.type === 'p')
        if (saslFrames[0] !== undefined && serverFirst === '') {
          const body = saslFrames[0].body
          const mechanismEnd = body.indexOf(0)
          const length = body.readInt32BE(mechanismEnd + 1)
          const built = scramServerFirst(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))
          serverFirst = built.serverFirst
          socket.write(authRequest(11, Buffer.from(serverFirst, 'utf8')))
          return
        }
        if (saslFrames[0] !== undefined) socket.write(authRequest(12, Buffer.from('v=AAAA', 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SCRAM server signature does not match/)
  }, 10_000)

  it('rejects a SCRAM server-final that carries no signature attribute', async () => {
    let serverFirst = ''
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const saslFrames = frames.filter(frame => frame.type === 'p')
        if (saslFrames[0] !== undefined && serverFirst === '') {
          const body = saslFrames[0].body
          const mechanismEnd = body.indexOf(0)
          const length = body.readInt32BE(mechanismEnd + 1)
          const built = scramServerFirst(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))
          serverFirst = built.serverFirst
          socket.write(authRequest(11, Buffer.from(serverFirst, 'utf8')))
          return
        }
        if (saslFrames[0] !== undefined) socket.write(authRequest(12, Buffer.from('garbage', 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SCRAM server signature does not match/)
  }, 10_000)

  it('rejects a SCRAM server nonce that does not extend the client nonce', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: socket => socket.write(authRequest(11, Buffer.from('r=unrelated,s=aGk=,i=4096', 'utf8'))),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/does not extend the client nonce/)
  }, 10_000)

  it('rejects a SCRAM iteration count outside the accepted range', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const body = (frames.filter(frame => frame.type === 'p')[0] as { body: Buffer }).body
        const mechanismEnd = body.indexOf(0)
        const length = body.readInt32BE(mechanismEnd + 1)
        const clientNonce = /r=([^,]+)/u.exec(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))?.[1]
        socket.write(authRequest(11, Buffer.from(`r=${clientNonce}x,s=${SCRAM_SESSION.salt.toString('base64')},i=99999`, 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/iteration count 99999 is outside the accepted range/)
  }, 10_000)

  it('rejects a SCRAM server-first without a nonce', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: socket => socket.write(authRequest(11, Buffer.from('i=4096,s=aGk=', 'utf8'))),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/does not extend the client nonce/)
  }, 10_000)

  it('rejects a SCRAM server-first without a salt', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const body = (frames.filter(frame => frame.type === 'p')[0] as { body: Buffer }).body
        const mechanismEnd = body.indexOf(0)
        const length = body.readInt32BE(mechanismEnd + 1)
        const clientNonce = /r=([^,]+)/u.exec(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))?.[1]
        socket.write(authRequest(11, Buffer.from(`r=${clientNonce}x`, 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/missing its salt or iteration count/)
  }, 10_000)

  it('rejects a SCRAM server-first without an iteration count', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const body = (frames.filter(frame => frame.type === 'p')[0] as { body: Buffer }).body
        const mechanismEnd = body.indexOf(0)
        const length = body.readInt32BE(mechanismEnd + 1)
        const clientNonce = /r=([^,]+)/u.exec(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))?.[1]
        socket.write(authRequest(11, Buffer.from(`r=${clientNonce}x,s=aGk=`, 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/missing its salt or iteration count/)
  }, 10_000)

  it('rejects a SCRAM server-first with a malformed attribute', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: socket => socket.write(authRequest(11, Buffer.from('garbage', 'utf8'))),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/server-first message is malformed/)
  }, 10_000)

  it('rejects a SCRAM final that arrives before the server-first message', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: socket => socket.write(authRequest(12, Buffer.from('v=AAAA', 'utf8'))),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SASL final arrived|before the server-first message/)
  }, 10_000)

  it('rejects an md5 request whose salt field is truncated', async () => {
    const server = await listen({ onStartup: socket => socket.write(authRequest(5)) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/ended inside a byte field/)
  }, 10_000)

  it('rejects a SASL continue with an empty payload', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: socket => socket.write(authRequest(11)),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/ended where payload was required/)
  }, 10_000)

  it('rejects an undecodable SCRAM salt', async () => {
    const server = await listen({
      onStartup: socket => socket.write(authSasl(['SCRAM-SHA-256'])),
      onMessages: (socket, frames) => {
        const body = (frames.filter(frame => frame.type === 'p')[0] as { body: Buffer }).body
        const mechanismEnd = body.indexOf(0)
        const length = body.readInt32BE(mechanismEnd + 1)
        const clientNonce = /r=([^,]+)/u.exec(body.toString('utf8', mechanismEnd + 5, mechanismEnd + 5 + length))?.[1]
        socket.write(authRequest(11, Buffer.from(`r=${clientNonce}x,s=!!!!,i=4096`, 'utf8')))
      },
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SCRAM salt is undecodable/)
  }, 10_000)

  it('rejects a SASL exchange that continues without a SCRAM state', async () => {
    const server = await listen({
      onStartup: socket => socket.write(Buffer.concat([authOk(), authRequest(11, Buffer.from('r=x', 'utf8'))])),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SASL continue arrived without a SCRAM exchange/)
  }, 10_000)

  it('rejects a SASL final that arrives without a SCRAM state', async () => {
    const server = await listen({
      onStartup: socket => socket.write(Buffer.concat([authOk(), authRequest(12, Buffer.from('v=AAAA', 'utf8'))])),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/SASL final arrived without a SCRAM exchange/)
  }, 10_000)

  it('rejects a SASL request whose mechanisms exclude SCRAM-SHA-256', async () => {
    const server = await listen({ onStartup: socket => socket.write(authSasl(['FOO-BAR'])) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/unsupported SASL mechanisms: FOO-BAR/)
  }, 10_000)

  it('rejects an empty SASL mechanism list', async () => {
    const server = await listen({ onStartup: socket => socket.write(authSasl([])) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/unsupported SASL mechanisms: none/)
  }, 10_000)

  it('reports the server error that rejected the credentials, without the password', async () => {
    const server = await listen({
      onStartup: socket => socket.write(errorResponse({
        S: 'FATAL',
        C: '28P01',
        M: `password authentication failed for user "faers_reader" (sent ${PASSWORD})`,
      })),
    })
    try {
      await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
      expect.unreachable('a credential rejection must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
      expect((error as Error).message).toContain('28P01')
      // The server chose to echo it; the client must not.
      expect((error as Error).message).not.toContain(PASSWORD)
    }
  }, 10_000)

  it('rejects an unsupported authentication method', async () => {
    const server = await listen({ onStartup: socket => socket.write(authRequest(8)) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/unsupported authentication method 8/)
  }, 10_000)

  it('rejects ready-before-authentication', async () => {
    const server = await listen({ onStartup: socket => socket.write(readyForQuery()) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/reported ready before authentication completed/)
  }, 10_000)

  it('ignores notices and key data, and truncates an over-long version', async () => {
    const server = await listen({
      onStartup: socket => socket.write(Buffer.concat([
        noticeResponse(),
        authOk(),
        parameterStatus('client_encoding', 'UTF8'),
        parameterStatus('server_version', 'v'.repeat(WIRE_BOUNDS.serverVersion + 50)),
        backendKeyData(),
        readyForQuery(),
      ])),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(connection.serverVersion).toBe('v'.repeat(WIRE_BOUNDS.serverVersion))
    } finally {
      connection.close()
    }
  }, 10_000)

  it('reports an unknown version when the server names none', async () => {
    const server = await listen({
      onStartup: socket => socket.write(Buffer.concat([authOk(), backendKeyData(), readyForQuery()])),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      expect(connection.serverVersion).toBe('unknown')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects an impossible message length', async () => {
    const server = await listen({
      onStartup: socket => socket.write(Buffer.concat([Buffer.from('R', 'latin1'), Buffer.from([0x7F, 0xFF, 0xFF, 0xFF])])),
    })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/impossible message length/)
  }, 10_000)

  it('rejects an unexpected message type during startup', async () => {
    const server = await listen({ onStartup: socket => socket.write(unexpectedMessage('T')) })
    await expect(FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000))
      .rejects.toThrow(/unexpected message "T" during startup/)
  }, 10_000)

  it('reports a refused endpoint as SOURCE_UNAVAILABLE', async () => {
    const closed = net.createServer()
    const port = await new Promise<number>((resolve, reject) => {
      closed.once('error', reject)
      closed.listen(0, '127.0.0.1', () => {
        resolve((closed.address() as net.AddressInfo).port)
      })
    })
    await new Promise<void>((resolve) => {
      closed.close(() => {
        resolve()
      })
    })
    try {
      await FaersPostgresConnection.connect(
        { host: '127.0.0.1', port, user: 'faers_reader', password: PASSWORD, database: 'faers' },
        new AbortController().signal,
        5_000,
      )
      expect.unreachable('a refused endpoint must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
    }
  }, 10_000)

  it('settles with TIMEOUT when the server never answers', async () => {
    const server = await listen({
      onStartup: () => {
        // Intentionally silent: the deadline must win.
      },
    })
    try {
      await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 120)
      expect.unreachable('a silent server must time out')
    } catch (error) {
      expect((error as FaersError).code).toBe('TIMEOUT')
    }
  }, 10_000)

  it('rethrows a caller abort as AbortError', async () => {
    const server = await listen({
      onStartup: () => {
        // Intentionally silent: the caller abort must win.
      },
    })
    const controller = new AbortController()
    const pending = FaersPostgresConnection.connect(configFor(server), controller.signal, 5_000)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  }, 10_000)

  it('rejects immediately on an already-aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const server = await listen({})
    await expect(FaersPostgresConnection.connect(configFor(server), controller.signal, 5_000))
      .rejects.toMatchObject({ name: 'AbortError' })
  }, 10_000)

  it('maps a custom abort reason to SOURCE_UNAVAILABLE', async () => {
    const server = await listen({
      onStartup: () => {
        // Intentionally silent: the caller abort must win.
      },
    })
    const controller = new AbortController()
    const pending = FaersPostgresConnection.connect(configFor(server), controller.signal, 5_000)
    controller.abort('deployment-specific reason')
    try {
      await pending
      expect.unreachable('an aborted call must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
      expect((error as Error).message).toContain('aborted before it settled')
    }
  }, 10_000)
})

describe('FaersPostgresConnection.query', () => {
  it('collects text cells, NULLs, and empty strings across chunk boundaries', async () => {
    const server = await listen({
      onMessages: (socket) => {
        const payload = answerQuery(
          ['label', 'report_count'],
          [['头痛', '120'], [null, ''], ['', '0']],
        )
        // Split the answer across three writes — inside the header, inside the
        // first frame's body, and the remainder — to exercise the
        // reassembly paths.
        socket.write(payload.subarray(0, 3))
        setTimeout(() => socket.write(payload.subarray(3, 7)), 5)
        setTimeout(() => socket.write(payload.subarray(7)), 10)
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      const result = await connection.query('SELECT … LIMIT $2', ['%x%', '10'])
      expect(result.columns).toEqual(['label', 'report_count'])
      expect(result.rows).toEqual([['头痛', '120'], [null, ''], ['', '0']])
    } finally {
      connection.close()
    }
  }, 10_000)

  it('ignores the bookkeeping frames a query phase can carry', async () => {
    const server = await listen({
      onMessages: socket => socket.write(Buffer.concat([
        serverMessage('1'),
        serverMessage('2'),
        parameterStatus('client_encoding', 'UTF8'),
        backendKeyData(),
        noticeResponse(),
        rowDescription(['label', 'report_count']),
        dataRow(['x', '1']),
        commandComplete('SELECT'),
        readyForQuery(),
      ])),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      const result = await connection.query('SELECT 1', [])
      expect(result.rows).toEqual([['x', '1']])
    } finally {
      connection.close()
    }
  }, 10_000)

  it('reports a server error whose fields are not NUL-terminated, naming nothing', async () => {
    const server = await listen({
      onMessages: socket => socket.write(serverMessage('E', Buffer.from('C28P01', 'utf8'))),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a server error must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
      expect((error as Error).message).toBe('FAERS PostgreSQL answered with an error')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects a data row with a truncated count field', async () => {
    const server = await listen({
      onMessages: socket => socket.write(serverMessage('D', Buffer.alloc(0))),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a truncated data row must fail')
    } catch (error) {
      expect((error as Error).message).toContain('ended inside an int16 field')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects a data row whose cell length field is missing', async () => {
    const server = await listen({
      onMessages: socket => socket.write(serverMessage('D', Buffer.from([0, 1]))),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a missing cell length must fail')
    } catch (error) {
      expect((error as Error).message).toContain('ended inside an int32 field')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('binds every value into the Bind frame', async () => {
    let boundValues: string[] = []
    const server = await listen({
      onMessages: (socket, frames) => {
        const bind = frames.find(frame => frame.type === 'B')
        if (bind !== undefined) {
          // Bind body: portal cstring, statement cstring, format-code count,
          // parameter count, then length-prefixed parameter bytes.
          const body = bind.body
          let offset = 0
          while (body.readUInt8(offset) !== 0) offset += 1
          offset += 1
          while (body.readUInt8(offset) !== 0) offset += 1
          offset += 1 + 2
          const count = body.readInt16BE(offset)
          offset += 2
          const values: string[] = []
          for (let index = 0; index < count; index += 1) {
            const length = body.readInt32BE(offset)
            offset += 4
            values.push(body.toString('utf8', offset, offset + length))
            offset += length
          }
          boundValues = values
        }
        socket.write(answerQuery(['label', 'report_count'], [['x', '1']]))
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1 WHERE $1 = $2', ['first value', 'second'])
      expect(boundValues).toEqual(['first value', 'second'])
    } finally {
      connection.close()
    }
  }, 10_000)

  it('binds a null parameter as SQL NULL (length −1)', async () => {
    let boundLengths: number[] = []
    const server = await listen({
      onMessages: (socket, frames) => {
        const bind = frames.find(frame => frame.type === 'B')
        if (bind !== undefined) {
          const body = bind.body
          let offset = 0
          while (body.readUInt8(offset) !== 0) offset += 1
          offset += 1
          while (body.readUInt8(offset) !== 0) offset += 1
          offset += 1 + 2
          const count = body.readInt16BE(offset)
          offset += 2
          const lengths: number[] = []
          for (let index = 0; index < count; index += 1) {
            const length = body.readInt32BE(offset)
            offset += 4 + Math.max(length, 0)
            lengths.push(length)
          }
          boundLengths = lengths
        }
        socket.write(answerQuery(['n'], [['1']]))
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1 WHERE $1 = $2', ['value', null])
      expect(boundLengths[0]).toBe('value'.length)
      expect(boundLengths[1]).toBe(-1)
    } finally {
      connection.close()
    }
  }, 10_000)

  it('reports the server error of a query, naming its SQLSTATE', async () => {
    const server = await listen({
      onMessages: socket => socket.write(errorResponse({ S: 'ERROR', C: '42P01', M: 'relation "faers_raw.drug" does not exist' })),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a server error must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
      expect((error as Error).message).toContain('42P01')
      expect((error as Error).message).toContain('does not exist')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects a query that settles without a row description', async () => {
    const server = await listen({
      onMessages: socket => socket.write(Buffer.concat([commandComplete('SELECT'), readyForQuery()])),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a missing row description must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('INVALID_RESULT')
      expect((error as Error).message).toContain('without a row description')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects an unexpected message type during a query', async () => {
    const server = await listen({
      onMessages: socket => socket.write(Buffer.concat([unexpectedMessage('n'), readyForQuery()])),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('an unexpected message must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('INVALID_RESULT')
      expect((error as Error).message).toContain('unexpected message "n"')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects a row description with too many columns', async () => {
    const server = await listen({
      onMessages: socket => socket.write(rowDescription(Array.from({ length: WIRE_BOUNDS.columns + 1 }, (_, index) => `c${String(index)}`))),
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('an over-wide row description must fail')
    } catch (error) {
      expect((error as Error).message).toContain(`declared ${String(WIRE_BOUNDS.columns + 1)} columns`)
    } finally {
      connection.close()
    }
  }, 10_000)

  it('rejects a row cell with an impossible length', async () => {
    const server = await listen({
      onMessages: (socket) => {
        // One DataRow declaring one cell whose length field is -2.
        const cells = Buffer.concat([
          Buffer.from('D', 'latin1'),
          Buffer.from([0, 0, 0, 10]),
          Buffer.from([0, 1]),
          Buffer.from([0xFF, 0xFF, 0xFF, 0xFE]),
        ])
        socket.write(cells)
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('an impossible cell length must fail')
    } catch (error) {
      expect((error as Error).message).toContain('impossible length -2')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('fails a query whose connection dies mid-reading', async () => {
    const server = await listen({
      onMessages: (socket) => {
        socket.write(rowDescription(['label', 'report_count']))
        socket.destroy()
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      await connection.query('SELECT 1', [])
      expect.unreachable('a dead connection must fail')
    } catch (error) {
      expect((error as FaersError).code).toBe('SOURCE_UNAVAILABLE')
      expect((error as Error).message).toContain('connection closed before the reading settled')
    } finally {
      connection.close()
    }
  }, 10_000)

  it('runs several statements sequentially on one connection', async () => {
    const queries: string[] = []
    const server = await listen({
      onMessages: (socket, frames, _raw) => {
        const parse = frames.find(frame => frame.type === 'P')
        if (parse === undefined) return
        const textEnd = parse.body.indexOf(0, 1)
        queries.push(parse.body.toString('utf8', 1, textEnd))
        socket.write(queries.length === 1
          ? answerQuery(['report_count'], [['7']])
          : answerQuery(['label', 'report_count'], [['a', '1'], ['b', '2']]))
      },
    })
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    try {
      const count = await connection.query('SELECT COUNT(*)', [])
      const rows = await connection.query('SELECT label, report_count', [])
      expect(count.rows).toEqual([['7']])
      expect(rows.rows).toEqual([['a', '1'], ['b', '2']])
      expect(queries).toHaveLength(2)
    } finally {
      connection.close()
    }
  }, 10_000)

  it('refuses a query on a closed connection, and a second close is a no-op', async () => {
    const server = await listen({})
    const connection = await FaersPostgresConnection.connect(configFor(server), new AbortController().signal, 5_000)
    connection.close()
    connection.close()
    await expect(connection.query('SELECT 1', [])).rejects.toThrow(/already closed/)
  }, 10_000)

  it('aborts an in-flight query with the caller abort identity', async () => {
    const server = await listen({
      onMessages: () => {
        // Intentionally silent: the caller abort must win.
      },
    })
    const controller = new AbortController()
    const connection = await FaersPostgresConnection.connect(configFor(server), controller.signal, 5_000)
    const pending = connection.query('SELECT 1', [])
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    connection.close()
  }, 10_000)
})
