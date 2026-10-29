/**
 * Result assembly for the scheme generator: the per-status conclusion, the
 * standing boundary statement, the pending declaration, and the comment-scope
 * declaration every result carries.
 *
 * Every settled result names what its evidence is and what it is not. The
 * draft is an internal review artifact: pricing, timeline, and commitment
 * text comes verbatim from the template and nowhere else, the draft is never
 * sent anywhere, and a pending slot is a visible placeholder — never a value
 * the engine invented.
 * @module @deepseek-ai/dsh-tool-scheme-generate/result
 */

import { PENDING_PLACEHOLDER, TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from './constants.ts'
import type { TaoluSchemeReport, TaoluSchemeResult, TemplateManifestEntry } from './wire.ts'

/** Everything one settled result is assembled from. */
export interface BuildResultInput {
  entry: TemplateManifestEntry
  /** SHA-256 of the template bytes the fill consumed. */
  templateSha256: string
  /** Absolute path of the written draft. */
  outputPath: string
  outputBytes: number
  report: TaoluSchemeReport
  /** When the generation ran, ISO-8601 UTC to second precision. */
  generatedAt: string
}

/**
 * Assemble one settled result.
 * @param input - the entry, provenance, output identity, and self-check report.
 * @returns the canonical result value, complete with its limitations.
 */
export function buildResult(input: BuildResultInput): TaoluSchemeResult {
  const pendingSlots = input.report.pendingSlots
  return {
    status: pendingSlots.length === 0 ? 'generated' : 'generated_with_pending',
    metaVersion: TAOLU_SCHEME_META_VERSION,
    tool: TAOLU_SCHEME_TOOL_NAME,
    generatedAt: input.generatedAt,
    templateId: input.entry.id,
    templateFile: input.entry.fileName,
    templateSha256: input.templateSha256,
    outputPath: input.outputPath,
    outputBytes: input.outputBytes,
    filledSlots: input.report.slots.filter(slot => !slot.pending).length,
    pendingSlots,
    hasPending: pendingSlots.length > 0,
    report: input.report,
    conclusion: conclusion(input),
    limitations: limitations(input),
  }
}

/** The status-specific conclusion one result states. */
function conclusion(input: BuildResultInput): string {
  const base = `方案草稿已生成并通过自检（结构完整、正文零残留、槽名封闭、计数对齐）：${input.entry.fileName}`
  if (input.report.pendingSlots.length === 0) return `${base}。草稿为内部评审件，交付前须人工审阅。`
  return `${base}，含待定项：${String(input.report.pendingSlots.length)} 个槽位以「${PENDING_PLACEHOLDER}」占位（${input.report.pendingSlots.join('、')}），交付前须人工补全。`
}

/** The limitations one result carries, standing ones first. */
function limitations(input: BuildResultInput): string[] {
  const lines = [
    '本工具只做槽位填充与自检：价格、周期、交付承诺等商务文本逐字来自模板原文，本工具不生成、不修改；产出为内部评审草稿，不会自动外发。',
    commentsScope(input.report),
  ]
  if (input.report.pendingSlots.length > 0) {
    lines.push(`草稿含待定项：${input.report.pendingSlots.join('、')} 以「${PENDING_PLACEHOLDER}」占位——引擎不虚构物料，交付前必须由人工补全这些槽位。`)
  }
  return lines
}

/** The comment-scope declaration (F3): residue gates cover the body only; comment markers are reported, never processed. */
function commentsScope(report: TaoluSchemeReport): string {
  if (report.commentsResidue.length === 0) {
    return '残留检查范围仅正文（word/document.xml）；该模板无批注残留标记。'
  }
  return `残留检查范围仅正文（word/document.xml）；该模板批注（comments.xml）仍残留 ${String(report.commentsResidue.length)} 个标记未处理：${report.commentsResidue.join('、')}。`
}
