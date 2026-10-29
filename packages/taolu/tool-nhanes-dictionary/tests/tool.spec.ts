/**
 * Local-mode tool behavior over the shared NHANES fixture dictionary: the
 * settled envelope (matched and no-match), the standing limitations, the
 * request bounds, and the stable failure codes the upstream reader produces.
 */

import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { runLookup, renderResult } from '../src/tool.ts'
import { nhanesMetaFromValue } from '../src/result.ts'
import type { TaoluNhanesToolConfig } from '../src/types.ts'

/** The shared fixture dictionary, the same file the gateway spec replays. */
const FIXTURE = fileURLToPath(new URL('../../nhanes-dictionary/tests/fixtures/dictionary.json', import.meta.url))

/** A local-mode configuration over the fixture dictionary. */
function config(overrides: Partial<TaoluNhanesToolConfig> = {}): TaoluNhanesToolConfig {
  return {
    gatewayUrl: '',
    dataPath: FIXTURE,
    maxFileBytes: 1024 * 1024,
    maxRecords: 20_000,
    maxQueryChars: 200,
    maxMatches: 500,
    maxFieldChars: 4_096,
    ...overrides,
  }
}

const signal = (): AbortSignal => new AbortController().signal

describe('local-mode lookup', () => {
  it('settles a matched keyword with its matches and measured structure', async () => {
    const outcome = await runLookup(' bmxbmi ', { config: config() }, signal())
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.status).toBe('completed')
    expect(outcome.result.matchCount).toBe(1)
    expect(outcome.result.matches?.[0]).toMatchObject({ variableName: 'bmxbmi', module: 'BMX_J' })
    expect(outcome.result.dictionary.recordCount).toBe(10)
    expect(outcome.result.dictionary.source.fileName).toBe('dictionary.json')
    expect(outcome.result.limitations.length).toBeGreaterThan(0)
  })

  it('counts a recurring variable name once per record and reports both rows', async () => {
    const outcome = await runLookup('bpxdiast', { config: config() }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind !== 'settled') return
    expect(outcome.result.matchCount).toBe(2)
    expect(outcome.result.matches).toHaveLength(2)
  })

  it('settles a no-match keyword as a bounded fact with the full envelope', async () => {
    const outcome = await runLookup('zzz-no-such-variable', { config: config() }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind !== 'settled') return
    expect(outcome.result.status).toBe('no_match')
    expect(outcome.result.matches).toBeUndefined()
    expect(outcome.result.conclusion).toContain('不构成该变量不存在的结论')
    expect(outcome.result.limitations.length).toBeGreaterThan(0)
  })

  it('flags matches the reported-row bound cut', async () => {
    const outcome = await runLookup('bpx', { config: config({ maxMatches: 1 }) }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind !== 'settled') return
    expect(outcome.result.matches).toHaveLength(1)
    expect(outcome.result.matchCount).toBeGreaterThan(1)
    expect(outcome.result.matchesTruncated).toBe(true)
  })

  it('rejects an empty and an over-bound keyword before reading the dictionary', async () => {
    const empty = await runLookup('   ', { config: config() }, signal())
    expect(empty).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    const long = await runLookup('x'.repeat(201), { config: config({ maxQueryChars: 200 }) }, signal())
    expect(long).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
  })

  it('keeps the upstream failure codes when the source cannot serve a lookup', async () => {
    const missing = await runLookup('bmxbmi', { config: config({ dataPath: 'Z:/absent/nhanes.json' }) }, signal())
    expect(missing).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING' })
    const malformed = await runLookup('bmxbmi', { config: config({ dataPath: fileURLToPath(import.meta.url) }) }, signal())
    expect(malformed).toMatchObject({ kind: 'failure', code: 'INVALID_DICTIONARY' })
  })
})

describe('result presentation', () => {
  it('renders the conclusion, matches, dictionary report, and limitations', async () => {
    const outcome = await runLookup('bmxbmi', { config: config() }, signal())
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    const text = renderResult(outcome.result)
    expect(text).toContain('共命中 1 个变量')
    expect(text).toContain('[BMX_J] bmxbmi')
    expect(text).toContain('sha256')
    expect(text).toContain('限制与声明')
  })

  it('projects the canonical value into the persisted envelope', async () => {
    const outcome = await runLookup('bmxbmi', { config: config() }, signal())
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    const meta = nhanesMetaFromValue(outcome.result)
    expect(meta.tool).toBe('taolu_nhanes_dictionary_lookup')
    expect(meta.metaVersion).toBe(1)
    expect(meta.status).toBe('completed')
    expect(meta.matches).toHaveLength(1)
  })
})
