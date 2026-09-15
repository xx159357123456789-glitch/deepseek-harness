/**
 * Tool-surface behavior: configuration bounds, the failure-to-error mapping,
 * the output schema/value drift guard, and the model-facing render text.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertConfigBounds } from '../src/config.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { TAOLU_MR_TOOL_NAME } from '../src/constants.ts'
import { TaoluMrError } from '../src/errors.ts'
import { catalogPolicy, readCatalog } from '../src/catalog.ts'
import { presentTaoluMrCall, presentTaoluMrResult, renderResult, runCatalogSearch, valueOrThrow } from '../src/tool.ts'
import type { TaoluMrConfig } from '../src/types.ts'
import type { TaoluMrOutcome, RunCatalogSearchDeps } from '../src/tool.ts'
import type { TaoluMrResult } from '../src/wire.ts'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const UKB_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['Phenotype Code', 'Phenotype Description', 'Sex'],
    ['G6_PARKINSON', "Parkinson's disease", 'Both'],
  ],
}

const EBI_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
    ['GCST009373', 'Genetic modifiers of Parkinson\'s risk', 'Parkinson\'s disease in GBA carriers', 'Parkinson disease', '9172 European'],
  ],
}

const FINNGEN_SHEET: SheetSpec = {
  name: 'finngen_R12_manifest',
  rows: [
    ['phenocode', 'phenotype'],
    ['G6_PARKINSON', 'Parkinson disease'],
  ],
}

async function writeAllCatalogs(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-tool-'))
  roots.push(root)
  await Promise.all([
    writeFile(join(root, 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
    writeFile(join(root, 'EBI.xlsx'), buildWorkbook([EBI_SHEET])),
    writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
  ])
  return root
}

function configFor(catalogDir: string, overrides: Partial<TaoluMrConfig> = {}): TaoluMrConfig {
  return { catalogDir, maxFileBytes: 4 * 1024 * 1024, maxRows: 120_000, maxQueryChars: 200, maxMatches: 16, ...overrides }
}

function depsFor(dir: string, overrides: Partial<TaoluMrConfig> = {}): RunCatalogSearchDeps {
  const config = configFor(dir, overrides)
  return { config, readCatalog: policy => readCatalog(policy ?? catalogPolicy(config)) }
}

/** The schema literal the tool declares, mirrored from its definition. */
const OUTPUT_PROPERTIES = [
  'conclusion', 'limitations', 'matchedTotal', 'matches', 'matchesTruncated', 'metaVersion', 'queriedAt',
  'query', 'sources', 'status', 'tool',
].sort()

async function settled(query: string | undefined, dir: string, overrides: Partial<TaoluMrConfig> = {}): Promise<TaoluMrResult> {
  const outcome: TaoluMrOutcome = await runCatalogSearch(query, depsFor(dir, overrides), new AbortController().signal)
  if (outcome.kind !== 'settled') throw new Error(`expected a settled outcome, got ${outcome.kind}`)
  return outcome.result
}

describe('tool surface', () => {
  it('accepts a configuration at its ceilings and rejects every over-ceiling field', () => {
    const dir = '/tmp/unused'
    assertConfigBounds(configFor(dir, {
      maxFileBytes: CONFIG_CEILINGS.maxFileBytes,
      maxRows: CONFIG_CEILINGS.maxRows,
      maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
      maxMatches: CONFIG_CEILINGS.maxMatches,
    }))
    expect(() => { assertConfigBounds({ ...configFor(dir), maxFileBytes: 0 }) }).toThrow(/maxFileBytes must be a positive integer/)
    expect(() => { assertConfigBounds({ ...configFor(dir), maxRows: 0 }) }).toThrow(/maxRows must be a positive integer/)
    expect(() => { assertConfigBounds({ ...configFor(dir), maxQueryChars: 1.5 }) }).toThrow(/maxQueryChars/)
    expect(() => { assertConfigBounds({ ...configFor(dir), maxFileBytes: CONFIG_CEILINGS.maxFileBytes + 1 }) })
      .toThrow(/maxFileBytes must not exceed/)
    expect(() => { assertConfigBounds({ ...configFor(dir), maxMatches: CONFIG_CEILINGS.maxMatches + 1 }) })
      .toThrow(/maxMatches must not exceed/)
    expect(() => { assertConfigBounds({ ...configFor(dir), catalogDir: '   ' }) }).toThrow(/catalogDir must not be blank/)
  })

  it('maps a failure outcome to the thrown stable error', () => {
    expect(() => valueOrThrow({ kind: 'failure', code: 'INVALID_INPUT', message: 'the query must be at most 5 characters' }))
      .toThrow(TaoluMrError)
    try {
      valueOrThrow({ kind: 'failure', code: 'SOURCE_MISSING', message: 'missing' })
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluMrError).code).toBe('SOURCE_MISSING')
      expect((error as TaoluMrError).name).toBe('TaoluMrError')
    }
  })

  it('carries every schema property on every status value, and nothing else', async () => {
    const dir = await writeAllCatalogs()
    for (const query of ['parkinson', 'zzznothere', '帕金森病', undefined] as const) {
      const value = await settled(query, dir)
      expect(Object.keys(value).sort()).toEqual(OUTPUT_PROPERTIES)
      expect(value.tool).toBe(TAOLU_MR_TOOL_NAME)
      expect(value.metaVersion).toBe(1)
      expect(value.queriedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    }
  })

  it('renders the search time, per-file SHA-256, provenance, and boundary statement', async () => {
    const dir = await writeAllCatalogs()
    const value = await settled('parkinson', dir)
    const text = renderResult(value)
    expect(text).toContain(`Searched at ${value.queriedAt}`)
    for (const source of value.sources) {
      expect(text).toContain(`sha256 ${source.sha256}`)
      expect(text).toContain(`modified ${source.modifiedAt}`)
    }
    expect(text).toContain('EBI.xlsx ebi-250523 row 2')
    expect(text).toContain('license: unknown')
    expect(text).toContain('sample size: 9172')
    expect(text).toContain('population: 9172 European')
    expect(text).toContain('not evidence that usable instrumental variables exist')
  })

  it('presents the pending call by query and the completed call by conclusion', async () => {
    const dir = await writeAllCatalogs()
    expect(presentTaoluMrCall({ query: 'Parkinson' }).title).toBe('Parkinson')
    expect(presentTaoluMrCall({ query: undefined }).title).toBe('MR outcome catalogs')
    const value = await settled('parkinson', dir)
    const completed: ToolResult = {
      content: [{ type: 'text', text: renderResult(value) }],
      isError: false,
      meta: value,
    }
    const view = presentTaoluMrResult({ query: 'parkinson' }, completed)
    expect(view?.title).toBe(value.conclusion)
    // A foreign or failed payload renders no card rather than guessing one.
    const failed: ToolResult = { content: [], isError: true }
    const foreign: ToolResult = { content: [], isError: false, meta: { tool: 'other' } }
    expect(presentTaoluMrResult({ query: 'parkinson' }, failed)).toBeUndefined()
    expect(presentTaoluMrResult({ query: 'parkinson' }, foreign)).toBeUndefined()
  })
})
