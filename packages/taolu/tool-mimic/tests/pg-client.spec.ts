/**
 * PostgreSQL client behavior: wire encoding, SCRAM against the RFC 7677 test
 * vectors, environment resolution, and full scripted conversations — SCRAM,
 * cleartext, and MD5 authentication, the query round, statement errors, SSL
 * negotiation, and cancellation — against a fake socket instead of a database.
 */

import { createHash, createHmac, pbkdf2Sync } from 'node:crypto'
import { Duplex } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  BackendMessageReader,
  MimicReadonlyPgClient,
  computeMd5PasswordResponse,
  computeScramClientFinal,
  createScramClientFirst,
  decodeDataRow,
  decodeRowDescription,
  encodeBindMessage,
  encodeSslRequest,
  encodeStartupMessage,
  parseErrorResponse,
  readMimicConnectionConfig,
  verifyScramServerFinal,
  type MimicConnectionConfig,
  type MimicSocket,
} from '../src/pg-client.ts'
import { TaoluMimicError } from '../src/errors.ts'
import {
  auth,
  createScriptedPg,
  dataRow,
  decodeClientMessages,
  errorPayload,
  frame,
  parseSaslInitial,
  ready,
  rowDescription,
} from './pg-testkit.ts'
import type { ScriptedPg } from './pg-testkit.ts'

const BASE_CONFIG: MimicConnectionConfig = {
  host: 'db.internal',
  port: 5432,
  user: 'mimic_ro',
  password: 'secret',
  database: 'mimiciv',
  sslMode: 'disable',
  connectTimeoutMs: 5_000,
  statementTimeoutMs: 30_000,
}

/** @returns an in-memory duplex scripted by `handle`. */
type ScriptHandle = (message: Parameters<Parameters<typeof createScriptedPg>[0]>[0], api: { send: (buffers: Buffer[]) => void }) => void

function fakeServer(handle: ScriptHandle): { socket: MimicSocket } & ScriptedPg {
  return createScriptedPg(handle)
}

/** The scripted-server handle type, spelled out once for the authed wrapper. */
type RespondHandle = (batch: string[], api: { send: (buffers: Buffer[]) => void }) => void

/** @returns a server that authenticates by cleartext and answers Sync batches with `respond`. */
function authedServer(respond: RespondHandle): { socket: MimicSocket } & ScriptedPg {
  let batch: string[] = []
  return fakeServer((message, api) => {
    if (message.type === 'startup') {
      api.send([auth(3)])
      return
    }
    if (message.type === 'p') {
      api.send([auth(0), ready()])
      return
    }
    if (message.type === 'P') {
      const raw = message.payload.toString('utf8')
      const text = raw.slice(raw.indexOf('\0') + 1)
      batch.push(text.slice(0, text.indexOf('\0')))
      return
    }
    if (message.type === 'S') {
      respond(batch, api)
      batch = []
    }
  })
}

describe('wire encoding', () => {
  it('encodes the SSL request with its reserved code', () => {
    const buffer = encodeSslRequest()
    expect(buffer.readUInt32BE(0)).toBe(8)
    expect(buffer.readUInt32BE(4)).toBe(80_877_103)
  })

  it('encodes the startup message with identity, read-only options, and a terminator', () => {
    const buffer = encodeStartupMessage('mimic_ro', 'mimiciv')
    expect(buffer.readUInt32BE(0)).toBe(buffer.length)
    expect(buffer.readUInt32BE(4)).toBe(196_608)
    const text = buffer.toString('latin1')
    expect(text).toContain('user\0mimic_ro\0')
    expect(text).toContain('database\0mimiciv\0')
    expect(text).toContain('application_name\0taolu-mimic-readonly\0')
    expect(text).toContain('default_transaction_read_only=on')
    expect(buffer.at(buffer.length - 1)).toBe(0)
  })

  it('binds strings, numbers, booleans, bigints, objects, nulls, and arrays for text format', () => {
    const buffer = encodeBindMessage(['a', null, 24, true, 12n, { k: 1 }, ['A,B', 'C"D'], []])
    const text = buffer.toString('latin1')
    expect(text).toContain('a')
    expect(text).toContain('24')
    expect(text).toContain('true')
    expect(text).toContain('12')
    expect(text).toContain('{"k":1}')
    expect(text).toContain('{"A,B","C\\"D"}')
    expect(text).toContain('{}')
    expect([...buffer]).toContain(0xFF)
  })
})

describe('BackendMessageReader', () => {
  it('reassembles messages split anywhere, including mid-header', () => {
    const whole = frame('R', Buffer.from([0, 0, 0, 0]))
    const reader = new BackendMessageReader()
    expect(reader.next()).toBeUndefined()
    reader.push(whole.subarray(0, 2))
    expect(reader.next()).toBeUndefined()
    reader.push(whole.subarray(2))
    const message = reader.next()
    expect(message?.type).toBe('R')
    expect(reader.hasPending).toBe(false)
  })

  it('waits while a header promises more bytes than have arrived', () => {
    const whole = frame('R', Buffer.from([0, 0, 0, 0]))
    const reader = new BackendMessageReader()
    reader.push(whole.subarray(0, 6))
    expect(reader.next()).toBeUndefined()
    reader.push(whole.subarray(6))
    expect(reader.next()).toBeDefined()
  })

  it('throws on a corrupt frame length instead of allocating from it', () => {
    const reader = new BackendMessageReader()
    reader.push(Buffer.from([0x52, 0xFF, 0xFF, 0xFF, 0xFF]))
    expect(() => reader.next()).toThrow(TaoluMimicError)
  })
})

describe('row decoding', () => {
  it('names row fields and decodes null and text cells', () => {
    const names = decodeRowDescription(rowDescription(['step_index', 'cohort_count']).subarray(5))
    expect(names).toEqual(['step_index', 'cohort_count'])
    const row = decodeDataRow(names, dataRow(['0', null]).subarray(5))
    expect(row).toEqual({ step_index: '0', cohort_count: null })
  })

  it('throws when a row arity does not match its description', () => {
    expect(() => decodeDataRow(['a', 'b'], dataRow(['1']).subarray(5))).toThrow(TaoluMimicError)
    expect(() => decodeDataRow(['a'], Buffer.from([0]))).toThrow(TaoluMimicError)
  })

  it('throws on a malformed row description', () => {
    expect(() => decodeRowDescription(Buffer.from([0]))).toThrow(TaoluMimicError)
    expect(() => decodeRowDescription(Buffer.from([0, 1, 65]))).toThrow(TaoluMimicError)
  })
})

describe('error parsing', () => {
  it('extracts severity, code, and message', () => {
    const parsed = parseErrorResponse(errorPayload('57014', 'statement timeout').subarray(5))
    expect(parsed).toEqual({ severity: 'FATAL', code: '57014', message: 'statement timeout' })
    expect(parseErrorResponse(Buffer.alloc(0))).toEqual({ severity: '', code: '', message: '' })
  })
})

describe('readMimicConnectionConfig', () => {
  const settings = { sslMode: 'require' as const, connectTimeoutMs: 1_000, statementTimeoutMs: 30_000 }

  it('reads every variable under the configured prefix', () => {
    const config = readMimicConnectionConfig({
      MIMIC_PG_HOST: ' db ',
      MIMIC_PG_PORT: '5432',
      MIMIC_PG_USER: 'ro',
      MIMIC_PG_PASSWORD: 'pw',
      MIMIC_PG_DATABASE: 'mimic',
    }, 'MIMIC_PG', settings)
    expect(config).toMatchObject({ host: 'db', port: 5432, user: 'ro', sslMode: 'require' })
  })

  it('names the missing variable and never carries a value in the error', () => {
    try {
      readMimicConnectionConfig({ MIMIC_PG_HOST: 'db' }, 'MIMIC_PG', settings)
      expect.unreachable('a missing variable must fail loudly')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('CONFIGURATION')
      expect((error as Error).message).toContain('MIMIC_PG_USER')
    }
  })

  it('rejects a non-decimal or out-of-range port', () => {
    const env = {
      MIMIC_PG_HOST: 'db',
      MIMIC_PG_PORT: 'http',
      MIMIC_PG_USER: 'ro',
      MIMIC_PG_PASSWORD: 'pw',
      MIMIC_PG_DATABASE: 'mimic',
    }
    expect(() => readMimicConnectionConfig(env, 'MIMIC_PG', settings)).toThrow(TaoluMimicError)
    expect(() => readMimicConnectionConfig({ ...env, MIMIC_PG_PORT: '70000' }, 'MIMIC_PG', settings)).toThrow(TaoluMimicError)
  })
})

describe('MD5 password response', () => {
  it('follows the double-hash formula and depends on salt and user', () => {
    const inner = createHash('md5').update('secretmimic_ro', 'utf8').digest('hex')
    const salt = Buffer.from([1, 2, 3, 4])
    const expected = `md5${createHash('md5').update(Buffer.concat([Buffer.from(inner, 'utf8'), salt])).digest('hex')}`
    expect(computeMd5PasswordResponse('secret', 'mimic_ro', salt)).toBe(expected)
    expect(computeMd5PasswordResponse('secret', 'mimic_ro', Buffer.from([5, 6, 7, 8]))).not.toBe(expected)
  })
})

describe('SCRAM-SHA-256 (RFC 7677 vectors)', () => {
  // The SCRAM-SHA-256 example values from RFC 7677, as reproduced by the mox
  // project's scram tests (https://www.xmox.nl/xr/v0.0.13/scram/scram_test.go.html).
  const CLIENT_NONCE = 'rOprNGfwEbeRWgbNEkqO'
  const CLIENT_FIRST_BARE = `n=user,r=${CLIENT_NONCE}`
  const SERVER_FIRST = 'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096'
  const SALT = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64')

  it('produces the RFC 7677 client-final message and server signature', () => {
    const final = computeScramClientFinal(CLIENT_FIRST_BARE, SERVER_FIRST, CLIENT_NONCE, 'pencil', SALT, 4096)
    expect(final.message).toBe(
      'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=',
    )
    expect(final.expectedServerSignature.toString('base64')).toBe('6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=')
    expect(() => {
      verifyScramServerFinal('v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=', final.expectedServerSignature)
    }).not.toThrow()
  })

  it('rejects a wrong server signature', () => {
    const final = computeScramClientFinal(CLIENT_FIRST_BARE, SERVER_FIRST, CLIENT_NONCE, 'pencil', SALT, 4096)
    expect(() => {
      verifyScramServerFinal('v=AAAA', final.expectedServerSignature)
    }).toThrow(TaoluMimicError)
  })

  it('rejects a nonce that does not extend the client nonce, unreadable fields, and iteration counts out of range', () => {
    expect(() => computeScramClientFinal(CLIENT_FIRST_BARE, 'r=other,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096', CLIENT_NONCE, 'p', SALT, 4096))
      .toThrow(TaoluMimicError)
    expect(() => computeScramClientFinal(CLIENT_FIRST_BARE, 's=only,i=4096', CLIENT_NONCE, 'p', SALT, 4096))
      .toThrow(TaoluMimicError)
    expect(() => computeScramClientFinal(CLIENT_FIRST_BARE, SERVER_FIRST.replace('i=4096', 'i=100000000'), CLIENT_NONCE, 'p', SALT, 100_000_000))
      .toThrow(TaoluMimicError)
  })

  it('mints a fresh client-first message with a matching extended nonce', () => {
    const first = createScramClientFirst()
    expect(first.message.startsWith('n,,n=,r=')).toBe(true)
    expect(first.message.slice('n,,n=,r='.length)).toBe(first.nonce)
    expect(createScramClientFirst().nonce).not.toBe(first.nonce)
  })
})

describe('scripted conversations', () => {
  /** The SCRAM server-side math, computed the same way the real server would. */
  function scramServerSignature(password: string, authMessage: string): Buffer {
    const salted = pbkdf2Sync(Buffer.from(password, 'utf8'), Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64'), 4096, 32, 'sha256')
    const serverKey = createHmac('sha256', salted).update('Server Key').digest()
    return createHmac('sha256', serverKey).update(authMessage).digest()
  }

  it('completes SCRAM authentication with a verified server signature and runs a query', async () => {
    let clientFirstBare = ''
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          clientFirstBare = parsed.clientFirst.slice(3)
          const clientNonce = clientFirstBare.split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        const clientFinal = message.payload.toString('utf8')
        const withoutProof = clientFinal.split(',p=')[0]!
        const serverFirst = `r=${withoutProof.slice('c=biws,r='.length)},s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`
        const signature = scramServerSignature('secret', `${clientFirstBare},${serverFirst},${withoutProof}`)
        send([auth(12, Buffer.from(`v=${signature.toString('base64')}`, 'utf8')), auth(0), ready()])
        return
      }
      if (message.type === 'S') {
        send([
          rowDescription(['step_index', 'cohort_count']),
          dataRow(['0', '120000']),
          frame('C', Buffer.from('SELECT 1\0', 'utf8')),
          ready(),
        ])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    const controller = new AbortController()
    await client.connect(controller.signal)
    const rows = await client.query('SELECT $1', ['x'], controller.signal)
    expect(rows).toEqual([{ step_index: '0', cohort_count: '120000' }])
    const messages = decodeClientMessages(server.written)
    const scramProof = messages.find(message => message.type === 'p' && message.payload.toString('utf8').includes(',p='))
    expect(scramProof).toBeDefined()
    expect(messages[0]).toMatchObject({ type: 'startup' })
    await client.close()
  })

  it('rejects a SCRAM server whose signature does not match', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          const clientNonce = parsed.clientFirst.slice(3).split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        send([auth(12, Buffer.from('v=AAAA', 'utf8'))])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('answers cleartext and MD5 authentication from the configured credentials', async () => {
    const cleartext = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([auth(3)])
        return
      }
      if (message.type === 'p') {
        expect(message.payload.toString('utf8')).toBe('secret\0')
        send([auth(0), ready()])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => cleartext.socket })
    await client.connect(new AbortController().signal)
    await client.close()

    const md5 = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([auth(5, Buffer.from([1, 2, 3, 4]))])
        return
      }
      if (message.type === 'p') {
        const expected = computeMd5PasswordResponse('secret', 'mimic_ro', Buffer.from([1, 2, 3, 4]))
        expect(message.payload.toString('utf8')).toBe(`${expected}\0`)
        send([auth(0), ready()])
      }
    })
    const md5Client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => md5.socket })
    await md5Client.connect(new AbortController().signal)
    await md5Client.close()
  })

  it('maps credential rejection, unsupported authentication, and session rejection to stable codes', async () => {
    const rejected = fakeServer((_message, { send }) => {
      send([errorPayload('28P01', 'password authentication failed')])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => rejected.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const gssapi = fakeServer((_message, { send }) => {
      send([auth(7)])
    })
    const unsupported = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => gssapi.socket })
    await expect(unsupported.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const internal = fakeServer((_message, { send }) => {
      send([errorPayload('XX000', 'internal error')])
    })
    const other = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => internal.socket })
    await expect(other.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })

  it('rejects a malformed or non-SCRAM mechanism list and an authless ready marker', async () => {
    const noScram = fakeServer((_message, { send }) => {
      const mechanisms = Buffer.alloc(4)
      mechanisms.writeUInt32BE(1)
      send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-1\0', 'utf8')]))])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => noScram.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const malformed = fakeServer((_message, { send }) => {
      const mechanisms = Buffer.alloc(4)
      mechanisms.writeUInt32BE(1)
      send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256', 'utf8')]))])
    })
    const malformedClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => malformed.socket })
    await expect(malformedClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const authless = fakeServer((_message, { send }) => {
      send([ready()])
    })
    const authlessClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => authless.socket })
    await expect(authlessClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('rejects short authentication payloads and short MD5 salts', async () => {
    const shortCode = fakeServer((_message, { send }) => {
      send([frame('R', Buffer.from([0, 0]))])
    })
    const shortClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => shortCode.socket })
    await expect(shortClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const shortSalt = fakeServer((_message, { send }) => {
      send([auth(5, Buffer.from([1, 2]))])
    })
    const saltClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => shortSalt.socket })
    await expect(saltClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('reports an error arriving inside the SCRAM exchange', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          const clientNonce = parsed.clientFirst.slice(3).split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        send([errorPayload('28P01', 'password authentication failed')])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('maps statement error 57014 to TIMEOUT and other codes to SOURCE_UNAVAILABLE', async () => {
    for (const [code, expected] of [['57014', 'TIMEOUT'], ['42P01', 'SOURCE_UNAVAILABLE']] as const) {
      const server = authedServer((_batch, { send }) => {
        send([errorPayload(code, 'failed'), ready()])
      })
      const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
      await client.connect(new AbortController().signal)
      await expect(client.query('SELECT 1', [], new AbortController().signal)).rejects.toMatchObject({ code: expected })
      await client.close()
    }
  })

  it('refuses unsupported statement replies: suspension, copy mode, and unknown types', async () => {
    for (const [type, payload] of [['s', Buffer.alloc(0)], ['G', Buffer.alloc(0)], ['W', Buffer.alloc(0)], ['x', Buffer.from('surprise')]] as const) {
      const server = authedServer((_batch, { send }) => {
        send([frame(type, payload), ready()])
      })
      const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
      await client.connect(new AbortController().signal)
      await expect(client.query('SELECT 1', [], new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
      await client.close()
    }
  })

  it('maps a transport error mid-query to SOURCE_UNAVAILABLE', async () => {
    const server = authedServer(() => {})
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await client.connect(new AbortController().signal)
    const pending = client.query('SELECT 1', [], new AbortController().signal).then(
      (): never => {
        throw new Error('a failed connection must not resolve a query')
      },
      (error: unknown) => error,
    )
    server.socket.emit('error', new Error('cable pulled'))
    expect(await pending).toBeInstanceOf(TaoluMimicError)
    await client.close()
  })

  it('rejects a query issued after caller cancellation and keeps the session usable', async () => {
    const server = authedServer((batch, { send }) => {
      if ((batch.at(-1) ?? '').startsWith('WITH')) {
        send([rowDescription(['step_index']), dataRow(['0']), frame('C', Buffer.from('SELECT 1\0', 'utf8')), ready()])
        return
      }
      send([frame('C', Buffer.from('SET\0', 'utf8')), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await client.connect(new AbortController().signal)
    const aborted = new AbortController()
    aborted.abort()
    await expect(client.query('SELECT 1', [], aborted.signal)).rejects.toBeInstanceOf(DOMException)
    await expect(client.query('SELECT 1', [], new AbortController().signal)).resolves.toEqual([])
    await client.close()
  })

  it('reports an unterminated error field as an empty message', () => {
    const parsed = parseErrorResponse(Buffer.from('Mabc', 'utf8'))
    expect(parsed.message).toBe('')
  })

  it('rejects a session where the server goes ready before authentication finishes', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([auth(0), errorPayload('XX000', 'session rejected')])
        return
      }
      if (message.type === 'p') send([auth(0), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })

  it('reports a session rejected after authentication as SOURCE_UNAVAILABLE', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([auth(3)])
        return
      }
      if (message.type === 'p') {
        send([auth(0), errorPayload('XX000', 'session rejected'), ready()])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })

  it('tolerates session bookkeeping messages between authentication steps', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([frame('K', Buffer.alloc(12)), auth(3)])
        return
      }
      if (message.type === 'p') send([frame('K', Buffer.alloc(12)), auth(0), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await client.connect(new AbortController().signal)
    await client.close()
  })

  it('rejects a SCRAM exchange that continues or finishes out of protocol', async () => {
    const continueWithReady = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') send([ready()])
      }
    })
    const continueClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => continueWithReady.socket })
    await expect(continueClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const continueWithError = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') send([errorPayload('28P01', 'password authentication failed')])
      }
    })
    const continueError = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => continueWithError.socket })
    await expect(continueError.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const finishWithReady = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          const clientNonce = parsed.clientFirst.slice(3).split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        send([ready()])
      }
    })
    const finishClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => finishWithReady.socket })
    await expect(finishClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    const finishError = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          const clientNonce = parsed.clientFirst.slice(3).split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        send([errorPayload('XX000', 'session error')])
      }
    })
    const errorClient = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => finishError.socket })
    await expect(errorClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })

  it('reports a refusal when the plain socket closes during the SSL negotiation', async () => {
    const closing = new Duplex({
      read(): void {},
      write(_chunk: Buffer, _encoding, callback): void {
        setTimeout(() => {
          closing.emit('close')
        }, 20)
        callback()
      },
    })
    const client = new MimicReadonlyPgClient(
      { ...BASE_CONFIG, sslMode: 'require' },
      { openSocket: async () => closing },
    )
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('reports a refusal when the caller had already aborted before the SSL request', async () => {
    const silent = new Duplex({
      read(): void {},
      write(_chunk: Buffer, _encoding, callback): void {
        callback()
      },
    })
    const client = new MimicReadonlyPgClient(
      { ...BASE_CONFIG, sslMode: 'require' },
      { openSocket: async () => silent },
    )
    const controller = new AbortController()
    controller.abort()
    await expect(client.connect(controller.signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('aborts an already-started connection attempt when the caller pre-aborts', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') send([auth(0), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    const controller = new AbortController()
    controller.abort()
    await expect(client.connect(controller.signal)).rejects.toBeInstanceOf(DOMException)
    await client.close()
  })

  it('offers no SCRAM mechanisms and refuses the negotiation', async () => {
    const server = fakeServer((_message, { send }) => {
      send([auth(10)])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('aborts an authentication wait when the caller cancels mid-handshake', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        const mechanisms = Buffer.alloc(4)
        mechanisms.writeUInt32BE(1)
        send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
        return
      }
      if (message.type === 'p') {
        const parsed = parseSaslInitial(message.payload)
        if (parsed.mechanism === 'SCRAM-SHA-256') {
          const clientNonce = parsed.clientFirst.slice(3).split('r=')[1]
          send([auth(11, Buffer.from(`r=${clientNonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`, 'utf8'))])
          return
        }
        send([auth(12, Buffer.from('v=AAAA', 'utf8'))])
      }
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    const controller = new AbortController()
    const pending = client.connect(controller.signal).then(
      (): never => {
        throw new Error('an aborted handshake must not resolve')
      },
      (error: unknown) => error,
    )
    controller.abort()
    expect(await pending).toBeInstanceOf(DOMException)
    await client.close()
  })

  it('binds arrays with null members as quoted PostgreSQL array literals', () => {
    const buffer = encodeBindMessage([['x', null], []])
    expect(buffer.toString('latin1')).toContain('{"x",NULL}')
    expect(buffer.toString('latin1')).toContain('{}')
  })

  it('discards a socket the deployment abandoned mid-open', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') {
        send([auth(0), ready()])
      }
    })
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, {
      openSocket: async () => {
        await gate
        return server.socket
      },
    })
    const controller = new AbortController()
    const pending = client.connect(controller.signal).then(
      (): never => {
        throw new Error('an abandoned open must not resolve')
      },
      (error: unknown) => error,
    )
    await client.close()
    release()
    expect(await pending).toBeInstanceOf(TaoluMimicError)
  })

  it('refuses a server that will not encrypt, and swaps to the secure layer when it agrees', async () => {
    const refusing = new Duplex({
      read(): void {},
      write(chunk: Buffer, _encoding, callback): void {
        if (chunk.length === 8 && chunk.readUInt32BE(4) === 80_877_103) refusing.push(Buffer.from('N'))
        callback()
      },
    })
    const refusingClient = new MimicReadonlyPgClient(
      { ...BASE_CONFIG, sslMode: 'require' },
      { openSocket: async () => refusing },
    )
    await expect(refusingClient.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })

    let plainLeaked = false
    const plain = new Duplex({
      read(): void {},
      write(chunk: Buffer, _encoding, callback): void {
        if (chunk.length === 8 && chunk.readUInt32BE(4) === 80_877_103) {
          // The SSL reply travels on the plain socket; nothing else may follow.
          plain.push(Buffer.from('S'))
        } else {
          plainLeaked = true
        }
        callback()
      },
    })
    const secure = new Duplex({
      read(): void {},
      write(_chunk: Buffer, _encoding, callback): void {
        // The only writes on the secure layer are the startup and password
        // messages; each earns the ready marker.
        secure.push(Buffer.concat([auth(0), ready()]))
        callback()
      },
    })
    const client = new MimicReadonlyPgClient(
      { ...BASE_CONFIG, sslMode: 'require' },
      {
        openSocket: async () => plain,
        upgradeTls: async (socket) => {
          expect(socket).toBe(plain)
          return secure
        },
      },
    )
    await client.connect(new AbortController().signal)
    expect(plainLeaked).toBe(false)
    await client.close()
  })

  it('fails the SSL negotiation when the plain socket closes first', async () => {
    const closing = new Duplex({
      read(): void {},
      write(_chunk: Buffer, _encoding, callback): void {
        closing.destroy()
        callback()
      },
    })
    const client = new MimicReadonlyPgClient(
      { ...BASE_CONFIG, sslMode: 'require' },
      { openSocket: async () => closing },
    )
    await expect(client.connect(new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('discards the session on caller cancellation and refuses further use', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') send([auth(0), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    const controller = new AbortController()
    await client.connect(controller.signal)
    const slow = new AbortController()
    const pending = client.query('SELECT 1', [], slow.signal).then(
      (): never => {
        throw new Error('a cancelled query must not resolve')
      },
      (error: unknown) => error,
    )
    slow.abort()
    expect(await pending).toBeInstanceOf(DOMException)
    await expect(client.query('SELECT 1', [], new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
    await client.close()
  })

  it('fails the pending statement when the connection closes mid-run', async () => {
    const server = fakeServer((message, { send }) => {
      if (message.type === 'startup') send([auth(0), ready()])
    })
    const client = new MimicReadonlyPgClient(BASE_CONFIG, { openSocket: async () => server.socket })
    await client.connect(new AbortController().signal)
    const pending = client.query('SELECT 1', [], new AbortController().signal).then(
      (): never => {
        throw new Error('a closed connection must not resolve a query')
      },
      (error: unknown) => error,
    )
    server.socket.destroy()
    expect(await pending).toBeInstanceOf(TaoluMimicError)
    await client.close()
  })
})
