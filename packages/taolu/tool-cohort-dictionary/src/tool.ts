/**
 * The `taolu_cohort_variable_search` tool: one bounded run that reads both
 * cohort variable dictionaries and returns the keyword's hits with their
 * queue, provenance, and the standing license and evidence declarations.
 *
 * The tool is the only caller of the dictionary readers. It owns the run's
 * status: `completed` requires at least one hit, `no_match` is a limited
 * success about the dictionaries alone, and every successful result carries
 * the CHARLS license declaration (commercial use and redistribution are
 * forbidden; the data owner accepted the risk, REQ-W3-002), the CLHLS
 * evidence-status declaration (no verified evidence; the variable dictionary
 * is all this capability reads), and the dictionary-only scope declaration.
 * A failure — including a request the bounds reject — is a stable error value,
 * never a result without its declarations.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'
import type { TaoluCohortConfig, TaoluCohortDictionaryRead, TaoluCohortResult } from './types.ts'
import { TaoluCohortError, type TaoluCohortErrorCode } from './errors.ts'
import { isGatewayMode } from './config.ts'
import { searchDictionaries, type DictionarySearch } from './match.ts'
import { cohortMetaFromResult, cohortMetaFromValue } from './result.ts'
import type { DictionaryReadPolicy } from './dictionary.ts'

/**
 * The CHARLS license declaration every successful result carries. The CHARLS
 * terms forbid commercial use and redistribution, and this product is used for
 * presales; the data owner accepted the risk (REQ-W3-002) and the platform
 * must never present that as a settled legal conclusion.
 */
export const CHARLS_LICENSE_LIMITATION
  = 'CHARLS 数据许可明文禁止商业用途与再分发；本平台用于售前（商业）场景，数据所有方已决定自担风险继续（REQ-W3-002）。这不是法律结论。'

/** The CLHLS evidence-status declaration every successful result carries. */
export const CLHLS_EVIDENCE_LIMITATION
  = 'CLHLS：证据矩阵列 0/901 全空、无已登记证据（W0-B）——该队列暂无已核验证据，仅有变量字典。'

/**
 * The dictionary-only scope declaration every successful result carries: a hit
 * states what the dictionaries list, and a miss is never a claim that a
 * variable does not exist in reality.
 */
export const DICTIONARY_ONLY_LIMITATION
  = '本结果仅描述变量字典：命中说明字典收录该关键词，未命中仅说明字典无命中，不构成现实中该变量不存在的结论。'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type TaoluCohortOutcome =
  | { kind: 'settled'; result: TaoluCohortResult }
  | { kind: 'failure'; code: TaoluCohortErrorCode; message: string }

/** A dictionary reader the tool reads through; specs supply a fixture implementation. */
export type DictionaryReader = (policy: DictionaryReadPolicy) => Promise<{
  charls: TaoluCohortDictionaryRead
  clhls: TaoluCohortDictionaryRead
}>

/** Everything one run needs beyond its request. */
export interface RunSearchDeps {
  /** Reads both configured dictionaries. */
  readDictionaries: DictionaryReader
  /** Validated deployment configuration. */
  config: TaoluCohortConfig
}

/**
 * Run one keyword search over both dictionaries.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity and never rewrites a previous terminal record.
 * @param keyword - the request text exactly as the model supplied it.
 * @param deps - the dictionary reader and configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runSearch(
  keyword: string,
  deps: RunSearchDeps,
  signal: AbortSignal,
): Promise<TaoluCohortOutcome> {
  const { config } = deps
  const trimmed = keyword.trim()
  if (trimmed.length === 0) return failure('INVALID_INPUT', 'the keyword must be a non-empty string')
  if (trimmed.length > config.maxQueryChars) {
    return failure('INVALID_INPUT', `the keyword must be at most ${String(config.maxQueryChars)} characters`)
  }
  if (signal.aborted) throw abortError()
  if (isGatewayMode(config)) return runGatewaySearch(trimmed, config, signal)
  let charls: TaoluCohortDictionaryRead
  let clhls: TaoluCohortDictionaryRead
  try {
    const reads = await deps.readDictionaries(readPolicy(config))
    charls = reads.charls
    clhls = reads.clhls
  } catch (error: unknown) {
    return fromThrown(error)
  }
  if (signal.aborted) throw abortError()
  const search = searchDictionaries(trimmed, charls, clhls, config.maxMatches)
  return {
    kind: 'settled',
    result: {
      status: search.matches.length > 0 ? 'completed' : 'no_match',
      metaVersion: TAOLU_COHORT_META_VERSION,
      tool: TAOLU_COHORT_TOOL_NAME,
      conclusion: conclusion(trimmed, search.totalMatches, charls, clhls),
      limitations: limitations(search, config.maxMatches, charls, clhls),
      ...search.matches.length === 0 ? {} : { hits: search.matches },
      sources: [sourceOf(charls), sourceOf(clhls)],
      totalMatches: search.totalMatches,
      truncated: search.truncated,
    },
  }
}

/**
 * Run one keyword search against the gateway's `/api/cohort/search`.
 *
 * A 200 body is the gateway's own settled result JSON (the server side runs
 * this package's local `runSearch` and passes its result through), so it is
 * returned as the settled result unchanged. Any other outcome — a non-200
 * status or a failed request — is the stable `GATEWAY_ERROR` failure; caller
 * cancellation still throws so the registry keeps its own terminal identity.
 * @param keyword - the trimmed request text.
 * @param config - a gateway-mode configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runGatewaySearch(keyword: string, config: TaoluCohortConfig, signal: AbortSignal): Promise<TaoluCohortOutcome> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 60000
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = (): void => controller.abort()
  signal.addEventListener('abort', forwardAbort)
  const url = `${config.gatewayUrl}/api/cohort/search?q=${encodeURIComponent(keyword)}`
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      return failure('GATEWAY_ERROR', `the gateway answered ${String(response.status)} for ${url}`)
    }
    return { kind: 'settled', result: await response.json() as TaoluCohortResult }
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    if (timedOut) {
      return failure('GATEWAY_ERROR', `the gateway request for ${url} exceeded ${String(timeoutMs)} ms`)
    }
    const message = error instanceof Error ? error.message : String(error)
    return failure('GATEWAY_ERROR', `the gateway request for ${url} failed: ${message}`)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

/** The dictionary read policy one configuration describes. */function readPolicy(config: TaoluCohortConfig): DictionaryReadPolicy {
  return {
    dataDir: config.dataDir,
    maxFileBytes: config.maxFileBytes,
    maxRecords: config.maxRecords,
  }
}

/** One settled failure envelope with no evidence. */
function failure(code: TaoluCohortErrorCode, message: string): TaoluCohortOutcome {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome. */
function fromThrown(error: unknown): TaoluCohortOutcome {
  if (error instanceof TaoluCohortError) return failure(error.code, error.message)
  const message = error instanceof Error ? error.message : String(error)
  return failure('INVALID_SOURCE', message)
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the cohort dictionary search call was cancelled', 'AbortError')
}

/** The per-queue dictionary sizes one conclusion reports. */
function dictionarySizes(charls: TaoluCohortDictionaryRead, clhls: TaoluCohortDictionaryRead): string {
  return `CHARLS ${String(charls.records)} 条、CLHLS ${String(clhls.records)} 条`
}

/**
 * The conclusion one run states, in either status. It names the keyword, the
 * dictionaries it searched, and the hit count; a `no_match` conclusion repeats
 * the dictionary-only scope so the prose alone never reads as an existence claim.
 */
function conclusion(keyword: string, totalMatches: number, charls: TaoluCohortDictionaryRead, clhls: TaoluCohortDictionaryRead): string {
  const searched = `已在 CHARLS 与 CLHLS 变量字典（${dictionarySizes(charls, clhls)}）中检索关键词「${keyword}」`
  if (totalMatches === 0) return `${searched}，无命中。这只说明两份字典没有收录该关键词，不构成该变量不存在的结论。`
  return `${searched}，共命中 ${String(totalMatches)} 个变量。`
}

/**
 * What no run of this capability can establish, whatever it hit. The three
 * standing declarations accompany every successful result, and a cut hit
 * count is stated rather than left implicit.
 * @param search - the search outcome the run reports.
 * @param maxMatches - the configured bound that may have cut the hits.
 * @param charls - the CHARLS dictionary read.
 * @param clhls - the CLHLS dictionary read.
 * @returns the limitation list.
 */
function limitations(
  search: DictionarySearch,
  maxMatches: number,
  charls: TaoluCohortDictionaryRead,
  clhls: TaoluCohortDictionaryRead,
): string[] {
  return [
    CHARLS_LICENSE_LIMITATION,
    CLHLS_EVIDENCE_LIMITATION,
    DICTIONARY_ONLY_LIMITATION,
    ...search.truncated
      ? [`命中数超过单次报告上限（${String(maxMatches)}），仅返回前 ${String(search.matches.length)} 条；totalMatches ${String(search.totalMatches)} 为字典内全部命中数。`]
      : [],
    ...charls.recordsTruncated || clhls.recordsTruncated
      ? ['配置的 maxRecords 低于字典实际条数，仅保留每份字典的前若干条；本结果的检索范围因此小于完整字典。']
      : [],
  ]
}

/** The wire source one dictionary read reports; the configured path never leaves the Host. */
function sourceOf(read: TaoluCohortDictionaryRead) {
  return {
    queue: read.queue,
    file: read.file,
    sha256: read.sha256,
    byteSize: read.byteSize,
    encoding: read.encoding,
    modifiedAt: read.modifiedAt,
    records: read.records,
    recordsTruncated: read.recordsTruncated,
  }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so the projection can correlate them
 * with the call; only cancellation throws, because the registry owns that
 * terminal identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluCohortError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: TaoluCohortOutcome): TaoluCohortResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluCohortError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the keyword.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluCohortCall(args: { keyword: string }): GenericCallView {
  return { card: 'generic', title: args.keyword, kind: 'search', rawInput: args.keyword }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluCohortResult(_args: { keyword: string }, result: ToolResult): GenericCallView | undefined {
  const meta = cohortMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion ?? `队列变量检索: ${meta.status}`, kind: 'search' }
}

/** One dictionary source as the output schema declares it. */
const sourceRowSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    queue: { type: 'string', required: true, enum: ['CHARLS', 'CLHLS'] },
    file: { type: 'string', required: true },
    sha256: { type: 'string', required: true },
    byteSize: { type: 'integer', required: true },
    encoding: { type: 'string', required: true, enum: ['gbk', 'utf-8'] },
    modifiedAt: { type: 'string', required: true },
    records: { type: 'integer', required: true },
    recordsTruncated: { type: 'boolean', required: true },
  },
} as const

/** One hit as the output schema declares it. */
const hitRowSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    queue: { type: 'string', required: true, enum: ['CHARLS', 'CLHLS'] },
    variable: { type: 'string', required: true },
    meaning: { type: 'string', required: true },
    file: { type: 'string', required: true },
    sha256: { type: 'string', required: true },
    rowNumber: { type: 'integer', required: true },
  },
} as const

/**
 * The output schema of one settled run.
 *
 * The status-specific fields are optional so one closed object covers every
 * legal terminal status, and `additionalProperties: false` rejects any field
 * this capability never produces. `limitations` is required for every
 * successful status, so a body that forgot the license or evidence
 * declarations fails at the registry instead of reaching the model.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['completed', 'no_match'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_COHORT_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_COHORT_TOOL_NAME },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    hits: { type: 'array', items: hitRowSchema },
    sources: { type: 'array', required: true, items: sourceRowSchema },
    totalMatches: { type: 'integer', required: true },
    truncated: { type: 'boolean', required: true },
  },
} as const

/**
 * Register the `taolu_cohort_variable_search` tool.
 *
 * The body reads both dictionaries on every call, so activation does not block
 * on the files and a source replaced afterwards is read through its new bytes
 * (and reported through its new SHA-256).
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - the dictionary reader.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluCohortTool(
  ctx: Context,
  config: TaoluCohortConfig,
  deps: { readDictionaries: DictionaryReader },
): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_COHORT_TOOL_NAME,
    description: '在 CHARLS 与 CLHLS 两个队列的变量字典中按关键词检索变量，返回命中变量的名称、含义、所在队列、来源行号与字典文件 SHA-256，以及两份字典的读取报告（条数、编码、SHA-256）。每次结果都携带许可与证据声明：CHARLS 许可明文禁止商业用途与再分发（数据所有方自担风险，REQ-W3-002），CLHLS 暂无已核验证据、仅有变量字典。本工具只检索变量字典，不返回个体数据、微观数据或任何效应估计；未命中仅说明字典无命中，不构成该变量不存在的结论。',
    parameters: {
      keyword: {
        type: 'string',
        required: true,
        description: `检索关键词，最多 ${String(config.maxQueryChars)} 字符；命中变量名或含义即返回。`,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => cohortMetaFromValue(value) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { keyword: string }
      const outcome = await runSearch(request.keyword, {
        readDictionaries: deps.readDictionaries,
        config,
      }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // tool spec drives a value of each status through the registry, so a
      // drift between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluCohortCall,
    presentResult: (args, result) => presentTaoluCohortResult(args as { keyword: string }, result),
  }))
}

/**
 * The model-facing text of one result: the conclusion, each hit with its
 * queue and row provenance, the dictionary read report, and the limitations —
 * whose license and evidence declarations the model must read alongside every
 * answer this tool feeds.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluCohortResult): string {
  const lines = [value.conclusion]
  const hits = value.hits ?? []
  if (hits.length > 0) {
    lines.push('', '命中变量：')
    for (const hit of hits) {
      lines.push(`- [${hit.queue}] ${hit.variable} —— ${hit.meaning}（${hit.file} 第 ${String(hit.rowNumber)} 行）`)
    }
    if (value.truncated) {
      lines.push(`（命中共 ${String(value.totalMatches)} 个，仅列出前 ${String(hits.length)} 个）`)
    }
  }
  lines.push('', '字典读取报告：')
  for (const source of value.sources) {
    lines.push(`- ${source.queue}：${source.file}（${String(source.records)} 条${source.recordsTruncated ? '，已截断' : ''}，${source.encoding}，sha256 ${source.sha256}）`)
  }
  if (value.limitations.length > 0) {
    lines.push('', '限制与声明：')
    for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  }
  return lines.join('\n')
}
