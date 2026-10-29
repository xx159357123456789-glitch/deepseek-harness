/**
 * A scripted fake PostgreSQL server for the wire-client and tool specs.
 *
 * The helper speaks just enough of protocol 3.0 to exercise the client:
 * startup parsing, the authentication round trips (including a real
 * server-side SCRAM-SHA-256 verification that recomputes the client's proof),
 * and scripted query answers. Every spec owns its server on an ephemeral
 * loopback port and closes it in its own teardown.
 * @module helpers/fake-postgres
 */

import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto'
import * as net from 'node:net'

/** One parsed client frame: a type byte and its body. */
export interface ClientFrame {
  /** The message type character, e.g. `p`, `P`, `X`. */
  type: string
  /** The message body, without the type byte and length. */
  body: Buffer
}

/** The startup message a client sends first: protocol version and parameters. */
export interface ClientStartup {
  /** The declared protocol version (196608 for 3.0). */
  protocol: number
  /** Startup parameters, e.g. `user`, `database`, `application_name`. */
  params: Map<string, string>
}

/** Parse the startup message that opens one connection. */
export function readClientStartup(data: Buffer): ClientStartup {
  const length = data.readInt32BE(0)
  const body = data.subarray(4, length)
  const protocol = body.readInt32BE(0)
  const params = new Map<string, string>()
  let offset = 4
  while (offset < body.length && body.readUInt8(offset) !== 0) {
    const keyEnd = body.indexOf(0, offset)
    const valueEnd = body.indexOf(0, keyEnd + 1)
    params.set(body.toString('utf8', offset, keyEnd), body.toString('utf8', keyEnd + 1, valueEnd))
    offset = valueEnd + 1
  }
  return { protocol, params }
}

/** Parse every typed frame in one received byte span. */
export function readClientFrames(data: Buffer): ClientFrame[] {
  const frames: ClientFrame[] = []
  let offset = 0
  while (offset + 5 <= data.length) {
    const length = data.readInt32BE(offset + 1)
    frames.push({
      type: String.fromCharCode(data.readUInt8(offset)),
      body: data.subarray(offset + 5, offset + 1 + length),
    })
    offset += 1 + length
  }
  return frames
}

/** One server message: type byte + big-endian length + body. */
export function serverMessage(type: string, body: Buffer = Buffer.alloc(0)): Buffer {
  const message = Buffer.allocUnsafe(5 + body.length)
  message.write(type, 0, 'latin1')
  // The protocol's length field counts from its own first byte and excludes
  // the type byte.
  message.writeInt32BE(4 + body.length, 1)
  body.copy(message, 5)
  return message
}

/** One NUL-terminated UTF-8 string. */
function cstring(text: string): Buffer {
  return Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0])])
}

function int16(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(2)
  buffer.writeInt16BE(value, 0)
  return buffer
}

function int32(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(4)
  buffer.writeInt32BE(value, 0)
  return buffer
}

/** An Authentication request body: the code plus optional extra bytes. */
export function authRequest(code: number, extra: Buffer = Buffer.alloc(0)): Buffer {
  return serverMessage('R', Buffer.concat([int32(code), extra]))
}

/** The authentication-success message. */
export function authOk(): Buffer {
  return authRequest(0)
}

/** The md5 authentication request for one salt. */
export function authMd5(salt: Buffer): Buffer {
  return authRequest(5, salt)
}

/** The SASL request listing one mechanism set (cstrings plus the list terminator, as a real server sends). */
export function authSasl(mechanisms: string[]): Buffer {
  return authRequest(10, Buffer.concat([...mechanisms.map(mechanism => cstring(mechanism)), Buffer.alloc(1)]))
}

/** A ParameterStatus message. */
export function parameterStatus(name: string, value: string): Buffer {
  return serverMessage('S', Buffer.concat([cstring(name), cstring(value)]))
}

/** A BackendKeyData message. */
export function backendKeyData(): Buffer {
  return serverMessage('K', Buffer.concat([int32(1), int32(2)]))
}

/** A NoticeResponse message. */
export function noticeResponse(): Buffer {
  return serverMessage('N', Buffer.concat([Buffer.from([0x53]), cstring('a notice'), Buffer.from([0])]))
}

/** A ReadyForQuery message. */
export function readyForQuery(): Buffer {
  return serverMessage('Z', Buffer.from([0x49]))
}

/** An ErrorResponse carrying the standard fields. */
export function errorResponse(fields: Record<string, string>): Buffer {
  const parts: Buffer[] = []
  for (const [code, text] of Object.entries(fields)) parts.push(Buffer.from(code, 'latin1'), cstring(text))
  parts.push(Buffer.from([0]))
  return serverMessage('E', Buffer.concat(parts))
}

/** A RowDescription declaring text-format columns. */
export function rowDescription(columns: string[]): Buffer {
  const parts: Buffer[] = [int16(columns.length)]
  for (const column of columns) {
    parts.push(
      cstring(column),
      int32(0), int16(0), int32(25), int16(-1), int32(-1), int16(0),
    )
  }
  return serverMessage('T', Buffer.concat(parts))
}

/** A DataRow carrying text cells, `null` for SQL NULL. */
export function dataRow(cells: (string | null)[]): Buffer {
  const parts: Buffer[] = [int16(cells.length)]
  for (const cell of cells) {
    if (cell === null) {
      parts.push(int32(-1))
      continue
    }
    const bytes = Buffer.from(cell, 'utf8')
    parts.push(int32(bytes.length), bytes)
  }
  return serverMessage('D', Buffer.concat(parts))
}

/** A CommandComplete message. */
export function commandComplete(tag: string): Buffer {
  return serverMessage('C', cstring(tag))
}

/** A message of a type this exchange never expects, for violation tests. */
export function unexpectedMessage(type: string): Buffer {
  return serverMessage(type, Buffer.from('unexpected', 'utf8'))
}

/** Answer one SELECT bundle with the given columns and rows, then ready. */
export function answerQuery(columns: string[], rows: (string | null)[][]): Buffer {
  return Buffer.concat([
    rowDescription(columns),
    ...rows.map(cells => dataRow(cells)),
    commandComplete('SELECT'),
    readyForQuery(),
  ])
}

/** The session constants the SCRAM server-side helpers use. */
export const SCRAM_SESSION = {
  /** Fixed salt so expectations are deterministic. */
  salt: Buffer.from('0123456789abcdef', 'utf8'),
  /** Fixed iteration count inside the client's accepted range. */
  iterations: 4096,
} as const

/**
 * Build the server-first message for one client-first message.
 * @param clientFirst - the client's `n,,n=,r=…` message.
 * @returns the server-first text and the server nonce it carries.
 */
export function scramServerFirst(clientFirst: string): { serverFirst: string; serverNonce: string } {
  const clientNonce = /r=([^,]+)/u.exec(clientFirst)?.[1] ?? ''
  const serverNonce = `${clientNonce}${randomBytes(12).toString('base64')}`
  const serverFirst = `r=${serverNonce},s=${SCRAM_SESSION.salt.toString('base64')},i=${String(SCRAM_SESSION.iterations)}`
  return { serverFirst, serverNonce }
}

/**
 * Verify one client-final message the way a real server would, and build the
 * matching server-final signature.
 * @param password - the password the server's role record holds.
 * @param clientFirstBare - the client-first message with its gs2 header
 * stripped (`n=,r=…`), exactly as RFC 5802 places it in the auth message.
 * @param serverFirst - the server-first message of this exchange.
 * @param clientFinal - the client's `c=biws,r=…,p=…` message.
 * @returns whether the proof verified and the server-final text.
 */
export function scramVerifyServerSide(
  password: string,
  clientFirstBare: string,
  serverFirst: string,
  clientFinal: string,
): { proofValid: boolean; serverFinal: string } {
  const serverNonce = /r=([^,]+)/u.exec(serverFirst)?.[1] ?? ''
  const withoutProof = `c=biws,r=${serverNonce}`
  // RFC 5802: auth message = client-first-bare + server-first + client-final
  // prefix. Every conforming server applies exactly this formula.
  const authMessage = `${clientFirstBare},${serverFirst},${withoutProof}`
  const saltedPassword = pbkdf2Sync(password, SCRAM_SESSION.salt, SCRAM_SESSION.iterations, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key', 'utf8').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  const clientSignature = createHmac('sha256', storedKey).update(authMessage, 'utf8').digest()
  const proof = Buffer.from(/p=([^,]+)/u.exec(clientFinal)?.[1] ?? '', 'base64')
  const expected = Buffer.alloc(clientKey.length)
  for (let index = 0; index < clientKey.length; index += 1) {
    expected[index] = clientKey[index] as number ^ clientSignature[index] as number
  }
  const proofValid = proof.length === expected.length && timingSafeEqual(proof, expected)
  const serverKey = createHmac('sha256', saltedPassword).update('Server Key', 'utf8').digest()
  const serverSignature = createHmac('sha256', serverKey).update(authMessage, 'utf8').digest('base64')
  return { proofValid, serverFinal: `v=${serverSignature}` }
}

/** The expected md5 client response for one user, password, and salt. */
export function expectedMd5Response(user: string, password: string, salt: Buffer): string {
  const inner = createHash('md5').update(password + user, 'utf8').digest('hex')
  return `md5${createHash('md5').update(inner + salt.toString('latin1'), 'latin1').digest('hex')}`
}

/** Scripted behavior of one fake server connection. */
export interface FakePostgresScript {
  /**
   * Respond to the startup message. When omitted, the server authenticates by
   * trust and reports ready with a `server_version` parameter.
   */
  onStartup?: (socket: net.Socket, startup: ClientStartup) => void
  /**
   * Respond to each subsequent frame span (password messages, query bundles,
   * terminate). When omitted, every bundle containing a Parse is answered with
   * one `label`/`report_count` row.
   */
  onMessages?: (socket: net.Socket, frames: ClientFrame[], raw: Buffer) => void
}

/** One running fake server. */
export class FakePostgres {
  readonly #server: net.Server
  /** Every raw byte span each connection received, in order. */
  readonly received: Buffer[] = []
  readonly #handshaken = new WeakSet<net.Socket>()
  #closed = false

  private constructor(server: net.Server) {
    this.#server = server
  }

  /** The ephemeral loopback port the server listens on. */
  get port(): number {
    const address = this.#server.address()
    if (address === null || typeof address === 'string') throw new Error('fake postgres has no loopback address')
    return address.port
  }

  /**
   * Start one scripted server on an ephemeral loopback port.
   * @param script - the per-connection behavior.
   */
  static async listen(script: FakePostgresScript): Promise<FakePostgres> {
    const fake = await new Promise<FakePostgres>((resolve, reject) => {
      const server = net.createServer((socket) => {
        socket.on('data', (chunk) => {
          fake.received.push(chunk)
          if (!fake.#handshaken.has(socket)) {
            fake.#handshaken.add(socket)
            if (script.onStartup !== undefined) {
              script.onStartup(socket, readClientStartup(chunk))
              return
            }
            socket.write(Buffer.concat([
              authOk(),
              parameterStatus('server_version', '16.2 (fake)'),
              backendKeyData(),
              readyForQuery(),
            ]))
            return
          }
          const frames = readClientFrames(chunk)
          if (script.onMessages !== undefined) {
            script.onMessages(socket, frames, chunk)
            return
          }
          socket.write(frames.some(frame => frame.type === 'P')
            ? answerQuery(['label', 'report_count'], [['fake_label', '1']])
            : readyForQuery())
        })
        socket.on('error', () => {
          // A spec tearing its socket down mid-exchange is expected; the
          // client's own error path is what each spec asserts through.
        })
      })
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        resolve(new FakePostgres(server))
      })
    })
    return fake
  }

  /** Stop listening and close every accepted socket. A second call is a no-op. */
  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    await new Promise<void>((resolve, reject) => {
      this.#server.close((error) => {
        if (error === undefined) resolve()
        else reject(error)
      })
    })
  }
}
