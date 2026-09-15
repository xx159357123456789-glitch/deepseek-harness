/**
 * Query handling for the MR candidate-outcome search: CJK detection, term
 * normalization, and the bounded scan over normalized catalog rows.
 *
 * Matching is a case-insensitive substring test over each row's searchable
 * text fields, in catalog and sheet order, so the reported matches are the
 * first ones the catalogs hold and the total states how many existed.
 * @module @deepseek-ai/dsh-tool-mr/match
 */

import type { CatalogRow } from './catalog.ts'
import { matchRow } from './catalog.ts'
import type { TaoluMrMatch } from './wire.ts'

/** Matches Han, Kana, and Hangul text — the catalogs' languages are none of these. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * Whether a query carries CJK characters.
 *
 * The three catalogs are English-language sources, so a CJK query can only
 * scan to zero; the caller turns this into an explicit request for an English
 * name instead of a bare no-match that a reader would mistake for infeasibility.
 * @param query - the trimmed query text.
 * @returns true when the query carries any Han, Kana, or Hangul character.
 */
export function containsCjk(query: string): boolean {
  return CJK.test(query)
}

/**
 * Normalize a query or a row field the way the scan compares them: trimmed,
 * lowercased, with whitespace runs collapsed, so a query's phrasing cannot
 * change which rows it reaches.
 * @param text - the text to normalize.
 * @returns the normalized text.
 */
export function normalizeTerm(text: string): string {
  return text.trim().toLowerCase().replaceAll(/\s+/gu, ' ')
}

/** One bounded scan's outcome. */
export interface ScanOutcome {
  /** The first matches, in catalog and sheet order, cut at the configured bound. */
  matches: TaoluMrMatch[]
  /** Matches the catalogs held before the bound was applied. */
  matchedTotal: number
}

/**
 * Scan normalized rows for the normalized query term.
 * @param term - the normalized query text.
 * @param rows - the normalized catalog rows, in catalog and sheet order.
 * @param maxMatches - the configured bound on reported matches.
 * @returns the bounded matches and the unbounded total.
 */
export function scanRows(term: string, rows: readonly CatalogRow[], maxMatches: number): ScanOutcome {
  const matches: TaoluMrMatch[] = []
  let matchedTotal = 0
  for (const row of rows) {
    const matchedField = matchRow(term, row)
    if (matchedField === undefined) continue
    matchedTotal += 1
    if (matches.length < maxMatches) {
      matches.push({
        source: row.source,
        file: row.file,
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        accession: row.accession,
        phenotype: row.phenotype,
        title: row.title,
        population: row.population,
        sampleSize: row.sampleSize,
        licenseStatus: row.licenseStatus,
        matchedField,
      })
    }
  }
  return { matches, matchedTotal }
}
