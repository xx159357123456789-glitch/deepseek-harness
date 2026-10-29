/**
 * The `taolu_nhanes_dictionary_lookup` tool: one bounded run that reads the
 * configured NHANES variable dictionary (locally, or through the gateway's
 * `/api/nhanes/search`) and returns the keyword's matches with their measured
 * dictionary structure and the standing limitations.
 *
 * The tool owns the run's status: `completed` requires at least one match,
 * `no_match` is a limited success about the dictionary alone, and every
 * successful result carries the standing declarations the upstream envelope
 * derives from the measured structure. A failure — including a request the
 * bounds reject — is a stable error value, never a result without its
 * declarations. The tool only retrieves the variable dictionary; it never
 * returns individual-level data, microdata, or any effect estimate.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { TaoluNhanesLookup } from '@deepseek-ai/dsh-nhanes-dictionary'
import { lookupNhanesVariables } from '@deepseek-ai/dsh-nhanes-dictionary'
import { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'
import type { TaoluNhanesResult, TaoluNhanesToolConfig } from './types.ts'
import { TaoluNhanesToolError, type TaoluNhanesToolErrorCode } from './errors.ts'
import { isGatewayMode } from './config.ts'
import { nhanesMetaFromResult, nhanesMetaFromValue } from './result.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type TaoluNhanesOutcome =
  | { kind: 'settled'; result: TaoluNhanesResult }
  | { kind: 'failure'; code: TaoluNhanesToolErrorCode; message: string }

/** Everything one run needs beyond its request. */
export interface RunLookupDeps {
  /** Validated deployment configuration. */
  config: TaoluNhanesToolConfig
}

/**
 * Run one keyword lookup over the configured dictionary.
 *
 * Every failure this capability can produce is returned as a stable code rather
 * than thrown, except caller cancellation: an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity and never rewrites a previous terminal record.
 * @param keyword - the request text exactly as the model supplied it.
 * @param deps - the configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runLookup(
  keyword: string,
  deps: RunLookupDeps,
  signal: AbortSignal,
): Promise<TaoluNhanesOutcome> {
  const { config } = deps
  const trimmed = keyword.trim()
  if (trimmed.length === 0) return failure('INVALID_INPUT', 'the keyword must be a non-empty string')
  if (trimmed.length > config.maxQueryChars) {
    return failure('INVALID_INPUT', `the keyword must be at most ${String(config.maxQueryChars)} characters`)
  }
  if (signal.aborted) throw abortError()
  const settled = isGatewayMode(config)
    ? await runGatewayLookup(trimmed, config, signal)
    : await runLocalLookup(trimmed, config)
  if ('kind' in settled) return settled
  if (signal.aborted) throw abortError()
  return { kind: 'settled', result: resultOfLookup(settled) }
}

/**
 * Run one keyword lookup against the deployment's local dictionary through the
 * upstream reader.
 * @param keyword - the trimmed request text.
 * @param config - a local-mode configuration.
 * @returns the settled lookup envelope, or the stable failure that replaced it.
 */
async function runLocalLookup(keyword: string, config: TaoluNhanesToolConfig): Promise<TaoluNhanesLookup | TaoluNhanesOutcome> {
  try {
    return await lookupNhanesVariables(keyword, {
      dataPath: config.dataPath,
      maxFileBytes: config.maxFileBytes,
      maxRecords: config.maxRecords,
      maxQueryChars: config.maxQueryChars,
      maxMatches: config.maxMatches,
      maxFieldChars: config.maxFieldChars,
    })
  } catch (error: unknown) {
    return fromThrown(error)
  }
}

/**
 * Run one keyword lookup against the gateway's `/api/nhanes/search`.
 *
 * A 200 body is the gateway's own settled lookup JSON (the server side runs
 * the same upstream `lookupNhanesVariables`), so it is returned as the settled
 * lookup unchanged. Any other outcome — a non-200 status, a body this package
 * cannot read as the upstream envelope, or a failed request — is the stable
 * `GATEWAY_ERROR` failure; caller cancellation still throws so the registry
 * keeps its own terminal identity.
 * @param keyword - the trimmed request text.
 * @param config - a gateway-mode configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's settled lookup, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runGatewayLookup(keyword: string, config: TaoluNhanesToolConfig, signal: AbortSignal): Promise<TaoluNhanesLookup | TaoluNhanesOutcome> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 60000
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = (): void => controller.abort()
  signal.addEventListener('abort', forwardAbort)
  const url = `${config.gatewayUrl}/api/nhanes/search?q=${encodeURIComponent(keyword)}`
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      return failure('GATEWAY_ERROR', `the gateway answered ${String(response.status)} for ${url}`)
    }
    const body = await response.json() as TaoluNhanesLookup
    if (body.tool !== TAOLU_NHANES_TOOL_NAME || body.metaVersion !== TAOLU_NHANES_META_VERSION) {
      return failure('GATEWAY_ERROR', `the gateway answered a payload this build cannot read for ${url}`)
    }
    return body
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    if (error instanceof TaoluNhanesToolError) return failure(error.code, error.message)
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

/**
 * Convert one upstream lookup envelope into this tool's canonical result: the
 * upstream `matched` reads as `completed`, the conclusion is composed here,
 * and every standing limitation travels unchanged.
 * @param lookup - the settled upstream envelope.
 * @returns the canonical tool result.
 */
function resultOfLookup(lookup: TaoluNhanesLookup): TaoluNhanesResult {
  const matched = lookup.matchCount > 0
  return {
    status: matched ? 'completed' : 'no_match',
    metaVersion: TAOLU_NHANES_META_VERSION,
    tool: TAOLU_NHANES_TOOL_NAME,
    conclusion: conclusionOf(lookup, matched),
    limitations: [...lookup.limitations],
    ...matched ? {
      matches: lookup.matches.map(match => ({ ...match, truncatedFields: [...match.truncatedFields] })),
    } : {},
    matchCount: lookup.matchCount,
    matchesTruncated: lookup.matchesTruncated,
    dictionaryFields: [...lookup.dictionaryFields],
    dictionary: {
      fields: [...lookup.dictionary.fields],
      recordCount: lookup.dictionary.recordCount,
      distinctVariableNames: lookup.dictionary.distinctVariableNames,
      moduleCount: lookup.dictionary.moduleCount,
      source: lookup.dictionary.source,
    },
  }
}

/**
 * The conclusion one run states, in either status. It names the keyword, the
 * dictionary it searched, and the match count; a `no_match` conclusion repeats
 * the dictionary-only scope so the prose alone never reads as an existence
 * claim.
 */
function conclusionOf(lookup: TaoluNhanesLookup, matched: boolean): string {
  const searched = `已在 NHANES 变量字典（${lookup.dictionary.source.fileName}，${String(lookup.dictionary.recordCount)} 条记录、${String(lookup.dictionary.moduleCount)} 个数据模块）中检索关键词「${lookup.query}」`
  if (!matched) return `${searched}，无命中。这只是该字典没有收录该关键词的有界事实，不构成该变量不存在的结论。`
  return `${searched}，共命中 ${String(lookup.matchCount)} 个变量。`
}

/** One settled failure envelope with no evidence. */
function failure(code: TaoluNhanesToolErrorCode, message: string): TaoluNhanesOutcome {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome, keeping the upstream code. */
function fromThrown(error: unknown): TaoluNhanesOutcome {
  if (error instanceof TaoluNhanesToolError) return failure(error.code, error.message)
  const code = typeof (error as { code?: unknown })?.code === 'string' ? String((error as { code: string }).code) : undefined
  if (code !== undefined && code !== 'ABORTED' && code !== 'ABORTED_BEFORE_DISPATCH') {
    return failure(code as TaoluNhanesToolErrorCode, error instanceof Error ? error.message : String(error))
  }
  const message = error instanceof Error ? error.message : String(error)
  return failure('INVALID_DICTIONARY', message)
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the NHANES dictionary lookup call was cancelled', 'AbortError')
}

/**
 * Pending-call presentation: a card titled by the keyword.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluNhanesCall(args: { keyword: string }): GenericCallView {
  return { card: 'generic', title: args.keyword, kind: 'search', rawInput: args.keyword }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluNhanesResult(_args: { keyword: string }, result: ToolResult): GenericCallView | undefined {
  const meta = nhanesMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/** One matched row as the output schema declares it. */
const matchRowSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    variableName: { type: 'string', required: true },
    category: { type: 'string', required: true },
    module: { type: 'string', required: true },
    summaryEn: { type: 'string', required: true },
    descriptionZh: { type: 'string', required: true },
    descriptionEn: { type: 'string', required: true },
    population: { type: 'string', required: true },
    truncatedFields: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/** The measured dictionary as the output schema declares it. */
const dictionarySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fields: { type: 'array', required: true, items: { type: 'string' } },
    recordCount: { type: 'integer', required: true },
    distinctVariableNames: { type: 'integer', required: true },
    moduleCount: { type: 'integer', required: true },
    source: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        fileName: { type: 'string', required: true },
        sha256: { type: 'string', required: true },
        bytes: { type: 'integer', required: true },
        readMs: { type: 'integer', required: true },
      },
    },
  },
} as const

/**
 * The output schema of one settled run. The status-specific fields are
 * optional so one closed object covers every legal terminal status, and
 * `additionalProperties: false` rejects any field this capability never
 * produces. `limitations` is required for every successful status, so a body
 * that forgot the standing declarations fails at the registry instead of
 * reaching the model.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['completed', 'no_match'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_NHANES_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_NHANES_TOOL_NAME },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    matches: { type: 'array', items: matchRowSchema },
    matchCount: { type: 'integer', required: true },
    matchesTruncated: { type: 'boolean', required: true },
    dictionaryFields: { type: 'array', required: true, items: { type: 'string' } },
    dictionary: dictionarySchema,
  },
} as const

/**
 * Register the `taolu_nhanes_dictionary_lookup` tool.
 *
 * The body reads the dictionary on every call, so activation does not block on
 * the file's content and a source replaced afterwards is read through its new
 * bytes (and reported through its new SHA-256).
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluNhanesTool(ctx: Context, config: TaoluNhanesToolConfig): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_NHANES_TOOL_NAME,
    description: '在部署的 NHANES 变量字典中按关键词检索变量名，返回命中变量的名称、所属 Category、数据模块、中英文变量说明与调查人群，以及字典的实测结构（字段清单、记录数、去重变量数、模块数、文件 SHA-256）。本工具只检索变量字典，不返回个体数据、微观数据或任何效应估计；命中数是字典内变量名的子串计数，不构成 NHANES 数据可用性的证据；未命中仅说明字典无命中，不构成该变量不存在的结论。',
    parameters: {
      keyword: {
        type: 'string',
        required: true,
        description: `检索关键词，最多 ${String(config.maxQueryChars)} 字符；命中变量名即返回。`,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value as TaoluNhanesResult) }],
      presentationMeta: (_args, value) => nhanesMetaFromValue(value as TaoluNhanesResult) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { keyword: string }
      const outcome = await runLookup(request.keyword, { config }, exec.signal)
      if (outcome.kind === 'settled') return outcome.result
      throw new TaoluNhanesToolError(outcome.code, outcome.message)
    },
    presentCall: presentTaoluNhanesCall,
    presentResult: (args, result) => presentTaoluNhanesResult(args as { keyword: string }, result),
  }))
}

/**
 * The model-facing text of one result: the conclusion, each match with its
 * module provenance, the measured dictionary report, and the standing
 * limitations the model must read alongside every answer this tool feeds.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluNhanesResult): string {
  const lines = [value.conclusion]
  const matches = value.matches ?? []
  if (matches.length > 0) {
    lines.push('', '命中变量：')
    for (const match of matches) {
      lines.push(`- [${match.module}] ${match.variableName} —— ${match.summaryEn}（人群：${match.population}）`)
    }
    if (value.matchesTruncated) {
      lines.push(`（命中共 ${String(value.matchCount)} 个，仅列出前 ${String(matches.length)} 个）`)
    }
  }
  const source = value.dictionary.source
  lines.push('', '字典读取报告：')
  lines.push(`- ${source.fileName}（${String(value.dictionary.recordCount)} 条记录，${String(value.dictionary.moduleCount)} 个模块，sha256 ${source.sha256}）`)
  if (value.limitations.length > 0) {
    lines.push('', '限制与声明：')
    for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  }
  return lines.join('\n')
}
