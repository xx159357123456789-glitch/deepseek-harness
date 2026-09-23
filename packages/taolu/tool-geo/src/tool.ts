/**
 * The `taolu_geo_feasibility` tool: one bounded run that answers a single
 * question about one GEO series — how many samples it has, which
 * characteristics field separates the groups, and how many samples each group
 * holds — read from the NCBI series-matrix metadata.
 *
 * The tool owns the run's outcome union. `notFound`, `networkError`,
 * `parseError`, and `limitExceeded` are settled results the model reads, not
 * thrown failures: the archived kernel's `except Exception: return []` turned
 * network failures into "no matrix file", and this capability's core rule is
 * that no failure may be shaped like an absence. Only a malformed input and
 * caller cancellation leave the run as errors.
 * @module @deepseek-ai/dsh-tool-geo/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  NO_CONTROL_LIMITATION,
  NO_GROUPING_LIMITATION,
  GPL_ID_PATTERN,
  GSE_ID_PATTERN,
  STANDING_LIMITATION,
  TAOLU_GEO_META_VERSION,
  TAOLU_GEO_TOOL_NAME,
} from './constants.ts'
import { WIRE_BOUNDS } from './wire.ts'
import { MappingCache, cacheKeyFor } from './cache.ts'
import { TaoluGeoError, type TaoluGeoErrorCode } from './errors.ts'
import {
  abortError,
  buildMatrixUrl,
  discoverMultiGplPlatforms,
  extractSampleMapping,
  fetchMatrixLines,
  type FetchLike,
} from './matrix.ts'
import { geoMetaFromResult } from './result.ts'
import type { TaoluGeoConfig, TaoluGeoMappedResult, TaoluGeoResult, TaoluGeoUnavailableOutcome } from './types.ts'

/** A run that settled with a record, or with the stable failure that replaced it. */
export type TaoluGeoRunOutcome =
  | { kind: 'settled'; result: TaoluGeoResult }
  | { kind: 'failure'; code: TaoluGeoErrorCode; message: string }

/** Everything one run needs beyond its request. */
export interface RunSampleMappingDeps {
  /** The fetch face the run issues its requests through. */
  fetch: FetchLike
  /** The mapped-result cache the run reads and fills. */
  cache: MappingCache
  /** Validated deployment configuration. */
  config: TaoluGeoConfig
}

/** One settled failure envelope with no measurement. */
function failedOutcome(code: TaoluGeoErrorCode, message: string): TaoluGeoRunOutcome {
  return { kind: 'failure', code, message }
}

/** The current instant, as both the retrieval time and the record's time. */
function now(): string {
  return new Date().toISOString()
}

/**
 * Run one sample-mapping request through the taolu gateway's `/api/geo/gse`
 * route: one GET whose 200 body is this package's own result JSON, produced
 * server-side by the same `runSampleMapping`. A non-200 answer or a transport
 * failure is one `GATEWAY_ERROR`; the outcome distinctions live in the
 * gateway's 200 body, which passes through as the settled result.
 * @param request - the request exactly as the model supplied it.
 * @param deps - the fetch face and the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable gateway failure.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runViaGateway(
  request: { gseId: string; gplId?: string | undefined },
  deps: RunSampleMappingDeps,
  signal: AbortSignal,
): Promise<TaoluGeoRunOutcome> {
  const { config } = deps
  const base = config.gatewayUrl ?? ''
  let url = `${base}/api/geo/gse/${encodeURIComponent(request.gseId)}`
  if (request.gplId !== undefined && request.gplId !== '') url += `?gplId=${encodeURIComponent(request.gplId)}`
  const deadline = new AbortController()
  const timer = setTimeout(() => { deadline.abort() }, config.gatewayRequestTimeoutMs ?? 90_000)
  const forwardAbort = (): void => { deadline.abort() }
  signal.addEventListener('abort', forwardAbort, { once: true })
  try {
    const response = await deps.fetch(url, { headers: { accept: 'application/json' }, signal: deadline.signal })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return failedOutcome('GATEWAY_ERROR', `gateway at ${base} answered HTTP ${String(response.status)} for ${url}${detail === '' ? '' : `: ${detail.slice(0, 200)}`}`)
    }
    return { kind: 'settled', result: await response.json() as TaoluGeoResult }
  } catch (error) {
    if (signal.aborted) throw abortError()
    const reason = error instanceof Error ? error.message : String(error)
    return failedOutcome('GATEWAY_ERROR', `gateway request to ${url} did not complete: ${reason}`)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

/**
 * Assemble one unavailable result from the failure a run settled with. The
 * conclusion names the exact address and states what the outcome does not
 * mean, so a `notFound` can never read as "the dataset does not exist".
 * @param gseId - the queried series accession.
 * @param outcome - the distinct source failure.
 * @param sourceUrl - the address the run read from, or last attempted.
 * @param detail - the observed transport, status, or bound fact.
 * @param retrievedAt - the instant the run settled.
 * @returns the settled unavailable envelope.
 */
function unavailableResult(
  gseId: string,
  outcome: TaoluGeoUnavailableOutcome,
  sourceUrl: string,
  detail: string,
  retrievedAt: string,
): TaoluGeoResult {
  const conclusion = outcome === 'notFound'
    ? `GEO 在 ${sourceUrl} 下没有 series matrix 文件（HTTP 404）。这只说明所配置来源在该地址没有此文件，不代表该数据集不存在、没有样本或不适合研究。`
    : outcome === 'networkError'
      ? `对 ${sourceUrl} 的请求未完成（${detail}），本次没有样本结构结论。这是可重试的暂时状态，不是「无数据」。`
      : outcome === 'parseError'
        ? `已取得 ${sourceUrl} 的内容，但无法解析为可读的 series matrix 元数据（${detail}），本次没有样本结构结论。`
        : `已取得 ${sourceUrl} 的内容，但超出部署配置的上限（${detail}），本次拒绝处理以保护会话。`
  return {
    outcome,
    metaVersion: TAOLU_GEO_META_VERSION,
    tool: TAOLU_GEO_TOOL_NAME,
    gseId,
    gplId: '',
    sourceUrl,
    retrievedAt,
    conclusion,
    limitations: [STANDING_LIMITATION],
    detail,
  }
}

/**
 * The conclusion of one mapped run: the sample structure and its keyword role
 * labels, traceable to the measured counts, with the standing caveat that the
 * roles are heuristic.
 * @param result - the mapped envelope whose counts the conclusion restates.
 * @returns the conclusion text.
 */
function mappedConclusion(result: TaoluGeoMappedResult): string {
  const groupEntries = Object.entries(result.groups)
  const groupText = groupEntries
    .map(([name, group]) => `${name === '' ? '（未标注）' : name} ${String(group.count)} 例（${group.role === '' ? '角色未标注' : group.role}）`)
    .join('、')
  const keyText = result.groupingKey === ''
    ? '未能在 characteristics 中确定分组字段'
    : `按 characteristics 字段「${result.groupingKey}」分为 ${String(groupEntries.length)} 组`
  return `${result.gseId} 共 ${String(result.totalSamples)} 个样本，${keyText}：${groupText}。该结构基于 series matrix 元数据，control/disease 为关键词启发式判定。`
}

/**
 * Assemble one mapped result and fill the cache. The raw per-sample
 * `characteristics` values stay in the reader: only the derived grouping
 * label, role, title, and source name reach any result field.
 * @param gseId - the queried series accession.
 * @param usedGpl - the platform of the matrix actually read, `''` when none.
 * @param sourceUrl - the matrix address the rows came from.
 * @param mapping - the extracted sample structure.
 * @param retrievedAt - the instant the source answer was settled.
 * @returns the settled mapped envelope.
 */
function mappedResult(
  gseId: string,
  usedGpl: string,
  sourceUrl: string,
  mapping: Extract<ReturnType<typeof extractSampleMapping>, { kind: 'mapped' }>['mapping'],
  retrievedAt: string,
): TaoluGeoMappedResult {
  const result: TaoluGeoMappedResult = {
    outcome: 'mapped',
    metaVersion: TAOLU_GEO_META_VERSION,
    tool: TAOLU_GEO_TOOL_NAME,
    gseId,
    gplId: usedGpl,
    sourceUrl,
    retrievedAt,
    conclusion: '',
    limitations: [STANDING_LIMITATION],
    totalSamples: mapping.totalSamples,
    groupingKey: mapping.groupingKey,
    groups: mapping.groups,
    samples: mapping.samples,
  }
  const hasControl = Object.entries(mapping.groups).some(([name, group]) => name !== '' && group.role === 'control')
  if (!hasControl) result.limitations.push(NO_CONTROL_LIMITATION)
  if (mapping.groupingKey === '') result.limitations.push(NO_GROUPING_LIMITATION)
  result.conclusion = mappedConclusion(result)
  return result
}

/**
 * Run one GEO sample-structure check.
 *
 * The fetch sequence follows the archived kernel's strategy — platform-free
 * matrix first, then the requested platform's file, then the multi-platform
 * discovery — with the archived failure paths replaced by the outcome union.
 * A cache hit answers from the mapped result of an earlier identical query
 * and issues no request; failures are never cached, so a retry always
 * reaches the source again.
 * @param request - the request exactly as the model supplied it.
 * @param deps - the fetch face, the cache, and the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runSampleMapping(
  request: { gseId: string; gplId?: string | undefined },
  deps: RunSampleMappingDeps,
  signal: AbortSignal,
): Promise<TaoluGeoRunOutcome> {
  const { config } = deps
  const gseId = request.gseId
  if (!GSE_ID_PATTERN.test(gseId) || gseId.length > WIRE_BOUNDS.gseId) {
    return failedOutcome('INVALID_INPUT', `gseId must match ${String(GSE_ID_PATTERN.source)} and be at most ${String(WIRE_BOUNDS.gseId)} characters, got ${JSON.stringify(gseId.slice(0, 32))}`)
  }
  const requestedGpl = request.gplId ?? ''
  if (request.gplId !== undefined && (!GPL_ID_PATTERN.test(requestedGpl) || requestedGpl.length > WIRE_BOUNDS.gplId)) {
    return failedOutcome('INVALID_INPUT', `gplId must match ${String(GPL_ID_PATTERN.source)} and be at most ${String(WIRE_BOUNDS.gplId)} characters when provided, got ${JSON.stringify(requestedGpl.slice(0, 32))}`)
  }
  if (signal.aborted) throw abortError()

  // Remote mode: the gateway runs the identical reader server-side, so this
  // run issues one request and answers with the body it returns. The gateway
  // owns its own cache, so the local cache is bypassed.
  if (config.gatewayUrl !== undefined && config.gatewayUrl !== '') {
    return await runViaGateway(request, deps, signal)
  }

  const cacheKey = cacheKeyFor(gseId, requestedGpl)
  const cached = deps.cache.get(cacheKey)
  if (cached !== undefined) return { kind: 'settled', result: cached }

  let fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, ''), config, signal)
  let usedGpl = ''
  if (fetchOutcome.kind === 'notFound' && requestedGpl !== '') {
    fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, requestedGpl), config, signal)
    if (fetchOutcome.kind === 'lines') usedGpl = requestedGpl
  }
  if (fetchOutcome.kind === 'notFound') {
    const discovery = await discoverMultiGplPlatforms(deps.fetch, gseId, config, signal)
    if (discovery.kind === 'platforms' && discovery.platforms.length > 0) {
      // Prefer the requested platform when the directory lists it, else the
      // first listed file, as the archived kernel picked. One fetch per
      // candidate: the list is ordered and the loop always breaks on the
      // first entry.
      const ordered = requestedGpl !== '' && discovery.platforms.includes(requestedGpl) ? [requestedGpl] : discovery.platforms
      for (const pick of ordered) {
        fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, pick), config, signal)
        if (fetchOutcome.kind === 'lines') usedGpl = pick
        break
      }
    } else if (discovery.kind !== 'platforms') {
      // A failed directory read stays the failure it is: the archived kernel
      // turned this into "no matrix files" and then into a false notFound. A
      // directory that answers without files cites the canonical matrix
      // address, the one a reader would re-check.
      const failureUrl = discovery.kind === 'notFound' ? buildMatrixUrl(gseId, requestedGpl) : discovery.url
      return { kind: 'settled', result: unavailableResult(gseId, discovery.kind, failureUrl, discovery.detail, now()) }
    }
  }

  const retrievedAt = now()
  if (fetchOutcome.kind !== 'lines') {
    return { kind: 'settled', result: unavailableResult(gseId, fetchOutcome.kind, fetchOutcome.url, fetchOutcome.detail, retrievedAt) }
  }
  const extraction = extractSampleMapping(fetchOutcome.lines, config.maxSamples)
  if (extraction.kind === 'parseError' || extraction.kind === 'limitExceeded') {
    return { kind: 'settled', result: unavailableResult(gseId, extraction.kind, fetchOutcome.url, extraction.detail, retrievedAt) }
  }
  const result = mappedResult(gseId, usedGpl, fetchOutcome.url, extraction.mapping, retrievedAt)
  deps.cache.set(cacheKey, result)
  return { kind: 'settled', result }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns source failures as settled values so the projection
 * can fold them with their outcome; only cancellation and invalid input
 * throw, because the registry owns those terminal identities.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluGeoError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: TaoluGeoRunOutcome): TaoluGeoResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluGeoError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the queried accession.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluGeoCall(args: { gseId: string }): GenericCallView {
  return { card: 'generic', title: args.gseId, kind: 'search', rawInput: args.gseId }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluGeoResult(_args: { gseId: string }, result: ToolResult): GenericCallView | undefined {
  const meta = geoMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/** Fields every settled result carries, as the output schema declares them. */
const commonSpec = {
  metaVersion: { type: 'integer', required: true, const: TAOLU_GEO_META_VERSION },
  tool: { type: 'string', required: true, const: TAOLU_GEO_TOOL_NAME },
  gseId: { type: 'string', required: true },
  gplId: { type: 'string', required: true },
  sourceUrl: { type: 'string', required: true },
  retrievedAt: { type: 'string', required: true },
  conclusion: { type: 'string', required: true },
  limitations: { type: 'array', required: true, items: { type: 'string' } },
} as const

/** The mapped arm of the output schema: closed, and the only arm with samples. */
const mappedSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: { type: 'string', required: true, enum: ['mapped'] },
    ...commonSpec,
    totalSamples: { type: 'integer', required: true },
    groupingKey: { type: 'string', required: true },
    groups: { type: 'object', additionalProperties: true, required: true },
    samples: { type: 'object', additionalProperties: true, required: true },
  },
} as const

/** The unavailable arm: closed, carries the observed detail and no samples. */
const unavailableSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: { type: 'string', required: true, enum: ['notFound', 'networkError', 'parseError', 'limitExceeded'] },
    ...commonSpec,
    detail: { type: 'string', required: true },
  },
} as const

/**
 * The output schema of one settled run: an exact-one union of two closed
 * objects, so a failure value carrying sample fields — and a success value
 * carrying a failure detail — are both rejected by the registry.
 */
const outputSchema = {
  oneOf: [mappedSchema, unavailableSchema],
} as const

/**
 * Register the `taolu_geo_feasibility` tool.
 *
 * The body issues its requests on every call, so activation performs no
 * retrieval and a source replaced afterwards is read through its new value.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the fetch face; a composition or spec supplies its own.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluGeoTool(
  ctx: Context,
  config: TaoluGeoConfig,
  deps: { fetch?: FetchLike; cache?: MappingCache } = {},
): () => void {
  const cache = deps.cache ?? new MappingCache(config.cacheTtlMs)
  return ctx.tools.register(defineTool({
    name: TAOLU_GEO_TOOL_NAME,
    description: 'Assess one GEO series (GSE) for study feasibility: how many samples it has, which characteristics field separates the experimental groups, and how many samples each group holds, read from the NCBI series-matrix metadata. The result distinguishes notFound (GEO has no matrix at the queried address), networkError (the request did not complete; retryable), parseError (content arrived but was unreadable), and limitExceeded (the configured bounds refused it) — none of these states that the dataset does not exist. It reads no expression values, no supplementary files, and no raw per-sample characteristics.',
    parameters: {
      gseId: {
        type: 'string',
        required: true,
        description: 'GEO series accession, matching GSE plus digits, for example GSE31210.',
      },
      gplId: {
        type: 'string',
        description: 'Optional GEO platform accession (GPL plus digits) for a multi-platform series.',
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value as TaoluGeoResult) }],
      presentationMeta: (_args, value) => value as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { gseId: string; gplId?: string }
      const outcome = await runSampleMapping(request, {
        fetch: deps.fetch ?? fetch,
        cache,
        config,
      }, exec.signal)
      // The declared schema fixes every field each arm carries, and the spec
      // drives a value of each outcome through the registry, so a drift
      // between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluGeoCall,
    presentResult: (args, result) => presentTaoluGeoResult(args as { gseId: string }, result),
  }))
}

/**
 * The model-facing text of one result: the conclusion, the exact address and
 * retrieval instant a planner re-runs and audits, the measured structure or
 * the distinct failure state, and every limitation.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluGeoResult): string {
  const lines = [
    value.conclusion,
    '',
    `来源：${value.sourceUrl}`,
    `检索时间：${value.retrievedAt}`,
  ]
  if (value.outcome === 'mapped') {
    lines.push(
      '',
      `总样本数：${String(value.totalSamples)}`,
      `分组字段：${value.groupingKey === '' ? '（未确定）' : value.groupingKey}`,
    )
    for (const [name, group] of Object.entries(value.groups)) {
      lines.push(`- ${name === '' ? '（未标注）' : name}：${String(group.count)} 例（${group.role === '' ? '角色未标注' : group.role}）`)
    }
  } else {
    lines.push(
      '',
      `状态：${value.outcome}`,
      `详情：${value.detail}`,
    )
  }
  lines.push('', '限制：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}
