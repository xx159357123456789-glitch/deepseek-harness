/**
 * Conservative label matching between a request and the configured workbook.
 *
 * Matching is exact after normalization: a request reaches a row only when its
 * normalized text equals the row's complete label, one of the row's language
 * parts, or a parenthesized abbreviation of the Latin part. Partial,
 * prefix-only, and substring equality are deliberately excluded, so naming a
 * specific subtype never silently inherits a broader row and a broad term
 * never reports a narrower disease it merely contains.
 * @module @deepseek-ai/dsh-tool-gbd/match
 */

import type { TaoluGbdMatch, TaoluGbdMatchField } from './types.ts'
import type { TaoluGbdWorkbookRow } from './workbook.ts'
import { TaoluGbdError } from './errors.ts'

/** The workbook identity one row's provenance needs beyond the row itself. */
export interface TaoluGbdWorkbookSource {
  /** File name only; the configured path never leaves the Host. */
  workbook: string
  /** Modification time, ISO-8601 to second precision. */
  modifiedAt: string
  /** Worksheet the rows were read from. */
  sheet: string
}

/**
 * Reduce a label or request to its comparison key: Han letters, Latin letters
 * and digits only, lowercased. Punctuation, whitespace, and separators
 * (including the ` - ` GBD uses inside subtype names) are removed, so
 * `/`, `-`, and spacing differences never decide a match.
 * @param value - the raw text.
 * @returns the comparison key, or an empty string when the text has no letters or digits.
 */
export function normalizeLabel(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{Script=Han}\p{Letter}\p{Number}]+/gu, '')
}

/** The comparison keys of one row, each with the field it came from. */
interface RowKeys {
  field: TaoluGbdMatchField
  key: string
}

/**
 * Build one row's comparison keys. Built once per row per request, so the
 * fields are derived from the label parts here rather than at each comparison.
 * @param row - the read workbook row.
 * @returns every non-empty key, most specific field first.
 */
function rowKeys(row: TaoluGbdWorkbookRow): RowKeys[] {
  const candidates: RowKeys[] = [
    { field: 'nameEnAbbreviation', key: normalizeLabel(row.nameEnAbbreviation ?? '') },
    { field: 'nameZh', key: normalizeLabel(row.nameZh ?? '') },
    { field: 'nameEn', key: normalizeLabel(row.nameEn ?? '') },
    { field: 'label', key: normalizeLabel(row.label) },
  ]
  const seen = new Set<string>()
  return candidates.filter((candidate) => {
    if (candidate.key === '' || seen.has(candidate.key)) return false
    seen.add(candidate.key)
    return true
  })
}

/**
 * Every row whose normalized label text exactly equals the normalized request,
 * with the workbook provenance and the matching field its evidence record needs.
 * @param request - the trimmed request text.
 * @param source - the workbook identity the rows were read from.
 * @param rows - the bounded workbook rows.
 * @param maxMatches - upper bound on reported matches.
 * @returns the exact matches in worksheet order.
 * @throws {TaoluGbdError} `MATCH_OVERFLOW` when more rows match than the bound
 * allows; reporting an arbitrary subset would be an unstated truncation.
 */
export function matchRows(
  request: string,
  source: TaoluGbdWorkbookSource,
  rows: readonly TaoluGbdWorkbookRow[],
  maxMatches: number,
): TaoluGbdMatch[] {
  const wanted = normalizeLabel(request)
  if (wanted === '') return []
  const matches: TaoluGbdMatch[] = []
  for (const row of rows) {
    const hit = rowKeys(row).find(candidate => candidate.key === wanted)
    if (hit === undefined) continue
    matches.push(sourceRow(row, source, hit.field))
    if (matches.length > maxMatches) {
      throw new TaoluGbdError(
        'MATCH_OVERFLOW',
        `more than ${String(maxMatches)} workbook rows match this label exactly; name a more specific entry`,
      )
    }
  }
  return matches
}

/**
 * Attach one read row's workbook provenance.
 * @param row - the read workbook row.
 * @param source - the workbook identity it was read from.
 * @param matchedField - the label field the request matched.
 * @returns the evidence row, including its retained cells.
 */
function sourceRow(
  row: TaoluGbdWorkbookRow,
  source: TaoluGbdWorkbookSource,
  matchedField: TaoluGbdMatchField,
): TaoluGbdMatch {
  return {
    workbook: source.workbook,
    workbookModifiedAt: source.modifiedAt,
    sheet: source.sheet,
    rowNumber: row.rowNumber,
    label: row.label,
    matchedField,
    matchType: 'exact',
    cells: row.cells,
  }
}
