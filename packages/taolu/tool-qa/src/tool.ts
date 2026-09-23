/**
 * The four qa adapter tools: `qa_answer`, `qa_triage`, `qa_phenotype_source`,
 * and `qa_knowledge`.
 *
 * Each tool is one existing qa-service endpoint's function behind a validated
 * boundary, and each owns the same run shape: check the request, load the
 * configured service, call that one function, convert its validated return, and
 * report every failure as a stable code rather than a thrown value. Caller
 * cancellation is the one exception — an aborted call must reach the tool
 * registry as an abort so it settles with the registry's own cancellation
 * identity.
 *
 * The service functions take no cancellation signal, so a cancel that arrives
 * after a call starts is observed at the next boundary the adapter owns: the
 * call is not interrupted mid-flight, and no partly converted reading is
 * published.
 * @module @deepseek-ai/dsh-tool-qa/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import {
  QA_ANSWER_TOOL_NAME,
  QA_KNOWLEDGE_TOOL_NAME,
  QA_PHENOTYPE_SOURCE_TOOL_NAME,
  TAOLU_QA_META_VERSION,
  QA_TRIAGE_TOOL_NAME,
} from './constants.ts'
import { TaoluQaError, type TaoluQaErrorCode } from './errors.ts'
import { toAnswerRecord, toKnowledgeRecord, toPhenotypeRecord, toTriageRecord } from './convert.ts'
import { qaMetaFromResult, qaPresentationMeta } from './result.ts'
import { loadService, assembleAnswerRequest, type QaService } from './service.ts'
import { isRemoteMode } from './config.ts'
import { WIRE_BOUNDS, serviceAnswerPackageSchema, type ServiceAnswerPackage } from './wire.ts'
import type {
  TaoluQaAnswerRecord,
  TaoluQaKnowledgeRecord,
  TaoluQaPhenotypeRecord,
  TaoluQaRecord,
  TaoluQaTriageRecord,
} from './wire.ts'
import type { TaoluQaConfig } from './types.ts'

/** A run that settled with a record, or with the stable failure that replaced it. */
export type TaoluQaOutcome<T> =
  | { kind: 'settled'; record: T }
  | { kind: 'failure'; code: TaoluQaErrorCode; message: string }

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the qa call was cancelled', 'AbortError')
}

/** One settled failure envelope with no reading. */
function failure<T>(code: TaoluQaErrorCode, message: string): TaoluQaOutcome<T> {
  return { kind: 'failure', code, message }
}

/** Convert a thrown value into a stable failure outcome. */
function fromThrown<T>(error: unknown): TaoluQaOutcome<T> {
  if (error instanceof TaoluQaError) return failure(error.code, error.message)
  return failure('SERVICE_FAILED', error instanceof Error ? error.message : String(error))
}

/**
 * Check one request text the way the service's own endpoints check it.
 *
 * The text is checked but never rewritten: extraction reads the caller's
 * whitespace and line breaks, so trimming here would change the reading the
 * service produces.
 * @param text - the request text exactly as the model supplied it.
 * @param config - the deployment configuration supplying the character bound.
 * @returns the failure to report, or `undefined` when the request is acceptable.
 */
function checkRequest<T>(text: string, config: TaoluQaConfig): TaoluQaOutcome<T> | undefined {
  if (text.trim() === '') {
    return failure('INVALID_INPUT', 'the request text must be a non-empty string')
  }
  if (text.length > config.maxTextChars) {
    return failure('INVALID_INPUT', `the request text must be at most ${String(config.maxTextChars)} characters`)
  }
  return undefined
}

/**
 * One `qa_answer` request: pasted text, saved scheme files, or both. At least
 * one of the two must be present.
 */
export interface TaoluQaAnswerRequest {
  /** Pasted request text; optional when `files` carries at least one path. */
  text?: string
  /** Saved scheme-file paths, merged in order; at most {@link WIRE_BOUNDS.answerFiles}. */
  files?: readonly string[]
}

/**
 * Check one answer request's presence, file count, and — for a text-only
 * request — its character bound. Per-file checks run where the file is read,
 * so a file refusal names its own path.
 * @param request - the request exactly as the model supplied it.
 * @param config - the deployment configuration supplying the character bound.
 * @returns the failure to report, or `undefined` when the request is acceptable.
 */
function checkAnswerRequest<T>(request: TaoluQaAnswerRequest, config: TaoluQaConfig): TaoluQaOutcome<T> | undefined {
  const files = request.files ?? []
  const hasText = typeof request.text === 'string' && request.text.trim() !== ''
  if (!hasText && files.length === 0) {
    return failure('INVALID_INPUT', 'the request needs pasted text or at least one scheme file')
  }
  if (files.length > WIRE_BOUNDS.answerFiles) {
    return failure(
      'INVALID_INPUT',
      `the request carries at most ${String(WIRE_BOUNDS.answerFiles)} scheme files, got ${String(files.length)}`,
    )
  }
  if (files.length === 0) return checkRequest(request.text ?? '', config)
  return undefined
}

/**
 * Run one adapter call: load the configured service, perform the call, and
 * convert its reading.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @param perform - the service call and its conversion.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function perform<T>(
  config: TaoluQaConfig,
  signal: AbortSignal,
  performCall: (service: QaService) => Promise<T> | T,
): Promise<TaoluQaOutcome<T>> {
  if (signal.aborted) throw abortError()
  try {
    const service = await loadService(config.qaServiceRoot)
    if (signal.aborted) throw abortError()
    const record = await performCall(service)
    if (signal.aborted) throw abortError()
    return { kind: 'settled', record }
  } catch (error: unknown) {
    if (error instanceof DOMException) throw error
    return fromThrown(error)
  }
}

/**
 * The remote mode's docx reader: docx extraction needs the local qa-service
 * checkout, which a gateway deployment does not load, so a docx scheme file is
 * refused with the gateway's stable code instead of failing later.
 */
const remoteDocxReader: Pick<QaService, 'readDocx'> = {
  async readDocx(): Promise<never> {
    throw new TaoluQaError(
      'GATEWAY_ERROR',
      'reading a .docx scheme file needs the local qa-service checkout, which the gateway deployment does not load; '
        + 'convert the file to .txt or .md, or clear gatewayUrl to run locally',
    )
  },
}

/**
 * POST one request text to the gateway's `/api/qa` endpoint and read its answer
 * package.
 *
 * The gateway loads the same qa-service checkout and returns its
 * `answerPackage` return unchanged, so the 200 body is validated against the
 * same schema the local load validates with and converted by the same record
 * conversion. The one AbortController owns both the caller's signal and the
 * configured timeout budget: a caller abort settles as cancellation, a timeout
 * or any network failure as `GATEWAY_ERROR`.
 * @param text - the assembled request text, exactly as the local mode would hand the service.
 * @param config - the deployment configuration supplying the gateway URL and timeout.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's validated answer package.
 * @throws {DOMException} `AbortError` when the caller aborted.
 * @throws {TaoluQaError} `GATEWAY_ERROR` when the request fails or the gateway answers a non-200 status.
 * @throws {TaoluQaError} `SERVICE_RESULT_INVALID` when the 200 body breaks the service's published contract.
 */
async function postAnswerPackage(text: string, config: TaoluQaConfig, signal: AbortSignal): Promise<ServiceAnswerPackage> {
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new DOMException('gateway request timed out', 'TimeoutError')),
    config.gatewayRequestTimeoutMs ?? 120000,
  )
  const onCallerAbort = (): void => controller.abort(abortError())
  signal.addEventListener('abort', onCallerAbort, { once: true })
  let response: Response
  try {
    response = await fetch(`${(config.gatewayUrl ?? '').trim().replace(/\/+$/u, '')}/api/qa`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    })
  } catch (error: unknown) {
    // A caller abort surfaces as the registry's cancellation identity; every
    // other failure — unreachable gateway, timeout, broken transport — is one
    // stable gateway code.
    if (signal.aborted) throw abortError()
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new TaoluQaError(
      'GATEWAY_ERROR',
      `the qa gateway could not be reached: ${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onCallerAbort)
  }
  const body = await response.text()
  if (!response.ok) {
    let detail = ''
    try {
      const parsed = JSON.parse(body) as { error?: unknown; code?: unknown }
      detail = typeof parsed.code === 'string' ? ` (${parsed.code}${typeof parsed.error === 'string' ? `: ${parsed.error}` : ''})` : ''
    } catch {
      // The gateway's non-200 body is `{ error, code }`; a non-JSON body keeps
      // the status line only.
    }
    throw new TaoluQaError(
      'GATEWAY_ERROR',
      `the qa gateway answered ${String(response.status)} ${response.statusText}${detail}: ${(config.gatewayUrl ?? '').trim()}/api/qa`,
    )
  }
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch (error) {
    throw new TaoluQaError(
      'GATEWAY_ERROR',
      `the qa gateway's 200 body is not JSON: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  const parsedPackage = serviceAnswerPackageSchema.safeParse(json)
  if (!parsedPackage.success) {
    throw new TaoluQaError(
      'SERVICE_RESULT_INVALID',
      'the qa gateway returned a value outside the service\'s published contract: '
        + parsedPackage.error.issues.map(issue => `${issue.path.map(String).join('.') || '<root>'}: ${issue.message}`).join('; '),
    )
  }
  return parsedPackage.data
}

/**
 * Run one answer call in remote mode: assemble the request text the same way
 * the local mode does — docx files excepted, refused by
 * {@link remoteDocxReader} — then POST it to the gateway and convert the
 * gateway's answer package by the same record conversion the local reading uses.
 * @param request - the pasted text and the saved file paths, at least one present.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled answer reading, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runRemoteAnswer(
  request: TaoluQaAnswerRequest,
  config: TaoluQaConfig,
  signal: AbortSignal,
): Promise<TaoluQaOutcome<TaoluQaAnswerRecord>> {
  if (signal.aborted) throw abortError()
  try {
    const text = await assembleAnswerRequest(request, remoteDocxReader, config)
    const overBound = checkRequest<TaoluQaAnswerRecord>(text, config)
    if (overBound !== undefined && overBound.kind === 'failure') {
      throw new TaoluQaError(overBound.code, overBound.message)
    }
    const pack = await postAnswerPackage(text, config, signal)
    if (signal.aborted) throw abortError()
    return { kind: 'settled', record: toAnswerRecord(pack, config) }
  } catch (error: unknown) {
    if (error instanceof DOMException) throw error
    return fromThrown(error)
  }
}

/**
 * Run one answer call: the pasted text and every saved scheme file merge into
 * one request text, which is then held to the same character bound a pasted
 * request is, before the service extracts the questions from it.
 * @param request - the pasted text and the saved file paths, at least one present.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled answer reading, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runAnswer(
  request: TaoluQaAnswerRequest,
  config: TaoluQaConfig,
  signal: AbortSignal,
): Promise<TaoluQaOutcome<TaoluQaAnswerRecord>> {
  const rejected = checkAnswerRequest<TaoluQaAnswerRecord>(request, config)
  if (rejected !== undefined) return rejected
  if (isRemoteMode(config)) return await runRemoteAnswer(request, config, signal)
  return await perform(config, signal, async (service) => {
    const text = await assembleAnswerRequest(request, service, config)
    // The merge reads real files, so the merged text is checked at the only
    // point its length is known; a file refusal above throws its own code.
    const overBound = checkRequest<TaoluQaAnswerRecord>(text, config)
    if (overBound !== undefined && overBound.kind === 'failure') {
      throw new TaoluQaError(overBound.code, overBound.message)
    }
    return toAnswerRecord(await service.answerPackage(text), config)
  })
}

/**
 * Run one triage call.
 * @param text - the request text exactly as the model supplied it.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled triage reading, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runTriage(
  text: string,
  config: TaoluQaConfig,
  signal: AbortSignal,
): Promise<TaoluQaOutcome<TaoluQaTriageRecord>> {
  if (isRemoteMode(config)) {
    return failure('GATEWAY_ERROR', 'the gateway deployment exposes no triage endpoint; clear gatewayUrl to run the local qa-service')
  }
  const rejected = checkRequest<TaoluQaTriageRecord>(text, config)
  if (rejected !== undefined) return rejected
  return await perform(config, signal, async service => toTriageRecord(await service.triage(text), config))
}

/**
 * Run one phenotype-source call.
 * @param text - the request text exactly as the model supplied it.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled PMID reading, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runPhenotypeSource(
  text: string,
  config: TaoluQaConfig,
  signal: AbortSignal,
): Promise<TaoluQaOutcome<TaoluQaPhenotypeRecord>> {
  if (isRemoteMode(config)) {
    return failure('GATEWAY_ERROR', 'the gateway deployment exposes no phenotype endpoint; clear gatewayUrl to run the local qa-service')
  }
  const rejected = checkRequest<TaoluQaPhenotypeRecord>(text, config)
  if (rejected !== undefined) return rejected
  return await perform(config, signal, async service => toPhenotypeRecord(await service.phenotypeSource(text), config))
}

/**
 * Run one knowledge-audit call.
 * @param config - the deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled audit reading, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runKnowledge(
  config: TaoluQaConfig,
  signal: AbortSignal,
): Promise<TaoluQaOutcome<TaoluQaKnowledgeRecord>> {
  if (isRemoteMode(config)) {
    return failure('GATEWAY_ERROR', 'the gateway deployment exposes no knowledge endpoint; clear gatewayUrl to run the local qa-service')
  }
  return await perform(config, signal, service => toKnowledgeRecord(service.readKnowledge(), config))
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool bodies return failures as values so the run's identity survives to
 * the projection; only cancellation throws, because the registry owns that
 * terminal identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluQaError} for a failure outcome, carrying its stable code.
 */
function valueOrThrow<T>(outcome: TaoluQaOutcome<T>): T {
  if (outcome.kind === 'settled') return outcome.record
  throw new TaoluQaError(outcome.code, outcome.message)
}

/**
 * Pending-call presentation: a card titled by the request, or by the tool's
 * name when the call carries none.
 * @param args - the model arguments for the pending call.
 * @param fallback - the title to use for a call with no request text.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluQaCall(args: { text?: string }, fallback: string): GenericCallView {
  const title = typeof args.text === 'string' && args.text.trim() !== '' ? args.text : fallback
  return { card: 'generic', title, kind: 'search', rawInput: title }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluQaResult(result: ToolResult): GenericCallView | undefined {
  const meta = qaMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/** One nullable retained field, as the output schema declares it. */
const nullableTextSpec = { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] } as const

/** One required array of strings. */
const textListSpec = { type: 'array', required: true, items: { type: 'string' } } as const

/**
 * The seven triage types as a closed optional-key object.
 *
 * The tool-output schema subset cannot express an open-keyed number map, and
 * qa-service's own histogram carries only the types that occurred, so the
 * record declares all seven and requires none.
 */
const byTypeSpec = {
  type: 'object',
  required: true,
  additionalProperties: false,
  properties: {
    A: { type: 'integer' },
    B: { type: 'integer' },
    C: { type: 'integer' },
    D: { type: 'integer' },
    E: { type: 'integer' },
    F: { type: 'integer' },
    G: { type: 'integer' },
  },
} as const

/** One retained source reference. */
const sourceRefSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    doc: { type: 'string', required: true },
    quote: { type: 'string', required: true },
  },
} as const

/** One retained answer item, every field qa-service's own. */
const answerItemSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    type: { type: 'string', required: true, enum: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] },
    outcome: { type: 'string', required: true, enum: ['answered', 'routed'] },
    rawQuestion: { type: 'string', required: true },
    sourceQuote: { type: 'string', required: true },
    background: { type: 'string', required: true },
    answer: nullableTextSpec,
    answerKind: { required: true, oneOf: [{ type: 'string', enum: ['verbatim', 'generated'] }, { type: 'null' }] },
    sourceEntryIds: { type: 'array', required: true, items: { type: 'string' } },
    pattern: nullableTextSpec,
    evidence: {
      required: true,
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            entryId: { type: 'string', required: true },
            sourceRefs: { type: 'array', required: true, items: sourceRefSpec },
            reviewer: nullableTextSpec,
            reviewedAt: nullableTextSpec,
          },
        },
        { type: 'null' },
      ],
    },
    supportingEntryIds: { type: 'array', required: true, items: { type: 'string' } },
    boundaries: textListSpec,
    advisories: textListSpec,
    routeTo: nullableTextSpec,
    routeReason: nullableTextSpec,
  },
} as const

/** One retained triage item. */
const triageItemSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    rawQuestion: { type: 'string', required: true },
    background: { type: 'string', required: true },
    type: { type: 'string', required: true, enum: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] },
    nextAction: { type: 'string', required: true },
    checklist: textListSpec,
    confidence: { type: 'number', required: true },
    g: {
      required: true,
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            riskLevel: { type: 'string', required: true, enum: ['high', 'medium'] },
            presupposedClaims: textListSpec,
            fragileSteps: textListSpec,
            fallbackAdvice: textListSpec,
            clientMessage: { type: 'string', required: true },
          },
        },
        { type: 'null' },
      ],
    },
  },
} as const

/** One retained approved knowledge entry. */
const knowledgeEntrySpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    track: { type: 'string', required: true, enum: ['生信', '临床'] },
    questionType: { type: 'string', required: true },
    rawQuestion: { type: 'string', required: true },
    background: { type: 'string', required: true },
    terms: textListSpec,
    minScore: { type: 'integer', required: true },
    approvedAnswer: { type: 'string', required: true },
    applicability: { type: 'string', required: true },
    boundaries: textListSpec,
    sourceRefs: { type: 'array', required: true, items: sourceRefSpec },
    reviewer: nullableTextSpec,
    reviewedAt: nullableTextSpec,
    revision: { type: 'integer', required: true },
  },
} as const

/** The shared prefix every record carries. */
const recordPrefix = {
  metaVersion: { type: 'integer', required: true, const: TAOLU_QA_META_VERSION },
  engine: { type: 'string', required: true, const: 'local' },
  conclusion: { type: 'string', required: true },
  limitations: textListSpec,
} as const

/** The output schema of one `qa_answer` run. */
const answerOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: QA_ANSWER_TOOL_NAME },
    ...recordPrefix,
    stats: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        total: { type: 'integer', required: true },
        answered: { type: 'integer', required: true },
        routed: { type: 'integer', required: true },
        byType: byTypeSpec,
      },
    },
    items: { type: 'array', required: true, items: answerItemSpec },
    itemsTruncated: { type: 'boolean', required: true },
    fieldsTruncated: { type: 'boolean', required: true },
  },
} as const

/** The output schema of one `qa_triage` run. */
const triageOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: QA_TRIAGE_TOOL_NAME },
    ...recordPrefix,
    items: { type: 'array', required: true, items: triageItemSpec },
    itemsTruncated: { type: 'boolean', required: true },
    fieldsTruncated: { type: 'boolean', required: true },
  },
} as const

/** The output schema of one `qa_phenotype_source` run. */
const phenotypeOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: QA_PHENOTYPE_SOURCE_TOOL_NAME },
    ...recordPrefix,
    outcome: { type: 'string', required: true, enum: ['answered', 'routed'] },
    phenotype: nullableTextSpec,
    pmids: { type: 'array', required: true, items: { type: 'string' } },
    routeReason: nullableTextSpec,
    detail: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        total: { type: 'integer', required: true },
        resolved: { type: 'integer', required: true },
        ambiguous: { type: 'integer', required: true },
        notFound: { type: 'integer', required: true },
      },
    },
    fieldsTruncated: { type: 'boolean', required: true },
  },
} as const

/** The output schema of one `qa_knowledge` run. */
const knowledgeOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: QA_KNOWLEDGE_TOOL_NAME },
    ...recordPrefix,
    revision: { type: 'string', required: true },
    entries: { type: 'array', required: true, items: knowledgeEntrySpec },
    entriesTruncated: { type: 'boolean', required: true },
    fieldsTruncated: { type: 'boolean', required: true },
  },
} as const

/**
 * Register the four qa adapter tools.
 *
 * Every call reads the configured service, so a checkout replaced after
 * activation is reached through its new modules instead of a stale import.
 * @param ctx - context whose `tools` registry receives the registrations.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters all four tools.
 */
export function applyTaoluQaTools(ctx: Context, config: TaoluQaConfig): () => void {
  const disposers = [
    ctx.tools.register(defineTool({
      name: QA_ANSWER_TOOL_NAME,
      description: 'Extract and answer the questions in one scheme document or customer message through the '
        + 'deployment\'s scheme-answer knowledge service: a question an approved knowledge entry covers is answered, '
        + 'and every other question is routed to the person or step that owns it. Returns one item per question with '
        + 'its outcome, the answer draft or the routing target and reason, the boundary text that applies to it, and '
        + 'the entry ids the draft came from. Answers are drafts for an internal scheme reviewer, not customer-facing text. '
        + 'The questions are extracted from the material itself — pasted text, uploaded files, or both — so no separate '
        + 'question argument exists; a document\'s question lists and docx comments are extracted with the body text. '
        + 'When the user\'s message carries scheme-file attachments, pass each one\'s saved copy path — the path in its '
        + 'attachment handle text after "saved at" — in files.',
      parameters: {
        text: {
          type: 'string',
          description: `Pasted scheme text, question list, or single question, at most ${String(config.maxTextChars)} characters. Omit when the material is all in files.`,
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Saved paths of uploaded scheme files (.docx, .txt, .md), at most 16, merged in order into one request. '
            + 'Take each path from the attachment handle text in the user\'s message.',
        },
      },
      output: {
        schema: answerOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderAnswerRecord(value) }],
        presentationMeta: (_args, value) => qaPresentationMeta(value as TaoluQaRecord),
      },
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const request = args as TaoluQaAnswerRequest
        return valueOrThrow(await runAnswer(request, config, exec.signal))
      },
      presentCall: args => presentTaoluQaCall(args as { text?: string }, QA_ANSWER_TOOL_NAME),
      presentResult: (_args, result) => presentTaoluQaResult(result),
    })),
    ctx.tools.register(defineTool({
      name: QA_TRIAGE_TOOL_NAME,
      description: 'Classify one scheme question or message into the seven scheme-answer types (A knowledge can '
        + 'answer, B needs research, C needs analysis, D the customer already decided, E commercial or service '
        + 'boundary, F general explanation, G scheme check) and report the next action, the checklist that type '
        + 'carries, and any scheme-check finding. It returns the classification only, never a knowledge-base answer.',
      parameters: {
        text: {
          type: 'string',
          required: true,
          description: `Question or text to classify, at most ${String(config.maxTextChars)} characters.`,
        },
      },
      output: {
        schema: triageOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderTriageRecord(value) }],
        presentationMeta: (_args, value) => qaPresentationMeta(value as TaoluQaRecord),
      },
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const request = args as { text: string }
        return valueOrThrow(await runTriage(request.text, config, exec.signal))
      },
      presentCall: args => presentTaoluQaCall(args as { text?: string }, QA_TRIAGE_TOOL_NAME),
      presentResult: (_args, result) => presentTaoluQaResult(result),
    })),
    ctx.tools.register(defineTool({
      name: QA_PHENOTYPE_SOURCE_TOOL_NAME,
      description: 'Look up the reference sources behind a phenotype through the deployment\'s phenotype knowledge '
        + 'base and PubMed, and return the PMIDs of the references that resolved to exactly one article. The answer '
        + 'is PMIDs only: no disease name, journal, impact factor, author, or gene count is added.',
      parameters: {
        text: {
          type: 'string',
          required: true,
          description: `Question naming one phenotype, at most ${String(config.maxTextChars)} characters.`,
        },
      },
      output: {
        schema: phenotypeOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderPhenotypeRecord(value) }],
        presentationMeta: (_args, value) => qaPresentationMeta(value as TaoluQaRecord),
      },
      // The lookup paces its own requests against one shared PubMed limit, so
      // parallel calls would multiply the rate this run is allowed to reach.
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        const request = args as { text: string }
        return valueOrThrow(await runPhenotypeSource(request.text, config, exec.signal))
      },
      presentCall: args => presentTaoluQaCall(args as { text?: string }, QA_PHENOTYPE_SOURCE_TOOL_NAME),
      presentResult: (_args, result) => presentTaoluQaResult(result),
    })),
    ctx.tools.register(defineTool({
      name: QA_KNOWLEDGE_TOOL_NAME,
      description: 'List the approved scheme-answer knowledge entries the deployment\'s knowledge service would '
        + 'answer from, with the revision of the knowledge file they were read from. An audit view for checking what '
        + 'the service can answer; it is not a search interface and takes no query.',
      parameters: {},
      output: {
        schema: knowledgeOutputSchema,
        render: (_args, value) => [{ type: 'text', text: renderKnowledgeRecord(value) }],
        presentationMeta: (_args, value) => qaPresentationMeta(value as TaoluQaRecord),
      },
      isConcurrencySafe: () => true,
      async execute(_args, exec) {
        return valueOrThrow(await runKnowledge(config, exec.signal))
      },
      presentCall: args => presentTaoluQaCall(args as { text?: string }, QA_KNOWLEDGE_TOOL_NAME),
      presentResult: (_args, result) => presentTaoluQaResult(result),
    })),
  ]
  return () => {
    for (const dispose of disposers) dispose()
  }
}

/**
 * The model-facing text of one answer reading: the conclusion, each question
 * with its answer or its route, and the boundary lines that apply.
 * @param value - the canonical answer record.
 * @returns the bounded text block.
 */
export function renderAnswerRecord(value: TaoluQaAnswerRecord): string {
  const lines = [value.conclusion]
  for (const item of value.items) {
    lines.push('', `${item.id} (${item.type}, ${item.outcome}): ${item.rawQuestion}`)
    if (item.outcome === 'answered') {
      lines.push(item.answer ?? '')
      if (item.sourceEntryIds.length > 0) lines.push(`source entries: ${item.sourceEntryIds.join(', ')}`)
    } else {
      lines.push(`routed to: ${item.routeTo ?? '(unstated)'}`)
      lines.push(`reason: ${item.routeReason ?? '(unstated)'}`)
    }
    if (item.boundaries.length > 0) {
      lines.push('boundaries:')
      for (const boundary of item.boundaries) lines.push(`- ${boundary}`)
    }
    if (item.advisories.length > 0) {
      lines.push('confirm before use:')
      for (const advisory of item.advisories) lines.push(`- ${advisory}`)
    }
  }
  lines.push('', ...limitationLines(value.limitations))
  return lines.join('\n')
}

/**
 * The model-facing text of one triage reading.
 * @param value - the canonical triage record.
 * @returns the bounded text block.
 */
export function renderTriageRecord(value: TaoluQaTriageRecord): string {
  const lines = [value.conclusion]
  for (const item of value.items) {
    lines.push('', `${item.id}: ${item.type} — ${item.nextAction} (confidence ${String(item.confidence)})`)
    for (const entry of item.checklist) lines.push(`- ${entry}`)
    if (item.g !== null) {
      lines.push(`scheme check (${item.g.riskLevel}):`)
      for (const claim of item.g.presupposedClaims) lines.push(`- assumed: ${claim}`)
      for (const step of item.g.fragileSteps) lines.push(`- depends on it: ${step}`)
      lines.push(`- suggested message: ${item.g.clientMessage}`)
    }
  }
  lines.push('', ...limitationLines(value.limitations))
  return lines.join('\n')
}

/**
 * The model-facing text of one phenotype reading: the PMIDs, and nothing else
 * beyond what the service itself reported about the lookup.
 * @param value - the canonical phenotype record.
 * @returns the bounded text block.
 */
export function renderPhenotypeRecord(value: TaoluQaPhenotypeRecord): string {
  const lines = [value.conclusion]
  if (value.outcome === 'answered') {
    lines.push('', `PMIDs: ${value.pmids.join(', ')}`)
  }
  lines.push('', ...limitationLines(value.limitations))
  return lines.join('\n')
}

/**
 * The model-facing text of one knowledge reading.
 * @param value - the canonical knowledge record.
 * @returns the bounded text block.
 */
export function renderKnowledgeRecord(value: TaoluQaKnowledgeRecord): string {
  const lines = [value.conclusion]
  for (const entry of value.entries) {
    lines.push('', `${entry.id} (${entry.track}, ${entry.questionType}): ${entry.rawQuestion}`)
    lines.push(entry.approvedAnswer)
    if (entry.boundaries.length > 0) {
      for (const boundary of entry.boundaries) lines.push(`boundary: ${boundary}`)
    }
  }
  lines.push('', ...limitationLines(value.limitations))
  return lines.join('\n')
}

/**
 * The limitation block every rendered result ends with.
 * @param limitations - the record's own limitation lines.
 * @returns the lines to append, empty when the record states none.
 */
function limitationLines(limitations: readonly string[]): string[] {
  if (limitations.length === 0) return []
  return ['Limitations:', ...limitations.map(limitation => `- ${limitation}`)]
}

/** Re-exported so a reader of this module names the same ceiling the tool checks. */
export { WIRE_BOUNDS }
