/**
 * The generation orchestration: fill every declared slot run-aware, then prove
 * the produced document through the four self-check gates before anything may
 * be delivered.
 *
 * The gates are the machine proof that the fill did exactly what the manifest
 * declares and nothing else: structure (the repacked docx re-reads, paragraph
 * count preserved, `w:t` tags balanced), zero residue in the body text (no
 * declared marker and no curly pair survives), slot closure (the applied set
 * and the provided keys are exactly the manifest's), and count alignment (each
 * slot's replacements equal its original occurrences, and the original's
 * generic tokens are exactly the declared markers — template drift fails
 * here). A red gate blocks delivery with `SELF_CHECK_FAILED`; nothing is
 * written.
 *
 * Residue scope is the body (`word/document.xml`) only (F3): comment markers
 * in `word/comments.xml` are reported in `commentsResidue`, never silently
 * filled or silently dropped.
 * @module @deepseek-ai/dsh-tool-scheme-generate/generate
 */

import { PENDING_PLACEHOLDER } from './constants.ts'
import {
  applyMarker,
  collectMarkerTokens,
  countOccurrences,
  paragraphTexts,
  readCommentsXml,
  readDocumentXml,
  repackDocx,
  runTextBalance,
  valueToRunXml,
} from './engine.ts'
import { TaoluSchemeError } from './errors.ts'
import type { DeclaredSlot } from './templates.ts'
import { declaredSlots } from './templates.ts'
import type {
  TaoluSchemeGateReport,
  TaoluSchemeReport,
  TaoluSchemeSlotApplication,
  TemplateManifestEntry,
} from './wire.ts'
import { WIRE_BOUNDS } from './wire.ts'

/** Everything one generation consumes: the manifest entry, its verified bytes, and the two input maps. */
export interface GenerateInput {
  entry: TemplateManifestEntry
  templateBytes: Buffer
  values: Record<string, string>
  aiMaterials: Record<string, string>
}

/** One generation's product: the produced XML, the repacked bytes, and the self-check report. */
export interface GenerateOutput {
  documentXml: string
  docxBytes: Buffer
  report: TaoluSchemeReport
}

/** Everything the gate evaluation needs, at the moment the produced document exists. */
export interface SelfCheckInput {
  originalXml: string
  outputXml: string
  /** The produced document repacked as docx bytes. */
  repackedBytes: Buffer
  /** The verified template bytes (comments residue is read from these). */
  originalBytes: Buffer
  declared: DeclaredSlot[]
  applications: TaoluSchemeSlotApplication[]
  providedValues: Record<string, string>
  providedAiMaterials: Record<string, string>
}

/**
 * Whether one caller-supplied value means "pending": absent, blank, or the
 * canonical placeholder itself. Pending slots are filled with the placeholder
 * and listed in the report — the engine never invents a value.
 * @param value - the supplied value, if any.
 * @returns true when the slot must carry the pending placeholder.
 */
export function isPendingValue(value: string | undefined): boolean {
  return value === undefined || value.trim() === '' || value === PENDING_PLACEHOLDER
}

/**
 * Fill every declared slot and run the four self-check gates over the product.
 * @param input - the manifest entry, its verified bytes, and the two validated input maps.
 * @returns the produced document and its report.
 * @throws {TaoluSchemeError} `SELF_CHECK_FAILED` naming every red gate; nothing is delivered.
 */
export async function generateDraft(input: GenerateInput): Promise<GenerateOutput> {
  const declared = declaredSlots(input.entry)
  const originalXml = await readDocumentXml(input.templateBytes)
  let xml = originalXml
  const applications: TaoluSchemeSlotApplication[] = []
  for (const slot of declared) {
    const value = slot.source === 'values' ? input.values[slot.slot] : input.aiMaterials[slot.slot]
    const pending = isPendingValue(value)
    // A non-pending value is defined by `isPendingValue`'s contract; the cast
    // states it instead of carrying a dead fallback.
    const applied = applyMarker(xml, slot.marker, valueToRunXml(pending ? PENDING_PLACEHOLDER : value as string))
    xml = applied.xml
    applications.push({ slot: slot.slot, source: slot.source, pending, replacements: applied.hits })
  }
  const repackedBytes = await repackDocx(input.templateBytes, xml)
  const report = await evaluateSelfCheck({
    originalXml,
    outputXml: xml,
    repackedBytes,
    originalBytes: input.templateBytes,
    declared,
    applications,
    providedValues: input.values,
    providedAiMaterials: input.aiMaterials,
  })
  const failed = report.gates.filter(gate => !gate.ok)
  if (failed.length > 0) {
    const detail = failed.map(gate => `${gate.id}：${gate.detail}`).join('；')
    throw new TaoluSchemeError('SELF_CHECK_FAILED', `自检未通过：${detail}`.slice(0, WIRE_BOUNDS.errorMessage))
  }
  return { documentXml: xml, docxBytes: repackedBytes, report }
}

/**
 * Evaluate the four self-check gates over a produced document. Exported for
 * the gate specs, which drive red paths the fill pipeline cannot produce.
 * @param input - the original and produced documents plus the fill's bookkeeping.
 * @returns the report, with gates in the fixed report order.
 */
export async function evaluateSelfCheck(input: SelfCheckInput): Promise<TaoluSchemeReport> {
  const originalText = paragraphTexts(input.originalXml).join('\n')
  const outputText = paragraphTexts(input.outputXml).join('\n')
  const gates: TaoluSchemeGateReport[] = [
    await structureGate(input),
    zeroResidueGate(input, outputText),
    slotClosureGate(input),
    countAlignmentGate(input, originalText),
  ]
  const commentsResidue = await commentsResidueOf(input.originalBytes)
  return {
    gates,
    slots: input.applications,
    pendingSlots: input.applications.filter(slot => slot.pending).map(slot => slot.slot).slice(0, WIRE_BOUNDS.pendingSlots),
    commentsResidue,
    paragraphsOriginal: paragraphTexts(input.originalXml).length,
    paragraphsOutput: paragraphTexts(input.outputXml).length,
  }
}

/**
 * Structure gate: the repacked docx re-opens, its document.xml round-trips
 * byte-exact, the non-empty paragraph count is preserved, and `w:t` tags stay
 * balanced.
 */
async function structureGate(input: SelfCheckInput): Promise<TaoluSchemeGateReport> {
  const problems: string[] = []
  let reread: string | undefined
  try {
    reread = await readDocumentXml(input.repackedBytes)
  } catch (error) {
    // readDocumentXml and JSZip throw Error instances only.
    const message = error instanceof Error
      ? error.message
      : /* v8 ignore next -- defensive non-Error formatting; unreachable with JSZip */ String(error)
    problems.push(`产出 docx 无法回读：${message}`)
  }
  if (reread !== undefined && reread !== input.outputXml) problems.push('回读的 document.xml 与产出不一致')
  const originalParagraphs = paragraphTexts(input.originalXml).length
  const outputParagraphs = paragraphTexts(input.outputXml).length
  if (originalParagraphs !== outputParagraphs) problems.push(`非空段落数变化：${originalParagraphs} → ${outputParagraphs}`)
  const balance = runTextBalance(input.outputXml)
  if (balance.opens !== balance.closes) problems.push(`w:t 标签不配平：开 ${String(balance.opens)} / 闭 ${String(balance.closes)}`)
  return problems.length === 0
    ? { id: 'structure', ok: true, detail: `docx 可回读，非空段落 ${String(originalParagraphs)} 保持不变，w:t 标签配平` }
    : { id: 'structure', ok: false, detail: problems.join('；').slice(0, WIRE_BOUNDS.gateDetail) }
}

/**
 * Zero-residue gate over the body text: no declared marker survives, and no
 * `{{`/`}}` sequence remains at all. Bracket text inside injected values (a
 * PubMed field qualifier like `[MeSH Terms]`) is legitimate content and stays
 * out of scope; declared markers cannot hide inside values because the input
 * validation rejects them.
 */
function zeroResidueGate(input: SelfCheckInput, outputText: string): TaoluSchemeGateReport {
  const problems: string[] = []
  for (const slot of input.declared) {
    const left = countOccurrences(outputText, slot.marker)
    if (left > 0) problems.push(`标记 ${JSON.stringify(slot.marker)} 残留 ${String(left)} 处`)
  }
  const curlyLeft = countOccurrences(outputText, '{{') + countOccurrences(outputText, '}}')
  if (curlyLeft > 0) problems.push(`残留 ${String(curlyLeft)} 个 {{ 或 }} 序列`)
  return problems.length === 0
    ? { id: 'zero_residue', ok: true, detail: '正文无残留清单标记、无残留花括号序列（值内合法方括号文本不在此范围）' }
    : { id: 'zero_residue', ok: false, detail: problems.join('；').slice(0, WIRE_BOUNDS.gateDetail) }
}

/** Slot-closure gate: the applied set is exactly the declared set, and no provided key escaped it. */
function slotClosureGate(input: SelfCheckInput): TaoluSchemeGateReport {
  const problems: string[] = []
  const declaredKeys = new Set(input.declared.map(slot => `${slot.source}:${slot.slot}`))
  const appliedKeys = new Set(input.applications.map(slot => `${slot.source}:${slot.slot}`))
  if (declaredKeys.size !== appliedKeys.size || ![...declaredKeys].every(key => appliedKeys.has(key))) {
    problems.push('应用的槽位集合与清单声明不一致')
  }
  const valuesAllowed = new Set(input.declared.filter(slot => slot.source === 'values').map(slot => slot.slot))
  const aiAllowed = new Set(input.declared.filter(slot => slot.source === 'aiMaterials').map(slot => slot.slot))
  for (const key of Object.keys(input.providedValues)) {
    if (!valuesAllowed.has(key)) problems.push(`values 键 ${JSON.stringify(key)} 不在清单内`)
  }
  for (const key of Object.keys(input.providedAiMaterials)) {
    if (!aiAllowed.has(key)) problems.push(`aiMaterials 键 ${JSON.stringify(key)} 不在清单内`)
  }
  return problems.length === 0
    ? { id: 'slot_closure', ok: true, detail: `注入槽位与清单封闭一致（${String(input.applications.length)} 槽）` }
    : { id: 'slot_closure', ok: false, detail: problems.join('；').slice(0, WIRE_BOUNDS.gateDetail) }
}

/**
 * Count-alignment gate: each declared marker occurred at least once in the
 * original and was replaced exactly that many times, and the original's
 * generic marker tokens are exactly the declared markers — a template carrying
 * an undeclared marker fails here, as does a manifest naming an absent slot.
 */
function countAlignmentGate(input: SelfCheckInput, originalText: string): TaoluSchemeGateReport {
  const problems: string[] = []
  let declaredTotal = 0
  let curlyDeclared = 0
  for (const slot of input.declared) {
    const occurrences = countOccurrences(originalText, slot.marker)
    declaredTotal += occurrences
    if (slot.marker.startsWith('{{')) curlyDeclared += occurrences
    if (occurrences === 0) problems.push(`清单槽位 ${JSON.stringify(slot.marker)} 在正文中出现 0 次（清单漂移）`)
    const application = input.applications.find(item => item.slot === slot.slot && item.source === slot.source)
    const applied = application?.replacements ?? 0
    if (applied !== occurrences) {
      problems.push(`槽位 ${JSON.stringify(slot.marker)} 替换 ${String(applied)} 处 ≠ 原文出现 ${String(occurrences)} 处`)
    }
  }
  const generic = collectMarkerTokens(originalText)
  const declaredMarkers = new Set(input.declared.map(slot => slot.marker))
  for (const token of generic) {
    if (!declaredMarkers.has(token.token)) problems.push(`正文含清单外标记 ${JSON.stringify(token.token)} ×${String(token.count)}`)
  }
  const curlyTotal = countOccurrences(originalText, '{{') + countOccurrences(originalText, '}}')
  if (curlyTotal !== curlyDeclared * 2) problems.push('正文存在不配对的 {{ 或 }} 序列')
  return problems.length === 0
    ? { id: 'count_alignment', ok: true, detail: `${String(input.declared.length)} 个槽位共替换 ${String(declaredTotal)} 处，与正文标记逐一对齐` }
    : { id: 'count_alignment', ok: false, detail: problems.join('；').slice(0, WIRE_BOUNDS.gateDetail) }
}

/**
 * The distinct marker tokens left in the template's comments, capped at the
 * wire bound. A comment-free template reports an empty list.
 */
async function commentsResidueOf(originalBytes: Buffer): Promise<string[]> {
  const comments = await readCommentsXml(originalBytes)
  if (comments === null) return []
  const text = paragraphTexts(comments).join('\n')
  return collectMarkerTokens(text).slice(0, WIRE_BOUNDS.commentsResidue).map(token => token.token)
}
