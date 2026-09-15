/**
 * The model-facing text of one feasibility result.
 *
 * The rendering is pure and reads only fields the run actually holds: a
 * degraded run shows its funnel as unexecuted steps and carries no count, so
 * the model never reads a number the run did not obtain.
 * @module @deepseek-ai/dsh-tool-mimic/result
 */

import type { TaoluMimicFeasibilityResult } from './types.ts'

/**
 * Renders one settled result as the text block the model reads.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderFeasibilityResult(value: TaoluMimicFeasibilityResult): string {
  const lines = [value.conclusion, '', '漏斗步骤：']
  value.funnel.forEach((step, index) => {
    if (step.executed) {
      lines.push(`${String(index + 1)}. ${step.label}：${String(step.count)} 例（本步剔除 ${String(step.excluded)} 例）`)
    } else {
      lines.push(`${String(index + 1)}. ${step.label}：未执行（无计数）`)
    }
  })
  lines.push('', '字段可用性：')
  for (const field of value.fieldAvailability) {
    const name = field.column === null ? `${field.schema}.${field.table}` : `${field.schema}.${field.table}.${field.column}`
    lines.push(`- ${name}：${field.available ? '可用' : '缺失'}`)
  }
  lines.push('', '知识库来源：')
  for (const entry of value.knowledgeBase.entries) {
    lines.push(`- ${entry.name}（${entry.kind}）：sha256 ${entry.sha256}，${String(entry.bytes)} 字节`)
  }
  lines.push(`- ICD 疾病条目：${String(value.knowledgeBase.icdDiseaseNames.length)} 项（共 ${String(value.knowledgeBase.icdCodeEntryCount)} 个编码条目）${value.knowledgeBase.icdDiseaseNamesTruncated ? '，已截断' : ''}`)
  if (value.limitations.length > 0) {
    lines.push('', '限制与边界：')
    for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  }
  return lines.join('\n')
}
