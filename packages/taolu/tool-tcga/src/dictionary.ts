/**
 * The disease-name dictionary and the file-name matching rules of the
 * availability kernel, migrated from the source's disease-aliases module and
 * its local-feasibility provider (:95-108, :278-293).
 *
 * The alias table is the source's minimal subset — the two canonical ids the
 * TCGA code map knows — carried verbatim, including their Chinese aliases.
 * `uniqueTerms` and `textMatchesTerms` are the source's own derivations, and
 * `diseaseCodeFor` is its :288-289 lookup; the only deliberate change is that
 * an empty topic throws the typed `INVALID_INPUT` error instead of a bare
 * `Error`, per this capability's three-state error contract.
 * @module @deepseek-ai/dsh-tool-tcga/dictionary
 */

import { TaoluTcgaError } from './errors.ts'

/** One known disease entry: its canonical id, English name, and alias list. */
export interface KnownDiseaseAlias {
  /** The canonical id the TCGA code map is keyed by. */
  canonicalId: string
  /** The English name that joins the query terms when the topic matches. */
  englishName: string
  /** Every alias that resolves to this entry, matched by normalized equality. */
  aliases: readonly string[]
}

/**
 * The minimal alias-table subset this capability ports (disease-aliases.ts
 * :7-16): the two breast-cancer entries the TCGA code map covers. Aliases are
 * matched by normalized equality, so only these exact spellings resolve.
 */
export const KNOWN_DISEASE_ALIASES: readonly KnownDiseaseAlias[] = [
  {
    canonicalId: 'breast-cancer',
    englishName: 'Breast cancer',
    aliases: ['乳腺癌', 'Breast cancer', 'breast neoplasms'],
  },
  {
    canonicalId: 'triple-negative-breast-cancer',
    englishName: 'Triple-negative breast cancer',
    aliases: ['三阴性乳腺癌', 'Triple-negative breast cancer', 'triple negative breast cancer'],
  },
]

/**
 * The TCGA disease code per canonical id, the source's own map (:278-281).
 * A canonical id absent here yields no code, so its topic matches file names
 * by terms only and its records carry the topic-match label.
 */
export const TCGA_CODE_BY_DISEASE: Record<string, string> = {
  'breast-cancer': 'BRCA',
  'triple-negative-breast-cancer': 'BRCA',
}

/**
 * Normalize one disease-name input: trim and collapse interior whitespace
 * (disease-aliases.ts :25-27). Case is preserved; case-insensitive reads go
 * through {@link diseaseAliasKey} or {@link normalizedText}.
 * @param value - the raw input text.
 * @returns the normalized text.
 */
export function normalizeDiseaseInput(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/**
 * The lookup key of one disease name: normalized, then lower-cased with the
 * `en-US` locale (disease-aliases.ts :29-31).
 * @param value - the raw input text.
 * @returns the lookup key.
 */
export function diseaseAliasKey(value: string): string {
  return normalizeDiseaseInput(value).toLocaleLowerCase('en-US')
}

/**
 * Resolve one topic to a known disease entry by alias equality
 * (disease-aliases.ts :43-48).
 * @param value - the raw topic text.
 * @returns the entry whose English name or an alias equals the normalized topic.
 */
export function findKnownDisease(value: string): KnownDiseaseAlias | undefined {
  const key = diseaseAliasKey(value)
  return KNOWN_DISEASE_ALIASES.find(candidate => candidate.aliases.some(alias => (
    diseaseAliasKey(alias) === key
  )))
}

/**
 * The searchable form of one text: lower-cased with the `en-US` locale
 * (source :87-89). File names and query terms both pass through here, so a
 * match never depends on the caller's casing.
 * @param value - the text to normalize.
 * @returns the lower-cased text.
 */
function normalizedText(value: string): string {
  return value.toLocaleLowerCase('en-US')
}

/**
 * Whether one text contains any of the query terms, case-insensitively
 * (source :105-108). Substring semantics, as the source's: a file name that
 * merely contains a term matches.
 * @param value - the text to search, such as a clinical file name.
 * @param terms - the query terms.
 * @returns true when at least one term occurs in the text.
 */
export function textMatchesTerms(value: string, terms: readonly string[]): boolean {
  const searchable = normalizedText(value)
  return terms.some(term => searchable.includes(normalizedText(term)))
}

/**
 * The deduplicated query terms for one topic (source :95-103): the normalized
 * topic, plus a known entry's English name and aliases when the topic
 * resolves to one. Order follows the source: topic first, then the entry's
 * fields, with duplicates removed by normalized equality.
 * @param topic - the raw topic text.
 * @returns the deduplicated, normalized query terms.
 * @throws {TaoluTcgaError} `INVALID_INPUT` when the topic is empty or
 * normalizes to empty.
 */
export function uniqueTerms(topic: string): string[] {
  const normalizedTopic = normalizeDiseaseInput(topic)
  if (!normalizedTopic) {
    throw new TaoluTcgaError('INVALID_INPUT', `topic must be a non-empty disease name, got ${JSON.stringify(topic)}`)
  }
  const known = findKnownDisease(normalizedTopic)
  return [...new Set([
    normalizedTopic,
    ...(known ? [known.englishName, ...known.aliases] : []),
  ].map(value => normalizeDiseaseInput(value)).filter(Boolean))]
}

/**
 * The TCGA disease code for one topic, the source's :288-289 derivation: the
 * canonical id of the resolved entry, looked up in the code map.
 * @param topic - the raw topic text.
 * @returns the code, or `undefined` when the topic is unknown or its
 * canonical id carries no code.
 */
export function diseaseCodeFor(topic: string): string | undefined {
  const known = findKnownDisease(topic)
  return known === undefined ? undefined : TCGA_CODE_BY_DISEASE[known.canonicalId]
}
