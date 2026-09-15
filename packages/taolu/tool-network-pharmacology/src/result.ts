/**
 * The canonical result envelope of one pre-check run, and the metadata both
 * the tool value and the presentation projector carry.
 *
 * This module is the seat of the capability's boundary prose: every run's
 * `limitations` is assembled here, and the standing limitations are appended
 * before any source-specific line, so no code path can produce a result
 * without them.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/result
 */

import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from './constants.ts'
import type { NetworkPharmacologyEvidence } from './sources.ts'
import type { NetworkPharmacologyMeta, NetworkPharmacologyResult, TaoluNetworkPharmacologyConfig } from './types.ts'
import { WIRE_BOUNDS, validateMeta } from './wire.ts'

/**
 * Build the canonical result of one scan.
 *
 * The target level is built only from the evidence's target-column scans, the
 * subset whose measured header proves a target column, so a name-level hit
 * without one cannot be promoted to target evidence here. Every run states
 * the standing boundaries first and its source-specific facts after.
 * @param evidence - the evidence the scan collected.
 * @param config - the validated deployment configuration, for the truncation lines.
 * @returns the canonical result value.
 */
export function buildNetworkPharmacologyResult(evidence: NetworkPharmacologyEvidence, config: TaoluNetworkPharmacologyConfig): NetworkPharmacologyResult {
  return {
    query: evidence.query,
    metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
    tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
    nameLevel: {
      sources: evidence.sources.map(scan => ({
        source: scan.source,
        matched: scan.matchedRowCount > 0,
        hasIngredientColumn: scan.hasIngredientColumn,
        hasTargetColumn: scan.hasTargetColumn,
      })),
    },
    targetLevel: {
      sources: evidence.targetSources.map(scan => ({
        source: scan.source,
        targetCount: scan.targetValues.length,
        sampleTargets: scan.targetValues.map(target => target.slice(0, WIRE_BOUNDS.cellChars)),
      })),
      ctd: evidence.ctd,
    },
    limitations: limitationsFor(evidence, config),
    sourceFiles: evidence.sourceFiles,
    retrievedAt: evidence.retrievedAt,
  }
}

/**
 * Assemble one run's limitations: the standing boundaries of the capability,
 * then one explicit line per matched source whose measured header carries no
 * target column, then the truncation facts. The list is never empty.
 * @param evidence - the evidence the scan collected.
 * @param config - the validated deployment configuration.
 * @returns the bounded limitation lines.
 */
function limitationsFor(evidence: NetworkPharmacologyEvidence, config: TaoluNetworkPharmacologyConfig): string[] {
  const limitations = [
    '药名命中只说明该名称出现在对应来源的行中，不构成靶点证据；药名命中与靶点证据必须分开陈述。',
    '未命中只说明本次检索的已配置来源没有该名称的精确记录，不构成现实中不存在的结论。',
    '网络药理学是机制类研究方向的预检，本结果不构成研究方向可行性的结论。',
    '本工具的 CTD 靶点证据来自部署方由 CTD-Drug-Target.csv 预建的 compound_cache.json 索引，本版本不直接扫描 CTD 原始 CSV。',
  ]
  for (const scan of evidence.sources) {
    if (scan.matchedRowCount === 0 || scan.hasTargetColumn) continue
    limitations.push(scan.hasIngredientColumn
      ? `命中来源「${scan.source}」（${scan.file}）不含靶点列，仅有成分清单，药名命中无法提供靶点证据。`
      : `命中来源「${scan.source}」（${scan.file}）不含成分列与靶点列，药名命中无法提供靶点证据。`)
  }
  if (evidence.truncatedSources.rows.length > 0) {
    limitations.push(`受 maxRows=${String(config.maxRows)} 限制，来源 ${evidence.truncatedSources.rows.join('、')} 仅读取了前 ${String(config.maxRows)} 行，命中统计限于该范围。`)
  }
  if (evidence.truncatedSources.matches.length > 0) {
    limitations.push(`来源 ${evidence.truncatedSources.matches.join('、')} 的命中行数超过 maxMatches=${String(config.maxMatches)}，仅保留前 ${String(config.maxMatches)} 个命中行号。`)
  }
  if (evidence.cacheEntriesTruncated) {
    limitations.push(`受 maxRows=${String(config.maxRows)} 限制，compound_cache.json 仅读取前 ${String(config.maxRows)} 条索引。`)
  }
  return limitations.slice(0, WIRE_BOUNDS.limitations).map(line => line.slice(0, WIRE_BOUNDS.limitationChars))
}

/**
 * Project one canonical tool value into its persisted presentation payload.
 * @param value - the canonical `taolu_network_pharmacology_feasibility` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function metaFromValue(value: NetworkPharmacologyResult): NetworkPharmacologyMeta {
  return {
    tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
    metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
    query: value.query,
    nameLevel: value.nameLevel,
    targetLevel: value.targetLevel,
    limitations: value.limitations,
    retrievedAt: value.retrievedAt,
  }
}

/**
 * The metadata this package's presentation projector reads from a settled
 * result, or `undefined` for a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function metaFromResult(result: ToolResult): NetworkPharmacologyMeta | undefined {
  return result.isError ? undefined : validateMeta(result.meta)
}
