/** Browser-relative path and payload checks shared by both sides of the file-operation wire. */
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { BrowserFileLimits, BrowserFileOperation } from './types.ts'

/** A rejected request or unsupported local operation. */
export class BrowserFileProtocolError extends Error {
  /** @param code - Stable failure code. @param message - Safe correction-oriented detail. */
  constructor(readonly code: string, message: string) { super(message); this.name = 'BrowserFileProtocolError' }
}

/**
 * Parse a relative path without resolving it against any host filesystem.
 * @param path - Slash-delimited browser path.
 * @param maxChars - Deployment path-length bound.
 * @param allowRoot - Whether an empty path denotes the selected directory.
 * @returns Validated child names for handle-by-handle traversal.
 */
export function browserPathParts(path: string, maxChars: number, allowRoot = false): string[] {
  if (allowRoot && path === '') return []
  if (path.length === 0 || path.length > maxChars) {
    throw new BrowserFileProtocolError('INVALID_PATH', 'The browser-relative path is empty or exceeds its configured character cap.')
  }
  const parts = path.split('/')
  if (/[\\\u0000-\u001f<>:"|?*]/u.test(path)
    || parts.some(part => part === '' || part === '.' || part === '..')) {
    throw new BrowserFileProtocolError('INVALID_PATH', 'Use a relative path inside the authorized browser directory, without absolute paths or parent traversal.')
  }
  return parts
}

/**
 * Admit one bounded list, byte-window read, or new-text-file export.
 * @param operation - Parsed operation received from the model or wire.
 * @param limits - Deployment bounds returned with the connection.
 */
export function validateBrowserOperation(operation: BrowserFileOperation, limits: BrowserFileLimits): void {
  switch (operation.kind) {
    case 'list':
      browserPathParts(operation.path, limits.maxPathChars, true)
      return
    case 'read':
      browserPathParts(operation.path, limits.maxPathChars)
      if (!Number.isSafeInteger(operation.offset) || operation.offset < 0
        || !Number.isSafeInteger(operation.length) || operation.length < 1 || operation.length > limits.maxReadBytes
        || !Number.isSafeInteger(operation.offset + operation.length)) {
        throw new BrowserFileProtocolError('READ_BOUND', 'Read a nonnegative safe byte offset and a positive length within the configured byte-window cap.')
      }
      return
    case 'write':
    case 'workspaceWrite': {
      const parts = browserPathParts(operation.name, limits.maxPathChars)
      if (parts.length !== 1 || operation.name.startsWith('.')
        || !/\.(?:txt|md|csv|tsv|json|log)$/iu.test(operation.name)
        || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(operation.name)) {
        throw new BrowserFileProtocolError('WRITE_NAME', 'Write one new .txt, .md, .csv, .tsv, .json, or .log file; no hidden files, executable files, or directory paths.')
      }
      if (operation.text.length > limits.maxWriteBytes || new TextEncoder().encode(operation.text).byteLength > limits.maxWriteBytes) {
        throw new BrowserFileProtocolError('WRITE_BOUND', 'The UTF-8 text exceeds the configured write byte cap.')
      }
      return
    }
  }
  return assertNever(operation)
}
