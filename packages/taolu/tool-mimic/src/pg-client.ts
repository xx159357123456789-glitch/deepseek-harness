/**
 * A minimal, zero-dependency, read-only PostgreSQL client.
 *
 * The workspace carries no PostgreSQL driver and this package may add none, so
 * this module speaks protocol 3.0 directly: SSL negotiation, cleartext / MD5 /
 * SCRAM-SHA-256 authentication (RFC 5802/7677, server signature verified), and
 * the extended query protocol (Parse/Bind/Describe/Execute/Sync) so every
 * statement is parameterized. Values travel as text-format bind parameters —
 * none of them is ever interpolated into statement text.
 *
 * The connection never enables writes: the startup `options` request sets
 * `default_transaction_read_only=on`, and the owning run opens an explicit
 * `READ ONLY` transaction. Cancellation destroys the socket, so an aborted
 * statement is discarded rather than reused. The socket opener and TLS
 * upgrader are injectable, which is what the specs use to script server
 * behavior without a database.
 * @module @deepseek-ai/dsh-tool-mimic/pg-client
 */

import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { Duplex } from 'node:stream'
import { mimicAbortError, TaoluMimicError } from './errors.ts'

/** How a connection is encrypted: off, or required (encryption without server identity verification). */
export type MimicSslMode = 'disable' | 'require'

/** One resolved connection target, read from the deployment's environment. */
export interface MimicConnectionConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
  sslMode: MimicSslMode
  connectTimeoutMs: number
  statementTimeoutMs: number
}

/**
 * Reads the connection target from the environment under `prefix`, using the
 * variable names `${prefix}_HOST`, `${prefix}_PORT`, `${prefix}_USER`,
 * `${prefix}_PASSWORD`, and `${prefix}_DATABASE`. A missing or blank variable
 * is a configuration failure naming the variable — never its value.
 * @param env - the environment to read.
 * @param prefix - the configured variable prefix, e.g. `MIMIC_PG`.
 * @param settings - the configured encryption and timeout values.
 * @returns the resolved connection configuration.
 * @throws {TaoluMimicError} `CONFIGURATION` when a required variable is absent or malformed.
 */
export function readMimicConnectionConfig(
  env: Record<string, string | undefined>,
  prefix: string,
  settings: { sslMode: MimicSslMode; connectTimeoutMs: number; statementTimeoutMs: number },
): MimicConnectionConfig {
  const host = requiredEnv(env, `${prefix}_HOST`)
  const user = requiredEnv(env, `${prefix}_USER`)
  const password = requiredEnv(env, `${prefix}_PASSWORD`)
  const database = requiredEnv(env, `${prefix}_DATABASE`)
  const portRaw = requiredEnv(env, `${prefix}_PORT`)
  if (!/^\d+$/u.test(portRaw)) throw configurationError(`${prefix}_PORT must be a decimal port number`)
  const port = Number(portRaw)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw configurationError(`${prefix}_PORT must be between 1 and 65535`)
  }
  return {
    host,
    port,
    user,
    password,
    database,
    sslMode: settings.sslMode,
    connectTimeoutMs: settings.connectTimeoutMs,
    statementTimeoutMs: settings.statementTimeoutMs,
  }
}

function requiredEnv(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (value === undefined || value === '') throw configurationError(`environment variable ${name} is required`)
  return value
}

/** The duplex a connection speaks the protocol over. */
export type MimicSocket = Duplex

/** Opens the plain TCP socket; injectable so specs can script a fake server. */
export type MimicSocketOpener = (config: MimicConnectionConfig) => Promise<MimicSocket>

/** Upgrades an established socket to TLS; injectable for the same reason. */
export type MimicTlsUpgrader = (socket: MimicSocket, config: MimicConnectionConfig) => Promise<MimicSocket>

/** Injectable connection internals. */
export interface MimicPgClientDeps {
  openSocket?: MimicSocketOpener
  upgradeTls?: MimicTlsUpgrader
}

/** The SCRAM mechanism this client negotiates; others are refused. */
const SCRAM_MECHANISM = 'SCRAM-SHA-256'

/** Upper bound on one backend message, so a corrupt length cannot drive an allocation. */
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024

/** Upper bound on SCRAM iterations accepted from a server. */
const MAX_SCRAM_ITERATIONS = 32_768

/** Protocol 3.0, as the major/minor version integers packed into the startup request. */
const PROTOCOL_VERSION = 196_608

/** The SSLRequest code from the PostgreSQL protocol specification. */
const SSL_REQUEST_CODE = 80_877_103

/** One parsed backend message: its type byte and payload (length prefix excluded). */
export interface BackendMessage {
  type: string
  payload: Buffer
}

/**
 * Incremental framer for backend messages: push socket chunks in, read whole
 * messages out. Chunk boundaries may fall anywhere, including mid-header.
 */
export class BackendMessageReader {
  private buffer: Buffer = Buffer.alloc(0)

  /**
   * Appends one socket chunk.
   * @param chunk - the bytes received.
   */
  push(chunk: Buffer): void {
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk])
  }

  /**
   * Reads the next complete message, if one has arrived.
   * @returns the message, or `undefined` while more bytes are needed.
   * @throws {TaoluMimicError} `SOURCE_UNAVAILABLE` on a corrupt frame length.
   */
  next(): BackendMessage | undefined {
    if (this.buffer.length < 5) return undefined
    const length = this.buffer.readUInt32BE(1)
    if (length < 4 || length > MAX_MESSAGE_BYTES) {
      throw new TaoluMimicError('SOURCE_UNAVAILABLE', 'the PostgreSQL source sent an unreadable message length')
    }
    if (this.buffer.length < length + 1) return undefined
    // v8 ignore next -- the length guard above proves at least one byte is buffered.
    const typeByte = this.buffer.at(0)
    if (typeByte === undefined) return undefined
    const type = String.fromCharCode(typeByte)
    const payload = Buffer.from(this.buffer.subarray(5, length + 1))
    this.buffer = Buffer.from(this.buffer.subarray(length + 1))
    return { type, payload }
  }

  /** Whether unread bytes remain buffered. */
  get hasPending(): boolean {
    return this.buffer.length > 0
  }
}

/**
 * Encodes the startup message with the connection's identity parameters and
 * the read-only session request.
 * @param user - the database user.
 * @param database - the database name.
 * @returns the bytes of the startup message.
 */
export function encodeStartupMessage(user: string, database: string): Buffer {
  const parameters: Array<[string, string]> = [
    ['user', user],
    ['database', database],
    ['application_name', 'taolu-mimic-readonly'],
    ['options', '-c default_transaction_read_only=on'],
  ]
  const body: Buffer[] = [Buffer.from(UInt32BEBytes(PROTOCOL_VERSION))]
  for (const [name, value] of parameters) {
    body.push(cstring(name), cstring(value))
  }
  body.push(Buffer.from([0]))
  return frameWithoutType(body)
}

/** Encodes the SSLRequest probe that asks the server to encrypt. */
export function encodeSslRequest(): Buffer {
  return frameWithoutType([Buffer.from(UInt32BEBytes(SSL_REQUEST_CODE))])
}

/**
 * Computes the MD5 password response PostgreSQL expects for code-5 auth.
 * @param password - the deployment's password.
 * @param user - the database user (mixed into the first hash).
 * @param salt - the four salt bytes the server sent.
 * @returns the `md5...` response string.
 */
export function computeMd5PasswordResponse(password: string, user: string, salt: Buffer): string {
  const inner = createHash('md5').update(`${password}${user}`, 'utf8').digest('hex')
  return `md5${createHash('md5').update(Buffer.concat([Buffer.from(inner, 'utf8'), salt])).digest('hex')}`
}

/**
 * Builds the SCRAM client-first message and its fresh nonce.
 * @returns the client-first message and the nonce it carries.
 */
export function createScramClientFirst(): { message: string; nonce: string } {
  const nonce = randomBytes(18).toString('base64')
  return { message: `n,,n=,r=${nonce}`, nonce }
}

/** The client's SCRAM computation for one authentication round. */
export interface ScramClientFinal {
  /** The client-final message, proof included, to send as `SASLResponse`. */
  message: string
  /** The server signature the client requires the server to prove. */
  expectedServerSignature: Buffer
}

/**
 * Computes the SCRAM client-final message from the server-first challenge.
 * The password is hashed as UTF-8 bytes without SCRAM `saslprep`
 * normalization — a deployment whose password uses composed Unicode forms
 * must pick one form and keep it stable across client libraries.
 * @param clientFirstBare - the client-first message without its `gs2` header.
 * @param serverFirst - the server-first message the challenge carried.
 * @param clientNonce - the nonce from {@link createScramClientFirst}.
 * @param password - the deployment's password.
 * @param salt - the base64 salt the server sent.
 * @param iterations - the iteration count the server sent.
 * @returns the client-final message and the expected server signature.
 * @throws {TaoluMimicError} `CONFIGURATION` when the challenge is malformed or the nonce mismatches.
 */
export function computeScramClientFinal(
  clientFirstBare: string,
  serverFirst: string,
  clientNonce: string,
  password: string,
  salt: Buffer,
  iterations: number,
): ScramClientFinal {
  const serverNonce = readScramField(serverFirst, 'r')
  if (!serverNonce.startsWith(clientNonce)) {
    throw configurationError('the SCRAM server nonce does not extend the client nonce')
  }
  if (iterations < 1 || iterations > MAX_SCRAM_ITERATIONS) {
    throw configurationError(`the SCRAM iteration count is outside 1..${String(MAX_SCRAM_ITERATIONS)}`)
  }
  const saltedPassword = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, iterations, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  const clientFinalWithoutProof = `c=biws,r=${serverNonce}`
  const authMessage = `${clientFirstBare},${serverFirst},${clientFinalWithoutProof}`
  const clientSignature = createHmac('sha256', storedKey).update(authMessage).digest()
  // v8 ignore next -- clientKey and clientSignature are fixed 32-byte digests; the fallback only satisfies the indexed-access contract.
  const clientProofBytes = [...clientKey].map((byte, index) => byte ^ ([...clientSignature][index] ?? 0))
  const clientProof = Buffer.from(clientProofBytes)
  const serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest()
  const expectedServerSignature = createHmac('sha256', serverKey).update(authMessage).digest()
  return {
    message: `${clientFinalWithoutProof},p=${clientProof.toString('base64')}`,
    expectedServerSignature,
  }
}

/**
 * Verifies the server-final message's signature.
 * @param serverFinal - the `v=...` message the server sent.
 * @param expectedServerSignature - the signature {@link computeScramClientFinal} computed.
 * @throws {TaoluMimicError} `CONFIGURATION` when the signature does not match.
 */
export function verifyScramServerFinal(serverFinal: string, expectedServerSignature: Buffer): void {
  if (!serverFinal.startsWith('v=') || !Buffer.from(serverFinal.slice(2), 'base64').equals(expectedServerSignature)) {
    throw configurationError('the SCRAM server signature does not match')
  }
}

/**
 * Parses an ErrorResponse payload into its severity, code, and message.
 * @param payload - the error payload bytes.
 * @returns the fields a failure message names.
 */
export function parseErrorResponse(payload: Buffer): { severity: string; code: string; message: string } {
  const fields = new Map<string, string>()
  let offset = 0
  while (offset < payload.length) {
    const byte = payload.at(offset)
    if (byte === undefined || byte === 0) break
    const fieldCode = String.fromCharCode(byte)
    offset += 1
    const end = payload.indexOf(0, offset)
    if (end < 0) break
    fields.set(fieldCode, payload.subarray(offset, end).toString('utf8'))
    offset = end + 1
  }
  return {
    severity: fields.get('S') ?? '',
    code: fields.get('C') ?? '',
    message: fields.get('M') ?? '',
  }
}

/**
 * A read-only PostgreSQL connection. One client runs one statement at a time;
 * `query` resolves with the statement's rows as text-decoded records.
 */
export class MimicReadonlyPgClient {
  private readonly config: MimicConnectionConfig
  private readonly deps: MimicPgClientDeps
  private socket: MimicSocket | undefined
  private reader = new BackendMessageReader()
  private failure: TaoluMimicError | undefined
  private dead = false
  private activityWaiters: Array<() => void> = []

  /**
   * @param config - the resolved connection configuration.
   * @param deps - injectable socket internals; production uses TCP and TLS.
   */
  constructor(config: MimicConnectionConfig, deps: MimicPgClientDeps = {}) {
    this.config = config
    this.deps = deps
  }

  /**
   * Connects, negotiates encryption if configured, authenticates, and waits
   * for the server's ready marker.
   * @param signal - the caller's cancellation signal.
   * @throws {TaoluMimicError} `CONFIGURATION` for rejected credentials or unsupported auth.
   * @throws {TaoluMimicError} `SOURCE_UNAVAILABLE` when the source cannot be reached or read.
   * @throws {DOMException} `AbortError` when the caller aborted.
   */
  async connect(signal: AbortSignal): Promise<void> {
    this.checkAlive()
    await this.withConnectTimeout(signal, async () => {
      const socket = await this.openRawSocket()
      socket.on('error', (error: Error) => {
        this.recordFailure(this.mapTransportError(error))
      })
      socket.on('close', () => {
        this.recordFailure(sourceUnavailable('the PostgreSQL connection closed'))
      })
      this.socket = socket
      try {
        if (this.config.sslMode === 'require') {
          const secure = await this.negotiateTls(signal, socket)
          this.socket = secure
          this.pumpSocket(secure)
        } else {
          this.pumpSocket(socket)
        }
        await this.authenticate(signal)
      } catch (error: unknown) {
        await this.close()
        throw error
      }
    })
  }

  /**
   * Runs one parameterized statement through the extended query protocol.
   * @param text - the statement text, with `$n` placeholders.
   * @param values - the bind values, in placeholder order.
   * @param signal - the caller's cancellation signal.
   * @returns the rows as text-decoded records (numbers stay strings).
   * @throws {TaoluMimicError} `TIMEOUT` for statement code 57014, otherwise `SOURCE_UNAVAILABLE`.
   * @throws {DOMException} `AbortError` when the caller aborted.
   */
  async query(
    text: string,
    values: readonly unknown[],
    signal: AbortSignal,
  ): Promise<readonly Record<string, unknown>[]> {
    this.checkAlive()
    if (signal.aborted) throw mimicAbortError()
    const socket = this.socket
    // v8 ignore next -- checkAlive rejects a closed client first; the guard satisfies the invariant.
    if (socket === undefined) throw sourceUnavailable('the PostgreSQL client is not connected')
    this.reader = new BackendMessageReader()
    let fieldNames: string[] = []
    const rows: Record<string, unknown>[] = []
    let failure: BackendMessage | undefined
    socket.write(Buffer.concat([
      encodeParseMessage(text),
      encodeBindMessage(values),
      encodeDescribePortalMessage(),
      encodeExecuteMessage(),
      encodeSyncMessage(),
    ]))
    for (;;) {
      const message = await this.nextMessage(signal)
      switch (message.type) {
        case 'T':
          fieldNames = decodeRowDescription(message.payload)
          break
        case 'D':
          rows.push(decodeDataRow(fieldNames, message.payload))
          break
        case 'E':
          failure = message
          break
        case 'C':
        case '1':
        case '2':
        case 'n':
        case 'S':
        case 'N':
        case 'K':
          break
        case 's':
          throw sourceUnavailable('the PostgreSQL statement suspended, which this client does not paginate')
        case 'G':
        case 'H':
        case 'W':
          throw sourceUnavailable('the PostgreSQL statement requested copy mode, which this client does not support')
        case 'Z':
          if (failure !== undefined) throw this.queryError(failure)
          return rows
        default:
          throw sourceUnavailable(`the PostgreSQL source sent unexpected message type ${JSON.stringify(message.type)}`)
      }
    }
  }

  /**
   * Closes the connection, discarding any in-flight statement.
   */
  close(): Promise<void> {
    this.dead = true
    this.failure = undefined
    this.socket?.destroy()
    this.socket = undefined
    this.wakeWaiters()
    return Promise.resolve()
  }

  private async openRawSocket(): Promise<MimicSocket> {
    if (this.deps.openSocket !== undefined) {
      const socket = await this.deps.openSocket(this.config)
      if (this.dead) {
        socket.destroy()
        throw this.failure ?? sourceUnavailable('the PostgreSQL connection was abandoned')
      }
      return socket
    }
    return await new Promise<Socket>((resolve, reject) => {
      const socket = netConnect({ host: this.config.host, port: this.config.port })
      socket.once('connect', () => {
        resolve(socket)
      })
      socket.once('error', (error: Error) => {
        reject(this.mapTransportError(error))
      })
    })
  }

  private async negotiateTls(signal: AbortSignal, plainSocket: MimicSocket): Promise<MimicSocket> {
    plainSocket.write(encodeSslRequest())
    const reply = await this.readPlainBytes(signal, plainSocket)
    if (reply.length < 1 || reply[0] !== 0x53) {
      throw configurationError('the PostgreSQL source refused SSL, which this deployment requires')
    }
    const upgrade =
      /* v8 ignore start -- the default TLS upgrade needs a real certificate; specs exercise it via the injected upgrader. */
      this.deps.upgradeTls ??
      (async (socket, cfg) => await new Promise<TLSSocket>((resolve, reject) => {
        const secure = tlsConnect({ socket, servername: cfg.host, rejectUnauthorized: false }, () => {
          resolve(secure)
        })
        secure.once('error', reject)
      }))
    /* v8 ignore stop */
    return await upgrade(plainSocket, this.config)
  }

  /**
   * The one pre-protocol read: the single-byte SSL reply on the plain socket,
   * before any reader pump is attached to it.
   */
  private readPlainBytes(signal: AbortSignal, socket: MimicSocket): Promise<Buffer> {
    return new Promise<Buffer>((resolve) => {
      let settled = false
      const finish = (bytes: Buffer): void => {
        // v8 ignore next -- finish removes its own listeners, so a second event cannot reach it; the guard protects the identity.
        if (settled) return
        settled = true
        socket.off('data', onData)
        socket.off('close', onClose)
        signal.removeEventListener('abort', onAbort)
        resolve(bytes)
      }
      const onData = (data: Buffer): void => {
        finish(data)
      }
      const onClose = (): void => {
        finish(Buffer.alloc(0))
      }
      const onAbort = (): void => {
        finish(Buffer.alloc(0))
      }
      socket.once('data', onData)
      socket.once('close', onClose)
      if (signal.aborted) {
        finish(Buffer.alloc(0))
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  /** Routes every chunk of the session socket into the reader exactly once. */
  private pumpSocket(socket: MimicSocket): void {
    socket.on('data', (chunk: Buffer) => {
      this.reader.push(chunk)
      this.wakeWaiters()
    })
    socket.on('error', (error: Error) => {
      this.recordFailure(this.mapTransportError(error))
      this.wakeWaiters()
    })
    socket.on('close', () => {
      this.recordFailure(sourceUnavailable('the PostgreSQL connection closed'))
      this.wakeWaiters()
    })
  }

  private async authenticate(signal: AbortSignal): Promise<void> {
    const socket = this.socket
    // v8 ignore next -- connect assigns the socket before authenticating; the guard satisfies the invariant.
    if (socket === undefined) throw sourceUnavailable('the PostgreSQL client is not connected')
    socket.write(encodeStartupMessage(this.config.user, this.config.database))
    for (;;) {
      const message = await this.nextMessage(signal)
      if (message.type === 'E') throw this.authError(message)
      if (message.type === 'Z') {
        throw configurationError('the PostgreSQL source accepted the session without authentication')
      }
      if (message.type !== 'R') continue
      const code = message.payload.length >= 4 ? message.payload.readUInt32BE(0) : undefined
      if (code === 0) {
        await this.awaitReady(signal)
        return
      }
      if (code === 3) {
        socket.write(passwordMessage(this.config.password))
        continue
      }
      if (code === 5) {
        const salt = message.payload.subarray(4, 8)
        if (salt.length !== 4) throw configurationError('the MD5 authentication challenge is malformed')
        socket.write(passwordMessage(computeMd5PasswordResponse(this.config.password, this.config.user, salt)))
        continue
      }
      if (code === 10) {
        await this.authenticateScram(signal, socket, message.payload)
        continue
      }
      throw configurationError(`the PostgreSQL source requested unsupported authentication code ${String(code)}`)
    }
  }

  private async authenticateScram(signal: AbortSignal, socket: MimicSocket, authPayload: Buffer): Promise<void> {
    // The mechanism list is a cstring sequence that runs to the payload's end,
    // a NUL closing each name and one closing the list: a real server sends
    // exactly `SCRAM-SHA-256\0\0`. There is no count prefix.
    const mechanismsPayload = authPayload.subarray(4)
    const mechanisms: string[] = []
    let offset = 0
    while (offset < mechanismsPayload.length) {
      const end = mechanismsPayload.indexOf(0, offset)
      if (end < 0) throw configurationError('the SCRAM mechanism list is malformed')
      const name = mechanismsPayload.subarray(offset, end).toString('utf8')
      if (name !== '') mechanisms.push(name)
      offset = end + 1
    }
    if (!mechanisms.includes(SCRAM_MECHANISM)) {
      throw configurationError('the PostgreSQL source offers no SCRAM-SHA-256 authentication')
    }
    const clientFirst = createScramClientFirst()
    socket.write(saslInitialResponseMessage(SCRAM_MECHANISM, clientFirst.message))
    const continueMessage = await this.nextMessage(signal)
    if (continueMessage.type === 'E') throw this.authError(continueMessage)
    if (continueMessage.type !== 'R' || continueMessage.payload.length < 4 || continueMessage.payload.readUInt32BE(0) !== 11) {
      throw configurationError('the SCRAM exchange did not continue as expected')
    }
    const serverFirst = continueMessage.payload.subarray(4).toString('utf8')
    const clientFinal = computeScramClientFinal(
      clientFirst.message.slice(3),
      serverFirst,
      clientFirst.nonce,
      this.config.password,
      Buffer.from(readScramField(serverFirst, 's'), 'base64'),
      Number(readScramField(serverFirst, 'i')),
    )
    socket.write(saslResponseMessage(clientFinal.message))
    const serverFinalMessage = await this.nextMessage(signal)
    if (serverFinalMessage.type === 'E') throw this.authError(serverFinalMessage)
    if (
      serverFinalMessage.type !== 'R'
      || serverFinalMessage.payload.length < 4
      || serverFinalMessage.payload.readUInt32BE(0) !== 12
    ) {
      throw configurationError('the SCRAM exchange did not finish as expected')
    }
    verifyScramServerFinal(serverFinalMessage.payload.subarray(4).toString('utf8'), clientFinal.expectedServerSignature)
  }

  private async awaitReady(signal: AbortSignal): Promise<void> {
    for (;;) {
      const message = await this.nextMessage(signal)
      if (message.type === 'Z') return
      if (message.type === 'E') throw this.authError(message)
    }
  }

  private async nextMessage(signal: AbortSignal): Promise<BackendMessage> {
    for (;;) {
      const message = this.reader.next()
      if (message !== undefined) return message
      if (signal.aborted) {
        await this.close()
        throw mimicAbortError()
      }
      if (this.failure !== undefined) {
        const failure = this.failure
        this.failure = undefined
        await this.close()
        throw failure
      }
      const socket = this.socket
      if (socket === undefined || this.dead) {
        throw sourceUnavailable('the PostgreSQL connection closed before the statement finished')
      }
      await this.waitForActivity(signal)
    }
  }

  /** Resolves when the reader may have new bytes, the session failed, or the caller aborted. */
  private waitForActivity(signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      const wake = (): void => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }
      const onAbort = (): void => {
        wake()
      }
      signal.addEventListener('abort', onAbort, { once: true })
      this.activityWaiters.push(wake)
    })
  }

  private wakeWaiters(): void {
    const current = this.activityWaiters
    this.activityWaiters = []
    for (const wake of current) wake()
  }

  private async withConnectTimeout<T>(signal: AbortSignal, body: () => Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        void this.close()
        reject(new TaoluMimicError('SOURCE_UNAVAILABLE', 'the PostgreSQL connection attempt timed out'))
      }, this.config.connectTimeoutMs)
    })
    try {
      return await Promise.race([body(), timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      if (signal.aborted) await this.close()
    }
  }

  private recordFailure(error: TaoluMimicError): void {
    if (!this.dead && this.failure === undefined) this.failure = error
  }

  private mapTransportError(error: Error): TaoluMimicError {
    return sourceUnavailable(`the PostgreSQL connection failed: ${error.message}`)
  }

  private queryError(message: BackendMessage): TaoluMimicError {
    const parsed = parseErrorResponse(message.payload)
    if (parsed.code === '57014') {
      return new TaoluMimicError('TIMEOUT', 'the MIMIC statement timed out before completion')
    }
    return new TaoluMimicError('SOURCE_UNAVAILABLE', `the MIMIC statement failed (${parsed.code}): ${parsed.message}`)
  }

  private authError(message: BackendMessage): TaoluMimicError {
    const parsed = parseErrorResponse(message.payload)
    if (parsed.code === '28P01' || parsed.code === '28000') {
      return configurationError(`the PostgreSQL source rejected the credentials (${parsed.code})`)
    }
    return new TaoluMimicError('SOURCE_UNAVAILABLE', `the PostgreSQL source rejected the session (${parsed.code}): ${parsed.message}`)
  }

  private checkAlive(): void {
    if (this.dead) throw sourceUnavailable('the PostgreSQL client is closed')
  }
}

/** Reads one SCRAM server-first field's raw value by its key. */
function readScramField(serverFirst: string, key: string): string {
  for (const part of serverFirst.split(',')) {
    const equals = part.indexOf('=')
    if (equals > 0 && part.slice(0, equals) === key) return part.slice(equals + 1)
  }
  throw configurationError(`the SCRAM server-first message is missing ${key}`)
}

function passwordMessage(password: string): Buffer {
  return frame('p', [cstring(password)])
}

function saslInitialResponseMessage(mechanism: string, clientFirst: string): Buffer {
  const clientFirstBytes = Buffer.from(clientFirst, 'utf8')
  const body = [cstring(mechanism), Buffer.from(UInt32BEBytes(clientFirstBytes.length)), clientFirstBytes]
  return frame('p', body)
}

function saslResponseMessage(response: string): Buffer {
  return frame('p', [Buffer.from(response, 'utf8')])
}

/** Encodes the Parse step: unnamed statement, zero declared parameter types. */
export function encodeParseMessage(text: string): Buffer {
  return frame('P', [cstring(''), cstring(text), Buffer.from([0, 0])])
}

/** Encodes the Bind step: one text-format parameter list, text-format results. */
export function encodeBindMessage(values: readonly unknown[]): Buffer {
  const parts: Buffer[] = [cstring(''), cstring('')]
  parts.push(Buffer.from([0, 1, 0, 0]))
  const count = Buffer.alloc(2)
  count.writeUInt16BE(values.length)
  parts.push(count)
  for (const value of values) {
    if (value === null || value === undefined) {
      parts.push(Buffer.from([0xFF, 0xFF, 0xFF, 0xFF]))
      continue
    }
    const bytes = Buffer.from(bindValueText(value), 'utf8')
    const length = Buffer.alloc(4)
    length.writeInt32BE(bytes.length)
    parts.push(length, bytes)
  }
  parts.push(Buffer.from([0, 1, 0, 0]))
  return frame('B', parts)
}

/** One bind value as PostgreSQL's text format receives it. */
function bindValueText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  if (Array.isArray(value)) return toPgTextArray(value)
  return JSON.stringify(value)
}

/** A value list as a quoted, escaped PostgreSQL array literal for `$n::text[]`. */
function toPgTextArray(values: readonly unknown[]): string {
  const items = values.map((item) => {
    // The unquoted NULL sentinel is the array literal's null element.
    if (item === null || item === undefined) return 'NULL'
    const text = bindValueText(item)
    return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
  })
  return `{${items.join(',')}}`
}

/** Encodes the Describe step over the unnamed portal. */
export function encodeDescribePortalMessage(): Buffer {
  // The kind byte is one raw byte, not a cstring: `cstring('P')` would leave a
  // stray NUL the server reports as 08P01 "invalid message format".
  return frame('D', [Buffer.from('P', 'latin1'), cstring('')])
}

/** Encodes the Execute step over the unnamed portal, unlimited rows. */
export function encodeExecuteMessage(): Buffer {
  return frame('E', [cstring(''), Buffer.from([0, 0, 0, 0])])
}

/** Encodes the Sync step that closes one extended-query round. */
export function encodeSyncMessage(): Buffer {
  return frame('S', [])
}

/** Reads a RowDescription payload into its ordered field names. */
export function decodeRowDescription(payload: Buffer): string[] {
  if (payload.length < 2) throw sourceUnavailable('the RowDescription message is malformed')
  const count = payload.readUInt16BE(0)
  const names: string[] = []
  let offset = 2
  for (let index = 0; index < count; index += 1) {
    const end = payload.indexOf(0, offset)
    if (end < 0) throw sourceUnavailable('the RowDescription message is malformed')
    names.push(payload.subarray(offset, end).toString('utf8'))
    offset = end + 1 + 18
  }
  return names
}

/**
 * Reads a DataRow payload into a record keyed by the row description's names.
 * @param names - the field names from the RowDescription message.
 * @param payload - the DataRow payload bytes.
 * @returns the record, with absent values as `null`.
 * @throws {TaoluMimicError} `SOURCE_UNAVAILABLE` when the row's arity mismatches.
 */
export function decodeDataRow(names: readonly string[], payload: Buffer): Record<string, unknown> {
  if (payload.length < 2) throw sourceUnavailable('the DataRow message is malformed')
  const columnCount = payload.readUInt16BE(0)
  if (columnCount !== names.length) {
    throw sourceUnavailable('the PostgreSQL row arity does not match its row description')
  }
  const record: Record<string, unknown> = {}
  let offset = 2
  for (let index = 0; index < columnCount; index += 1) {
    const name = names.at(index)
    // v8 ignore next -- the arity check above guarantees one name per column; the guard satisfies the indexed-access contract.
    if (name === undefined) throw sourceUnavailable('the PostgreSQL row column has no declared name')
    const length = payload.readInt32BE(offset)
    offset += 4
    if (length < 0) {
      record[name] = null
      continue
    }
    record[name] = payload.subarray(offset, offset + length).toString('utf8')
    offset += length
  }
  return record
}

function cstring(value: string): Buffer {
  return Buffer.from(`${value}\0`, 'utf8')
}

function UInt32BEBytes(value: number): number[] {
  return [(value >>> 24) & 0xFF, (value >>> 16) & 0xFF, (value >>> 8) & 0xFF, value & 0xFF]
}

function frame(type: string, bodyParts: readonly Buffer[]): Buffer {
  const bodyLength = bodyParts.reduce((total, part) => total + part.length, 0)
  const header = Buffer.alloc(5)
  header.write(type, 0, 'ascii')
  header.writeUInt32BE(bodyLength + 4, 1)
  return Buffer.concat([header, ...bodyParts])
}

function frameWithoutType(bodyParts: readonly Buffer[]): Buffer {
  const bodyLength = bodyParts.reduce((total, part) => total + part.length, 0)
  const header = Buffer.alloc(4)
  header.writeUInt32BE(bodyLength + 4, 0)
  return Buffer.concat([header, ...bodyParts])
}

/** @returns the `SOURCE_UNAVAILABLE` error the client raises for broken sessions. */
function sourceUnavailable(message: string): TaoluMimicError {
  return new TaoluMimicError('SOURCE_UNAVAILABLE', message)
}

/** @returns the `CONFIGURATION` error the client raises for unusable settings or rejections. */
function configurationError(message: string): TaoluMimicError {
  return new TaoluMimicError('CONFIGURATION', `MIMIC database configuration is unusable: ${message}`)
}
