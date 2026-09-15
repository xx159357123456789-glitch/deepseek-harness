/**
 * Keyword search over the two cohort variable dictionaries.
 *
 * A keyword reaches a variable when its normalized text occurs inside the
 * variable's name or its meaning: dictionary lookups are substring searches,
 * not exact-match lookups, and a narrow keyword must not lose a hit to
 * spelling width or letter case. Matches are reported in source order — every
 * CHARLS hit before any CLHLS hit — so the same input always yields the same
 * report, and the count of everything the bound cut stays visible.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/match
 */

import type { TaoluCohortDictionaryRead, TaoluCohortHit } from './types.ts'

/**
 * Reduce a keyword or dictionary text to its comparison form: NFKC-normalized
 * and lowercased, with whitespace runs collapsed to one space. Han text,
 * letters, digits, and punctuation all survive, because a substring search
 * keeps them meaningful.
 * @param value - the raw text.
 * @returns the comparison form.
 */
export function normalizeTerm(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
}

/** The search result: reported hits, the full count, and whether the bound cut them. */
export interface DictionarySearch {
  /** Reported hits, CHARLS entries before CLHLS entries, each in source order. */
  matches: TaoluCohortHit[]
  /** Hits across both dictionaries before the bound cut them. */
  totalMatches: number
  /** True when `totalMatches` exceeded the reported-hit bound. */
  truncated: boolean
}

/**
 * Search both dictionaries for one keyword.
 * @param keyword - the trimmed keyword text.
 * @param charls - the CHARLS dictionary read.
 * @param clhls - the CLHLS dictionary read.
 * @param maxMatches - upper bound on reported hits.
 * @returns the reported hits, the full hit count, and the cut flag.
 */
export function searchDictionaries(
  keyword: string,
  charls: TaoluCohortDictionaryRead,
  clhls: TaoluCohortDictionaryRead,
  maxMatches: number,
): DictionarySearch {
  const wanted = normalizeTerm(keyword)
  // A keyword that reduces to nothing matches nothing: an empty needle is a
  // substring of every entry and would report the whole dictionary.
  if (wanted === '') return { matches: [], totalMatches: 0, truncated: false }
  const matches: TaoluCohortHit[] = []
  let totalMatches = 0
  for (const dictionary of [charls, clhls]) {
    for (const entry of dictionary.entries) {
      if (!normalizeTerm(entry.variable).includes(wanted) && !normalizeTerm(entry.meaning).includes(wanted)) continue
      totalMatches += 1
      if (matches.length < maxMatches) {
        matches.push({
          queue: dictionary.queue,
          variable: entry.variable,
          meaning: entry.meaning,
          file: dictionary.file,
          sha256: dictionary.sha256,
          rowNumber: entry.rowNumber,
        })
      }
    }
  }
  return { matches, totalMatches, truncated: totalMatches > matches.length }
}
