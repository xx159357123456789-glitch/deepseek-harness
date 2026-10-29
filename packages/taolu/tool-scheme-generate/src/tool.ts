/**
 * The `taolu_scheme_generate` tool: one bounded run that fills one manifest
 * template's declared slots with the caller's values and AI materials,
 * self-checks the product, and writes the draft docx to the configured output
 * directory.
 *
 * The tool owns the run's status: `generated` is a fully supplied fill and
 * `generated_with_pending` is a fill where at least one slot carries the
 * canonical pending placeholder — both are successes a reader presents as
 * themselves, never as failures. Every other failure is returned as a stable
 * code except caller cancellation, which throws the registry's abort identity.
 * @module @deepseek-ai/dsh-tool-scheme-generate/tool
 */

import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import { PENDING_PLACEHOLDER, TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from './constants.ts'
import { TaoluSchemeError, type TaoluSchemeErrorCode } from './errors.ts'
import { generateDraft } from './generate.ts'
import { buildResult } from './result.ts'
import { declaredSlots, findTemplateEntry, loadManifest, readTemplateBytes } from './templates.ts'
import type { TaoluSchemeConfig } from './types.ts'
import { resultSchema, WIRE_BOUNDS, type TaoluSchemeResult, type TemplateManifestEntry } from './wire.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type TaoluSchemeOutcome =
  | { kind: 'settled'; result: TaoluSchemeResult }
  | { kind: 'failure'; code: TaoluSchemeErrorCode; message: string }

/** The model-supplied arguments before slot-map validation. */
export interface SchemeGenerateArgs {
  templateId: string
  values?: Record<string, unknown>
  aiMaterials?: Record<string, unknown>
}

/** Everything one run needs beyond its request. */
export interface RunSchemeGenerationDeps {
  /** Validated deployment configuration. */
  config: TaoluSchemeConfig
}

/**
 * Run one scheme generation.
 *
 * The manifest is re-read on every call, so a manifest replaced after
 * activation is read through its new version; the template bytes are
 * SHA-256-verified against the manifest before the fill consumes them.
 *
 * Every failure this capability can produce is returned as a stable code
 * rather than thrown, except caller cancellation: an aborted call must reach
 * the tool registry as an abort so it settles with the registry's own
 * cancellation identity.
 * @param args - the model arguments: template id plus the two slot maps.
 * @param deps - the validated configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runSchemeGeneration(
  args: SchemeGenerateArgs,
  deps: RunSchemeGenerationDeps,
  signal: AbortSignal,
): Promise<TaoluSchemeOutcome> {
  assertNotAborted(signal)
  try {
    // The registry's argument validation owns the string type; the body checks
    // the values the schema cannot express (blankness, length, slot closure).
    const templateId = args.templateId
    if (templateId.trim() === '') throw new TaoluSchemeError('INVALID_INPUT', 'templateId 不能为空')
    if (templateId.length > WIRE_BOUNDS.templateId) {
      throw new TaoluSchemeError('INVALID_INPUT', `templateId 至多长 ${String(WIRE_BOUNDS.templateId)} 字符`)
    }
    const manifest = loadManifest(deps.config.manifestPath)
    const entry = findTemplateEntry(manifest, templateId)
    const templateBytes = readTemplateBytes(deps.config, entry)
    const values = parseSlotMap(args.values, 'values', deps.config.maxValueChars)
    const aiMaterials = parseSlotMap(args.aiMaterials, 'aiMaterials', deps.config.maxValueChars)
    validateSlotDiscipline(entry, values, aiMaterials)
    assertNotAborted(signal)
    const generated = await generateDraft({ entry, templateBytes, values, aiMaterials })
    assertNotAborted(signal)
    const outputPath = await writeDraft(deps.config, entry.fileName, generated.docxBytes)
    const generatedAt = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z')
    return {
      kind: 'settled',
      result: buildResult({
        entry,
        templateSha256: entry.sha256,
        outputPath,
        outputBytes: generated.docxBytes.length,
        report: generated.report,
        generatedAt,
      }),
    }
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    if (error instanceof TaoluSchemeError) return { kind: 'failure', code: error.code, message: error.message }
    throw error
  }
}

/**
 * Validate one slot map at the model-JSON boundary: keys are bounded slot
 * names and values are strings within the configured bound. The registry's
 * parameter schema owns the object shape itself; this checks what the schema
 * cannot express.
 * @param raw - the raw argument value; `undefined` means the empty map.
 * @param label - which map, for error messages.
 * @param maxValueChars - the configured per-value bound.
 * @returns the typed map.
 * @throws {TaoluSchemeError} `INVALID_INPUT` naming the offending key or value.
 */
function parseSlotMap(raw: Record<string, unknown> | undefined, label: 'values' | 'aiMaterials', maxValueChars: number): Record<string, string> {
  if (raw === undefined) return {}
  const map: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key === '' || key.length > WIRE_BOUNDS.marker) {
      throw new TaoluSchemeError('INVALID_INPUT', `${label} 的槽名必须非空且至多长 ${String(WIRE_BOUNDS.marker)} 字符`)
    }
    if (typeof value !== 'string') {
      throw new TaoluSchemeError('INVALID_INPUT', `${label}[${JSON.stringify(key)}] 必须是字符串`)
    }
    if (value.length > maxValueChars) {
      throw new TaoluSchemeError('INVALID_INPUT', `${label}[${JSON.stringify(key)}] 至多长 ${String(maxValueChars)} 字符，实际 ${String(value.length)}`)
    }
    map[key] = value
  }
  return map
}

/**
 * The slot discipline (review findings F1/F2): slot keys are closed under the
 * template's manifest entry — extra keys are rejected — and a value never
 * carries a curly pair or a declared marker, which would corrupt a later
 * replacement or the residue gate.
 * @param entry - the manifest entry whose slots form the vocabulary.
 * @param values - the validated values map.
 * @param aiMaterials - the validated AI-materials map.
 * @throws {TaoluSchemeError} `INVALID_INPUT` naming the offending key or value.
 */
function validateSlotDiscipline(
  entry: TemplateManifestEntry,
  values: Record<string, string>,
  aiMaterials: Record<string, string>,
): void {
  const slots = declaredSlots(entry)
  const valuesAllowed = new Set(slots.filter(slot => slot.source === 'values').map(slot => slot.slot))
  const aiAllowed = new Set(slots.filter(slot => slot.source === 'aiMaterials').map(slot => slot.slot))
  for (const key of Object.keys(values)) {
    if (!valuesAllowed.has(key)) {
      throw new TaoluSchemeError('INVALID_INPUT', `values 的槽名 ${JSON.stringify(key)} 不在模板 ${entry.id} 的清单内（可用：${[...valuesAllowed].join('、') || '无'}）`)
    }
  }
  for (const key of Object.keys(aiMaterials)) {
    if (!aiAllowed.has(key)) {
      throw new TaoluSchemeError('INVALID_INPUT', `aiMaterials 的槽名 ${JSON.stringify(key)} 不在模板 ${entry.id} 的清单内（可用：${[...aiAllowed].join('、') || '无'}）`)
    }
  }
  const markers = slots.map(slot => slot.marker)
  for (const [label, map] of [['values', values], ['aiMaterials', aiMaterials]] as const) {
    for (const [key, value] of Object.entries(map)) {
      if (value.includes('{{') || value.includes('}}')) {
        throw new TaoluSchemeError('INVALID_INPUT', `${label}[${JSON.stringify(key)}] 不得包含 {{ 或 }} 序列`)
      }
      const hit = markers.find(marker => value.includes(marker))
      if (hit !== undefined) {
        throw new TaoluSchemeError('INVALID_INPUT', `${label}[${JSON.stringify(key)}] 不得包含清单标记 ${JSON.stringify(hit)}`)
      }
    }
  }
}

/**
 * Write the draft docx into the configured output directory under a unique
 * name: `<模板名>.draft-<yyyymmdd-hhmmss>-<id>.docx`.
 * @param config - the validated configuration.
 * @param templateFile - the template's file name (basename, manifest-validated).
 * @param bytes - the repacked draft bytes.
 * @returns the absolute path of the written draft.
 * @throws {TaoluSchemeError} `OUTPUT_UNWRITABLE` when the write fails.
 */
async function writeDraft(config: TaoluSchemeConfig, templateFile: string, bytes: Buffer): Promise<string> {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const fileName = `${templateFile.replace(/\.docx$/iu, '')}.draft-${stamp}-${randomUUID().slice(0, 8)}.docx`
  const path = resolve(config.outputDir, fileName)
  try {
    await writeFile(path, bytes)
  } catch (error) {
    // Node fs errors are Error instances.
    const message = error instanceof Error
      ? error.message
      : /* v8 ignore next -- defensive non-Error formatting; fs throws Errors */ String(error)
    throw new TaoluSchemeError('OUTPUT_UNWRITABLE', `草稿写入失败（${path}）：${message}`)
  }
  return path
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {TaoluSchemeError} for a failure outcome, carrying its stable code.
 */
export function valueOrThrow(outcome: TaoluSchemeOutcome): TaoluSchemeResult {
  if (outcome.kind === 'settled') return outcome.result
  throw new TaoluSchemeError(outcome.code, outcome.message)
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the scheme generation call was cancelled', 'AbortError')
}

/**
 * Throw the registry's cancellation identity when the caller has aborted.
 * Checked again after every await: the signal can flip while the fill runs.
 * @param signal - the caller's cancellation signal.
 */
function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError()
}

/** The gate id → Chinese label mapping the render text uses. */
const GATE_LABELS: Record<string, string> = {
  structure: '结构完整',
  zero_residue: '正文零残留',
  slot_closure: '槽名封闭',
  count_alignment: '计数对齐',
}

/**
 * The model-facing text of one result: the conclusion, the draft path with
 * its provenance, the slot counts with any pending slots named, the gate
 * summary, and the limitations.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluSchemeResult): string {
  const lines = [value.conclusion, '', `产物：${value.outputPath}（${String(value.outputBytes)} 字节）`]
  lines.push(`模板：${value.templateId}（SHA-256 ${value.templateSha256}）`)
  const pending = value.hasPending ? `，待定占位 ${String(value.pendingSlots.length)} 槽（${value.pendingSlots.join('、')}）——草稿含待定项` : ''
  lines.push(`槽位：已填充 ${String(value.filledSlots)} 个${pending}`)
  const gates = value.report.gates.map(gate => `${GATE_LABELS[gate.id] as string} ${gate.ok ? '✅' : '❌'}`).join('；')
  lines.push(`自检：${gates}（范围仅正文 word/document.xml；批注残留 ${String(value.report.commentsResidue.length)} 个）`)
  lines.push('', '限制：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}

/**
 * Pending-call presentation: a card titled by the template id.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluSchemeCall(args: { templateId?: string }): GenericCallView {
  const templateId = args.templateId ?? ''
  return { card: 'generic', title: templateId, rawInput: templateId }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluSchemeResult(_args: { templateId?: string }, result: ToolResult): GenericCallView | undefined {
  const meta = schemeMetaFromResult(result)
  if (meta === undefined) return undefined
  // The validated envelope always carries its conclusion; no fallback exists.
  return { card: 'generic', title: meta.conclusion }
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 * Malformed, foreign, or version-mismatched metadata returns `undefined` so a
 * reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function schemeResultMeta(meta: unknown): TaoluSchemeResult | undefined {
  const parsed = resultSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for a
 * failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
function schemeMetaFromResult(result: ToolResult): TaoluSchemeResult | undefined {
  return result.isError ? undefined : schemeResultMeta(result.meta)
}

/** One gate report as the output schema declares it. */
const gateReportSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true, enum: ['structure', 'zero_residue', 'slot_closure', 'count_alignment'] },
    ok: { type: 'boolean', required: true },
    detail: { type: 'string', required: true },
  },
} as const

/** One slot application as the output schema declares it. */
const slotApplicationSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    slot: { type: 'string', required: true },
    source: { type: 'string', required: true, enum: ['values', 'aiMaterials'] },
    pending: { type: 'boolean', required: true },
    replacements: { type: 'integer', required: true },
  },
} as const

/** The self-check report as the output schema declares it. */
const reportSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    gates: { type: 'array', required: true, items: gateReportSpec },
    slots: { type: 'array', required: true, items: slotApplicationSpec },
    pendingSlots: { type: 'array', required: true, items: { type: 'string' } },
    commentsResidue: { type: 'array', required: true, items: { type: 'string' } },
    paragraphsOriginal: { type: 'integer', required: true },
    paragraphsOutput: { type: 'integer', required: true },
  },
} as const

/**
 * The output schema of one settled run. The schema requires the envelope
 * fields every status carries, so a body that forgot one fails at the
 * registry instead of returning a value a reader would have to interpret.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['generated', 'generated_with_pending'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_SCHEME_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_SCHEME_TOOL_NAME },
    generatedAt: { type: 'string', required: true },
    templateId: { type: 'string', required: true },
    templateFile: { type: 'string', required: true },
    templateSha256: { type: 'string', required: true },
    outputPath: { type: 'string', required: true },
    outputBytes: { type: 'integer', required: true },
    filledSlots: { type: 'integer', required: true },
    pendingSlots: { type: 'array', required: true, items: { type: 'string' } },
    hasPending: { type: 'boolean', required: true },
    report: { ...reportSpec, required: true },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/**
 * Register the `taolu_scheme_generate` tool.
 *
 * The body re-reads the manifest and the template on every call, so activation
 * does not block on the files beyond the inspection `apply` runs, and an asset
 * replaced afterwards is read through its new version (or fails its integrity
 * proof).
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluSchemeGenerateTool(ctx: Context, config: TaoluSchemeConfig): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_SCHEME_TOOL_NAME,
    description: '用选定的方案模板生成方案草稿 docx：把人填变量（values）与 AI 物料（aiMaterials）按清单注入模板槽位'
      + '（run-aware 替换，跨 run 拆分的标记也能命中），随后执行四道自检（结构完整、正文零残留、槽名封闭、计数对齐），'
      + '通过后把草稿写入输出目录并随结果返回自检报告。槽名封闭于该模板的清单条目：多给的槽名被拒绝；未给或显式给'
      + `「${PENDING_PLACEHOLDER}」的槽位以占位文本填充，草稿标记「含待定项」——绝不虚构物料。价格、周期、交付承诺等`
      + '商务文本只来自模板原文，本工具不生成也不修改；草稿仅供内部评审，不会自动外发。',
    parameters: {
      templateId: {
        type: 'string',
        required: true,
        description: `模板 id，逐字取自模板清单；至多长 ${String(WIRE_BOUNDS.templateId)} 字符。`,
      },
      values: {
        type: 'object',
        additionalProperties: true,
        description: '人填变量：键为该模板清单内的花括号变量名（如 研究对象）或方括号标记原文（如 [数据集]），值为填入文本。'
          + `缺省或显式给「${PENDING_PLACEHOLDER}」表示该槽待定占位。`,
      },
      aiMaterials: {
        type: 'object',
        additionalProperties: true,
        description: 'AI 物料：键为该模板清单内的 AI 标记原文（如 [英文名]），值为按调研上下文生成的素材。'
          + `缺省或显式给「${PENDING_PLACEHOLDER}」表示该槽待定占位。`,
      },
    },
    output: {
      // The registry validates the body against `outputSchema` before render,
      // so a value here is already canonical; the zod schema in `./wire` is
      // the reading side (`schemeResultMeta`) and the specs' drift check.
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => value,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const outcome = await runSchemeGeneration(args, { config }, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // specs drive a value of each status through `resultSchema`, so a drift
      // between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall: presentTaoluSchemeCall,
    presentResult: (args, result) => presentTaoluSchemeResult(args, result),
  }))
}
