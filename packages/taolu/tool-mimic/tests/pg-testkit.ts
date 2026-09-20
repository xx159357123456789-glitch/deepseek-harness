/**
 * Shared PostgreSQL wire testkit: message framing, backend-message builders,
 * and a scripted server attachable to any duplex, including a real TCP socket.
 */

import { Duplex } from 'node:stream'

/** One client protocol message the scripted server received. */
export interface ReceivedMessage {
  type: string
  payload: Buffer
}

/** A scripted server side of one conversation. */
export interface ScriptedPg {
  /** Every complete protocol message the client wrote, in order. */
  received: ReceivedMessage[]
  /** Every raw chunk the client wrote, in order. */
  written: Buffer[]
}

/**
 * Creates an in-memory scripted server: the returned socket's `write` side
 * feeds the parser, and `send` pushes backend bytes to the socket's reader.
 */
export function createScriptedPg(
  handle: (message: ReceivedMessage, api: { send: (buffers: Buffer[]) => void }) => void,
): { socket: Duplex } & ScriptedPg {
  const received: ReceivedMessage[] = []
  const written: Buffer[] = []
  let pending: Buffer = Buffer.alloc(0)
  const api = {
    send: (buffers: Buffer[]): void => {
      socket.push(Buffer.concat(buffers))
    },
  }
  const drain = (): void => {
    drainPending(pending, received, handle, api, (next) => {
      pending = next
    })
  }
  const socket: Duplex = new Duplex({
    read(): void {},
    write(chunk: Buffer, _encoding, callback): void {
      const buffer = Buffer.from(chunk)
      written.push(buffer)
      pending = Buffer.concat([pending, buffer])
      drain()
      callback()
    },
  })
  return { socket, received, written }
}

/**
 * Attaches the script parser to a real connected socket (such as a TCP peer):
 * inbound bytes feed the parser, and `send` writes backend bytes to the peer.
 */
export function attachScriptedTcp(
  socket: Duplex,
  handle: (message: ReceivedMessage, api: { send: (buffers: Buffer[]) => void }) => void,
): ScriptedPg {
  const received: ReceivedMessage[] = []
  const written: Buffer[] = []
  let pending: Buffer = Buffer.alloc(0)
  const api = {
    send: (buffers: Buffer[]): void => {
      socket.write(Buffer.concat(buffers))
    },
  }
  socket.on('data', (chunk: Buffer) => {
    written.push(Buffer.from(chunk))
    pending = Buffer.concat([pending, chunk])
    drainPending(pending, received, handle, api, (next) => {
      pending = next
    })
  })
  return { received, written }
}

/** Shared frame walker: yields complete messages from `pending` in order. */
function drainPending(
  pending: Buffer,
  received: ReceivedMessage[],
  handle: (message: ReceivedMessage, api: { send: (buffers: Buffer[]) => void }) => void,
  api: { send: (buffers: Buffer[]) => void },
  setPending: (next: Buffer) => void,
): void {
  for (;;) {
    if (pending.length < 1) return
    const first = pending.at(0)!
    if (first >= 0x21 && first <= 0x7E) {
      // A framed protocol message: type byte plus a self-including length.
      if (pending.length < 5) return
      const length = pending.readUInt32BE(1)
      if (pending.length < length + 1) return
      const payload = Buffer.from(pending.subarray(5, length + 1))
      pending = Buffer.from(pending.subarray(length + 1))
      setPending(pending)
      const message: ReceivedMessage = { type: String.fromCharCode(first), payload }
      received.push(message)
      handle(message, api)
      continue
    }
    // The frameless startup message: a bare length prefix.
    if (pending.length < 4) return
    const length = pending.readUInt32BE(0)
    if (pending.length < length) return
    const payload = Buffer.from(pending.subarray(4, length))
    pending = Buffer.from(pending.subarray(length))
    setPending(pending)
    const message: ReceivedMessage = { type: 'startup', payload }
    received.push(message)
    handle(message, api)
  }
}

/** Frames one backend message. */
export function frame(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(5)
  header.write(type, 0, 'ascii')
  header.writeUInt32BE(payload.length + 4, 1)
  return Buffer.concat([header, payload])
}

/** An Authentication message with one code and optional extra payload bytes. */
export function auth(code: number, extra?: Buffer): Buffer {
  const payload = Buffer.alloc(4)
  payload.writeUInt32BE(code)
  return frame('R', extra === undefined ? payload : Buffer.concat([payload, extra]))
}

export function ready(): Buffer {
  return frame('Z', Buffer.from('I'))
}

/** An ErrorResponse carrying severity, code, and message fields. */
export function errorPayload(code: string, message: string): Buffer {
  const fields: Buffer[] = []
  for (const [tag, value] of [['S', 'FATAL'], ['C', code], ['M', message]] as const) {
    fields.push(Buffer.from(tag), Buffer.from(`${value}\0`, 'utf8'))
  }
  fields.push(Buffer.from([0]))
  return frame('E', Buffer.concat(fields))
}

/** A RowDescription naming its fields in order. */
export function rowDescription(names: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from([0, names.length])]
  for (const name of names) {
    parts.push(Buffer.from(`${name}\0`, 'utf8'), Buffer.alloc(18))
  }
  return frame('T', Buffer.concat(parts))
}

/** A DataRow over the given values; `null` encodes an absent column. */
export function dataRow(values: Array<string | null>): Buffer {
  const parts: Buffer[] = [Buffer.from([0, values.length])]
  for (const value of values) {
    if (value === null) {
      parts.push(Buffer.from([0xFF, 0xFF, 0xFF, 0xFF]))
      continue
    }
    const bytes = Buffer.from(value, 'utf8')
    const length = Buffer.alloc(4)
    length.writeInt32BE(bytes.length)
    parts.push(length, bytes)
  }
  return frame('D', Buffer.concat(parts))
}

/** Parses the client's writes, including the frameless startup message. */
export function decodeClientMessages(chunks: readonly Buffer[]): ReceivedMessage[] {
  let pending = Buffer.alloc(0)
  const messages: ReceivedMessage[] = []
  for (const chunk of chunks) pending = Buffer.concat([pending, chunk])
  for (;;) {
    if (pending.length < 1) return messages
    const first = pending.at(0)!
    if (first >= 0x21 && first <= 0x7E) {
      if (pending.length < 5) return messages
      const length = pending.readUInt32BE(1)
      if (pending.length < length + 1) return messages
      messages.push({ type: String.fromCharCode(first), payload: Buffer.from(pending.subarray(5, length + 1)) })
      pending = Buffer.from(pending.subarray(length + 1))
      continue
    }
    if (pending.length < 4) return messages
    const length = pending.readUInt32BE(0)
    if (pending.length < length) return messages
    messages.push({ type: 'startup', payload: Buffer.from(pending.subarray(4, length)) })
    pending = Buffer.from(pending.subarray(length))
  }
}

/** @returns the client's first SCRAM round parsed out of a SASLInitialResponse. */
export function parseSaslInitial(payload: Buffer): { mechanism: string; clientFirst: string } {
  const mechanismEnd = payload.indexOf(0)
  return {
    mechanism: payload.subarray(0, mechanismEnd).toString('utf8'),
    clientFirst: payload.subarray(mechanismEnd + 5).toString('utf8'),
  }
}
