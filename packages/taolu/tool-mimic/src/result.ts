/**
 * The model-facing text of one feasibility result, and the durable
 * presentation envelope one settled call persists.
 *
 * The rendering is pure and reads only fields the run actually holds: a
 * degraded run shows its funnel as unexecuted steps and carries no count, so
 * the model never reads a number the run did not obtain.
 *
 * The envelope is the aggregate projection a client folds: it drops the
 * knowledge-base snapshot, the field-availability report, and the definition
 * hash, which the model's text and the tool value keep. Both directions cross
 * a boundary — the writer produces a durable payload, the reader consumes one
 * an older or a foreign build may have written — so both go through the
 * schema in `./wire`.
 * @module @deepseek-ai/dsh-tool-mimic/result
 */

import type { TaoluMimicFeasibilityResult, TaoluMimicMeta } from './types.ts'
import { mimicMetaSchema } from './wire.ts'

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

/**
 * Project one canonical tool value into the durable presentation payload.
 *
 * The payload carries the aggregate facts a client presents and nothing a
 * patient-level row could hide in: counts, funnel steps, the verdict, the
 * threshold, the source identity, the observation time, and the limitations.
 * @param value - the canonical `taolu_mimic_cohort_feasibility` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function mimicMetaFromValue(value: TaoluMimicFeasibilityResult): TaoluMimicMeta {
  return mimicMetaSchema.parse({
    status: value.status,
    metaVersion: value.metaVersion,
    tool: value.tool,
    cohortId: value.cohortId,
    basePopulation: value.basePopulation,
    conclusion: value.conclusion,
    source: value.source,
    observedAt: value.observedAt,
    funnel: value.funnel,
    ...value.finalCount === undefined ? {} : { finalCount: value.finalCount },
    verdict: value.verdict,
    threshold: value.threshold,
    limitations: value.limitations,
  })
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, absent, or over-bound metadata returns `undefined`, so a
 * reader reports a record it cannot read instead of throwing during a replay.
 * An absent payload is the expected case for a result written before this
 * release stored one, and for a nested call, which never stores one.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function mimicResultMeta(meta: unknown): TaoluMimicMeta | undefined {
  const parsed = mimicMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}
