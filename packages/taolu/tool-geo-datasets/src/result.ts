/**
 * The result of one Geo dataset search: its envelope, its model-facing text,
 * and the three truncation disclosures it keeps apart.
 *
 * The three are separate facts and stay separate: `sourceTruncated` says the
 * index itself held more records than the configured record bound,
 * `matchTruncated` says the ranked set held more datasets than the configured
 * match bound, and `recordsTruncated` counts the returned records whose `分组`
 * text the build cut. Folding them into one flag would make a bounded answer
 * read as a bounded source.
 * @module @deepseek-ai/dsh-tool-geo-datasets/result
 */

import {
  GEO_MATCH_CONCLUSION,
  GEO_NO_MATCH_CONCLUSION,
  TAOLU_GEO_DATASET_META_VERSION,
  TAOLU_GEO_DATASET_TOOL_NAME,
} from './constants.ts'
import type { GeoLibraryIndex } from './library.ts'
import type { GeoSelection } from './match.ts'
import { resultSchema, type TaoluGeoDatasetResult } from './wire.ts'

/** Everything one result is built from. */
export interface GeoResultInput {
  /** What the terms selected from the filtered index. */
  readonly selection: GeoSelection
  /** The index the answer came from, for the provenance report. */
  readonly index: GeoLibraryIndex
}

/**
 * Build the canonical result value of one search.
 *
 * The envelope is validated before it is returned, so a record or a term that
 * violates a wire bound fails the call rather than reaching a reader that would
 * have to interpret it.
 * @param input - the selection and the index it was selected from.
 * @returns the validated result value.
 * @throws {import('zod').ZodError} when a produced value violates a wire bound.
 */
export function buildResult(input: GeoResultInput): TaoluGeoDatasetResult {
  const datasets = input.selection.ranked.map(ranked => ({
    gse: ranked.record.gse,
    disease: ranked.record.disease,
    species: [...ranked.record.species],
    tissue: ranked.record.tissue,
    tumorType: ranked.record.tumorType,
    seqTech: ranked.record.seqTech,
    seqType: [...ranked.record.seqType],
    hasClinical: ranked.record.hasClinical,
    hasPrognosis: ranked.record.hasPrognosis,
    groups: ranked.record.groups,
    groupsTruncated: ranked.record.groupsTruncated,
    geoLink: ranked.record.geoLink,
    geo2rLink: ranked.record.geo2rLink,
    pubmedLink: ranked.record.pubmedLink,
    score: ranked.score,
    matchLevel: ranked.level,
    matchedTerms: [...ranked.matchedTerms],
  }))
  const totalMatched = input.selection.totalMatched
  return resultSchema.parse({
    status: datasets.length === 0 ? 'no_match' : 'matches',
    metaVersion: TAOLU_GEO_DATASET_META_VERSION,
    tool: TAOLU_GEO_DATASET_TOOL_NAME,
    conclusion: datasets.length === 0 ? GEO_NO_MATCH_CONCLUSION : GEO_MATCH_CONCLUSION,
    datasets,
    totalMatched,
    matchTruncated: totalMatched > datasets.length,
    sourceTruncated: input.index.sourceTruncated,
    recordsTruncated: datasets.filter(dataset => dataset.groupsTruncated).length,
    terms: input.selection.termReport.map(report => ({ term: report.term, matched: report.matched })),
    provenance: {
      path: input.index.path,
      bytes: input.index.bytes,
      mtimeMs: input.index.mtimeMs,
      sha256: input.index.sha256,
      recordsRead: input.index.records.length,
    },
  })
}

/**
 * The model-facing text of one result: the conclusion, the provenance of the
 * index it was answered from, the per-term count report, the truncation
 * disclosures, and each dataset with the workbook's own `分组` text.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluGeoDatasetResult): string {
  const source = value.provenance
  const lines = [
    value.conclusion,
    '',
    `索引：${source.path}（${String(source.bytes)} 字节，sha256 ${source.sha256}，读取 ${String(source.recordsRead)} 条记录）`,
    `命中 ${String(value.totalMatched)} 个数据集，返回 ${String(value.datasets.length)} 个。`,
  ]
  if (value.sourceTruncated) lines.push('该索引的记录数超过配置上限，只读取了前一部分记录。')
  if (value.matchTruncated) lines.push('命中数超过配置上限，只返回了排序最前的一部分数据集。')
  if (value.recordsTruncated > 0) lines.push(`返回的数据集中有 ${String(value.recordsTruncated)} 个的分组文本在整理时被截断。`)
  if (value.terms.length > 0) {
    lines.push('', '词条命中：')
    for (const term of value.terms) lines.push(`- ${term.term}：${String(term.matched)} 个数据集`)
  }
  if (value.datasets.length > 0) {
    lines.push('', '数据集：')
    for (const dataset of value.datasets) {
      lines.push(`- ${dataset.gse}（相关度 ${String(dataset.score)}，匹配层级 ${String(dataset.matchLevel)}，命中词条：${dataset.matchedTerms.join('、')}）`)
      lines.push(`  疾病：${dataset.disease}`)
      lines.push(`  物种：${dataset.species.join('、') || '未登记'}；组织：${dataset.tissue || '未登记'}；${dataset.tumorType || '未登记'}`
        + `；测序技术：${dataset.seqTech || '未登记'}；测序类型：${dataset.seqType.join('、') || '未登记'}`
        + `；临床信息：${dataset.hasClinical ? '有' : '无'}；预后信息：${dataset.hasPrognosis ? '有' : '无'}`)
      lines.push(`  分组：${dataset.groups || '未登记'}${dataset.groupsTruncated ? '（整理时已截断）' : ''}`)
      lines.push(`  链接：${dataset.geoLink || '未登记'} | ${dataset.geo2rLink || '未登记'} | ${dataset.pubmedLink || '未登记'}`)
    }
  }
  return lines.join('\n')
}
