/**
 * REAL Loader composition: a test-only `cordis.yml` names this package the way
 * a deployment row does, the vendored Loader mounts it, and the composed tree
 * carries the tool and the projection. Disposal removes the tool, which is what
 * an unloaded plugin must do.
 *
 * The index is a small fixture written to a temp directory, so this spec
 * exercises composition, registration, one real tool call, and teardown against
 * a real JSONL file rather than against a stubbed reader.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { TAOLU_GEO_DATASET_TOOL_NAME } from '../src/constants.ts'
import * as TaoluGeoDatasets from '../src/index.ts'
import { geoDatasetResultMeta } from '../src/tool.ts'
import { curatedLine, writeCuratedLibrary } from './fixtures/curated.ts'
import { geoRecord, writeLibrary } from './fixtures/library.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A fresh temporary directory this spec owns. */
async function tempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

/** Three datasets, one of which no query reaches. */
async function fixtureLibrary(): Promise<string> {
  return writeLibrary(await tempDir('dsh-geo-index-'), [
    geoRecord({
      gse: 'GSE100',
      disease: '非小细胞肺癌',
      diseaseKeywords: ['非小细胞肺癌'],
      species: ['人'],
      tissue: '肺组织',
      tumorType: '肿瘤',
      seqType: ['转录组'],
      seqTech: '芯片',
      hasClinical: true,
      groups: '肺癌：3例患者，2例对照',
      geoLink: 'geo-100',
      geo2rLink: 'geo2r-100',
      pubmedLink: 'pubmed-100',
    }),
    geoRecord({
      gse: 'GSE200',
      disease: '某某综合征',
      diseaseKeywords: ['某某综合征'],
      species: [],
      tissue: '血液',
      tumorType: '非肿瘤',
      seqType: ['空间转录组'],
      seqTech: '芯片',
      groups: '某某综合征：2例患者',
    }),
  ])
}

/**
 * Mount one composition through the vendored Loader.
 * @param libraryPath - the fixture index the plugin configuration names.
 * @param overrides - configuration lines a spec wants to replace.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(
  libraryPath: string,
  overrides: Record<string, number | string> = {},
): Promise<Context> {
  const root = await tempDir('dsh-geo-composition-')
  const configPath = join(root, 'cordis.yml')
  const config = {
    libraryPath,
    maxLibraryBytes: 201_326_592,
    maxRecords: 200_000,
    maxTerms: 8,
    maxTermChars: 64,
    maxMatches: 50,
    cacheTtlMs: 3_600_000,
    ...overrides,
  }
  const lines = [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-geo-datasets'",
    '  config:',
    ...Object.entries(config).map(([key, value]) => `    ${key}: ${JSON.stringify(value)}`),
    '',
  ]
  await writeFile(configPath, lines.join('\n'))

  context = new Context()
  context.baseUrl = `${pathToFileURL(root).href}/`
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-session', SessionStore],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-geo-datasets', TaoluGeoDatasets],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

/** Execute one call through the composed registry. */
async function call(
  loaded: Context,
  callId: string,
  args: Record<string, unknown>,
): Promise<Awaited<ReturnType<Context['tools']['execute']>>> {
  return await loaded.tools.execute({
    callId: ToolCallId(callId),
    name: TAOLU_GEO_DATASET_TOOL_NAME,
    arguments: args,
    signal: new AbortController().signal,
  })
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the tool and the projection', async () => {
    const loaded = await loadComposition(await fixtureLibrary())

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_GEO_DATASET_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluGeoDatasets).toMatchObject({
      tool: TAOLU_GEO_DATASET_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluGeoDatasets).toBe(false)
    expect(typeof TaoluGeoDatasets.apply).toBe('function')
    expect(TaoluGeoDatasets.name).toBe('taolu-geo-datasets')
  })

  it('answers one query that matches and one that does not, each with provenance', async () => {
    const libraryPath = await fixtureLibrary()
    const loaded = await loadComposition(libraryPath)

    const matched = await call(loaded, 'geo-match', { diseaseTerms: ['非小细胞肺癌'], species: '人' })
    expect(matched.isError).toBe(false)
    const meta = geoDatasetResultMeta(matched.meta)
    expect(meta?.status).toBe('matches')
    expect(meta?.datasets.map(dataset => dataset.gse)).toEqual(['GSE100'])
    expect(meta?.datasets[0]?.groups).toBe('肺癌：3例患者，2例对照')
    expect(meta?.provenance.path).toBe(libraryPath)
    expect(meta?.provenance.sha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(meta?.provenance.recordsRead).toBe(2)
    expect(matched.content[0]).toMatchObject({ type: 'text' })

    const unmatched = await call(loaded, 'geo-none', { diseaseTerms: ['完全不存在的疾病'] })
    expect(unmatched.isError).toBe(false)
    expect(geoDatasetResultMeta(unmatched.meta)).toMatchObject({
      status: 'no_match',
      datasets: [],
      totalMatched: 0,
      provenance: { path: libraryPath },
    })
  })

  it('reports a filter that excludes everything as a no_match, not a failure', async () => {
    const loaded = await loadComposition(await fixtureLibrary())

    const executed = await call(loaded, 'geo-filtered', { diseaseTerms: ['非小细胞肺癌'], tumorType: '非肿瘤' })

    expect(executed.isError).toBe(false)
    expect(geoDatasetResultMeta(executed.meta)?.status).toBe('no_match')
    expect(geoDatasetResultMeta(executed.meta)?.terms).toEqual([{ term: '非小细胞肺癌', matched: 0 }])
  })

  it('fails one malformed call through the composed registry', async () => {
    const loaded = await loadComposition(await fixtureLibrary())

    const executed = await call(loaded, 'geo-invalid', { diseaseTerms: [] })

    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toEqual({ name: 'TaoluGeoDatasetError', code: 'INVALID_INPUT' })
    expect(executed.meta).toBeUndefined()
  })

  it('fails a call whose configured index is missing', async () => {
    const dir = await tempDir('dsh-geo-absent-')
    const loaded = await loadComposition(join(dir, 'absent.jsonl'))

    const executed = await call(loaded, 'geo-missing', { diseaseTerms: ['非小细胞肺癌'] })

    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toEqual({ name: 'TaoluGeoDatasetError', code: 'SOURCE_MISSING' })
  })

  it('refuses activation for a configuration over a ceiling', async () => {
    await expect(loadComposition(await fixtureLibrary(), { maxMatches: 500 }))
      .rejects.toThrow(/maxMatches must be a positive integer no greater than 200/u)
  })

  it('merges a curated library ahead of the index when the row enables it', async () => {
    const libraryPath = await fixtureLibrary()
    const curatedPath = await writeCuratedLibrary(await tempDir('dsh-geo-curated-'), [
      curatedLine({ gse: 'GSE900', diseases: ['非小细胞肺癌'], groups: '精选：非小细胞肺癌', species: '人' }),
    ])
    const loaded = await loadComposition(libraryPath, { curatedPath, maxCuratedBytes: 1_048_576 })

    const executed = await call(loaded, 'geo-curated', { diseaseTerms: ['非小细胞肺癌'] })

    expect(executed.isError).toBe(false)
    const meta = geoDatasetResultMeta(executed.meta)
    expect(meta?.datasets.map(dataset => dataset.gse)).toEqual(['GSE900', 'GSE100'])
    expect(meta?.totalMatched).toBe(2)
    expect(meta?.curatedSource).toMatchObject({
      path: curatedPath,
      recordsRead: 1,
      skippedLines: 0,
      sourceTruncated: false,
      curatedMatches: 1,
    })
    expect(meta?.curatedSource?.sha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(executed.content[0]).toMatchObject({ type: 'text' })
  })

  it('reports a configured curated file that cannot be read by name', async () => {
    const libraryPath = await fixtureLibrary()
    const loaded = await loadComposition(libraryPath, {
      curatedPath: 'D:/absent/curated-library.jsonl',
      maxCuratedBytes: 1_048_576,
    })

    const executed = await call(loaded, 'geo-curated-missing', { diseaseTerms: ['非小细胞肺癌'] })

    expect(executed.isError).toBe(true)
    expect(executed.error?.message).toContain('curated')
    expect(executed.error?.message).toContain('D:/absent/curated-library.jsonl')
    expect(executed.meta).toBeUndefined()
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition(await fixtureLibrary())
    expect(loaded.tools.get(TAOLU_GEO_DATASET_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools

    await loaded.fiber.dispose()
    context = undefined

    expect(tools.get(TAOLU_GEO_DATASET_TOOL_NAME)).toBeUndefined()
  })
})
