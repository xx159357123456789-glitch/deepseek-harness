/**
 * The match index and the ranking of one Geo dataset search.
 *
 * The built library registers a disease term on `diseaseKeywords` for every
 * record but on the group-derived `terms` for only about a quarter of them, so
 * the index is built from `diseaseKeywords`, `terms`, and the parts of the
 * `疾病` text itself; a `terms`-only index would leave three quarters of the
 * library unreachable.
 *
 * A request term is expanded through the shared disease taxonomy before the
 * index is read, so `乳腺癌` reaches a record that spells the disease
 * `Breast cancer`, and each candidate is then scored against the record's own
 * `疾病` text with the taxonomy's match level.
 * @module @deepseek-ai/dsh-tool-geo-datasets/match
 */

import { computeMatchLevel, getSynonyms } from '@deepseek-ai/dsh-taolu-disease-taxonomy'
import type { MatchLevel } from '@deepseek-ai/dsh-taolu-disease-taxonomy'
import {
  GEO_DISEASE_SPLIT,
  GEO_SCORE_COVERAGE_BASE,
  GEO_SCORE_LEVEL_WEIGHT,
  GEO_SCORE_RANK_WEIGHT,
} from './constants.ts'
import type { GeoDatasetRecord, TaoluGeoDatasetFilters } from './types.ts'

/** The hit list of one lowercased term: the records it is registered on, in library order. */
export type GeoTermIndex = ReadonlyMap<string, readonly number[]>

/** One ranked dataset the index selected. */
export interface GeoRankedDataset {
  /** The record this result reports, as the library holds it. */
  readonly record: GeoDatasetRecord
  /** The record's accession, the identity this result is deduplicated by. */
  readonly gse: string
  /** The dataset's best relevance under the ported rule. */
  readonly score: number
  /** The taxonomy level the best relevance was computed from. */
  readonly level: MatchLevel
  /** The request terms this dataset matched, in request order. */
  readonly matchedTerms: readonly string[]
}

/** One request term and the filtered datasets it reached. */
export interface GeoTermReport {
  /** The term exactly as the request supplied it. */
  readonly term: string
  /** Datasets of the filtered set this term reached. */
  readonly matched: number
}

/** One search's selection: what ranked, what the terms reached, and how many datasets matched in total. */
export interface GeoSelection {
  /** The best datasets, highest relevance first, bounded by the configured match limit. */
  readonly ranked: readonly GeoRankedDataset[]
  /** Every dataset the terms selected, highest relevance first, before the match bound. */
  readonly allRanked: readonly GeoRankedDataset[]
  /** Datasets in the filtered set that matched at least one scored term. */
  readonly totalMatched: number
  /** One entry per request term, in request order. */
  readonly termReport: readonly GeoTermReport[]
}

/**
 * Every term a record is reachable by.
 *
 * The `疾病` text is split on the separators the workbook uses, so a compound
 * text registers each of its parts; the stored term lists are taken as they
 * are, because the build already deduplicated them.
 * @param record - one library record.
 * @returns the record's terms, in record order.
 */
function indexTermsOf(record: GeoDatasetRecord): string[] {
  return [...record.diseaseKeywords, ...record.terms, ...record.disease.split(GEO_DISEASE_SPLIT)]
}

/**
 * Build the term index over a loaded library.
 *
 * Each key is a trimmed lowercase term, so a request reaches a record whatever
 * the source's casing, and each bucket lists record positions in library order
 * so a selection is reproducible.
 * @param records - the loaded records, positionally indexed.
 * @returns the term index.
 */
export function buildTermIndex(records: readonly GeoDatasetRecord[]): Map<string, number[]> {
  const index = new Map<string, number[]>()
  for (const [position, record] of records.entries()) {
    for (const raw of indexTermsOf(record)) {
      const key = raw.trim().toLowerCase()
      if (key === '') continue
      const bucket = index.get(key)
      if (bucket === undefined) index.set(key, [position])
      else if (bucket[bucket.length - 1] !== position) bucket.push(position)
    }
  }
  return index
}

/**
 * Expand one request term into the lowercased keys the index may hold.
 *
 * A term the taxonomy does not know expands to itself, so an unrecognized name
 * still reaches an index key that spells it the same way.
 * @param term - one request term.
 * @returns the lowercased lookup keys, without duplicates.
 */
export function expandTerm(term: string): string[] {
  const keys: string[] = []
  for (const synonym of getSynonyms(term)) {
    const key = synonym.trim().toLowerCase()
    if (key !== '' && !keys.includes(key)) keys.push(key)
  }
  return keys
}

/**
 * The candidate positions a set of keys covers, in library order.
 * @param keys - lowercased index keys.
 * @param index - the term index.
 * @returns the covered record positions, ascending and without duplicates.
 */
function candidatePositions(keys: readonly string[], index: GeoTermIndex): number[] {
  const seen = new Set<number>()
  for (const key of keys) {
    for (const position of index.get(key) ?? []) seen.add(position)
  }
  return [...seen].sort((left, right) => left - right)
}

/**
 * The relevance of one dataset for one request term.
 *
 * This is a port of GEOAI's dataset ranking: the match level dominates, an
 * earlier request term outranks a later one, and a term covering fewer datasets
 * contributes more.
 * @param level - the taxonomy level the dataset reached for the term.
 * @param termCount - how many terms the request carried.
 * @param termRank - the zero-based position of the term in the request.
 * @param datasetsCovered - how many records the term reaches library-wide.
 * @returns the dataset's relevance for this term.
 */
export function relevanceOf(level: MatchLevel, termCount: number, termRank: number, datasetsCovered: number): number {
  return level * GEO_SCORE_LEVEL_WEIGHT
    + (termCount - termRank) * GEO_SCORE_RANK_WEIGHT
    + Math.max(0, GEO_SCORE_COVERAGE_BASE - datasetsCovered)
}

/**
 * Whether one record satisfies every filter the request stated.
 *
 * `species` and `seqType` are membership tests over the record's own arrays, so
 * a record with an empty `species` array matches no species filter and a
 * `转录组` filter never matches a record whose only segment is `单细胞转录组`.
 * `tissueKeyword` is the one substring test; `seqTech` and `tumorType` compare
 * the record's complete value.
 * @param record - one library record.
 * @param filters - the filters the request stated; an absent filter matches everything.
 * @returns `true` when the record passes every stated filter.
 */
export function matchesFilters(record: GeoDatasetRecord, filters: TaoluGeoDatasetFilters): boolean {
  if (filters.species !== undefined && !record.species.includes(filters.species)) return false
  if (filters.tissueKeyword !== undefined
    && !record.tissue.toLowerCase().includes(filters.tissueKeyword.toLowerCase())) return false
  if (filters.seqType !== undefined && !record.seqType.some(segment => segment === filters.seqType)) return false
  if (filters.seqTech !== undefined && record.seqTech !== filters.seqTech) return false
  if (filters.tumorType !== undefined && record.tumorType !== filters.tumorType) return false
  if (filters.hasClinical !== undefined && record.hasClinical !== filters.hasClinical) return false
  if (filters.hasPrognosis !== undefined && record.hasPrognosis !== filters.hasPrognosis) return false
  return true
}

/** One dataset's running best while the terms are scanned. */
interface GeoAccumulated {
  record: GeoDatasetRecord
  score: number
  level: MatchLevel
  terms: string[]
}

/** Highest relevance first, then accession ascending, so the order is total. */
function byRelevance(left: GeoRankedDataset, right: GeoRankedDataset): number {
  return right.score - left.score || (left.gse < right.gse ? -1 : left.gse > right.gse ? 1 : 0)
}

/**
 * Score every term against the filtered library and rank the datasets.
 *
 * Filtering happens before scoring, so a dataset the request excluded never
 * reaches the ranking. The coverage that decides whether a term is skipped is
 * counted over the whole index before filtering, because it measures how
 * discriminating the term is in the library rather than in this request.
 * @param terms - the request's disease terms, in request order.
 * @param records - the loaded records, positionally indexed.
 * @param index - the term index over those records.
 * @param eligible - whether one record passed the request's filters.
 * @param limits - the configured match bound and the term-coverage limit.
 * @returns the ranked selection, the per-term report, and the matched total.
 */
export function selectMatches(
  terms: readonly string[],
  records: readonly GeoDatasetRecord[],
  index: GeoTermIndex,
  eligible: (record: GeoDatasetRecord) => boolean,
  limits: { readonly maxMatches: number; readonly coverageLimit: number },
): GeoSelection {
  const accumulated = new Map<string, GeoAccumulated>()
  const termReport: GeoTermReport[] = []
  for (const [rank, term] of terms.entries()) {
    const synonyms = expandTerm(term)
    const candidates = candidatePositions(synonyms, index)
    let matched = 0
    if (candidates.length <= limits.coverageLimit) {
      for (const position of candidates) {
        const record = records[position]
        if (record === undefined || !eligible(record)) continue
        matched += 1
        const level = computeMatchLevel(record.disease, synonyms)
        const score = relevanceOf(level, terms.length, rank, candidates.length)
        const current = accumulated.get(record.gse)
        if (current === undefined) {
          accumulated.set(record.gse, { record, score, level, terms: [term] })
          continue
        }
        if (!current.terms.includes(term)) current.terms.push(term)
        if (score > current.score) {
          current.score = score
          current.level = level
          current.record = record
        }
      }
    }
    termReport.push({ term, matched })
  }
  const allRanked = [...accumulated.values()]
    .map(match => ({
      record: match.record,
      gse: match.record.gse,
      score: match.score,
      level: match.level,
      matchedTerms: match.terms,
    }))
    .sort(byRelevance)
  return { ranked: allRanked.slice(0, limits.maxMatches), allRanked, totalMatched: accumulated.size, termReport }
}

/**
 * Merge a curated selection and an index selection into one: the curated
 * entries lead, an accession appears once with the curated entry winning it,
 * and the per-term report counts the merged union, so a dataset reached
 * through both sources is counted once.
 * @param curated - the selection over the curated library.
 * @param full - the selection over the built index.
 * @param maxMatches - the configured match bound the merged list is held to.
 * @returns the merged selection.
 */
export function mergeSelections(curated: GeoSelection, full: GeoSelection, maxMatches: number): GeoSelection {
  const seen = new Set<string>()
  const allRanked: GeoRankedDataset[] = []
  for (const entry of [...curated.allRanked, ...full.allRanked]) {
    if (seen.has(entry.gse)) continue
    seen.add(entry.gse)
    allRanked.push(entry)
  }
  const termReport = full.termReport.map(report => ({
    term: report.term,
    matched: allRanked.filter(entry => entry.matchedTerms.includes(report.term)).length,
  }))
  return {
    ranked: allRanked.slice(0, maxMatches),
    allRanked,
    totalMatched: allRanked.length,
    termReport,
  }
}
