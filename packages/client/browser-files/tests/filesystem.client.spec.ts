/** Bounded browser I/O and new-report commit behavior without allocating raw sequencing files. */
import { describe, expect, it, vi } from 'vitest'
import { executeLocalOperation, freshExportName, type LocalDirectoryHandle, type LocalFileHandle, type LocalWriter } from '../src/client/filesystem.ts'
import type { BrowserFileLimits } from '../src/types.ts'
import { browserPathParts } from '../src/protocol.ts'

const limits: BrowserFileLimits = { maxReadBytes: 65536, maxWriteBytes: 1048576, maxEntries: 2, maxPathChars: 1024, requestTimeoutMs: 120000 }
const name = 'report-12345678-1234-4234-9234-123456789abc.md'
function fixture() {
  const slice = vi.fn(() => new Blob(['ACGT']))
  const file = { size: 10 * 1024 ** 3, lastModified: 100, slice }
  const writer: LocalWriter = { write: vi.fn(async () => {}), close: vi.fn(async () => {}), abort: vi.fn(async () => {}) }
  const handle: LocalFileHandle = { kind: 'file', name: 'reads.fastq', getFile: vi.fn(async () => file), createWritable: vi.fn(async () => writer) }
  const root: LocalDirectoryHandle = {
    kind: 'directory', name: 'selected', queryPermission: vi.fn(async () => 'granted' as const),
    getDirectoryHandle: vi.fn(async () => root), getFileHandle: vi.fn(async () => handle),
    async *entries() { yield ['reads.fastq', handle]; yield ['notes.txt', { ...handle, name: 'notes.txt' }]; yield ['extra.txt', { ...handle, name: 'extra.txt' }] },
  }
  return { root, handle, writer, file, slice }
}

describe('browser-local filesystem executor', () => {
  it('reads only the requested window of a fake 10GB file', async () => {
    const f = fixture()
    const result = await executeLocalOperation(f.root, { kind: 'read', path: 'reads.fastq', offset: 1024, length: 4, encoding: 'utf8' }, limits, () => {})
    expect(f.slice).toHaveBeenCalledExactlyOnceWith(1024, 1028)
    expect(result).toEqual({ kind: 'read', path: 'reads.fastq', size: 10 * 1024 ** 3, modifiedAt: 100, offset: 1024, bytes: 4, nextOffset: 1028, eof: false, encoding: 'utf8', content: 'ACGT' })
  })

  it('bounds one directory level and reports omitted entries', async () => {
    const f = fixture()
    const result = await executeLocalOperation(f.root, { kind: 'list', path: '' }, limits, () => {})
    expect(result).toMatchObject({ kind: 'list', entries: [{ name: 'reads.fastq' }, { name: 'notes.txt' }], truncated: true })
  })

  it('rejects traversal and over-bound reads before touching a handle', async () => {
    const f = fixture()
    expect(() => browserPathParts('../private', 1024)).toThrow()
    await expect(executeLocalOperation(f.root, { kind: 'read', path: 'reads.fastq', offset: 0, length: 65537, encoding: 'base64' }, limits, () => {})).rejects.toThrow()
    expect(f.root.queryPermission).not.toHaveBeenCalled()
  })

  it('refuses a destination already observed to exist', async () => {
    const f = fixture()
    await expect(executeLocalOperation(f.root, { kind: 'write', name: 'report.md', text: 'report' }, limits, () => {}, name)).rejects.toMatchObject({ code: 'TARGET_EXISTS' })
    expect(f.handle.createWritable).not.toHaveBeenCalled()
  })

  it('uses a fresh basename and reports success only after writer close', async () => {
    const f = fixture()
    vi.mocked(f.root.getFileHandle).mockImplementation(async (_name, options) => {
      if (!options?.create) throw new DOMException('absent', 'NotFoundError')
      return { ...f.handle, getFile: async () => ({ ...f.file, size: 0 }) }
    })
    const closing = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    vi.mocked(f.writer.close).mockImplementation(async () => { started.resolve(); await closing.promise })
    let settled = false
    const operation = executeLocalOperation(f.root, { kind: 'write', name: 'report.md', text: '结果' }, limits, () => {}, name).then((value) => { settled = true; return value })
    await started.promise
    expect(settled).toBe(false)
    closing.resolve()
    expect(await operation).toEqual({ kind: 'write', name, bytes: 6 })
    expect(f.handle.createWritable).toHaveBeenCalledExactlyOnceWith({ keepExistingData: true, mode: 'exclusive' })
    expect(freshExportName('report.md', '12345678-1234-4234-9234-123456789abc')).toBe(name)
  })

  it('aborts an uncommitted writer after revocation instead of closing it', async () => {
    const f = fixture()
    vi.mocked(f.root.getFileHandle).mockImplementation(async (_name, options) => {
      if (!options?.create) throw new DOMException('absent', 'NotFoundError')
      return { ...f.handle, getFile: async () => ({ ...f.file, size: 0 }) }
    })
    const writing = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    vi.mocked(f.writer.write).mockImplementation(async () => { writing.resolve(); await release.promise })
    const signal = new AbortController()
    const operation = executeLocalOperation(f.root, { kind: 'write', name: 'report.md', text: 'report' }, limits, () => { signal.signal.throwIfAborted() }, name)
    const rejected = expect(operation).rejects.toThrow('revoked')
    await writing.promise
    signal.abort(new Error('revoked'))
    release.resolve()
    await rejected
    expect(f.writer.abort).toHaveBeenCalledOnce()
    expect(f.writer.close).not.toHaveBeenCalled()
  })
})
