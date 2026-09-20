/**
 * 售前方案 Agent — 本地网关 API 服务
 *
 * 企业资产（知识库数据 + Skill）在此节点上，不进客户端安装包。
 * 客户端通过 HTTP 调用本网关获取查询结果与 skill 内容。
 *
 * 每个端点的业务逻辑来自 packages/taolu 下已交付的工具包：
 * 网关是这些纯函数的 HTTP 包装器，不重写任何检索、匹配或结论文本。
 * MIMIC 与 FAERS 需要 PostgreSQL；连接由部署方通过 MIMIC_PG_* / FAERS_PG_*
 * 环境变量注入，当前网关构建不含数据库读取路径，未注入时返回 DB_NOT_CONFIGURED。
 *
 * 启动方式（仓库根执行）：node --import tsx/esm apps/gateway/src/gateway.ts
 * （tsx 处理 TypeScript 导入与 monorepo 路径别名）
 *
 * API 契约：architect/plans/GATEWAY-API-CONTRACT.md
 */
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── 工具包业务逻辑（workspace 源码直接导入；运行于 tsx） ──
import { lookupNhanesVariables } from '../../../packages/taolu/nhanes-dictionary/src/index.ts'
import { runCatalogSearch } from '../../../packages/taolu/tool-mr/src/tool.ts'
import { readCatalog } from '../../../packages/taolu/tool-mr/src/catalog.ts'
import { runNetworkPharmacologyFeasibility } from '../../../packages/taolu/tool-network-pharmacology/src/tool.ts'
import { runSampleMapping } from '../../../packages/taolu/tool-geo/src/tool.ts'
import { MappingCache } from '../../../packages/taolu/tool-geo/src/cache.ts'
import { runFeasibility, type RunFeasibilityDeps } from '../../../packages/taolu/tool-gbd/src/tool.ts'
import { readWorkbook } from '../../../packages/taolu/tool-gbd/src/workbook.ts'
import { runSearch as runCohortSearch } from '../../../packages/taolu/tool-cohort-dictionary/src/tool.ts'
import { readCharlsDictionary, readClhlsDictionary } from '../../../packages/taolu/tool-cohort-dictionary/src/dictionary.ts'
import { parseCohortDefinitionInput } from '../../../packages/taolu/tool-mimic/src/contracts.ts'
import { parseFaersKeyword } from '../../../packages/taolu/tool-faers/src/faers-drug-search.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PORT = 3181
const VERSION = '1.0.0'

// ── 安装包分发目录（策略 C 自动更新的产物落点，由 publish:gateway 写入） ──
const INSTALLERS_DIR = join(__dirname, '..', 'installers')

// ── 知识库资产路径（网关本地） ──
const DATA_ROOT = 'D:/claude/taolu/assets'
const SKILLS_DIR = join(__dirname, '..', '..', '..', 'assets', 'taolu', 'skills')
const NHANES_JSON = 'D:/claude/taolu/public/nhanes-variables.json'
const MR_DIR = join(DATA_ROOT, '孟德尔随机化')
const NETPHARM_DIR = join(DATA_ROOT, '网络药理学')
const TCGA_DIR = join(DATA_ROOT, 'GEO-TCGA', 'TCGA临床')
const COHORT_DIR = join(DATA_ROOT, 'CLHLS-CHARLS')
const GBD_XLSX = join(DATA_ROOT, 'GBD', 'GBD.xlsx')

const MIB = 1024 * 1024

// ── 各端点的部署配置（与各包 assertConfigBounds 的上限表一致） ──
const NHANES_CONFIG = {
  dataPath: NHANES_JSON,
  maxFileBytes: 10 * MIB,
  maxRecords: 20_000,
  maxQueryChars: 200,
  maxMatches: 500,
  maxFieldChars: 4_096,
}

const MR_CONFIG = {
  catalogDir: MR_DIR,
  maxFileBytes: 64 * MIB,
  maxRows: 250_000,
  maxQueryChars: 512,
  maxMatches: 64,
}

const NETPHARM_CONFIG = {
  dataRoot: NETPHARM_DIR,
  maxFileBytes: 64 * MIB,
  maxRows: 200_000,
  maxQueryChars: 200,
  maxMatches: 200,
  requestTimeoutMs: 30_000,
}

const COHORT_CONFIG = {
  dataDir: COHORT_DIR,
  maxFileBytes: 64 * MIB,
  maxRecords: 100_000,
  maxQueryChars: 200,
  maxMatches: 200,
}

const GEO_CONFIG = {
  ncbiEmail: 'taolu-gateway@lan.local',
  requestTimeoutMs: 45_000,
  cacheTtlMs: 3_600_000,
  maxSamples: 5000,
  maxMatrixBytes: 32 * MIB,
  userAgent: 'taolu-gateway/1.0 (LAN presales node)',
}

const GBD_CONFIG = {
  dataPath: GBD_XLSX,
  maxWorkbookBytes: 64 * MIB,
  maxWorkbookRows: 100_000,
  maxRowColumns: 64,
  maxCellChars: 256,
  maxQueryChars: 200,
  maxMatchCandidates: 64,
  pubmedBaseUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/',
  pubmedRequestTimeoutMs: 30_000,
  pubmedMaxRetries: 1,
  pubmedMaxArticles: 5,
  pubmedMaxTitleChars: 512,
  pubmedMaxAbstractChars: 4_096,
  pubmedMaxSourceChars: 256,
  pubmedMaxResponseChars: MIB,
}

/** TCGA 临床工作簿的读取策略：复用 tool-gbd 的有界 xlsx 读取器。 */
const TCGA_READ_POLICY = {
  maxWorkbookBytes: 64 * MIB,
  maxWorkbookRows: 100_000,
  maxRowColumns: 64,
  maxCellChars: 256,
}

/** 单请求体上限。 */
const MAX_BODY_BYTES = MIB

/** 各端点的单次调用预算（ms）：网关统一注入为取消信号。 */
const CALL_TIMEOUT_MS = {
  nhanes: 30_000,
  mr: 120_000,
  netpharm: 90_000,
  cohort: 30_000,
  geo: 60_000,
  gbd: 90_000,
  tcga: 30_000,
} as const

// ── HTTP 错误 ──

/** 带 HTTP 状态与稳定 code 的错误；错误响应体统一为 `{ error, code }`。 */
class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

/** 一个流式文件响应；HTTP 循环识别后绕过 JSON 序列化，按字节回源。 */
class FileDownload {
  constructor(
    readonly absolutePath: string,
    readonly contentType: string,
    readonly size: number,
  ) {}
}

/**
 * 把工具包抛出的带 code 错误映射为 HTTP 错误：请求问题 400，
 * 其余（数据源缺失、损坏、越界）500。工具包错误类都携带 `code` 属性。
 */
function httpFromThrown(error: unknown): HttpError {
  if (error instanceof HttpError) return error
  const message = error instanceof Error ? error.message : String(error)
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code !== '') {
    return new HttpError(code === 'INVALID_INPUT' ? 400 : 500, code, message)
  }
  return new HttpError(500, 'INTERNAL', message)
}

/** 业务运行（outcome）的失败分支统一转成 HTTP 错误。 */
function failOutcome(code: string, message: string): never {
  throw new HttpError(code === 'INVALID_INPUT' ? 400 : 500, code, message)
}

/** 要求 `q` 查询参数存在；空串是否合法由各端点的业务语义决定。 */
function requireQ(query: Record<string, string>): string {
  if (query.q === undefined) throw new HttpError(400, 'MISSING_PARAM', 'missing required query parameter: q')
  return query.q
}

/** 每次业务调用一个超时信号；超时以 TimeoutError 冒泡为 504。 */
function abortOf(ms: number): AbortSignal {
  return AbortSignal.timeout(ms)
}

// ── 数据库预留接口（MIMIC / FAERS） ──

/** 部署方注入 MIMIC_PG_HOST 后即为已配置；注入逻辑归部署方所有。 */
function mimicDatabaseConfigured(): boolean {
  const host = process.env['MIMIC_PG_HOST']
  return host !== undefined && host !== ''
}

/** 部署方注入 FAERS_PG_HOST 后即为已配置；注入逻辑归部署方所有。 */
function faersDatabaseConfigured(): boolean {
  const host = process.env['FAERS_PG_HOST']
  return host !== undefined && host !== ''
}

/** 数据库已配置但本网关构建尚未接入读取路径时的显式失败（fail loud）。 */
function databaseNotWiredYet(kind: string): never {
  throw new HttpError(501, 'DB_NOT_WIRED', `${kind} PostgreSQL is configured but this gateway build does not include the database read path yet`)
}

// ── GBD 的 ctx.web 最小替身 ──

/**
 * pubmed.ts 只通过 `web.fetch({ url }, signal)` 取回响应文本。
 * 这里用全局 fetch 提供同一请求面，并按配置的响应字符上限截断，
 * 截断事实通过 `truncated` 上报，由 pubmed.ts 自己判定越界。
 */
const gbdWeb = {
  fetch: async (request: { url: string }, signal?: AbortSignal) => {
    const response = await fetch(request.url, {
      signal,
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
}

/** GBD 运行依赖：web 替身 + workbook 读取器 + 部署配置。 */
const GBD_DEPS: RunFeasibilityDeps = {
  // 结构化替身：pubmed.ts 的调用面只有 web.fetch；形状由 RunFeasibilityDeps 约束。
  web: gbdWeb as unknown as RunFeasibilityDeps['web'],
  readWorkbook,
  config: GBD_CONFIG,
}

// ── 队列字典读取器 ──

/** CHARLS 同步读取、CLHLS 异步读取，runSearch 经此依赖获取两份字典。 */
const cohortDictionaries = async (policy: Parameters<typeof readCharlsDictionary>[0]) => ({
  charls: readCharlsDictionary(policy),
  clhls: await readClhlsDictionary(policy),
})

// ── GEO 映射缓存 ──

const geoCache = new MappingCache(GEO_CONFIG.cacheTtlMs)

// ── 路由表 ──

interface RouteContext {
  params: Record<string, string>
  query: Record<string, string>
  body: unknown
}

interface Route {
  method: string
  pattern: RegExp
  paramNames: string[]
  handler: (ctx: RouteContext) => unknown | Promise<unknown>
}

const routes: Route[] = []

function route(method: string, pattern: string, handler: (ctx: RouteContext) => unknown | Promise<unknown>): void {
  routes.push({
    method,
    pattern: new RegExp('^' + pattern.replace(/:[^/]+/g, '([^/]+)') + '$'),
    paramNames: [...pattern.matchAll(/:([^/]+)/g)].flatMap(match => match[1] === undefined ? [] : [match[1]]),
    handler,
  })
}

// ── 版本 ──

/**
 * 读取 installers/version.json（由 publish:gateway 最后写入的提交点）。
 * 缺失时诚实省略 installer 段；存在但损坏时显式 500，绝不静默降级。
 */
function publishedInstaller(): Record<string, unknown> {
  const path = join(INSTALLERS_DIR, 'version.json')
  if (!existsSync(path)) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf-8'))
  }
  catch (error) {
    throw new HttpError(500, 'INSTALLER_METADATA_INVALID', `installers/version.json is not valid JSON: ${String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(500, 'INSTALLER_METADATA_INVALID', 'installers/version.json is not a JSON object')
  }
  const record = parsed as Record<string, unknown>
  for (const field of ['version', 'file', 'sha512'] as const) {
    if (typeof record[field] !== 'string' || (record[field] as string).length === 0) {
      throw new HttpError(500, 'INSTALLER_METADATA_INVALID', `installers/version.json has no string ${field}`)
    }
  }
  return record
}

route('GET', '/api/version', () => {
  const installer = publishedInstaller()
  return {
    version: VERSION,
    modules: ['gbd', 'qa', 'bibliometrics', 'network-pharmacology', 'geo', 'nhanes', 'mimic', 'faers', 'mr', 'tcga', 'cohort-dictionary'],
    skills: readdirSync(SKILLS_DIR).filter(f => f.endsWith('.md')),
    ...(Object.keys(installer).length === 0 ? {} : { installer }),
  }
})

// ── 安装包分发（策略 C：客户端 electron-updater 的 generic feed 落在这里） ──

function installerContentType(file: string): string {
  if (file.endsWith('.yml')) return 'text/yaml; charset=utf-8'
  return 'application/octet-stream'
}

route('GET', '/api/download/:file', (ctx) => {
  const requested = ctx.params['file'] ?? ''
  const file = basename(requested)
  // basename 归一化后必须与请求同名：`..`、路径分隔符、空名都进不来。
  if (file === '' || file !== requested || file.startsWith('.')) {
    throw new HttpError(400, 'INVALID_FILE', `invalid installer file name: ${JSON.stringify(requested)}`)
  }
  const absolutePath = join(INSTALLERS_DIR, file)
  let stats
  try {
    stats = statSync(absolutePath)
  }
  catch {
    throw new HttpError(404, 'INSTALLER_NOT_FOUND', `installer not found: ${file}`)
  }
  if (!stats.isFile()) {
    throw new HttpError(400, 'INVALID_FILE', `not a regular file: ${file}`)
  }
  return new FileDownload(absolutePath, installerContentType(file), stats.size)
})

// ── Skill 服务 ──

route('GET', '/api/skills', () => {
  return readdirSync(SKILLS_DIR).filter(f => f.endsWith('.md')).map(f => ({
    module: f.replace('.md', ''),
    path: `/api/skills/${f.replace('.md', '')}`,
  }))
})

route('GET', '/api/skills/:module', (ctx) => {
  const file = join(SKILLS_DIR, `${ctx.params.module}.md`)
  if (!existsSync(file)) throw new HttpError(404, 'SKILL_NOT_FOUND', `skill not found: ${ctx.params.module}`)
  return { module: ctx.params.module, content: readFileSync(file, 'utf-8') }
})

// ── NHANES 变量查询 ──

route('GET', '/api/nhanes/search', async (ctx) => {
  const q = requireQ(ctx.query)
  try {
    return await lookupNhanesVariables(q, NHANES_CONFIG)
  } catch (error) {
    throw httpFromThrown(error)
  }
})

// ── MR 目录检索 ──

route('GET', '/api/mr/search', async (ctx) => {
  const q = requireQ(ctx.query)
  const outcome = await runCatalogSearch(q, { readCatalog, config: MR_CONFIG }, abortOf(CALL_TIMEOUT_MS.mr))
  if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
  return {
    ...outcome.result,
    results: outcome.result.matches,
    totalCatalogRows: outcome.result.sources.reduce((total, source) => total + source.totalDataRows, 0),
  }
})

// ── 网药两级命中检索 ──

route('GET', '/api/netpharm/search', async (ctx) => {
  const q = requireQ(ctx.query)
  const outcome = await runNetworkPharmacologyFeasibility(q, NETPHARM_CONFIG, abortOf(CALL_TIMEOUT_MS.netpharm))
  if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
  return outcome.result
})

// ── MIMIC 队列预检（PostgreSQL 由部署方注入；当前网关无数据库读取路径） ──

route('POST', '/api/mimic/check', async (ctx) => {
  if (ctx.body === undefined) throw new HttpError(400, 'INVALID_INPUT', 'a JSON request body is required')
  let definition: unknown
  try {
    definition = parseCohortDefinitionInput(ctx.body)
  } catch (error) {
    throw httpFromThrown(error)
  }
  if (!mimicDatabaseConfigured()) {
    throw new HttpError(503, 'DB_NOT_CONFIGURED', 'PostgreSQL connection not configured in gateway')
  }
  databaseNotWiredYet('MIMIC')
  return { definition }
})

// ── FAERS 药物预检（PostgreSQL 由部署方注入；当前网关无数据库读取路径） ──

route('GET', '/api/faers/search', async (ctx) => {
  const q = requireQ(ctx.query)
  try {
    parseFaersKeyword(q, NETPHARM_CONFIG.maxQueryChars)
  } catch (error) {
    throw httpFromThrown(error)
  }
  if (!faersDatabaseConfigured()) {
    throw new HttpError(503, 'DB_NOT_CONFIGURED', 'PostgreSQL connection not configured in gateway')
  }
  databaseNotWiredYet('FAERS')
})

// ── TCGA 临床可用性 ──

/**
 * 按文件名匹配 TCGA 临床工作簿，并复用 tool-gbd 的有界读取器报告
 * 行数与字段。匹配在文件名上进行；命中文件逐个读取（有读取上限）。
 */
async function tcgaAvailability(q: string): Promise<unknown> {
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
}

route('GET', '/api/tcga/availability', async ctx => tcgaAvailability(requireQ(ctx.query)))

// ── CHARLS/CLHLS 字典检索 ──

route('GET', '/api/cohort/search', async (ctx) => {
  const q = requireQ(ctx.query)
  const outcome = await runCohortSearch(q, {
    readDictionaries: cohortDictionaries,
    config: COHORT_CONFIG,
  }, abortOf(CALL_TIMEOUT_MS.cohort))
  if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
  return outcome.result
})

// ── GEO 样本分组 ──

route('GET', '/api/geo/gse/:gseId', async (ctx) => {
  const gplId = ctx.query['gplId']
  const outcome = await runSampleMapping({
    gseId: ctx.params['gseId'] ?? '',
    ...(gplId !== undefined && gplId !== '' ? { gplId } : {}),
  }, {
    fetch,
    cache: geoCache,
    config: GEO_CONFIG,
  }, abortOf(CALL_TIMEOUT_MS.geo))
  if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
  return outcome.result
})

// ── GBD 可行性 ──

route('GET', '/api/gbd/check', async (ctx) => {
  const q = requireQ(ctx.query)
  const outcome = await runFeasibility(q, GBD_DEPS, abortOf(CALL_TIMEOUT_MS.gbd))
  if (outcome.kind === 'failure') failOutcome(outcome.code, outcome.message)
  return outcome.result
})

// ── POST 请求体 ──

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'BODY_OVER_BOUND', `request body exceeds ${String(MAX_BODY_BYTES)} bytes`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf-8')
      if (text.trim() === '') {
        resolve(undefined)
        return
      }
      try {
        resolve(JSON.parse(text) as unknown)
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'request body is not valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

// ── HTTP 服务器 ──

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const path = url.pathname
  const query = Object.fromEntries(url.searchParams)

  // CORS（允许局域网同事访问）
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  for (const r of routes) {
    if (r.method !== req.method) continue
    const match = r.pattern.exec(path)
    if (match === null) continue
    const params: Record<string, string> = {}
    r.paramNames.forEach((name, i) => {
      const raw = match[i + 1]
      if (raw !== undefined) params[name] = decodeURIComponent(raw)
    })
    try {
      const body = req.method === 'POST' ? await readBody(req) : undefined
      const result = await r.handler({ params, query, body })
      if (result instanceof FileDownload) {
        res.writeHead(200, { 'Content-Type': result.contentType, 'Content-Length': result.size })
        const stream = createReadStream(result.absolutePath)
        stream.on('error', () => res.destroy())
        stream.pipe(res)
        return
      }
      res.writeHead(200)
      res.end(JSON.stringify(result, null, 2))
    } catch (error) {
      const http = httpFromThrown(error)
      if (http !== error) {
        const name = (error as { name?: unknown } | null)?.name
        if (name === 'TimeoutError' || name === 'AbortError') {
          http.status = 504
          http.code = 'UPSTREAM_TIMEOUT'
        }
      }
      res.writeHead(http.status)
      res.end(JSON.stringify({ error: http.message, code: http.code }))
    }
    return
  }

  res.writeHead(404)
  res.end(JSON.stringify({ error: 'not found', code: 'NOT_FOUND', path }))
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Gateway API listening on 0.0.0.0:${PORT}`)
  console.log(`Version: ${VERSION}`)
  console.log(`Skills: ${SKILLS_DIR}`)
  console.log(`Data root: ${DATA_ROOT}`)
})
