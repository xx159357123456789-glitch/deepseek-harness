/**
 * The pure presentation projections of one settled pre-check result into what
 * the model and the client read: the model-facing text block, the pending-call
 * card, and the completed-call card.
 *
 * Every projection is a function of the value it projects. The text names the
 * two evidence levels separately — a name-level hit is never phrased as
 * target evidence — and prints the run's own limitations, so the model never
 * reads a claim the result does not carry.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/presentation
 */

import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { NetworkPharmacologyMeta, NetworkPharmacologyResult } from './types.ts'
import { metaFromResult } from './result.ts'

/**
 * The model-facing text of one result: the two evidence levels, the consulted
 * files' fingerprints, and the limitations the run states about itself.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: NetworkPharmacologyResult): string {
  const lines = [`网络药理学前检索：${value.query}`, '', '药名级命中（仅说明名称出现在来源行中）：']
  for (const hit of value.nameLevel.sources) {
    lines.push(`- ${hit.source}：${hit.matched ? '命中' : '未命中'}；成分列：${hit.hasIngredientColumn ? '有' : '无'}；靶点列：${hit.hasTargetColumn ? '有' : '无'}`)
  }
  lines.push('', '靶点级证据（仅来自实测含靶点列的来源与 CTD 索引）：')
  for (const hit of value.targetLevel.sources) {
    lines.push(`- ${hit.source}：${String(hit.targetCount)} 个靶点${sampleSuffix(hit.targetCount, hit.sampleTargets.length)}：${hit.sampleTargets.join('、') || '（无）'}`)
  }
  lines.push(`- CTD（compound_cache.json 索引）：${value.targetLevel.ctd.matched ? `${String(value.targetLevel.ctd.targetCount)} 个靶点${sampleSuffix(value.targetLevel.ctd.targetCount, value.targetLevel.ctd.sampleTargets.length)}：${value.targetLevel.ctd.sampleTargets.join('、')}` : '未命中'}`)
  lines.push('', '局限：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  lines.push('', `检索时间：${value.retrievedAt}`)
  lines.push('来源文件：')
  for (const file of value.sourceFiles) lines.push(`- ${file.source} ${file.path} sha256=${file.sha256} modifiedAt=${file.modifiedAt}`)
  return lines.join('\n')
}

/** The sample bound suffix for a hit whose distinct targets exceed the retained sample. */
function sampleSuffix(targetCount: number, sampleCount: number): string {
  return targetCount > sampleCount ? `（仅列前 ${String(sampleCount)} 个）` : ''
}

/**
 * The short factual title one completed call carries, or `undefined` for a
 * failed or unreadable result. Name-level hits and target evidence are
 * counted separately in one sentence.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined`.
 */
export function presentResult(_args: unknown, result: ToolResult): GenericCallView | undefined {
  const meta = metaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: summaryLine(meta), kind: 'search' }
}

/**
 * One sentence stating the two levels separately, from a validated envelope.
 * @param meta - the validated metadata.
 * @returns the summary line.
 */
export function summaryLine(meta: NetworkPharmacologyMeta): string {
  const matched = meta.nameLevel.sources.filter(hit => hit.matched).map(hit => hit.source)
  const targetSources = meta.targetLevel.sources
  const targetPart = targetSources.length > 0
    ? `来源靶点 ${targetSources.map(hit => `${hit.source} ${String(hit.targetCount)}`).join('、')}`
    : '无来源靶点列证据'
  return `「${meta.query}」药名级命中 ${String(matched.length)}/${String(meta.nameLevel.sources.length)}${matched.length > 0 ? `（${matched.join('、')}）` : ''}；靶点级：${targetPart}，CTD ${meta.targetLevel.ctd.matched ? `${String(meta.targetLevel.ctd.targetCount)} 个靶点` : '未命中'}`
}

/**
 * Pending-call presentation: a card titled by the query.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentCall(args: unknown): GenericCallView {
  const query = typeof args === 'object' && args !== null && typeof (args as { query?: unknown }).query === 'string'
    ? (args as { query: string }).query
    : ''
  return { card: 'generic', title: query, kind: 'search', rawInput: query }
}
