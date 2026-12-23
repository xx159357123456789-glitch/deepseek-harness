/** Browser-only handle traversal and bounded I/O; never resolves a path on the server. */
import { BrowserFileProtocolError, browserPathParts, validateBrowserOperation } from '../protocol.ts'
import type { BrowserFileLimits, BrowserFileOperation, BrowserFileValue } from '../types.ts'

/** File metadata and byte slicing required from a browser File. */
export interface LocalFile {
  readonly size: number
  readonly lastModified: number
  slice(start: number, end: number): Blob
}
/** A transactional browser writer; close is the commit point. */
export interface LocalWriter {
  write(data: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}
/** Narrow browser file handle, kept outside serializable state. */
export interface LocalFileHandle {
  readonly kind: 'file'
  readonly name: string
  getFile(): Promise<LocalFile>
  createWritable(options: { keepExistingData: boolean; mode: 'exclusive' }): Promise<LocalWriter>
}
/** Narrow directory handle; permission is checked again before each operation. */
export interface LocalDirectoryHandle {
  readonly kind: 'directory'
  readonly name: string
  queryPermission(options: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>
  getDirectoryHandle(name: string): Promise<LocalDirectoryHandle>
  getFileHandle(name: string, options?: { create: boolean }): Promise<LocalFileHandle>
  entries(): AsyncIterableIterator<[string, LocalDirectoryHandle | LocalFileHandle]>
}
/** File picker that must be invoked directly from a human click. */
export type LocalDirectoryPicker = (options: { mode: 'read' | 'readwrite' }) => Promise<LocalDirectoryHandle>

/**
 * Give every export a fresh name instead of targeting a pre-existing report.
 * @param requested - Validated report basename.
 * @param nonce - Fresh cryptographic nonce, injected by the runtime.
 * @returns The exact basename shown in the operation confirmation.
 */
export function freshExportName(requested: string, nonce: string): string {
  const dot = requested.lastIndexOf('.')
  return `${requested.slice(0, dot)}-${nonce}${requested.slice(dot)}`
}

/** Convert a bounded binary window without spreading an unbounded array onto the JS stack. */
function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}

/** Traverse only validated children of the selected handle. */
async function directory(root: LocalDirectoryHandle, parts: readonly string[], check: () => void): Promise<LocalDirectoryHandle> {
  let current = root
  for (const part of parts) {
    check()
    current = await current.getDirectoryHandle(part)
    check()
  }
  return current
}

/**
 * Perform one owner-approved operation using its original browser directory handle.
 * @param root - Directory selected by this browser, never reconstructed from a path string.
 * @param operation - Host-bounded operation approved by the human.
 * @param limits - Deployment limits, checked again in this browser.
 * @param check - Throws after revocation, cancellation, or connection loss.
 * @param exportName - Exact fresh write target shown in the confirmation; absent for reads/listings.
 * @returns Actual I/O evidence, only after the operation finishes.
 */
export async function executeLocalOperation(
  root: LocalDirectoryHandle,
  operation: BrowserFileOperation,
  limits: BrowserFileLimits,
  check: () => void,
  exportName?: string,
): Promise<BrowserFileValue> {
  validateBrowserOperation(operation, limits)
  check()
  const permission = await root.queryPermission({ mode: operation.kind === 'write' ? 'readwrite' : 'read' })
  check()
  if (permission !== 'granted') throw new BrowserFileProtocolError('PERMISSION_REVOKED', 'Authorize the local directory again in this browser.')

  if (operation.kind === 'list') {
    const target = await directory(root, browserPathParts(operation.path, limits.maxPathChars, true), check)
    const entries: Extract<BrowserFileValue, { kind: 'list' }>['entries'] = []
    let truncated = false
    for await (const [name, handle] of target.entries()) {
      check()
      if (entries.length >= limits.maxEntries) { truncated = true; break }
      browserPathParts(name, limits.maxPathChars)
      const size = handle.kind === 'file' ? (await handle.getFile()).size : null
      check()
      entries.push({ name, kind: handle.kind, size })
    }
    return { kind: 'list', path: operation.path, entries, truncated }
  }

  if (operation.kind === 'read') {
    const parts = browserPathParts(operation.path, limits.maxPathChars)
    const name = parts.pop()!
    const target = await directory(root, parts, check)
    check()
    const handle = await target.getFileHandle(name)
    check()
    const file = await handle.getFile()
    check()
    const bytes = new Uint8Array(await file.slice(operation.offset, operation.offset + operation.length).arrayBuffer())
    check()
    if (bytes.byteLength > operation.length) throw new BrowserFileProtocolError('READ_BOUND', 'The browser returned more bytes than requested.')
    let content: string
    if (operation.encoding === 'base64') content = base64(bytes)
    else {
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch (_invalidUtf8Window) {
        throw new BrowserFileProtocolError('NOT_UTF8', 'This byte window is binary or splits a UTF-8 character; request base64 or adjust the byte window.')
      }
    }
    const nextOffset = operation.offset + bytes.byteLength
    return { kind: 'read', path: operation.path, size: file.size, modifiedAt: file.lastModified, offset: operation.offset, bytes: bytes.byteLength, nextOffset, eof: nextOffset >= file.size, encoding: operation.encoding, content }
  }

  if (exportName === undefined) throw new BrowserFileProtocolError('WRITE_NAME', 'A fresh confirmed export basename is required.')
  validateBrowserOperation({ ...operation, name: exportName }, limits)
  check()
  try {
    await root.getFileHandle(exportName, { create: false })
    throw new BrowserFileProtocolError('TARGET_EXISTS', operation.kind === 'write'
      ? 'The export target already exists; no existing file was opened for writing.'
      : 'A file with that name already exists; the ordinary write never replaces an existing file.')
  } catch (error) {
    if (typeof error !== 'object' || error === null || !('name' in error) || error.name !== 'NotFoundError') throw error
  }
  check()
  const handle = await root.getFileHandle(exportName, { create: true })
  check()
  // FSA lacks portable atomic create-new. Fresh random names and the preflight avoid deliberate clobbering;
  // an external filesystem writer racing this transaction is outside the browser's exclusive-writer guarantee.
  const existing = await handle.getFile()
  check()
  if (existing.size !== 0) throw new BrowserFileProtocolError('TARGET_EXISTS', 'The newly selected export target contains data; refusing to replace it.')
  let writer: LocalWriter | undefined
  let committed = false
  try {
    writer = await handle.createWritable({ keepExistingData: true, mode: 'exclusive' })
    check()
    const bytes = new TextEncoder().encode(operation.text)
    await writer.write(bytes)
    check()
    await writer.close()
    committed = true
    return { kind: 'write', name: exportName, bytes: bytes.byteLength }
  } finally {
    if (writer !== undefined && !committed) {
      try { await writer.abort() }
      catch (_writerAlreadyClosedOrUnavailable) { /* The failed write remains a failure; a committed file cannot be rolled back. */ }
    }
  }
}
