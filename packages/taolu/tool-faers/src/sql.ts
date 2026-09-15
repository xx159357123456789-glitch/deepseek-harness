/**
 * The parameterized SQL plans one precheck call runs, adapted from the queries
 * the upstream `src/app/api/faers/search/route.ts` interpolated.
 *
 * The upstream route built its ILIKE predicates by string interpolation —
 * `WHERE indi_pt ILIKE '%${keyword}%'` and three siblings — which is the
 * first accident the W0-B audit recorded. This module is the fix in its
 * enforced form: every statement's `text` is a compile-time constant that
 * names its inputs as `$1`/`$2` placeholders, and every keyword-derived byte
 * travels in `values`, bound through the PostgreSQL extended query protocol.
 * The LIKE wildcards live in the bound value too, with the keyword's own
 * `%`/`_`/`\` escaped so they match literally; the SQL text never changes with
 * the input.
 *
 * The row bound is a bound value as well (`LIMIT $n`), so a configured
 * `maxRows` cannot reshape a statement either.
 * @module @deepseek-ai/dsh-tool-faers/sql
 */

import type { FaersMode, FaersSectionKind } from './types.ts'

/** One parameterized statement: static text plus the values bound to it. */
export interface FaersSql {
  /** The statement text. A compile-time constant: placeholders, never input. */
  readonly text: string
  /** The values bound to `$1`, `$2`, … in order. */
  readonly values: readonly string[]
}

/** One planned statement and the facet family it feeds (`null` for the count). */
export interface FaersPlannedStatement {
  /** The statement to run. */
  readonly sql: FaersSql
  /** The section this statement's buckets feed, or `null` for the matched count. */
  readonly sectionKind: FaersSectionKind | null
}

/** Escape the LIKE-significant characters so a keyword matches literally. */
const LIKE_ESCAPES = [
  [/\\/gu, '\\\\'],
  [/%/gu, '\\%'],
  [/_/gu, '\\_'],
] as const

/**
 * Escape the LIKE-significant characters of one keyword fragment.
 * @param fragment - text that will sit inside one LIKE pattern value.
 * @returns the fragment with `\`, `%`, and `_` escaped for a literal match.
 */
export function escapeLikePattern(fragment: string): string {
  return LIKE_ESCAPES.reduce(
    (text, [pattern, replacement]) => text.replaceAll(pattern, replacement),
    fragment,
  )
}

/**
 * Build the bound ILIKE pattern for one keyword: the wildcards and the escaped
 * keyword together, as a value.
 * @param keyword - the trimmed search keyword.
 * @returns the pattern value to bind to a statement's keyword placeholder.
 */
export function likePattern(keyword: string): string {
  return `%${escapeLikePattern(keyword)}%`
}

/** Distinct reports whose drug name matches the keyword. Feeds `matchedReportCount`. */
const DRUG_COUNT_SQL = 'SELECT COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d WHERE d.drugname ILIKE $1'

/** Reactions of the matching drug, grouped by preferred term. */
const REACTION_PT_SQL = 'SELECT r.meddra_pt AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'WHERE d.drugname ILIKE $1 '
  + 'GROUP BY r.meddra_pt '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/** Reactions of the matching drug, grouped by system organ class. */
const REACTION_SOC_SQL = 'SELECT m.soc_name AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name '
  + 'WHERE d.drugname ILIKE $1 '
  + 'GROUP BY m.soc_name '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/** Indications matching the keyword. */
const INDICATION_SQL = 'SELECT i.indi_pt AS label, COUNT(DISTINCT i.primaryid) AS report_count '
  + 'FROM faers_raw.indi i '
  + 'WHERE i.indi_pt ILIKE $1 '
  + 'GROUP BY i.indi_pt '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/** Drugs whose reports carry the matching preferred term. */
const DRUG_BY_PT_SQL = 'SELECT d.drugname AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'WHERE r.meddra_pt ILIKE $1 '
  + 'GROUP BY d.drugname '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/**
 * Plan the statements one precheck call runs, in run order.
 * @param mode - the precheck mode.
 * @param keyword - the trimmed search keyword; placed only in bound values.
 * @param maxRows - the configured row bound; placed only in bound values.
 * @returns one plan entry per statement, each tagged with the section it feeds.
 */
export function planFaersStatements(
  mode: FaersMode,
  keyword: string,
  maxRows: number,
): readonly FaersPlannedStatement[] {
  const pattern = likePattern(keyword)
  const boundLimit = String(maxRows)
  switch (mode) {
    case 'drug':
      return [
        { sql: { text: DRUG_COUNT_SQL, values: [pattern] }, sectionKind: null },
        { sql: { text: REACTION_PT_SQL, values: [pattern, boundLimit] }, sectionKind: 'reaction_pt' },
        { sql: { text: REACTION_SOC_SQL, values: [pattern, boundLimit] }, sectionKind: 'reaction_soc' },
      ]
    case 'disease':
      return [
        { sql: { text: INDICATION_SQL, values: [pattern, boundLimit] }, sectionKind: 'indication' },
      ]
    case 'reaction':
      return [
        { sql: { text: DRUG_BY_PT_SQL, values: [pattern, boundLimit] }, sectionKind: 'drug' },
      ]
  }
}
