/**
 * The .science package roundtrip contract: export of fake events and fake
 * artifacts imports back with identical fields, the manifest digests match
 * SHA-256 of the content, and every invalid shape is refused with its stable
 * code.
 */

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SCIENCE_PACKAGE_VERSION } from '../src/constants.ts'
import { exportSciencePackage, importSciencePackage } from '../src/format.ts'
import { SciencePackageError } from '../src/errors.ts'
import type { ScienceArtifactFile, ScienceEvent, ScienceToolCall } from '../src/types.ts'

const EVENTS: ScienceEvent[] = [
  { kind: 'user_message', at: '2026-01-01T00:00:00.000Z', summary: 'asked about GBD screening', detail: { locale: 'zh' } },
  { kind: 'assistant_message', at: '2026-01-01T00:01:00.000Z', summary: 'proposed cohort route' },
]

const TOOL_CALLS: ScienceToolCall[] = [
  { name: 'taolu_gbd_availability', at: '2026-01-01T00:02:00.000Z', args: { topic: 'diabetes' }, resultSummary: 'available' },
]

const ARTIFACTS: ScienceArtifactFile[] = [
  { path: 'reports/plan.md', content: '# plan\n\nGBD route.' },
  { path: 'data/notes.txt', content: '多字节内容：糖尿病队列' },
]

describe('exportSciencePackage → importSciencePackage roundtrip', () => {
  it('preserves every field through export and import', () => {
    const json = exportSciencePackage(EVENTS, ARTIFACTS, { title: 'demo', tools: TOOL_CALLS, provenance: [] })
    const pkg = importSciencePackage(json)
    expect(pkg.version).toBe(SCIENCE_PACKAGE_VERSION)
    expect(pkg.title).toBe('demo')
    expect(pkg.createdAt).toBe(JSON.parse(json).createdAt as string)
    expect(pkg.events).toEqual(EVENTS)
    expect(pkg.tools).toEqual(TOOL_CALLS)
    expect(pkg.provenance).toEqual([])
    expect(pkg.artifacts.map(a => a.path)).toEqual(ARTIFACTS.map(a => a.path))
    expect(pkg.artifacts.map(a => a.bytes)).toEqual(ARTIFACTS.map(a => Buffer.byteLength(a.content, 'utf8')))
    for (const [i, artifact] of pkg.artifacts.entries()) {
      expect(artifact.sha256).toBe(createHash('sha256').update(Buffer.from(ARTIFACTS[i]!.content, 'utf8')).digest('hex'))
    }
  })

  it('defaults title, tools, and provenance when omitted', () => {
    const pkg = importSciencePackage(exportSciencePackage([], []))
    expect(pkg.events).toEqual([])
    expect(pkg.tools).toEqual([])
    expect(pkg.artifacts).toEqual([])
    expect(pkg.provenance).toEqual([])
    expect(pkg.title).toMatch(/^science-session-/)
  })
})

describe('importSciencePackage validation', () => {
  it('refuses another format version with UNSUPPORTED_VERSION', () => {
    const json = JSON.stringify({ ...JSON.parse(exportSciencePackage([], [])), version: 2 })
    try {
      importSciencePackage(json)
      expect.unreachable('version 2 must fail')
    } catch (error) {
      expect(error).toBeInstanceOf(SciencePackageError)
      expect((error as SciencePackageError).code).toBe('UNSUPPORTED_VERSION')
    }
  })

  it('refuses non-JSON text with INVALID_INPUT', () => {
    expect(() => importSciencePackage('not json')).toThrow(SciencePackageError)
    try {
      importSciencePackage('not json')
    } catch (error) {
      expect((error as SciencePackageError).code).toBe('INVALID_INPUT')
    }
  })

  it('refuses a missing array field with INVALID_INPUT', () => {
    const pkg = JSON.parse(exportSciencePackage([], [])) as Record<string, unknown>
    delete pkg.artifacts
    try {
      importSciencePackage(JSON.stringify(pkg))
      expect.unreachable('missing artifacts must fail')
    } catch (error) {
      expect((error as SciencePackageError).code).toBe('INVALID_INPUT')
      expect((error as SciencePackageError).message).toContain('artifacts')
    }
  })

  it('refuses a malformed artifact entry with INVALID_INPUT', () => {
    const pkg = JSON.parse(exportSciencePackage([], [])) as Record<string, unknown>
    pkg.artifacts = [{ path: 'x.md' }]
    try {
      importSciencePackage(JSON.stringify(pkg))
      expect.unreachable('incomplete artifact entry must fail')
    } catch (error) {
      expect((error as SciencePackageError).code).toBe('INVALID_INPUT')
    }
  })
})
