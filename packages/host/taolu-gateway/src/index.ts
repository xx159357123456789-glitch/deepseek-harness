/**
 * `@deepseek-ai/dsh-host-taolu-gateway`: the retired standalone gateway's
 * complete retrieval surface as `webServer` routes inside the always-on
 * product process, so the desktop research tools call one server (the product
 * process's port) instead of a second gateway process on 3181
 * (`architect/plans/PRESALES-DESKTOP-FULL-002.json`, action GA-1).
 *
 * Every route is a thin HTTP adapter over the taolu tool packages' business
 * functions — no retrieval, matching, or conclusion text is rewritten here.
 * Deployment inputs (asset paths and read bounds) are validated `Config`
 * fields; PostgreSQL credentials for MIMIC/FAERS arrive through
 * `MIMIC_PG_*` / `FAERS_PG_*` process variables and answer `503
 * DB_NOT_CONFIGURED` when the deployment has not injected them.
 *
 * The routes are anonymous by design, exactly like `desktop-update-feed`'s:
 * the desktop research tools are server-to-server callers on the LAN with no
 * browser session, so no route consults a `connection` service. The exposure
 * is read-only retrieval over deployment-owned asset directories plus the two
 * bounded POST bodies (`mimic/check`, `qa`); nothing behind these routes
 * mutates state or reaches a model.
 *
 * The version document and installer download are deliberately NOT ported:
 * `desktop-update-feed` already owns `/api/version` and `/api/download` in the
 * same composition, and a second registration would fail the boot as a
 * duplicate route. Skills ship inside the desktop bundle (GA-4), so the
 * `/api/skills` routes of the retired gateway are also not ported.
 *
 * @module @deepseek-ai/dsh-host-taolu-gateway
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from '@deepseek-ai/schemastery'

import { lookupNhanesVariables } from '@deepseek-ai/dsh-nhanes-dictionary'
import type { TaoluNhanesConfig } from '@deepseek-ai/dsh-nhanes-dictionary/src/types.ts'
import { runCatalogSearch } from '@deepseek-ai/dsh-tool-mr/src/tool.ts'
import { readCatalog } from '@deepseek-ai/dsh-tool-mr/src/catalog.ts'
import type { TaoluMrConfig } from '@deepseek-ai/dsh-tool-mr/src/types.ts'
import { runNetworkPharmacologyFeasibility } from '@deepseek-ai/dsh-tool-network-pharmacology/src/tool.ts'
import type { TaoluNetworkPharmacologyConfig } from '@deepseek-ai/dsh-tool-network-pharmacology/src/types.ts'
import { runSampleMapping } from '@deepseek-ai/dsh-tool-geo/src/tool.ts'
import { MappingCache } from '@deepseek-ai/dsh-tool-geo/src/cache.ts'
import type { TaoluGeoConfig } from '@deepseek-ai/dsh-tool-geo/src/types.ts'
import { runFeasibility, type RunFeasibilityDeps } from '@deepseek-ai/dsh-tool-gbd/src/tool.ts'
import { readWorkbook } from '@deepseek-ai/dsh-tool-gbd/src/workbook.ts'
import type { TaoluGbdConfig } from '@deepseek-ai/dsh-tool-gbd/src/types.ts'
import { runSearch as runCohortSearch } from '@deepseek-ai/dsh-tool-cohort-dictionary/src/tool.ts'
import { readCharlsDictionary, readClhlsDictionary } from '@deepseek-ai/dsh-tool-cohort-dictionary/src/dictionary.ts'
import type { TaoluCohortConfig } from '@deepseek-ai/dsh-tool-cohort-dictionary/src/types.ts'
import { parseCohortDefinitionInput } from '@deepseek-ai/dsh-tool-mimic'
import { parseFaersKeyword } from '@deepseek-ai/dsh-tool-faers/src/faers-drug-search.ts'
import { inspectServiceRoot, loadService } from '@deepseek-ai/dsh-tool-qa/src/service.ts'
import { runGeoDatasetSearch } from '@deepseek-ai/dsh-tool-geo-datasets/src/tool.ts'
import { GeoLibraryCache } from '@deepseek-ai/dsh-tool-geo-datasets'
import type { TaoluGeoDatasetConfig } from '@deepseek-ai/dsh-tool-geo-datasets/src/types.ts'

import {
  abortOf,
  failOutcome,
  HttpError,
  pathnameOf,
  queryOf,
  readBody,
  requireQ,
  respond,
  sendMethodNotAllowed,
  sendPreflight,
} from './http.ts'

/** Cordis function-plugin name. */
export const name = 'taolu-gateway'
/** The route carrier; the endpoints are anonymous server-to-server by design. */
export const inject = ['webServer']

/**
 * Query term → research asset file name inside {@link Config.nhanesResearchDir}.
 * An unmapped term answers the honest no_research body instead of a 404.
 */
const NHANES_RESEARCH_ASSETS: Record<string, string> = {
  diabetes: 'diabetes.json',
  '糖尿病': 'diabetes.json',
}

/**
 * The per-disease research asset the NHANES Step 1 pipeline writes from live
 * cloud queries; the availability endpoint serves it verbatim so the numbers
 * the dialog renders are the smoke-checked snapshot, never a recomputation.
 */
interface NhanesResearchAsset {
  /** The snapshot's generation stamp and source statement, rendered as the dialog's provenance line. */
  readonly provenance: { readonly generatedAt: string; readonly source: string }
  /** The canonical disease term the asset answers. */
  readonly query: string
  /** The ten covered cycle keys, in display order. */
  readonly cycles: readonly string[]
  /** The indicator × cycle availability matrix with its totals. */
  readonly availability: {
    readonly indicators: Record<string, {
      readonly label: string
      readonly table_range: string
      readonly weight_col: string
      readonly cycles: Record<string, { readonly exists: boolean; readonly nn: number | null; readonly weight_pos: number | null }>
      readonly totals: { readonly nn: number; readonly weight_pos: number | null }
    }>
  }
  /** The literature comparison entries with their nested definition logic. */
  readonly literature: readonly unknown[]
}

/** Per-call budget per endpoint, ms — the retired gateway's own table. */
const CALL_TIMEOUT_MS = {
  nhanes: 30_000,
  mr: 120_000,
  netpharm: 90_000,
  cohort: 30_000,
  geo: 60_000,
  gbd: 90_000,
  tcga: 30_000,
  geoDatasets: 30_000,
} as const

/** The gateway host configuration: asset paths and per-endpoint read bounds. */
export interface Config {
  /** Absolute data root holding 孟德尔随机化/, 网络药理学/, GEO-TCGA/TCGA临床/, CLHLS-CHARLS/, GBD/GBD.xlsx. */
  readonly dataRoot: string
  /** Absolute path of the NHANES variable dictionary JSON. */
  readonly nhanesDataPath: string
  /** Absolute directory of the per-disease NHANES research assets; the schema default '' answers 503 NOT_CONFIGURED. */
  readonly nhanesResearchDir: string
  /** Absolute directory of the qa-service checkout whose src modules the qa endpoint loads. */
  readonly qaServiceRoot: string
  /** Absolute path of the built GEO dataset JSONL index. */
  readonly geoLibraryPath: string
  /** NHANES read bounds. */
  readonly nhanes: { maxFileBytes: number; maxRecords: number; maxQueryChars: number; maxMatches: number; maxFieldChars: number }
  /** MR catalog read bounds. */
  readonly mr: { maxFileBytes: number; maxRows: number; maxQueryChars: number; maxMatches: number }
  /** Network-pharmacology read bounds. */
  readonly netpharm: { maxFileBytes: number; maxRows: number; maxQueryChars: number; maxMatches: number; requestTimeoutMs: number }
  /** Cohort dictionary read bounds. */
  readonly cohort: { maxFileBytes: number; maxRecords: number; maxQueryChars: number; maxMatches: number }
  /** GEO sample-mapping request bounds and identity headers. */
  readonly geo: {
    ncbiEmail: string
    requestTimeoutMs: number
    cacheTtlMs: number
    maxSamples: number
    maxMatrixBytes: number
    userAgent: string
  }
  /** GBD workbook read bounds and PubMed verification bounds. */
  readonly gbd: {
    maxWorkbookBytes: number
    maxWorkbookRows: number
    maxRowColumns: number
    maxCellChars: number
    maxQueryChars: number
    maxMatchCandidates: number
    pubmedBaseUrl: string
    pubmedRequestTimeoutMs: number
    pubmedMaxRetries: number
    pubmedMaxArticles: number
    pubmedMaxTitleChars: number
    pubmedMaxAbstractChars: number
    pubmedMaxSourceChars: number
    pubmedMaxResponseChars: number
  }
  /** TCGA clinical workbook read bounds. */
  readonly tcga: { maxWorkbookBytes: number; maxWorkbookRows: number; maxRowColumns: number; maxCellChars: number }
  /** The qa endpoint's request-text bound. */
  readonly qa: { maxTextChars: number }
  /** GEO dataset index read bounds. */
  readonly geoDatasets: {
    maxLibraryBytes: number
    maxRecords: number
    maxTerms: number
    maxTermChars: number
    maxMatches: number
    cacheTtlMs: number
  }
}

const natural = () => z.natural().required()

/** Config schema; every field is required, and asset paths must resolve at mount. */
export const Config: z<Config> = z.object({
  dataRoot: z.string().required().description('Absolute data root holding the taolu asset subdirectories.'),
  nhanesDataPath: z.string().required().description('Absolute path of the NHANES variable dictionary JSON.'),
  nhanesResearchDir: z.string().default('').description('Absolute directory of the per-disease NHANES research assets the availability endpoint reads; empty answers 503 NOT_CONFIGURED.'),
  qaServiceRoot: z.string().required().description('Absolute directory of the qa-service checkout the qa endpoint loads.'),
  geoLibraryPath: z.string().required().description('Absolute path of the built GEO dataset JSONL index.'),
  nhanes: z.object({
    maxFileBytes: natural(), maxRecords: natural(), maxQueryChars: natural(), maxMatches: natural(), maxFieldChars: natural(),
  }).required(),
  mr: z.object({
    maxFileBytes: natural(), maxRows: natural(), maxQueryChars: natural(), maxMatches: natural(),
  }).required(),
  netpharm: z.object({
    maxFileBytes: natural(), maxRows: natural(), maxQueryChars: natural(), maxMatches: natural(), requestTimeoutMs: natural(),
  }).required(),
  cohort: z.object({
    maxFileBytes: natural(), maxRecords: natural(), maxQueryChars: natural(), maxMatches: natural(),
  }).required(),
  geo: z.object({
    ncbiEmail: z.string().required(), requestTimeoutMs: natural(), cacheTtlMs: natural(),
    maxSamples: natural(), maxMatrixBytes: natural(), userAgent: z.string().required(),
  }).required(),
  gbd: z.object({
    maxWorkbookBytes: natural(), maxWorkbookRows: natural(), maxRowColumns: natural(), maxCellChars: natural(),
    maxQueryChars: natural(), maxMatchCandidates: natural(), pubmedBaseUrl: z.string().required(),
    pubmedRequestTimeoutMs: natural(), pubmedMaxRetries: natural(), pubmedMaxArticles: natural(),
    pubmedMaxTitleChars: natural(), pubmedMaxAbstractChars: natural(), pubmedMaxSourceChars: natural(),
    pubmedMaxResponseChars: natural(),
  }).required(),
  tcga: z.object({
    maxWorkbookBytes: natural(), maxWorkbookRows: natural(), maxRowColumns: natural(), maxCellChars: natural(),
  }).required(),
  qa: z.object({ maxTextChars: natural() }).required(),
  geoDatasets: z.object({
    maxLibraryBytes: natural(), maxRecords: natural(), maxTerms: natural(),
    maxTermChars: natural(), maxMatches: natural(), cacheTtlMs: natural(),
  }).required(),
}) as z<Config>

/** Whether the deployment injected the MIMIC PostgreSQL host variable. */
function mimicDatabaseConfigured(): boolean {
  const host = process.env['MIMIC_PG_HOST']
  return host !== undefined && host !== ''
}

/** Whether the deployment injected the FAERS PostgreSQL host variable. */
function faersDatabaseConfigured(): boolean {
  const host = process.env['FAERS_PG_HOST']
  return host !== undefined && host !== ''
}

/** Mount every retrieval route on the composition's webServer. */
export function apply(ctx: Context, config: Config): void {
  if (!isAbsolute(config.dataRoot) || !existsSync(config.dataRoot) || !statSync(config.dataRoot).isDirectory()) {
    throw new Error(`taolu-gateway: dataRoot must be an existing absolute directory, got ${JSON.stringify(config.dataRoot)}`)
  }
  for (const [field, path] of [['nhanesDataPath', config.nhanesDataPath], ['geoLibraryPath', config.geoLibraryPath]] as const) {
    if (!isAbsolute(path) || !existsSync(path) || !statSync(path).isFile()) {
      throw new Error(`taolu-gateway: ${field} must be an existing absolute file, got ${JSON.stringify(path)}`)
    }
  }
  // Throws its stable code when the checkout cannot be loaded at all.
  inspectServiceRoot(config.qaServiceRoot)

  const MR_DIR = join(config.dataRoot, '孟德尔随机化')
  const NETPHARM_DIR = join(config.dataRoot, '网络药理学')
  const TCGA_DIR = join(config.dataRoot, 'GEO-TCGA', 'TCGA临床')
  const COHORT_DIR = join(config.dataRoot, 'CLHLS-CHARLS')
  const GBD_XLSX = join(config.dataRoot, 'GBD', 'GBD.xlsx')

  const NHANES_CONFIG: TaoluNhanesConfig = { dataPath: config.nhanesDataPath, ...config.nhanes }
  const MR_CONFIG: TaoluMrConfig = { catalogDir: MR_DIR, ...config.mr }
  const NETPHARM_CONFIG: TaoluNetworkPharmacologyConfig = { dataRoot: NETPHARM_DIR, ...config.netpharm }
  const COHORT_CONFIG: TaoluCohortConfig = { dataDir: COHORT_DIR, ...config.cohort }
  const GEO_CONFIG: TaoluGeoConfig = { ...config.geo }
  const GBD_CONFIG: TaoluGbdConfig = { dataPath: GBD_XLSX, ...config.gbd }
  const TCGA_READ_POLICY = { ...config.tcga }
  const GEO_DATASETS_CONFIG: TaoluGeoDatasetConfig = { libraryPath: config.geoLibraryPath, ...config.geoDatasets }

  // The GBD run's PubMed path: pubmed.ts calls only web.fetch({ url }, signal).
  const GBD_DEPS: RunFeasibilityDeps = {
    web: {
      fetch: async (request: { url: string }, signal?: AbortSignal) => {
        const response = await fetch(request.url, {
          ...(signal !== undefined ? { signal } : {}),
          headers: { 'user-agent': `${GEO_CONFIG.userAgent} (PubMed verification)` },
        })
        const text = await response.text()
        const bound = GBD_CONFIG.pubmedMaxResponseChars
        return {
          url: response.url === '' ? request.url : response.url,
          statusCode: response.status,
          body: { kind: 'text' as const, content: text.slice(0, bound) },
          truncated: text.length > bound,
        }
      },
    } as unknown as RunFeasibilityDeps['web'],
    readWorkbook,
    config: GBD_CONFIG,
  }

  const cohortDictionaries = async (policy: Parameters<typeof readCharlsDictionary>[0]) => ({
    charls: readCharlsDictionary(policy),
    clhls: await readClhlsDictionary(policy),
  })

  const geoCache = new MappingCache(GEO_CONFIG.cacheTtlMs)
  const geoDatasetsCache = new GeoLibraryCache(GEO_DATASETS_CONFIG.cacheTtlMs)

  const get = (path: string, handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void, label: string): void => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path,
      handler: async (req, res) => {
        if (req.method === 'OPTIONS') {
          sendPreflight(res)
          return
        }
        if (req.method !== 'GET') {
          sendMethodNotAllowed(res, 'GET')
          return
        }
        await handler(req, res)
      },
    }), `taolu-gateway: GET ${path} (${label})`)
  }

  get('/api/nhanes/search', (req, res) => respond(res, () =>
    lookupNhanesVariables(requireQ(queryOf(req)), NHANES_CONFIG)), 'NHANES variable search')

  get('/api/mr/search', (req, res) => respond(res, async () => {
    const outcome = await runCatalogSearch(
      requireQ(queryOf(req)),
      { readCatalog, config: MR_CONFIG },
      abortOf(CALL_TIMEOUT_MS.mr),
    )
    if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
    return {
      ...outcome.result,
      results: outcome.result.matches,
      totalCatalogRows: outcome.result.sources.reduce((total, source) => total + source.totalDataRows, 0),
    }
  }), 'MR catalog search')

  get('/api/netpharm/search', (req, res) => respond(res, async () => {
    const outcome = await runNetworkPharmacologyFeasibility(
      requireQ(queryOf(req)),
      NETPHARM_CONFIG,
      abortOf(CALL_TIMEOUT_MS.netpharm),
    )
    if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
    return outcome.result
  }), 'network pharmacology pre-check')

  get('/api/faers/search', (req, res) => respond(res, () => {
    const q = requireQ(queryOf(req))
    parseFaersKeyword(q, NETPHARM_CONFIG.maxQueryChars)
    if (!faersDatabaseConfigured()) {
      throw new HttpError(503, 'DB_NOT_CONFIGURED', 'PostgreSQL connection not configured in gateway')
    }
    // The deployment has credentials but this build carries no FAERS read path.
    throw new HttpError(501, 'DB_NOT_WIRED', 'FAERS PostgreSQL is configured but this gateway build does not include the database read path yet')
  }), 'FAERS drug pre-check')

  get('/api/tcga/availability', (req, res) => respond(res, async () => {
    const q = requireQ(queryOf(req))
    const needle = q.trim().toLowerCase()
    if (needle === '') throw new HttpError(400, 'INVALID_INPUT', 'query parameter q must be a non-empty cancer name or TCGA code')
    if (!existsSync(TCGA_DIR)) throw new HttpError(500, 'SOURCE_MISSING', `TCGA directory not found: ${TCGA_DIR}`)
    const matched = readdirSync(TCGA_DIR)
      .filter(f => f.toLowerCase().endsWith('.xlsx') && f.toLowerCase().includes(needle))
    const readLimit = 5
    const files = []
    for (const file of matched.slice(0, readLimit)) {
      const workbook = await readWorkbook({ dataPath: join(TCGA_DIR, file), ...TCGA_READ_POLICY })
      files.push({
        fileName: file,
        sheet: workbook.sheet,
        rowCount: Math.max(workbook.rows.length - 1, 0),
        fields: workbook.rows[0]?.cells ?? [],
        modifiedAt: workbook.modifiedAt,
        rowsTruncated: workbook.rowsTruncated,
      })
    }
    return {
      query: q,
      totalMatches: matched.length,
      files,
      ...(matched.length > readLimit
        ? { matchesTruncated: true as const, note: `matched ${String(matched.length)} files; reporting the first ${String(readLimit)}` }
        : {}),
      privacyStatus: 'authorized_by_owner_privacy_classification_pending',
      limitations: [
        '行数 ≠ 合格样本量',
        '只有临床字段，无表达谱/突变矩阵',
        '患者级原始行不通过此 API 提供',
      ],
    }
  }), 'TCGA clinical availability')

  get('/api/nhanes/availability', (req, res) => respond(res, () => {
    const q = requireQ(queryOf(req))
    const needle = q.trim().toLowerCase()
    if (needle === '') throw new HttpError(400, 'INVALID_INPUT', 'query parameter q must be a non-empty disease name')
    if (config.nhanesResearchDir === '') {
      throw new HttpError(503, 'NOT_CONFIGURED', 'NHANES research asset directory not configured in gateway')
    }
    if (!existsSync(config.nhanesResearchDir) || !statSync(config.nhanesResearchDir).isDirectory()) {
      throw new HttpError(500, 'SOURCE_MISSING', `NHANES research directory not found: ${config.nhanesResearchDir}`)
    }
    const asset = NHANES_RESEARCH_ASSETS[needle]
    if (asset === undefined) {
      return {
        query: q,
        status: 'no_research' as const,
        totalMatches: 0,
        limitations: [`尚无 ${q} 的调研资产；已收录疾病：diabetes（糖尿病）`],
      }
    }
    const assetPath = join(config.nhanesResearchDir, asset)
    if (!existsSync(assetPath)) throw new HttpError(500, 'SOURCE_MISSING', `NHANES research asset not found: ${assetPath}`)
    const research = JSON.parse(readFileSync(assetPath, 'utf-8')) as NhanesResearchAsset
    return {
      query: q,
      status: 'matched' as const,
      totalMatches: 1,
      cycles: research.cycles,
      availability: research.availability,
      literature: research.literature,
      provenance: research.provenance,
      limitations: [
        '数字为云端 DuckDB v2.0.0 实查快照，非实时查询',
        'nn 为非空 COUNT，不等于合格分析样本量',
        'weight_pos 为该周期权重>0 的行数，未与指标非空交叉',
        '收录范围为 1999–2018 十个周期',
      ],
    }
  }), 'NHANES research availability')

  get('/api/cohort/search', (req, res) => respond(res, async () => {
    const outcome = await runCohortSearch(
      requireQ(queryOf(req)),
      { readDictionaries: cohortDictionaries, config: COHORT_CONFIG },
      abortOf(CALL_TIMEOUT_MS.cohort),
    )
    if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
    return outcome.result
  }), 'CHARLS/CLHLS dictionary search')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/api/geo/gse',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method === 'OPTIONS') {
        sendPreflight(res)
        return
      }
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      const rest = pathnameOf(req).slice('/api/geo/gse'.length).replace(/^\//, '')
      let gseId: string
      try {
        gseId = decodeURIComponent(rest)
      } catch {
        await respond(res, () => { throw new HttpError(400, 'INVALID_INPUT', `invalid GSE id: ${JSON.stringify(rest)}`) })
        return
      }
      if (gseId === '' || gseId.includes('/')) {
        await respond(res, () => { throw new HttpError(400, 'INVALID_INPUT', `invalid GSE id: ${JSON.stringify(rest)}`) })
        return
      }
      const gplId = queryOf(req)['gplId']
      await respond(res, async () => {
        const outcome = await runSampleMapping({
          gseId,
          ...(gplId !== undefined && gplId !== '' ? { gplId } : {}),
        }, {
          fetch,
          cache: geoCache,
          config: GEO_CONFIG,
        }, abortOf(CALL_TIMEOUT_MS.geo))
        if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
        return outcome.result
      })
    },
  }), 'taolu-gateway: GET /api/geo/gse/:gseId')

  get('/api/gbd/check', (req, res) => respond(res, async () => {
    const outcome = await runFeasibility(requireQ(queryOf(req)), GBD_DEPS, abortOf(CALL_TIMEOUT_MS.gbd))
    if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
    return outcome.result
  }), 'GBD feasibility')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/mimic/check',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method === 'OPTIONS') {
        sendPreflight(res)
        return
      }
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }
      await respond(res, async () => {
        const body = await readBody(req)
        if (body === undefined) throw new HttpError(400, 'INVALID_INPUT', 'a JSON request body is required')
        parseCohortDefinitionInput(body)
        if (!mimicDatabaseConfigured()) {
          throw new HttpError(503, 'DB_NOT_CONFIGURED', 'PostgreSQL connection not configured in gateway')
        }
        throw new HttpError(501, 'DB_NOT_WIRED', 'MIMIC PostgreSQL is configured but this gateway build does not include the database read path yet')
      })
    },
  }), 'taolu-gateway: POST /api/mimic/check')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/qa',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method === 'OPTIONS') {
        sendPreflight(res)
        return
      }
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }
      await respond(res, async () => {
        const body = await readBody(req)
        if (body === undefined || typeof body !== 'object' || Array.isArray(body)) {
          throw new HttpError(400, 'INVALID_INPUT', 'a JSON request body { "text": string } is required')
        }
        const text = (body as { text?: unknown }).text
        if (typeof text !== 'string' || text.trim() === '') {
          throw new HttpError(400, 'INVALID_INPUT', 'text must be a non-empty string')
        }
        if (text.length > config.qa.maxTextChars) {
          throw new HttpError(400, 'INVALID_INPUT', `text must be at most ${String(config.qa.maxTextChars)} characters, got ${String(text.length)}`)
        }
        // The modules are imported per call, so a checkout removed after
        // activation fails the call instead of serving stale answers.
        const service = await loadService(config.qaServiceRoot)
        return await service.answerPackage(text)
      })
    },
  }), 'taolu-gateway: POST /api/qa')

  get('/api/geo-datasets/search', (req, res) => respond(res, async () => {
    const query = queryOf(req)
    const q = requireQ(query)
    const terms = q.split(/[,，、;；]/u).map(term => term.trim()).filter(term => term !== '')
    if (terms.length === 0) throw new HttpError(400, 'INVALID_INPUT', 'q must carry at least one non-empty disease term')
    const boolean = (field: string): boolean | undefined => {
      const raw = query[field]
      if (raw === undefined) return undefined
      if (raw === 'true') return true
      if (raw === 'false') return false
      throw new HttpError(400, 'INVALID_INPUT', `${field} must be true or false, got ${JSON.stringify(raw)}`)
    }
    const hasClinical = boolean('hasClinical')
    const hasPrognosis = boolean('hasPrognosis')
    const outcome = await runGeoDatasetSearch({
      diseaseTerms: terms,
      ...(query.species !== undefined ? { species: query.species } : {}),
      ...(query.tissueKeyword !== undefined ? { tissueKeyword: query.tissueKeyword } : {}),
      ...(query.seqType !== undefined ? { seqType: query.seqType } : {}),
      ...(query.seqTech !== undefined ? { seqTech: query.seqTech } : {}),
      ...(query.tumorType !== undefined ? { tumorType: query.tumorType } : {}),
      ...(hasClinical !== undefined ? { hasClinical } : {}),
      ...(hasPrognosis !== undefined ? { hasPrognosis } : {}),
    }, {
      loadLibrary: (path, limits) => geoDatasetsCache.load(path, limits),
      config: GEO_DATASETS_CONFIG,
    }, abortOf(CALL_TIMEOUT_MS.geoDatasets))
    if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
    return outcome.result
  }), 'GEO dataset search')
}
