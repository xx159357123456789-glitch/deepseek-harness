/**
 * The taolu-gateway routes over a real WebServer booted through the vendored
 * Loader (the REAL-composition requirement). The composition provides no
 * `connection` service at all — the endpoints' anonymous reachability is
 * structural, and any accidental fence consult would fail the boot.
 *
 * The data root is a temp directory assembled from the taolu packages' own
 * fixtures: the MR catalogs, the network-pharmacology workbooks, both cohort
 * dictionaries, the GEO dataset JSONL index, and the checked-in qa-service
 * fixture checkout. MIMIC/FAERS answer their honest 503 with the environment
 * variables unset.
 */

import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'

// Loopback fetch must not be routed through a broken system proxy.
process.env.NO_PROXY = '127.0.0.1,localhost'
process.env.no_proxy = '127.0.0.1,localhost'

import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { buildWorkbook, type SheetSpec } from '../../../taolu/tool-mr/tests/fixtures/xlsx-writer.ts'
import { charlsCsvGbk } from '../../../taolu/tool-cohort-dictionary/tests/fixtures/charls-csv.ts'
import { writeDataRoot as writeNetpharmRoot, FIXTURE_HERB } from '../../../taolu/tool-network-pharmacology/tests/fixtures/data-root.ts'
import { geoRecord, writeLibrary } from '../../../taolu/tool-geo-datasets/tests/fixtures/library.ts'
import { SERVICE_ROOT, answerPackage as scriptedAnswerPackage, loadScript } from '../../../taolu/tool-qa/tests/fixtures/service.ts'
import * as TaoluGateway from '../src/index.ts'

/** Absolute path of the checked-in NHANES dictionary fixture. */
const NHANES_FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'taolu', 'nhanes-dictionary', 'tests', 'fixtures', 'dictionary.json')

let root: string | undefined
let dataRoot: string | undefined
let context: Context | undefined
/** Extra temp roots the fixtures created outside the data root. */
const extraRoots: string[] = []

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  for (const dir of [root, dataRoot, ...extraRoots.splice(0)]) {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
  }
  root = undefined
  dataRoot = undefined
  delete process.env.MIMIC_PG_HOST
  delete process.env.FAERS_PG_HOST
})

const UKB_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['Phenotype Code', 'Phenotype Description', 'Sex'],
    ['N/A', 'README', 'N/A'],
    ['G6_PARKINSON', "Parkinson's disease", 'Both'],
    ['I9_GOUT', 'Gout', 'Both'],
  ],
}

const EBI_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry', 'agreedToCc0'],
    ['GCST009373', 'Genetic modifiers of Parkinson risk', "Parkinson's disease", 'Parkinson disease', '9172 European', 'yes'],
  ],
}

const FINNGEN_SHEET: SheetSpec = {
  name: 'finngen_R12_manifest',
  rows: [
    ['phenocode', 'phenotype'],
    ['G6_PARKINSON', 'Parkinson disease'],
  ],
}

const CLHLS_ROWS: readonly (readonly string[])[] = [
  ['Variable', 'Label'],
  ['a1', '性别'],
  ['a2', '自评健康'],
]

/** Assemble one fixture data root with everything the mounted endpoints read. */
async function fixtureDataRoot(): Promise<string> {
  dataRoot = await mkdtemp(join(tmpdir(), 'dsh-taolu-gateway-data-'))
  await mkdir(join(dataRoot, '孟德尔随机化'), { recursive: true })
  await Promise.all([
    writeFile(join(dataRoot, '孟德尔随机化', 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
    writeFile(join(dataRoot, '孟德尔随机化', 'EBI.xlsx'), buildWorkbook([EBI_SHEET])),
    writeFile(join(dataRoot, '孟德尔随机化', 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
  ])

  // The netpharm fixture writes its own temp root; its files are copied into
  // the data root under the subdirectory name the gateway derives.
  const netpharm = await writeNetpharmRoot()
  extraRoots.push(netpharm.root)
  await mkdir(join(dataRoot, '网络药理学'), { recursive: true })
  for (const entry of await readdir(netpharm.root, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await cp(join(netpharm.root, entry.name), join(dataRoot, '网络药理学', entry.name), { recursive: true })
    } else {
      await cp(join(netpharm.root, entry.name), join(dataRoot, '网络药理学', entry.name))
    }
  }

  await mkdir(join(dataRoot, 'CLHLS-CHARLS'), { recursive: true })
  await writeFile(join(dataRoot, 'CLHLS-CHARLS', 'CHARLS.csv'), charlsCsvGbk())
  await writeFile(
    join(dataRoot, 'CLHLS-CHARLS', 'CLHLS.xlsx'),
    buildWorkbook([{ name: 'Sheet1', rows: [...CLHLS_ROWS] }]),
  )

  return dataRoot
}

/** One per-disease research asset directory, in the schema the NHANES pipeline writes. */
async function researchFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-nhanes-research-'))
  extraRoots.push(dir)
  await writeFile(join(dir, 'diabetes.json'), JSON.stringify({
    provenance: { generatedAt: '2026-11-07T00:00:00.000Z', source: '云端 DuckDB v2.0.0 实查快照' },
    query: 'diabetes',
    cycles: ['99-00', '01-02'],
    availability: {
      indicators: {
        DIQ010: {
          label: '自报糖尿病',
          table_range: 'DIQ_*',
          weight_col: 'WTMEC2YR',
          cycles: { '99-00': { exists: true, nn: 9488, weight_pos: null }, '01-02': { exists: true, nn: 10468, weight_pos: null } },
          totals: { nn: 19956, weight_pos: null },
        },
      },
    },
    literature: [{
      id: 'menke-2015',
      citation: 'Menke A, et al. JAMA. 2015',
      journal: 'JAMA',
      year: 2015,
      pmid: '26348752',
      if_note: 'IF 未核验',
      quote: null,
      recommend: true,
      definitions: [{ name: '自报糖尿病', logic: { type: 'AND', conditions: [{ 'var': 'DIQ010', expr: '= 1', cycle_cover: 'all' }] }, note: '' }],
    }],
  }))
  return dir
}

/** Boot webserver + taolu-gateway over one fixture data root through the real Loader. */
async function boot(overrides: Record<string, unknown> = {}): Promise<string> {
  const dir = await fixtureDataRoot()
  const geoLibraryPath = await writeLibrary(dir, [
    geoRecord({ gse: 'GSE000001', disease: '肝癌', diseaseKeywords: ['肝癌'], tissue: 'liver' }),
  ])
  root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gateway-'))
  const configPath = join(root, 'cordis.yml')
  const gatewayConfig = {
    dataRoot: dir,
    nhanesDataPath: NHANES_FIXTURE,
    qaServiceRoot: SERVICE_ROOT,
    geoLibraryPath,
    nhanes: { maxFileBytes: 10 * 1024 * 1024, maxRecords: 20_000, maxQueryChars: 200, maxMatches: 500, maxFieldChars: 4_096 },
    mr: { maxFileBytes: 64 * 1024 * 1024, maxRows: 250_000, maxQueryChars: 512, maxMatches: 64 },
    netpharm: { maxFileBytes: 64 * 1024 * 1024, maxRows: 200_000, maxQueryChars: 200, maxMatches: 200, requestTimeoutMs: 30_000 },
    cohort: { maxFileBytes: 64 * 1024 * 1024, maxRecords: 100_000, maxQueryChars: 200, maxMatches: 200 },
    geo: { ncbiEmail: 'taolu-gateway@lan.local', requestTimeoutMs: 45_000, cacheTtlMs: 3_600_000, maxSamples: 5_000, maxMatrixBytes: 32 * 1024 * 1024, userAgent: 'taolu-gateway/1.0 (LAN presales node)' },
    gbd: {
      maxWorkbookBytes: 64 * 1024 * 1024, maxWorkbookRows: 100_000, maxRowColumns: 64, maxCellChars: 256,
      maxQueryChars: 200, maxMatchCandidates: 64, pubmedBaseUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/',
      pubmedRequestTimeoutMs: 30_000, pubmedMaxRetries: 1, pubmedMaxArticles: 5, pubmedMaxTitleChars: 512,
      pubmedMaxAbstractChars: 4_096, pubmedMaxSourceChars: 256, pubmedMaxResponseChars: 1024 * 1024,
    },
    tcga: { maxWorkbookBytes: 64 * 1024 * 1024, maxWorkbookRows: 100_000, maxRowColumns: 64, maxCellChars: 256 },
    qa: { maxTextChars: 30_000 },
    geoDatasets: {
      maxLibraryBytes: 512 * 1024 * 1024, maxRecords: 200_000, maxTerms: 8,
      maxTermChars: 64, maxMatches: 20, cacheTtlMs: 3_600_000,
    },
    ...overrides,
  }
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config:',
    "    host: '127.0.0.1'",
    '    port: 0',
    "- name: '@deepseek-ai/dsh-host-taolu-gateway'",
    '  config:',
    `    dataRoot: ${JSON.stringify(gatewayConfig.dataRoot)}`,
    `    nhanesDataPath: ${JSON.stringify(gatewayConfig.nhanesDataPath)}`,
    `    qaServiceRoot: ${JSON.stringify(gatewayConfig.qaServiceRoot)}`,
    `    geoLibraryPath: ${JSON.stringify(gatewayConfig.geoLibraryPath)}`,
    ...(Object.entries(gatewayConfig).filter(([key]) => !['dataRoot', 'nhanesDataPath', 'qaServiceRoot', 'geoLibraryPath'].includes(key))
      .flatMap(([key, value]) => [`    ${key}: ${JSON.stringify(value)}`])),
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-host-taolu-gateway', TaoluGateway],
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
  expect([...context.loader.entries()].filter(entry => entry.fiber === undefined && !entry.disabled)).toEqual([])
  return `http://127.0.0.1:${String(context.webServer.port)}`
}

describe('the retrieval endpoints', () => {
  it('serves nhanes, mr, netpharm, cohort, and geo-datasets searches with their JSON shapes', async () => {
    const origin = await boot()

    const nhanes = await fetch(`${origin}/api/nhanes/search?q=bmxbmi`)
    expect(nhanes.status).toBe(200)
    const nhanesBody = await nhanes.json() as Record<string, unknown>
    expect(nhanesBody.status).toBe('matched')
    expect(nhanesBody.matchCount).toBeGreaterThan(0)
    expect(Array.isArray(nhanesBody.matches)).toBe(true)

    const mr = await fetch(`${origin}/api/mr/search?q=gout`)
    expect(mr.status).toBe(200)
    const mrBody = await mr.json() as Record<string, unknown>
    expect(mrBody.status).toBe('matches')
    expect(Array.isArray(mrBody.results)).toBe(true)
    expect(typeof mrBody.totalCatalogRows).toBe('number')

    const netpharm = await fetch(`${origin}/api/netpharm/search?q=${encodeURIComponent(FIXTURE_HERB)}`)
    expect(netpharm.status).toBe(200)
    const netpharmBody = await netpharm.json() as Record<string, unknown>
    expect(typeof netpharmBody).toBe('object')
    expect(netpharmBody).not.toEqual({})

    const cohort = await fetch(`${origin}/api/cohort/search?q=${encodeURIComponent('健康')}`)
    expect(cohort.status).toBe(200)
    const cohortBody = await cohort.json() as Record<string, unknown>
    expect(['completed', 'no_match']).toContain(cohortBody.status)
    expect(Array.isArray(cohortBody.sources)).toBe(true)

    const geoDatasets = await fetch(`${origin}/api/geo-datasets/search?q=${encodeURIComponent('肝癌')}`)
    expect(geoDatasets.status).toBe(200)
    const geoBody = await geoDatasets.json() as Record<string, unknown>
    expect(['matches', 'no_match']).toContain(geoBody.status)
    expect(typeof geoBody.totalMatched).toBe('number')
  })

  it('answers 400 MISSING_PARAM when q is absent, on every q-driven endpoint', async () => {
    const origin = await boot()
    for (const path of [
      '/api/nhanes/search',
      '/api/mr/search',
      '/api/netpharm/search',
      '/api/faers/search',
      '/api/tcga/availability',
      '/api/cohort/search',
      '/api/gbd/check',
      '/api/geo-datasets/search',
    ]) {
      const response = await fetch(`${origin}${path}`)
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'MISSING_PARAM' })
    }
  })

  it('answers the honest 503 DB_NOT_CONFIGURED for mimic and faers without credentials', async () => {
    const origin = await boot()
    const mimic = await fetch(`${origin}/api/mimic/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ basePopulation: 'icu', criteria: [] }),
    })
    // Whatever the body, the parse either rejects it with 400 or the missing
    // credentials answer 503 — both honest, never a silent empty result.
    expect([400, 503]).toContain(mimic.status)
    if (mimic.status === 503) {
      expect(await mimic.json()).toMatchObject({ code: 'DB_NOT_CONFIGURED' })
    }

    const faers = await fetch(`${origin}/api/faers/search?q=aspirin`)
    expect(faers.status).toBe(503)
    expect(await faers.json()).toMatchObject({ code: 'DB_NOT_CONFIGURED' })
  })

  it('serves the qa answer pipeline and rejects an over-bound text with 400', async () => {
    const origin = await boot()
    // The fixture checkout's answer module returns whatever the shared script
    // module holds, so the scripted answer is primed before the call.
    const script = await loadScript()
    script.script.answer = scriptedAnswerPackage()
    const ok = await fetch(`${origin}/api/qa`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '方案里暴露变量怎么界定？' }),
    })
    expect(ok.status).toBe(200)
    const body = await ok.json() as Record<string, unknown>
    expect(typeof body.engine).toBe('string')
    expect(Array.isArray(body.items)).toBe(true)

    const overBound = await fetch(`${origin}/api/qa`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(30_001) }),
    })
    expect(overBound.status).toBe(400)
    expect(await overBound.json()).toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('rejects a wrong method and an unknown gse path segment', async () => {
    const origin = await boot()
    const posted = await fetch(`${origin}/api/nhanes/search`, { method: 'POST' })
    expect(posted.status).toBe(405)
    const nested = await fetch(`${origin}/api/geo/gse/GSE1/extra`)
    expect(nested.status).toBe(400)
    expect(await nested.json()).toMatchObject({ code: 'INVALID_INPUT' })
  })
})

describe('the NHANES research availability endpoint', () => {
  it('serves the matched asset for the English and the Chinese disease name', async () => {
    const origin = await boot({ nhanesResearchDir: await researchFixture() })
    for (const q of ['diabetes', '糖尿病', ' Diabetes ']) {
      const response = await fetch(`${origin}/api/nhanes/availability?q=${encodeURIComponent(q)}`)
      expect(response.status).toBe(200)
      const body = await response.json() as Record<string, unknown>
      expect(body).toMatchObject({
        query: q,
        status: 'matched',
        totalMatches: 1,
        provenance: { generatedAt: '2026-11-07T00:00:00.000Z', source: '云端 DuckDB v2.0.0 实查快照' },
      })
      expect(body.cycles).toEqual(['99-00', '01-02'])
      const availability = body.availability as { indicators: Record<string, { totals: { nn: number } }> }
      expect(availability.indicators.DIQ010?.totals.nn).toBe(19956)
      expect(Array.isArray(body.literature)).toBe(true)
      expect(Array.isArray(body.limitations)).toBe(true)
    }
  })

  it('answers no_research for an unresearched disease instead of a 404', async () => {
    const origin = await boot({ nhanesResearchDir: await researchFixture() })
    const response = await fetch(`${origin}/api/nhanes/availability?q=cancer`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ query: 'cancer', status: 'no_research', totalMatches: 0 })
  })

  it('requires q and refuses a blank one', async () => {
    const origin = await boot({ nhanesResearchDir: await researchFixture() })
    const missing = await fetch(`${origin}/api/nhanes/availability`)
    expect(missing.status).toBe(400)
    expect(await missing.json()).toMatchObject({ code: 'MISSING_PARAM' })
    const blank = await fetch(`${origin}/api/nhanes/availability?q=${encodeURIComponent('   ')}`)
    expect(blank.status).toBe(400)
    expect(await blank.json()).toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('answers 503 NOT_CONFIGURED while the directory is not configured', async () => {
    const origin = await boot()
    const response = await fetch(`${origin}/api/nhanes/availability?q=diabetes`)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'NOT_CONFIGURED' })
  })

  it('answers 500 SOURCE_MISSING when the configured directory is absent', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gateway-'))
    const origin = await boot({ nhanesResearchDir: join(root, 'absent-research') })
    const response = await fetch(`${origin}/api/nhanes/availability?q=diabetes`)
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ code: 'SOURCE_MISSING' })
  })
})

describe('the composition', () => {
  it('fails the gateway row and mounts no route when the data root does not exist', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gateway-'))
    dataRoot = join(root, 'missing-root')
    const nhanesDataPath = NHANES_FIXTURE
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-host-webserver'",
      '  config:',
      "    host: '127.0.0.1'",
      '    port: 0',
      "- name: '@deepseek-ai/dsh-host-taolu-gateway'",
      '  config:',
      `    dataRoot: ${JSON.stringify(dataRoot)}`,
      `    nhanesDataPath: ${JSON.stringify(nhanesDataPath)}`,
      `    qaServiceRoot: ${JSON.stringify(SERVICE_ROOT)}`,
      `    geoLibraryPath: ${JSON.stringify(nhanesDataPath)}`,
      '    nhanes: {"maxFileBytes":10485760,"maxRecords":20000,"maxQueryChars":200,"maxMatches":500,"maxFieldChars":4096}',
      '    mr: {"maxFileBytes":67108864,"maxRows":250000,"maxQueryChars":512,"maxMatches":64}',
      '    netpharm: {"maxFileBytes":67108864,"maxRows":200000,"maxQueryChars":200,"maxMatches":200,"requestTimeoutMs":30000}',
      '    cohort: {"maxFileBytes":67108864,"maxRecords":100000,"maxQueryChars":200,"maxMatches":200}',
      `    geo: ${JSON.stringify({ ncbiEmail: 'a@b.c', requestTimeoutMs: 45000, cacheTtlMs: 3600000, maxSamples: 5000, maxMatrixBytes: 33554432, userAgent: 'spec' })}`,
      '    gbd: {"maxWorkbookBytes":67108864,"maxWorkbookRows":100000,"maxRowColumns":64,"maxCellChars":256,"maxQueryChars":200,"maxMatchCandidates":64,"pubmedBaseUrl":"https://x/","pubmedRequestTimeoutMs":30000,"pubmedMaxRetries":1,"pubmedMaxArticles":5,"pubmedMaxTitleChars":512,"pubmedMaxAbstractChars":4096,"pubmedMaxSourceChars":256,"pubmedMaxResponseChars":1048576}',
      '    tcga: {"maxWorkbookBytes":67108864,"maxWorkbookRows":100000,"maxRowColumns":64,"maxCellChars":256}',
      '    qa: {"maxTextChars":30000}',
      '    geoDatasets: {"maxLibraryBytes":536870912,"maxRecords":200000,"maxTerms":8,"maxTermChars":64,"maxMatches":20,"cacheTtlMs":3600000}',
      '',
    ].join('\n'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-host-webserver', WebServer],
      ['@deepseek-ai/dsh-host-taolu-gateway', TaoluGateway],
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
    // The row's mount throw surfaces as a failed fiber; nothing may serve.
    const response = await fetch(`http://127.0.0.1:${String(Reflect.get(context as object, 'webServer').port)}/api/nhanes/search?q=x`)
    expect(response.status).toBe(404)
  })
})
