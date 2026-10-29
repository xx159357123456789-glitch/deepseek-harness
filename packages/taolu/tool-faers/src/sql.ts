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

import type { FaersFilters, FaersMode, FaersSectionKind } from './types.ts'

/** One parameterized statement: static text plus the values bound to it. */
export interface FaersSql {
  /** The statement text. A compile-time constant: placeholders, never input. */
  readonly text: string
  /** The values bound to `$1`, `$2`, … in order; `null` binds SQL NULL. */
  readonly values: readonly (string | null)[]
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

/**
 * The optional-filter predicate block shared by the drug-mode statements.
 *
 * Every predicate is gated by its parameter being non-NULL, so the text is one
 * compile-time constant whether or not a call carries filters: `$n IS NULL OR
 * <predicate over $n>`. Demographic filters (`sex`, the age band, `years`,
 * `countries`) read `faers_raw.demo` through EXISTS so duplicate demographic
 * rows cannot multiply a count; `routes`/`doseForms` read the drug row itself;
 * `indication` reads the drug's own indication rows. Array-valued filters
 * travel as one bound JSON document each, expanded server-side, so no value
 * ever enters the statement text.
 */
const DRUG_FILTER_CLAUSE = ' AND ($2::text IS NULL OR EXISTS ('
  + 'SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2))'
  + ' AND (($3::text IS NULL AND $4::text IS NULL) OR EXISTS ('
  + 'SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid'
  + ' AND fa.age_in_years ~ \'^[0-9]+$\''
  + ' AND ($3::text IS NULL OR CAST(fa.age_in_years AS integer) >= CAST($3 AS integer))'
  + ' AND ($4::text IS NULL OR CAST(fa.age_in_years AS integer) <= CAST($4 AS integer))))'
  + ' AND ($5::json IS NULL OR EXISTS ('
  + 'SELECT 1 FROM faers_raw.demo fy WHERE fy.primaryid = d.primaryid'
  + ' AND fy.year IN (SELECT v.value FROM json_array_elements_text($5::json) AS v)))'
  + ' AND ($6::json IS NULL OR EXISTS ('
  + 'SELECT 1 FROM faers_raw.demo fc WHERE fc.primaryid = d.primaryid'
  + ' AND UPPER(fc.reporter_country) IN (SELECT UPPER(v.value) FROM json_array_elements_text($6::json) AS v)))'
  + ' AND ($7::json IS NULL OR UPPER(d.route) IN (SELECT UPPER(v.value) FROM json_array_elements_text($7::json) AS v))'
  + ' AND ($8::json IS NULL OR UPPER(d.dose_form) IN (SELECT UPPER(v.value) FROM json_array_elements_text($8::json) AS v))'
  + ' AND ($9::text IS NULL OR EXISTS ('
  + 'SELECT 1 FROM faers_raw.indi fi WHERE fi.primaryid = d.primaryid AND fi.indi_drug_seq = d.drug_seq AND fi.indi_pt ILIKE $9))'

/** Distinct reports whose drug name matches the keyword, inside the filtered population. */
const DRUG_COUNT_FILTERED_SQL = `${DRUG_COUNT_SQL}${DRUG_FILTER_CLAUSE}`

/** Reactions of the matching drug, grouped by preferred term (uppercase-normalized: the raw column carries case variants of one term). */
const REACTION_PT_SQL = 'SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'WHERE d.drugname ILIKE $1 '
  + 'GROUP BY UPPER(r.meddra_pt) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/**
 * The PT facet over the filtered population: the clause between the keyword
 * predicate and the GROUP BY, with LIMIT past the filter binds at `$10`.
 * Written out rather than derived by string surgery — a replacement-string
 * `$'` in the clause would splice text, which is exactly the kind of accident
 * the constant-text rule exists to prevent. Labels group by the uppercase
 * form: FAERS free text carries case variants of one term, and the record's
 * case-insensitive label uniqueness refuses a page that would show both.
 */
const REACTION_PT_FILTERED_SQL = 'SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'WHERE d.drugname ILIKE $1'
  + DRUG_FILTER_CLAUSE
  + ' GROUP BY UPPER(r.meddra_pt) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $10'

/** Reactions of the matching drug, grouped by system organ class (uppercase-normalized like every facet). */
const REACTION_SOC_SQL = 'SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name '
  + 'WHERE d.drugname ILIKE $1 '
  + 'GROUP BY UPPER(m.soc_name) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/** The SOC facet over the filtered population. */
const REACTION_SOC_FILTERED_SQL = 'SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name '
  + 'WHERE d.drugname ILIKE $1'
  + DRUG_FILTER_CLAUSE
  + ' GROUP BY UPPER(m.soc_name) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $10'

/** Indications matching the keyword (uppercase-normalized: the raw column carries case variants of one term). */
const INDICATION_SQL = 'SELECT UPPER(i.indi_pt) AS label, COUNT(DISTINCT i.primaryid) AS report_count '
  + 'FROM faers_raw.indi i '
  + 'WHERE i.indi_pt ILIKE $1 '
  + 'GROUP BY UPPER(i.indi_pt) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/** Drugs whose reports carry the matching preferred term (uppercase-normalized: raw drug names vary by case). */
const DRUG_BY_PT_SQL = 'SELECT UPPER(d.drugname) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
  + 'FROM faers_raw.drug d '
  + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
  + 'WHERE r.meddra_pt ILIKE $1 '
  + 'GROUP BY UPPER(d.drugname) '
  + 'ORDER BY report_count DESC, label ASC '
  + 'LIMIT $2'

/**
 * The filter bind values of one drug-mode call, in the clause's parameter
 * order (`$2`–`$9`). An absent filter binds NULL, disabling its predicate.
 * @param filters - the validated filters, or `undefined` for an unfiltered call.
 * @returns the eight sentinel-or-value binds.
 */
function drugFilterValues(filters: FaersFilters | undefined): readonly (string | null)[] {
  if (filters === undefined) return [null, null, null, null, null, null, null, null]
  return [
    filters.sex ?? null,
    filters.ageMin === undefined ? null : String(filters.ageMin),
    filters.ageMax === undefined ? null : String(filters.ageMax),
    filters.years === undefined ? null : JSON.stringify([...filters.years]),
    filters.countries === undefined ? null : JSON.stringify([...filters.countries]),
    filters.routes === undefined ? null : JSON.stringify([...filters.routes]),
    filters.doseForms === undefined ? null : JSON.stringify([...filters.doseForms]),
    filters.indication === undefined ? null : likePattern(filters.indication),
  ]
}

/**
 * Plan the statements one precheck call runs, in run order.
 *
 * Only `drug` mode accepts filters: the caller rejects them for the other
 * modes before planning. An unfiltered drug call plans the original
 * statements, byte for byte.
 * @param mode - the precheck mode.
 * @param keyword - the trimmed search keyword; placed only in bound values.
 * @param maxRows - the configured row bound; placed only in bound values.
 * @param filters - the optional drug-mode report-population filters.
 * @returns one plan entry per statement, each tagged with the section it feeds.
 */
export function planFaersStatements(
  mode: FaersMode,
  keyword: string,
  maxRows: number,
  filters?: FaersFilters,
): readonly FaersPlannedStatement[] {
  const pattern = likePattern(keyword)
  const boundLimit = String(maxRows)
  switch (mode) {
    case 'drug': {
      if (filters === undefined) {
        return [
          { sql: { text: DRUG_COUNT_SQL, values: [pattern] }, sectionKind: null },
          { sql: { text: REACTION_PT_SQL, values: [pattern, boundLimit] }, sectionKind: 'reaction_pt' },
          { sql: { text: REACTION_SOC_SQL, values: [pattern, boundLimit] }, sectionKind: 'reaction_soc' },
        ]
      }
      const filterValues = drugFilterValues(filters)
      return [
        { sql: { text: DRUG_COUNT_FILTERED_SQL, values: [pattern, ...filterValues] }, sectionKind: null },
        { sql: { text: REACTION_PT_FILTERED_SQL, values: [pattern, ...filterValues, boundLimit] }, sectionKind: 'reaction_pt' },
        { sql: { text: REACTION_SOC_FILTERED_SQL, values: [pattern, ...filterValues, boundLimit] }, sectionKind: 'reaction_soc' },
      ]
    }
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
