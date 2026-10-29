/**
 * A zero-dependency PostgreSQL wire-protocol client for the FAERS endpoint.
 *
 * The workspace has no PostgreSQL driver, and this package may not add one, so
 * this module speaks protocol 3.0 directly over `node:net`: the startup
 * handshake, cleartext / MD5 / SCRAM-SHA-256 authentication, and the extended
 * query protocol (Parse/Bind/Describe/Execute/Sync), which is what makes every
 * statement genuinely parameterized — user input reaches the server as bound
 * values, never as SQL text.
 *
 * Failure policy, in the shape the upstream audit demanded: every transport,
 * authentication, protocol, and server-error path rejects the call — nothing
 * here can be read as a successful empty result. Errors name the failing step
 * and the server's SQLSTATE; no message ever carries the role password. A
 * caller abort and the configured deadline both destroy the socket and map to
 * their own identities (an `AbortError` for cancellation, a `TIMEOUT`
 * {@link FaersError} for the deadline).
 *
 * Connections are plaintext. A TLS-only deployment fails with
 * `SOURCE_UNAVAILABLE` — see the package README's limitations.
 * @module @deepseek-ai/dsh-tool-faers/postgres-client
 */

import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto'
import * as net from 'node:net'
import type { Socket } from 'node:net'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { FaersError } from './errors.ts'
import type { FaersConnectionConfig } from './types.ts'
import { FAERS_APPLICATION_NAME, FAERS_TIMEOUT_CODE, WIRE_BOUNDS } from './wire.ts'

/** The columns and rows one query returned, all values in their text form. */
export interface FaersQueryRows {
  /** The column names the server declared. */
  readonly columns: readonly string[]
  /** One entry per row, in server order; `null` marks a NULL cell. */
  readonly rows: readonly (readonly (string | null)[])[]
}

/** One parsed server message: a type byte and its body. */
interface FaersWireMessage {
  /** The message type character, e.g. `R`, `T`, `Z`. */
  readonly type: string
  /** The message body, without the type byte and length. */
  readonly body: Buffer
}

/** Largest server message this client will buffer: a bounded guard, not a protocol limit. */
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024

/** Highest SCRAM iteration count accepted, bounding a hostile server's PBKDF2 demand. */
const MAX_SCRAM_ITERATIONS = 65_536

/** The SCRAM mechanism this client implements; servers offering others fail the call. */
const SCRAM_MECHANISM = 'SCRAM-SHA-256'

/** The gs2 header every client-first message opens with: no channel binding, no authzid. */
const GS2_HEADER = 'n,,'

/** PostgreSQL protocol 3.0 as (major << 16 | minor). */
const PROTOCOL_VERSION_3_0 = 196_608

/**
 * Incremental server-frame parser. TCP delivers the byte stream in arbitrary
 * chunks, so bytes accumulate into one flat buffer and frames are handed to
 * the single consumer await at a time. The first sticky failure — transport
 * error, premature close, deadline, abort, or protocol violation — rejects the
 * current and every future read.
 *
 * Exported for the wire spec, which drives the partial-frame states
 * deterministically; production code reaches it only through the connection.
 */
export class MessageStream {
  #buffer: Buffer = Buffer.alloc(0)
  #pending: { resolve: (message: FaersWireMessage) => void; reject: (error: Error) => void } | undefined
  #failure: Error | undefined

  /**
   * Append one TCP chunk and hand any complete frame to a waiting reader.
   * @param chunk - the bytes the socket delivered.
   */
  push(chunk: Buffer): void {
    this.#buffer = this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk])
    this.#drain()
  }

  /**
   * Record the first failure and reject a waiting reader. Later calls are no-ops.
   * @param error - the failure the connection, deadline, or abort produced.
   */
  fail(error: Error): void {
    if (this.#failure !== undefined) return
    this.#failure = error
    const pending = this.#pending
    this.#pending = undefined
    pending?.reject(error)
  }

  /**
   * Await the next complete server frame.
   * @returns the next complete frame once enough bytes have arrived.
   * @throws the sticky failure when one has been recorded, including one a
   * frame parse records.
   */
  async next(): Promise<FaersWireMessage> {
    const ready = this.#tryParse()
    if (ready !== undefined) return ready
    if (this.#failure !== undefined) throw this.#failure
    return await new Promise<FaersWireMessage>((resolve, reject) => {
      this.#pending = { resolve, reject }
    })
  }

  /** Parse one frame from the buffer, or return `undefined` when more bytes are needed. */
  #tryParse(): FaersWireMessage | undefined {
    if (this.#buffer.length < 5) return undefined
    const length = this.#buffer.readInt32BE(1)
    if (length < 4 || length > MAX_MESSAGE_BYTES) {
      this.fail(new FaersError('INVALID_RESULT', `FAERS PostgreSQL sent an impossible message length ${String(length)}`))
      return undefined
    }
    if (this.#buffer.length < 1 + length) return undefined
    const type = String.fromCharCode(this.#buffer.readUInt8(0))
    const body = Buffer.from(this.#buffer.subarray(5, 1 + length))
    this.#buffer = this.#buffer.subarray(1 + length)
    return { type, body }
  }

  /** Hand any complete frame to a waiting reader. */
  #drain(): void {
    const ready = this.#tryParse()
    if (ready === undefined) return
    const pending = this.#pending
    this.#pending = undefined
    pending?.resolve(ready)
  }
}

/**
 * One sequential reader over a server message body. Every protocol-shape
 * violation surfaces as `INVALID_RESULT`, so a hostile or mistyped server
 * cannot make this client read undefined bytes.
 */
class WireReader {
  readonly #body: Buffer
  #offset = 0

  /** @param body - the message body to read sequentially. */
  constructor(body: Buffer) {
    this.#body = body
  }

  /**
   * Read one big-endian int16.
   * @throws {FaersError} `INVALID_RESULT` when fewer than 2 bytes remain.
   */
  int16(): number {
    if (this.#offset + 2 > this.#body.length) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL message ended inside an int16 field')
    const value = this.#body.readInt16BE(this.#offset)
    this.#offset += 2
    return value
  }

  /**
   * Read one big-endian int32.
   * @throws {FaersError} `INVALID_RESULT` when fewer than 4 bytes remain.
   */
  int32(): number {
    if (this.#offset + 4 > this.#body.length) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL message ended inside an int32 field')
    const value = this.#body.readInt32BE(this.#offset)
    this.#offset += 4
    return value
  }

  /**
   * Read one NUL-terminated UTF-8 string.
   * @throws {FaersError} `INVALID_RESULT` when no terminator remains.
   */
  cstring(): string {
    const end = this.#body.indexOf(0, this.#offset)
    if (end < 0) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL message ended inside a text field')
    const text = this.#body.toString('utf8', this.#offset, end)
    this.#offset = end + 1
    return text
  }

  /**
   * Read exactly `length` bytes.
   * @param length - the byte count the preceding length field declared.
   * @throws {FaersError} `INVALID_RESULT` when fewer bytes remain.
   */
  fixed(length: number): Buffer {
    if (this.#offset + length > this.#body.length) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL message ended inside a byte field')
    }
    const bytes = this.#body.subarray(this.#offset, this.#offset + length)
    this.#offset += length
    return bytes
  }

  /**
   * Read the remaining bytes.
   * @throws {FaersError} `INVALID_RESULT` when nothing remains.
   */
  restOfBody(): Buffer {
    if (this.#offset >= this.#body.length) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL message ended where payload was required')
    }
    const rest = this.#body.subarray(this.#offset)
    this.#offset = this.#body.length
    return rest
  }
}

/** The client half of one SCRAM-SHA-256 exchange (RFC 5802, no channel binding). */
class ScramSha256 {
  readonly clientFirstMessage: string
  readonly #clientNonce: string
  readonly #password: string
  #serverFirstMessage = ''
  #clientFinalWithoutProof = ''
  #authMessage = ''
  #saltedPassword: Buffer | undefined

  /** @param password - the role password; held only for the PBKDF2 derivation. */
  constructor(password: string) {
    this.#password = password
    this.#clientNonce = randomBytes(18).toString('base64')
    this.clientFirstMessage = `${GS2_HEADER}n=,r=${this.#clientNonce}`
  }

  /**
   * Consume the server-first message and derive the client-final message.
   * @param body - the SASLContinue body (`r=…,s=…,i=…`).
   * @returns the client-final message bytes to send as SASLResponse.
   * @throws {FaersError} `INVALID_RESULT` when the server nonce does not extend
   * the client nonce, the salt is undecodable, or the iteration count is not a
   * number in 1–{@link MAX_SCRAM_ITERATIONS}.
   */
  readServerFirst(body: Buffer): Buffer {
    this.#serverFirstMessage = body.toString('utf8')
    const attributes = new Map<string, string>()
    for (const part of this.#serverFirstMessage.split(',')) {
      const separator = part.indexOf('=')
      if (separator <= 0) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM server-first message is malformed')
      attributes.set(part.slice(0, separator), part.slice(separator + 1))
    }
    const serverNonce = attributes.get('r')
    const saltText = attributes.get('s')
    const iterationsText = attributes.get('i')
    if (serverNonce === undefined || !serverNonce.startsWith(this.#clientNonce)) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM server nonce does not extend the client nonce')
    }
    if (saltText === undefined || iterationsText === undefined || !/^\d{1,5}$/u.test(iterationsText)) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM server-first message is missing its salt or iteration count')
    }
    const salt = Buffer.from(saltText, 'base64')
    if (salt.length === 0) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM salt is undecodable')
    const iterations = Number(iterationsText)
    if (iterations < 1 || iterations > MAX_SCRAM_ITERATIONS) {
      throw new FaersError('INVALID_RESULT', `FAERS PostgreSQL SCRAM iteration count ${iterationsText} is outside the accepted range`)
    }
    this.#saltedPassword = pbkdf2Sync(this.#password, salt, iterations, 32, 'sha256')
    this.#clientFinalWithoutProof = `c=biws,r=${serverNonce}`
    // RFC 5802: the auth message opens with the client-first message's bare
    // part (the gs2 header stripped), then the server-first, then the
    // client-final prefix. Omitting the bare part produces a proof every
    // conforming server rejects with 28P01.
    this.#authMessage = `${this.clientFirstMessage.slice(GS2_HEADER.length)},${this.#serverFirstMessage},${this.#clientFinalWithoutProof}`
    const clientKey = this.#hmac(this.#saltedPassword, 'Client Key')
    const storedKey = createHash('sha256').update(clientKey).digest()
    const clientSignature = this.#hmac(storedKey, this.#authMessage)
    const proof = Buffer.alloc(clientKey.length)
    for (let index = 0; index < clientKey.length; index += 1) {
      proof[index] = clientKey[index] as number ^ clientSignature[index] as number
    }
    return Buffer.from(`${this.#clientFinalWithoutProof},p=${proof.toString('base64')}`, 'utf8')
  }

  /**
   * Verify the server-final message's signature against this exchange.
   * @param body - the SASLFinal body (`v=…`).
   * @throws {FaersError} `INVALID_RESULT` when the signature is absent or wrong,
   * which means the server does not hold the credential this call presented.
   */
  readServerFinal(body: Buffer): void {
    if (this.#saltedPassword === undefined) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM server-final arrived before the server-first message')
    }
    const serverKey = this.#hmac(this.#saltedPassword, 'Server Key')
    const expected = Buffer.from(this.#hmac(serverKey, this.#authMessage).toString('base64'), 'utf8')
    const text = body.toString('utf8')
    const actual = Buffer.from(text.startsWith('v=') ? text.slice(2) : '', 'utf8')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SCRAM server signature does not match')
    }
  }

  /** HMAC-SHA-256 under this exchange's key material. */
  #hmac(key: Buffer, text: string): Buffer {
    return createHmac('sha256', key).update(text, 'utf8').digest()
  }
}

/** A live connection: authenticated, able to run parameterized statements. */
export class FaersPostgresConnection {
  readonly #socket: Socket
  readonly #stream: MessageStream
  readonly #gate: ReturnType<typeof deadline>
  readonly #onAbort: () => void
  /** The credential values no server-provided message may echo into an error. */
  readonly #secrets: readonly string[]
  /** The server's reported `server_version`, as the server reported it. */
  readonly serverVersion: string
  #closed = false

  private constructor(
    socket: Socket,
    stream: MessageStream,
    serverVersion: string,
    gate: ReturnType<typeof deadline>,
    onAbort: () => void,
    secrets: readonly string[],
  ) {
    this.#socket = socket
    this.#stream = stream
    this.#gate = gate
    this.#onAbort = onAbort
    this.#secrets = secrets
    this.serverVersion = serverVersion
  }

  /**
   * Open, authenticate, and ready one connection.
   * @param config - the endpoint and credentials to use.
   * @param signal - the caller's cancellation signal.
   * @param timeoutMs - the deadline for the whole connection lifetime:
   * connect, authentication, and every query run on this connection.
   * @returns the ready connection, carrying the server's reported version.
   * @throws {FaersError} `SOURCE_UNAVAILABLE` when the endpoint cannot be
   * reached or rejects the credentials, `TIMEOUT` when the deadline wins,
   * `INVALID_RESULT` on a protocol violation.
   * @throws {DOMException} `AbortError` when the caller aborted.
   */
  static async connect(config: FaersConnectionConfig, signal: AbortSignal, timeoutMs: number): Promise<FaersPostgresConnection> {
    const gate = deadline(signal, timeoutMs, FAERS_TIMEOUT_CODE)
    const socket = net.createConnection({ host: config.host, port: config.port })
    socket.setNoDelay(true)
    const stream = new MessageStream()
    // Failures during the connect await must reach the awaiting promise; after
    // it, the single consumer loop reads the same failures through the stream.
    let rejectPhase: ((error: Error) => void) | undefined
    const fail = (error: Error): void => {
      stream.fail(error)
      rejectPhase?.(error)
    }
    const onAbort = (): void => {
      fail(abortFailure(gate.signal.reason))
    }
    gate.signal.addEventListener('abort', onAbort, { once: true })
    if (gate.signal.aborted) onAbort()
    socket.on('data', (chunk) => {
      stream.push(chunk)
    })
    socket.on('error', (error: Error) => {
      fail(new FaersError('SOURCE_UNAVAILABLE', `FAERS PostgreSQL socket error: ${error.message}`))
    })
    socket.on('close', () => {
      fail(new FaersError('SOURCE_UNAVAILABLE', 'FAERS PostgreSQL connection closed before the reading settled'))
    })
    try {
      await new Promise<void>((resolve, reject) => {
        rejectPhase = reject
        socket.once('connect', () => {
          rejectPhase = undefined
          resolve()
        })
      })
      const serverVersion = await establishSession(socket, stream, config)
      // The deadline's ownership moves to the connection: it now spans the
      // whole lifetime — connect, authentication, and every query — and is
      // released only by close().
      return new FaersPostgresConnection(socket, stream, serverVersion, gate, onAbort, [config.password])
    } catch (error) {
      gate.signal.removeEventListener('abort', onAbort)
      gate[Symbol.dispose]()
      socket.destroy()
      throw error
    }
  }

  /**
   * Run one parameterized statement through the extended query protocol and
   * collect its text-format result.
   * @param text - the statement text with `$n` placeholders.
   * @param values - the values bound to the placeholders, in order.
   * @returns the declared columns and every returned row.
   * @throws {FaersError} `SOURCE_UNAVAILABLE` when the server answers with an
   * error or the connection dies, `INVALID_RESULT` on a protocol violation.
   */
  async query(text: string, values: readonly (string | null)[]): Promise<FaersQueryRows> {
    if (this.#closed) throw new FaersError('SOURCE_UNAVAILABLE', 'FAERS PostgreSQL connection is already closed')
    this.#write(Buffer.concat([
      clientMessage('P', Buffer.concat([cstring(''), cstring(text), int16(0)])),
      clientMessage('B', bindBody(values)),
      clientMessage('D', Buffer.concat([Buffer.from('P', 'latin1'), cstring('')])),
      clientMessage('E', Buffer.concat([cstring(''), int32(0)])),
      clientMessage('S', Buffer.alloc(0)),
    ]))
    let columns: string[] | undefined
    const rows: (string | null)[][] = []
    for (;;) {
      const message = await this.#stream.next()
      switch (message.type) {
        case 'T': {
          columns = readRowDescription(message.body)
          break
        }
        case 'D': {
          rows.push(readDataRow(message.body))
          break
        }
        // ParseComplete, BindComplete, CommandComplete, ParameterStatus,
        // BackendKeyData, and NoticeResponse carry nothing a reading needs.
        case '1':
        case '2':
        case 'C':
        case 'S':
        case 'K':
        case 'N':
          break
        case 'E':
          throw sourceErrorFrom(message.body, this.#secrets)
        case 'Z': {
          if (columns === undefined) {
            throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL query settled without a row description')
          }
          return { columns, rows }
        }
        default:
          throw new FaersError('INVALID_RESULT', `FAERS PostgreSQL sent unexpected message ${JSON.stringify(message.type)} during a query`)
      }
    }
  }

  /**
   * Send the terminate message, release the deadline, and close the socket. A
   * second call is a no-op.
   */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#gate.signal.removeEventListener('abort', this.#onAbort)
    this.#gate[Symbol.dispose]()
    this.#write(clientMessage('X', Buffer.alloc(0)))
    this.#socket.destroy()
  }

  /** Write one buffer, letting the socket's own error path report write failures. */
  #write(payload: Buffer): void {
    this.#socket.write(payload)
  }
}

/**
 * Run the startup handshake: authenticate by whichever of the supported
 * methods the server names, and collect the parameter statuses until the
 * server reports ready.
 * @param socket - the connected socket to write to.
 * @param stream - the frame stream to read from.
 * @param config - the endpoint and credentials.
 * @returns the server's reported version string.
 * @throws {FaersError} per the authentication and protocol failure modes.
 */
async function establishSession(socket: Socket, stream: MessageStream, config: FaersConnectionConfig): Promise<string> {
  write(socket, startupMessage(config.user, config.database))
  let serverVersion = 'unknown'
  let authenticated = false
  let scram: ScramSha256 | undefined
  for (;;) {
    const message = await stream.next()
    switch (message.type) {
      case 'R': {
        const reader = new WireReader(message.body)
        const code = reader.int32()
        if (code === 0) {
          authenticated = true
        } else if (code === 3) {
          write(socket, clientMessage('p', cstring(config.password)))
        } else if (code === 5) {
          const salt = reader.fixed(4)
          write(socket, clientMessage('p', cstring(md5AuthenticationResponse(config.user, config.password, salt))))
        } else if (code === 10) {
          scram = startScram(socket, reader, config.password)
        } else if (code === 11) {
          if (scram === undefined) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SASL continue arrived without a SCRAM exchange')
          write(socket, clientMessage('p', scram.readServerFirst(reader.restOfBody())))
        } else if (code === 12) {
          if (scram === undefined) throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL SASL final arrived without a SCRAM exchange')
          scram.readServerFinal(reader.restOfBody())
        } else {
          throw new FaersError('SOURCE_UNAVAILABLE', `FAERS PostgreSQL requested unsupported authentication method ${String(code)}`)
        }
        break
      }
      case 'S': {
        const reader = new WireReader(message.body)
        const name = reader.cstring()
        const value = reader.cstring()
        if (name === 'server_version') serverVersion = value.slice(0, WIRE_BOUNDS.serverVersion)
        break
      }
      // BackendKeyData and NoticeResponse carry nothing the session needs.
      case 'K':
      case 'N':
        break
      case 'E':
        throw sourceErrorFrom(message.body, [config.password])
      case 'Z': {
        if (!authenticated) {
          throw new FaersError('INVALID_RESULT', 'FAERS PostgreSQL reported ready before authentication completed')
        }
        return serverVersion
      }
      default:
        throw new FaersError('INVALID_RESULT', `FAERS PostgreSQL sent unexpected message ${JSON.stringify(message.type)} during startup`)
    }
  }
}

/**
 * Check the server's SASL mechanism list, and send the client-first message.
 * @param socket - the connected socket to write to.
 * @param reader - a reader positioned after the authentication code.
 * @param password - the role password for the SCRAM derivation.
 * @returns the SCRAM state the continue/final steps consume.
 * @throws {FaersError} `SOURCE_UNAVAILABLE` when SCRAM-SHA-256 is not offered.
 */
function startScram(socket: Socket, reader: WireReader, password: string): ScramSha256 {
  const scram = new ScramSha256(password)
  const mechanisms: string[] = []
  // The mechanism list is a cstring sequence that ends at the message body;
  // the reader's truncation failure is exactly the end-of-list signal.
  for (;;) {
    try {
      mechanisms.push(reader.cstring())
    } catch {
      break
    }
  }
  if (!mechanisms.includes(SCRAM_MECHANISM)) {
    throw new FaersError('SOURCE_UNAVAILABLE', `FAERS PostgreSQL offers unsupported SASL mechanisms: ${mechanisms.join(', ') || 'none'}`)
  }
  const initial = Buffer.from(scram.clientFirstMessage, 'utf8')
  write(socket, clientMessage('p', Buffer.concat([
    cstring(SCRAM_MECHANISM),
    int32(initial.length),
    initial,
  ])))
  return scram
}

/** Map an abort reason to the failure the call must settle with. */
function abortFailure(reason: unknown): Error {
  const timeout = timeoutOf({ reason }, FAERS_TIMEOUT_CODE)
  if (timeout !== undefined) {
    return new FaersError('TIMEOUT', `FAERS PostgreSQL call exceeded its ${String(timeout.timeoutMs)}ms deadline`)
  }
  if (reason instanceof Error && reason.name === 'AbortError') return reason
  return new FaersError('SOURCE_UNAVAILABLE', 'FAERS PostgreSQL call was aborted before it settled')
}

/**
 * Build the `SOURCE_UNAVAILABLE` failure the server's ErrorResponse names. The
 * server's message text is surfaced for diagnosis, but every secret the call
 * holds is redacted first, so no server behavior can echo a credential into a
 * durable failure.
 */
function sourceErrorFrom(body: Buffer, secrets: readonly string[]): FaersError {
  const fields = new Map<string, string>()
  for (let offset = 0; offset < body.length;) {
    const code = String.fromCharCode(body.readUInt8(offset))
    offset += 1
    if (code === '\0') break
    const end = body.indexOf(0, offset)
    if (end < 0) break
    fields.set(code, body.toString('utf8', offset, end))
    offset = end + 1
  }
  const sqlState = fields.get('C')
  let text = fields.get('M') ?? ''
  for (const secret of secrets) {
    if (secret !== '' && text.includes(secret)) text = text.replaceAll(secret, '[redacted]')
  }
  return new FaersError(
    'SOURCE_UNAVAILABLE',
    `FAERS PostgreSQL answered with an error${sqlState === undefined ? '' : ` ${sqlState}`}${text === '' ? '' : `: ${text}`}`,
  )
}

/** Read one RowDescription body into its column-name list. */
function readRowDescription(body: Buffer): string[] {
  const reader = new WireReader(body)
  const count = reader.int16()
  if (count < 0 || count > WIRE_BOUNDS.columns) {
    throw new FaersError('INVALID_RESULT', `FAERS PostgreSQL declared ${String(count)} columns, outside the accepted range`)
  }
  const columns: string[] = []
  for (let index = 0; index < count; index += 1) {
    columns.push(reader.cstring())
    reader.int32()
    reader.int16()
    reader.int32()
    reader.int16()
    reader.int32()
    reader.int16()
  }
  return columns
}

/** Read one DataRow body into its text cells, `null` for NULL. */
function readDataRow(body: Buffer): (string | null)[] {
  const reader = new WireReader(body)
  const count = reader.int16()
  const cells: (string | null)[] = []
  for (let index = 0; index < count; index += 1) {
    const length = reader.int32()
    if (length === -1) {
      cells.push(null)
      continue
    }
    if (length < -1) {
      throw new FaersError('INVALID_RESULT', `FAERS PostgreSQL row cell has impossible length ${String(length)}`)
    }
    const bytes = length === 0 ? Buffer.alloc(0) : reader.fixed(length)
    cells.push(bytes.toString('utf8'))
  }
  return cells
}

/** Build the Bind body: all parameters and results in text format; a null value binds SQL NULL (length −1). */
function bindBody(values: readonly (string | null)[]): Buffer {
  const parts: Buffer[] = [cstring(''), cstring(''), int16(0), int16(values.length)]
  for (const value of values) {
    if (value === null) {
      parts.push(int32(-1))
      continue
    }
    const bytes = Buffer.from(value, 'utf8')
    parts.push(int32(bytes.length), bytes)
  }
  parts.push(int16(0))
  return Buffer.concat(parts)
}

/** Build the md5 authentication response for one salt. */
function md5AuthenticationResponse(user: string, password: string, salt: Buffer): string {
  const inner = createHash('md5').update(password + user, 'utf8').digest('hex')
  return `md5${createHash('md5').update(inner + salt.toString('latin1'), 'latin1').digest('hex')}`
}

/** Build the startup message (no type byte, per the protocol). */
function startupMessage(user: string, database: string): Buffer {
  const payload = Buffer.concat([
    int32(PROTOCOL_VERSION_3_0),
    cstring('user'), cstring(user),
    cstring('database'), cstring(database),
    cstring('application_name'), cstring(FAERS_APPLICATION_NAME),
    cstring('client_encoding'), cstring('UTF8'),
    Buffer.from([0]),
  ])
  const message = Buffer.allocUnsafe(4 + payload.length)
  message.writeInt32BE(message.length, 0)
  payload.copy(message, 4)
  return message
}

/** Wrap one payload as a typed protocol message. */
function clientMessage(type: string, body: Buffer): Buffer {
  const message = Buffer.allocUnsafe(5 + body.length)
  message.write(type, 0, 'latin1')
  // The protocol's length field counts from its own first byte and excludes
  // the type byte.
  message.writeInt32BE(4 + body.length, 1)
  body.copy(message, 5)
  return message
}

/** Big-endian int16 payload fragment. */
function int16(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(2)
  buffer.writeInt16BE(value, 0)
  return buffer
}

/** Big-endian int32 payload fragment. */
function int32(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(4)
  buffer.writeInt32BE(value, 0)
  return buffer
}

/** One NUL-terminated UTF-8 payload fragment. */
function cstring(text: string): Buffer {
  return Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0])])
}

/** Write one raw buffer to the socket. */
function write(socket: Socket, payload: Buffer): void {
  socket.write(payload)
}
