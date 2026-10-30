/**
 * The one tool this package registers: `taolu_faers_signal_precheck`.
 *
 * The run shape follows the sibling taolu tools: check the request, resolve
 * the deployment's credentials, plan the parameterized statements, run them on
 * one connection, validate every reading, and settle with a bounded record —
 * reporting every failure as a stable code rather than a thrown value, with
 * caller cancellation the one exception that keeps the registry's abort
 * identity.
 *
 * The three settlement states the upstream audit demanded stay distinct end to
 * end: `SOURCE_UNAVAILABLE` is a failure with no record (the database could
 * not be reached or refused the call), `no_match` is a settled record
 * describing zero matches on a healthy connection, and `completed` is a
 * settled record with rows. Every settled conclusion and every limitation
 * block restates the fourth accident's rule: a FAERS report count is not an
 * incidence rate and not evidence of causation.
 * @module @deepseek-ai/dsh-tool-faers/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { isGatewayMode } from './config.ts'
import { FAERS_ENGINE, FAERS_META_VERSION, FAERS_MODES, FAERS_SOURCE_ID, FAERS_TOOL_NAME } from './constants.ts'
import { FaersError, type FaersErrorCode } from './errors.ts'
import { parseFaersKeyword, parseFaersSourceSnapshot, safeReadingText } from './faers-drug-search.ts'
import { parseFaersReportBuckets, reportCountFromCell, type FaersReportBucket } from './faers-report-exploration.ts'
import { resolveFaersConnection } from './env.ts'
import { FaersPostgresConnection } from './postgres-client.ts'
import { planFaersStatements } from './sql.ts'
import { faersFiltersSchema, faersResultMeta } from './wire.ts'
import type { FaersConfig, FaersFilters, FaersMode, FaersSection, FaersSectionKind, FaersSignalPrecheckRecord } from './types.ts'

/** A run that settled with a record, or with the stable failure that replaced it. */
export type FaersOutcome<T> =
  | { kind: 'settled'; record: T }
  | { kind: 'failure'; code: FaersErrorCode; message: string }

/** The model-facing label of one facet family. */
const SECTION_LABELS: Readonly<Record<FaersSectionKind, string>> = {
  drug: '药品',
  indication: '适应症',
  reaction_pt: '不良反应（首选术语 PT）',
  reaction_soc: '不良反应（系统器官分类 SOC）',
}

/** The limitation every reading carries, whatever it found. */
const REPORT_COUNT_DISCLAIMER = 'FAERS 为自发报告数据库：报告数不等于发生率，也不构成因果关系的证据。'

/** The limitation describing the fuzzy drug-name matching and reporting bias. */
const MATCHING_LIMITATION = '药品名与适应症按模糊匹配，商品名、通用名与拼写变体不会自动归并；重复上报与漏报并存。'

/**
 * The abort error the tool registry recognizes as caller cancellation.
 * @returns a fresh `AbortError` the registry normalizes.
 */
function abortError(): DOMException {
  return new DOMException('the faers precheck was cancelled', 'AbortError')
}

/**
 * Validate the optional `filters` argument of one call.
 *
 * Filters narrow the matched population of a `drug` call; the other modes keep
 * their single-keyword read, so filters there are refused loudly rather than
 * silently ignored. An absent or empty object plans the unfiltered statements.
 * @param value - the raw argument value.
 * @param mode - the call's precheck mode.
 * @returns the validated filters, or `undefined` when the call carries none.
 * @throws {FaersError} `INVALID_INPUT` naming the violated rule.
 */
export function parseFaersFilters(value: unknown, mode: FaersMode): FaersFilters | undefined {
  if (value === undefined || value === null) return undefined
  const parsed = faersFiltersSchema.safeParse(value)
  if (!parsed.success) {
    throw new FaersError('INVALID_INPUT', `the filters argument is invalid: ${parsed.error.issues[0]?.message ?? 'not the filters shape'}`)
  }
  const filters = parsed.data
  if (Object.values(filters).every(field => field === undefined)) return undefined
  if (mode !== 'drug') {
    throw new FaersError('INVALID_INPUT', 'filters are accepted in drug mode only; disease and reaction take a keyword alone')
  }
  if (filters.ageMin !== undefined && filters.ageMax !== undefined && filters.ageMin > filters.ageMax) {
    throw new FaersError('INVALID_INPUT', 'filters.ageMin must not exceed filters.ageMax')
  }
  return filters
}

/**
 * Convert a thrown value into a stable failure outcome. Caller cancellation is
 * rethrown, because the registry owns that terminal identity.
 * @param error - the thrown value.
 * @returns the failure outcome carrying the value's stable code.
 * @throws {DOMException} rethrown as-is when the thrown value is one.
 */
export function fromThrown(error: unknown): FaersOutcome<never> {
  if (error instanceof DOMException) throw error
  if (error instanceof FaersError) return { kind: 'failure', code: error.code, message: error.message }
  return { kind: 'failure', code: 'SOURCE_UNAVAILABLE', message: error instanceof Error ? error.message : String(error) }
}

/**
 * One validated reading of one query, before it becomes a record field.
 */
interface FaersQueryReading {
  /** The declared columns of the query result. */
  readonly columns: readonly string[]
  /** The returned rows in server order. */
  readonly rows: readonly (readonly (string | null)[])[]
}

/**
 * Run one precheck call end to end.
 *
 * The credentials are read from the supplied environment on every call, so a
 * deployment that rotates its injected variables is read through the new
 * values without remounting the plugin. Only the configured prefix's five
 * variables are read. A non-empty `gatewayUrl` routes the call through the
 * taolu gateway instead, reading no credential and issuing one HTTP request.
 * @param args - the mode, the keyword, and the optional drug-mode filters the model supplied.
 * @param config - the validated deployment configuration.
 * @param env - the environment record to read credentials from.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runSignalPrecheck(
  args: { mode: FaersMode; query: string; filters?: unknown },
  config: FaersConfig,
  env: Readonly<Record<string, string | undefined>>,
  signal: AbortSignal,
): Promise<FaersOutcome<FaersSignalPrecheckRecord>> {
  if (signal.aborted) throw abortError()
  try {
    const query = parseFaersKeyword(args.query, config.maxQueryChars)
    if (!FAERS_MODES.includes(args.mode)) {
      throw new FaersError('INVALID_INPUT', `the precheck mode must be one of ${FAERS_MODES.join(', ')}`)
    }
    const filters = parseFaersFilters(args.filters, args.mode)
    if (isGatewayMode(config)) {
      return await runGatewayPrecheck({ mode: args.mode, query, filters }, config, signal)
    }
    const connectionConfig = resolveFaersConnection(config, env)
    const plans = planFaersStatements(args.mode, query, config.maxRows, filters)
    const connection = await FaersPostgresConnection.connect(connectionConfig, signal, config.requestTimeoutMs)
    try {
      const readings: { sectionKind: FaersSectionKind | null; reading: FaersQueryReading }[] = []
      for (const plan of plans) {
        readings.push({ sectionKind: plan.sectionKind, reading: await connection.query(plan.sql.text, plan.sql.values) })
      }
      return {
        kind: 'settled',
        record: composeRecord(args.mode, query, config, readings, connectionConfig, connection.serverVersion),
      }
    } finally {
      connection.close()
    }
  } catch (error: unknown) {
    return fromThrown(error)
  }
}

/** The gateway's error payload shape: `{ error: string, code: string }`. */
interface GatewayErrorBody {
  error?: unknown
  code?: unknown
}

/**
 * Read the gateway's `{ error, code }` failure payload, or the raw text when
 * the body is not that JSON object.
 * @param response - the non-200 gateway response.
 * @returns the message fragment carrying the gateway's own code and error.
 */
async function gatewayErrorDetail(response: Response): Promise<string> {
  let body: string
  try {
    body = await response.text()
  } catch {
    return 'unreadable body'
  }
  try {
    const parsed = JSON.parse(body) as GatewayErrorBody
    if (parsed !== null && typeof parsed === 'object' && typeof parsed.code === 'string') {
      const error = typeof parsed.error === 'string' ? parsed.error : ''
      return `code ${parsed.code}${error === '' ? '' : `: ${error}`}`
    }
  } catch {
    // Not the gateway's JSON error object; report the raw body below.
  }
  return body === '' ? 'empty body' : body
}

/**
 * Run one remote-mode precheck: one `POST {gatewayUrl}/api/faers/search`
 * request whose JSON body carries the mode, the keyword, and any filters, and
 * whose 200 JSON body is the settled record the gateway-side (local-mode) run
 * produced.
 *
 * The request races the caller's cancellation signal against the configured
 * `gatewayRequestTimeoutMs`; caller cancellation keeps the registry's abort
 * identity while a timeout settles as `TIMEOUT`. Any non-200 status, network
 * failure, or unreadable record settles as `GATEWAY_ERROR` with the gateway's
 * own code in the message.
 * @param args - the mode, the trimmed keyword, and the validated filters.
 * @param config - the validated configuration; `gatewayUrl` is non-empty.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runGatewayPrecheck(
  args: { mode: FaersMode; query: string; filters?: FaersFilters | undefined },
  config: FaersConfig,
  signal: AbortSignal,
): Promise<FaersOutcome<FaersSignalPrecheckRecord>> {
  const controller = new AbortController()
  const onCallerAbort = (): void => { controller.abort(signal.reason) }
  signal.addEventListener('abort', onCallerAbort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, config.gatewayRequestTimeoutMs ?? 60_000)
  try {
    const url = `${config.gatewayUrl}/api/faers/search`
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: args.mode,
        query: args.query,
        ...(args.filters === undefined ? {} : { filters: args.filters }),
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      return { kind: 'failure', code: 'GATEWAY_ERROR', message: `FAERS gateway answered ${String(response.status)} — ${await gatewayErrorDetail(response)}` }
    }
    // The gateway runs this same package's local path; its 200 body should be
    // the canonical record — validate rather than trust the wire.
    const record = faersResultMeta(await response.json())
    if (record === undefined) {
      return { kind: 'failure', code: 'GATEWAY_ERROR', message: 'FAERS gateway returned a body that is not a readable FAERS record' }
    }
    return { kind: 'settled', record }
  } catch (error: unknown) {
    if (timedOut) {
      return { kind: 'failure', code: 'TIMEOUT', message: `FAERS gateway did not answer within ${String(config.gatewayRequestTimeoutMs ?? 60_000)}ms` }
    }
    if (signal.aborted) throw abortError()
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'failure', code: 'GATEWAY_ERROR', message: `FAERS gateway request failed: ${message}` }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onCallerAbort)
  }
}

/**
 * Compose the canonical record from validated readings.
 * @param mode - the precheck mode.
 * @param query - the trimmed keyword.
 * @param config - the validated deployment configuration.
 * @param readings - one validated reading per planned statement, in plan order.
 * @param connectionConfig - the endpoint the reading came from.
 * @param serverVersion - the server's reported version string.
 * @returns the bounded record.
 * @throws {FaersError} `INVALID_RESULT` when any reading falls outside its shape.
 */
function composeRecord(
  mode: FaersMode,
  query: string,
  config: FaersConfig,
  readings: readonly { sectionKind: FaersSectionKind | null; reading: FaersQueryReading }[],
  connectionConfig: { host: string; port: number; database: string },
  serverVersion: string,
): FaersSignalPrecheckRecord {
  let matchedReportCount: number | null = null
  const sections: FaersSection[] = []
  for (const entry of readings) {
    if (entry.sectionKind === null) {
      matchedReportCount = readMatchedCount(entry.reading)
    } else {
      sections.push({ kind: entry.sectionKind, buckets: readBuckets(entry.sectionKind, entry.reading) })
    }
  }
  const hasReading = mode === 'drug'
    ? matchedReportCount !== null && matchedReportCount > 0
    : sections.some(section => section.buckets.length > 0)
  const truncated = sections.some(section => section.buckets.length === config.maxRows)
  const limitations = buildLimitations(config.maxRows, truncated, hasReading)
  const retrievedAt = new Date().toISOString()
  return {
    tool: FAERS_TOOL_NAME,
    metaVersion: FAERS_META_VERSION,
    engine: FAERS_ENGINE,
    mode,
    query,
    outcome: hasReading ? 'completed' : 'no_match',
    matchedReportCount,
    sections,
    source: parseFaersSourceSnapshot({
      id: FAERS_SOURCE_ID,
      locator: `${connectionConfig.host}:${String(connectionConfig.port)}/${connectionConfig.database}`,
      version: serverVersion,
    }),
    retrievedAt,
    conclusion: buildConclusion(mode, query, matchedReportCount, sections, hasReading),
    limitations,
    provenance: {
      sourceId: FAERS_SOURCE_ID,
      query,
      queriedAt: retrievedAt,
      dataVersion: serverVersion,
      toolName: FAERS_TOOL_NAME,
    },
  }
}

/**
 * Read the distinct matched report count from the count statement's result.
 * @param reading - the validated reading of the count statement.
 * @returns the count.
 * @throws {FaersError} `INVALID_RESULT` when the reading is not one
 * `report_count` row with one numeric cell.
 */
function readMatchedCount(reading: FaersQueryReading): number {
  if (reading.columns.length !== 1 || reading.columns[0] !== 'report_count') {
    throw new FaersError('INVALID_RESULT', 'FAERS count statement returned unexpected columns')
  }
  if (reading.rows.length !== 1) {
    throw new FaersError('INVALID_RESULT', 'FAERS count statement returned an unexpected row shape')
  }
  const row = reading.rows[0] as readonly (string | null)[]
  if (row.length !== 1) throw new FaersError('INVALID_RESULT', 'FAERS count statement returned an unexpected row shape')
  return reportCountFromCell(row[0], 'matchedReportCount')
}

/**
 * Read one facet family from its statement's result.
 * @param kind - the facet family, for failure naming.
 * @param reading - the validated reading of the facet statement.
 * @returns the validated buckets.
 * @throws {FaersError} `INVALID_RESULT` when the columns, the row shape, a
 * label, a count, or the label uniqueness fails its bound.
 */
function readBuckets(kind: FaersSectionKind, reading: FaersQueryReading): FaersReportBucket[] {
  if (reading.columns.length !== 2 || reading.columns[0] !== 'label' || reading.columns[1] !== 'report_count') {
    throw new FaersError('INVALID_RESULT', `FAERS ${kind} statement returned unexpected columns`)
  }
  const raw = reading.rows.map((row) => {
    if (row.length !== 2) throw new FaersError('INVALID_RESULT', `FAERS ${kind} statement returned an unexpected row shape`)
    return {
      label: safeReadingText(row[0], `${kind}.label`, 500),
      reportCount: reportCountFromCell(row[1], `${kind}.reportCount`),
    }
  })
  return parseFaersReportBuckets(raw, kind)
}

/**
 * Build the conclusion line, including the report-count disclaimer.
 * @param mode - the precheck mode.
 * @param query - the trimmed keyword.
 * @param matchedReportCount - the drug-mode matched count, `null` otherwise.
 * @param sections - the facet families.
 * @param hasReading - whether any row came back at all.
 * @returns the one-sentence conclusion.
 */
function buildConclusion(
  mode: FaersMode,
  query: string,
  matchedReportCount: number | null,
  sections: readonly FaersSection[],
  hasReading: boolean,
): string {
  if (!hasReading) {
    return `已连接 FAERS 数据库且查询成功，但没有匹配「${query}」的记录。${REPORT_COUNT_DISCLAIMER}`
  }
  if (mode === 'drug') {
    const facetSummary = sections
      .map(section => `${String(section.buckets.length)} 个${SECTION_LABELS[section.kind]}`)
      .join('与')
    return `已连接 FAERS 数据库：药品「${query}」模糊匹配到 ${String(matchedReportCount)} 份报告，`
      + `并列出报告数最多的 ${facetSummary}。${REPORT_COUNT_DISCLAIMER}`
  }
  const entries = sections.reduce((total, section) => total + section.buckets.length, 0)
  const subject = mode === 'disease' ? '适应症' : '首选术语'
  return `已连接 FAERS 数据库：${subject}「${query}」匹配到 ${String(entries)} 个条目，各条目的报告数见清单。${REPORT_COUNT_DISCLAIMER}`
}

/**
 * Build the limitation lines, always opening with the report-count disclaimer.
 * @param maxRows - the configured row bound.
 * @param truncated - whether any facet family hit the row bound.
 * @param hasReading - whether any row came back at all.
 * @returns the limitation lines.
 */
function buildLimitations(maxRows: number, truncated: boolean, hasReading: boolean): string[] {
  const limitations = [
    REPORT_COUNT_DISCLAIMER,
    MATCHING_LIMITATION,
  ]
  if (truncated) limitations.push(`单个条目清单最多返回 ${String(maxRows)} 行，按报告数降序截取，其余未列出。`)
  if (!hasReading) limitations.push('零匹配说明该关键词在当前数据集中没有命中，不说明该药品或事件不存在。')
  return limitations
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 * @param outcome - a settled or failed run.
 * @returns the canonical record on success.
 * @throws {FaersError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow<T>(outcome: FaersOutcome<T>): T {
  if (outcome.kind === 'settled') return outcome.record
  throw new FaersError(outcome.code, outcome.message)
}

/**
 * The model-facing text of one reading: the conclusion with its disclaimer,
 * the source facts, the facet families, and the limitations.
 * @param record - the canonical record.
 * @returns the bounded text block.
 */
export function renderResult(record: FaersSignalPrecheckRecord): string {
  const lines = [
    record.conclusion,
    '',
    `来源：${record.source.locator}（版本 ${record.source.version}）`,
    `检索时间：${record.retrievedAt}`,
  ]
  if (record.matchedReportCount !== null) lines.push(`匹配报告数：${String(record.matchedReportCount)}`)
  for (const section of record.sections) {
    if (section.buckets.length === 0) continue
    lines.push('', `${SECTION_LABELS[section.kind]}：`)
    for (const bucket of section.buckets) lines.push(`- ${bucket.label}：${String(bucket.reportCount)} 份报告`)
  }
  lines.push('', '限制：')
  for (const limitation of record.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}

/**
 * Pending-call presentation: a card titled by the keyword, or by the tool's
 * name when the call carries none.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentFaersCall(args: { query?: string }): GenericCallView {
  const title = typeof args.query === 'string' && args.query.trim() !== '' ? args.query : FAERS_TOOL_NAME
  return { card: 'generic', title, kind: 'search', rawInput: title }
}

/**
 * Narrow a durable tool result's meta to this package's record, for the
 * completed-call presentation. Display must never throw, so any foreign or
 * malformed payload reads as `undefined`.
 * @param result - the settled tool result.
 * @returns the record, or `undefined` when the payload is not this package's.
 */
export function faersMetaFromResult(result: ToolResult): FaersSignalPrecheckRecord | undefined {
  if (result.isError) return undefined
  const meta = result.meta
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return undefined
  const record = meta as Record<string, unknown>
  if (record['tool'] !== FAERS_TOOL_NAME || record['metaVersion'] !== FAERS_META_VERSION
    || typeof record['conclusion'] !== 'string') {
    return undefined
  }
  return meta as unknown as FaersSignalPrecheckRecord
}

/**
 * Completed-call presentation: a card carrying the conclusion the run reached,
 * or `undefined` when the result is a failure or unreadable.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined`.
 */
export function presentFaersResult(result: ToolResult): GenericCallView | undefined {
  const meta = faersMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/**
 * Register the `taolu_faers_signal_precheck` tool.
 *
 * The body issues its requests on every call, so activation performs no
 * retrieval and credentials or a source replaced afterwards are read through
 * their new values.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluFaersTool(ctx: Context, config: FaersConfig): () => void {
  return ctx.tools.register(defineTool({
    name: FAERS_TOOL_NAME,
    description: 'Precheck a drug, indication, or preferred-term keyword against the deployment\'s FAERS '
      + 'PostgreSQL source and report adverse-event report counts: the distinct reports a drug name matches, '
      + 'and the report-count leaders among reactions (by preferred term and system organ class), indications, '
      + 'or drugs. `drug` mode accepts optional `filters` narrowing the counted population by sex, age band, '
      + 'reporting years, reporter countries, administration routes, dose forms, or an indication keyword. '
      + 'It returns counts of spontaneous reports only — never incidence rates, never evidence of '
      + 'causation — and a call that cannot reach the database fails instead of reporting zero.',
    parameters: {
      mode: {
        type: 'string',
        required: true,
        enum: FAERS_MODES,
        description: 'What the keyword names: `drug` matches faers_raw.drug.drugname, `disease` matches '
          + 'faers_raw.indi.indi_pt, `reaction` matches faers_raw.reac.meddra_pt.',
      },
      query: {
        type: 'string',
        required: true,
        description: `Keyword to precheck, at most ${String(config.maxQueryChars)} characters.`,
      },
      filters: {
        type: 'object',
        description: 'Optional population narrowing for `drug` mode only. Every field is optional; an absent '
          + 'field filters nothing. `sex` is "Female" or "Male"; `ageMin`/`ageMax` are integer years 0–120 '
          + '(min not above max); `years`, `countries`, `routes`, `doseForms` are string lists matched '
          + 'case-insensitively (years verbatim); `indication` is a substring keyword on the drug\'s '
          + 'indication terms.',
        additionalProperties: false,
        properties: {
          sex: { type: 'string', enum: ['Female', 'Male'] },
          ageMin: { type: 'integer', description: '0–120' },
          ageMax: { type: 'integer', description: '0–120, not below ageMin' },
          years: { type: 'array', items: { type: 'string' }, description: 'Reporting years, matched verbatim' },
          countries: { type: 'array', items: { type: 'string' }, description: 'Reporter countries, case-insensitive' },
          routes: { type: 'array', items: { type: 'string' }, description: 'Administration routes, case-insensitive' },
          doseForms: { type: 'array', items: { type: 'string' }, description: 'Dose forms, case-insensitive' },
          indication: { type: 'string', description: 'Indication keyword, substring match' },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          tool: { type: 'string', required: true, const: FAERS_TOOL_NAME },
          metaVersion: { type: 'integer', required: true, const: FAERS_META_VERSION },
          engine: { type: 'string', required: true, const: FAERS_ENGINE },
          mode: { type: 'string', required: true, enum: FAERS_MODES },
          query: { type: 'string', required: true },
          outcome: { type: 'string', required: true, enum: ['completed', 'no_match'] },
          matchedReportCount: {
            required: true,
            oneOf: [{ type: 'integer' }, { type: 'null' }],
          },
          sections: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: {
                  type: 'string',
                  required: true,
                  enum: ['reaction_soc', 'reaction_pt', 'indication', 'drug'],
                },
                buckets: {
                  type: 'array',
                  required: true,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      label: { type: 'string', required: true },
                      reportCount: { type: 'integer', required: true },
                    },
                  },
                },
              },
            },
          },
          source: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              id: { type: 'string', required: true },
              locator: { type: 'string', required: true },
              version: { type: 'string', required: true },
            },
          },
          retrievedAt: { type: 'string', required: true },
          conclusion: { type: 'string', required: true },
          limitations: { type: 'array', required: true, items: { type: 'string' } },
          provenance: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              sourceId: { type: 'string', required: true },
              query: { type: 'string', required: true },
              queriedAt: { type: 'string', required: true },
              dataVersion: { type: 'string', required: true },
              toolName: { type: 'string', required: true },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => value as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return valueOrThrow(await runSignalPrecheck(args, config, process.env, exec.signal))
    },
    presentCall: args => presentFaersCall(args as { query?: string }),
    presentResult: (_args, result) => presentFaersResult(result),
  }))
}
