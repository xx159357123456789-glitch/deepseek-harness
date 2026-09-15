/**
 * The disease-taxonomy lookups: synonym resolution, disease identity, compound
 * name splitting, and match-level scoring over a family table.
 *
 * Every function here is pure and reads only the table passed to
 * {@link buildLookupTables}. The semantics are a faithful port of the source
 * module these functions came from, including two quirks it carries:
 * `_SEPARATORS` keeps `合并` before `合并有`, which makes the longer alternative
 * unreachable; and {@link splitDiseaseNames} rewrites parenthetical
 * abbreviations before it splits, so a separator glued to a closing parenthesis
 * is consumed by that rewrite rather than seen by the split. Both are preserved
 * deliberately and pinned by the behaviour-equivalence fixture.
 * @module @deepseek-ai/dsh-taolu-disease-taxonomy/taxonomy
 */

import { DISEASE_FAMILIES, type DiseaseFamilies } from './families.ts'
import type { MatchLevel } from './types.ts'

/** No part of the disease text refers to the target disease. */
export const MATCH_NONE: MatchLevel = 0

/** The target disease appears in the text, but not as the leading entry. */
export const MATCH_SECONDARY: MatchLevel = 1

/** The target disease is the leading entry of the disease text. */
export const MATCH_PRIMARY: MatchLevel = 2

/** The disease text is exactly one of the target's synonyms. */
export const MATCH_EXACT: MatchLevel = 3

/**
 * The precomputed tables {@link getSynonyms}, {@link getExpandedSynonyms}, and
 * {@link isSameDisease} read.
 *
 * {@link buildLookupTables} derives one from a family table. A consumer that
 * needs several vocabularies keeps several values rather than sharing one.
 */
export interface DiseaseLookup {
  /** Canonical disease name to the set of names denoting that same disease. */
  readonly synonyms: ReadonlyMap<string, ReadonlySet<string>>
  /** Canonical disease name to the terms it must never be conflated with. */
  readonly excludes: ReadonlyMap<string, ReadonlySet<string>>
  /** Lowercased name to the canonical disease names it may denote, in table order. */
  readonly aliases: ReadonlyMap<string, readonly string[]>
}

/** Characters after which a matched synonym still counts as naming the disease. */
const SEPARATOR_CHARS = new Set(['（', '(', '、', '，', ',', ';', '；', '/', ' ', '\t'])

/**
 * The separator pattern that splits a compound disease text.
 *
 * The alternation order is load-bearing: `合并` precedes `合并有`, and a regular
 * expression takes the leftmost alternative that matches, so `合并有` never
 * matches and leaves `有` on the following segment. Reordering these to put the
 * longer alternative first would change results, so they stay as the source
 * module ordered them.
 */
const SEPARATORS = /[、，,;；]+|（|）|\(|\)|\/|和|及|与|合并|伴|合并有/

/** A parenthetical abbreviation, as in `类风湿关节炎（RA）`. */
const PAREN_ABBREV = /([^(（]+?)[（(]([^)）]+)[)）]/g

/** Characters that count as content, used where the source rejected whitespace-only text. */
const NON_EMPTY = /\S/

/**
 * Code points Python's `str.strip()` removes and JavaScript's `String.trim()`
 * does not, plus the whitespace both already agree on.
 */
const STRIP = /^[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g

/**
 * Strip the leading and trailing characters Python's `str.strip()` removes.
 * @param text - the text to trim.
 * @returns the text without its surrounding whitespace and control separators.
 */
function strip(text: string): string {
  return text.replace(STRIP, '')
}

/** Whether the text carries at least one non-whitespace character. */
function hasContent(text: string): boolean {
  return NON_EMPTY.test(text)
}

/**
 * Order two strings by Unicode code point, then by length.
 *
 * The source module sorted with Python's `sorted`, which orders by code point.
 * JavaScript's default `Array.prototype.sort` compares UTF-16 code units, which
 * differs from code-point order once a string holds an astral character, so the
 * comparison is explicit rather than left to the default.
 * @param left - first string.
 * @param right - second string.
 * @returns a negative number, zero, or a positive number as `left` orders before, with, or after `right`.
 */
function compareCodePoints(left: string, right: string): number {
  const shared = Math.min(left.length, right.length)
  for (let index = 0; index < shared; index += 1) {
    const difference = (left.codePointAt(index) ?? 0) - (right.codePointAt(index) ?? 0)
    if (difference !== 0) return difference
  }
  return left.length - right.length
}

/**
 * Order strings the way the source module's `sorted` did.
 * @param values - the strings to order.
 * @returns a new array in ascending code-point order.
 */
function sortedByCodePoint(values: Iterable<string>): string[] {
  return [...values].sort(compareCodePoints)
}

/**
 * Build the lookup tables a family table implies.
 *
 * Each entry's synonyms are its aliases plus its own canonical name, so a
 * canonical name always resolves to itself. An alias shared by two entries
 * records both, and resolution takes the first one the table order produced.
 * @param families - family name to canonical disease name to its relation sets.
 * @returns the lookup tables {@link getSynonyms} and its siblings read.
 */
export function buildLookupTables(families: DiseaseFamilies): DiseaseLookup {
  const synonyms = new Map<string, Set<string>>()
  const excludes = new Map<string, Set<string>>()
  const aliases = new Map<string, string[]>()

  const register = (key: string, canonical: string): void => {
    const candidates = aliases.get(key)
    if (candidates === undefined) {
      aliases.set(key, [canonical])
    } else if (!candidates.includes(canonical)) {
      candidates.push(canonical)
    }
  }

  for (const diseases of Object.values(families)) {
    for (const [canonical, info] of Object.entries(diseases)) {
      const entrySynonyms = new Set(info.aliases)
      entrySynonyms.add(canonical)
      synonyms.set(canonical, entrySynonyms)
      excludes.set(canonical, new Set(info.excludes))

      for (const alias of info.aliases) register(alias.toLowerCase(), canonical)
      register(canonical.toLowerCase(), canonical)
    }
  }

  return { synonyms, excludes, aliases }
}

/** The lookup tables over the shipped {@link DISEASE_FAMILIES} table. */
const SHIPPED_LOOKUP = buildLookupTables(DISEASE_FAMILIES)

/**
 * Resolve a disease name, alias, or abbreviation to its canonical entry.
 * @param lookup - the tables to search.
 * @param name - the disease name as a caller wrote it; case and surrounding whitespace are ignored.
 * @returns the first canonical entry the name denotes, or `undefined` when no entry does.
 */
function resolveCanonical(lookup: DiseaseLookup, name: string): string | undefined {
  return lookup.aliases.get(strip(name).toLowerCase())?.[0]
}

/**
 * The lowercased synonyms of a canonical entry, for comparing caller-written spellings.
 * @param lookup - the tables to read.
 * @param canonical - a canonical disease name present in the tables.
 * @returns the entry's synonyms lowercased, so comparison ignores case.
 */
function loweredSynonyms(lookup: DiseaseLookup, canonical: string): Set<string> {
  return new Set([...(lookup.synonyms.get(canonical) ?? [])].map(synonym => synonym.toLowerCase()))
}

/**
 * Return the precise synonyms of a disease.
 *
 * The result holds only names denoting the same disease. It never contains a
 * generic parent term, a sibling disease, or an excluded term, because those
 * live in another entry's `related_but_different` or `excludes` set.
 * @param diseaseName - the disease name, alias, or abbreviation to look up.
 * @param lookup - the tables to search; defaults to the shipped taxonomy.
 * @returns the synonyms in code-point order, or `[diseaseName]` when the name is not in the taxonomy.
 */
export function getSynonyms(diseaseName: string, lookup: DiseaseLookup = SHIPPED_LOOKUP): string[] {
  const canonical = resolveCanonical(lookup, diseaseName)
  if (canonical === undefined) return [diseaseName]
  return sortedByCodePoint(lookup.synonyms.get(canonical) ?? [])
}

/**
 * Return the synonyms to offer a caller that is about to generate more.
 *
 * This is {@link getSynonyms} with the same fallback, published separately so a
 * synonym hint can widen or narrow without changing the precise-match path.
 * @param diseaseName - the disease name, alias, or abbreviation to look up.
 * @param lookup - the tables to search; defaults to the shipped taxonomy.
 * @returns the synonyms in code-point order, or `[diseaseName]` when the name is not in the taxonomy.
 */
export function getExpandedSynonyms(diseaseName: string, lookup: DiseaseLookup = SHIPPED_LOOKUP): string[] {
  const canonical = resolveCanonical(lookup, diseaseName)
  if (canonical === undefined) return [diseaseName]
  return sortedByCodePoint(lookup.synonyms.get(canonical) ?? [canonical])
}

/**
 * Whether two names denote the same disease.
 *
 * Both names are resolved through the taxonomy. When both resolve, only the
 * canonical entries are compared, so `骨关节炎` and `OA` match while
 * `类风湿关节炎` and `骨关节炎` do not. When neither resolves, the names are
 * compared as trimmed lowercase text. When exactly one resolves, the other name
 * must be one of the resolved entry's synonyms.
 * @param query - the first disease name.
 * @param target - the second disease name.
 * @param lookup - the tables to search; defaults to the shipped taxonomy.
 * @returns `true` only when both names denote the same disease.
 */
export function isSameDisease(query: string, target: string, lookup: DiseaseLookup = SHIPPED_LOOKUP): boolean {
  const queryCanonical = resolveCanonical(lookup, query)
  const targetCanonical = resolveCanonical(lookup, target)

  if (queryCanonical !== undefined && targetCanonical !== undefined) return queryCanonical === targetCanonical
  if (queryCanonical === undefined && targetCanonical === undefined) {
    return strip(query).toLowerCase() === strip(target).toLowerCase()
  }
  if (queryCanonical !== undefined) return loweredSynonyms(lookup, queryCanonical).has(strip(target).toLowerCase())
  if (targetCanonical !== undefined) return loweredSynonyms(lookup, targetCanonical).has(strip(query).toLowerCase())
  return false
}

/**
 * Split one separator-delimited text into trimmed, non-empty parts.
 * @param text - the text to split.
 * @returns the parts in the order they appeared.
 */
function splitParts(text: string): string[] {
  const parts: string[] = []
  for (const segment of text.split(SEPARATORS)) {
    if (hasContent(segment)) parts.push(strip(segment))
  }
  return parts
}

/**
 * Split a compound disease description into individual disease names.
 *
 * Separators are the Chinese-style punctuation and conjunctions, plus a comma,
 * semicolon, or slash; plain whitespace is not one, so a multi-word English name
 * such as `Rheumatoid Arthritis` stays whole. A parenthetical abbreviation is
 * split out as its own entry beside the term it annotates.
 * @param diseaseText - the compound description, as `类风湿关节炎（RA）、骨关节炎（OA）`.
 * @returns the individual names, trimmed, in first-appearance order and without duplicates.
 */
export function splitDiseaseNames(diseaseText: string): string[] {
  if (!hasContent(diseaseText)) return []

  const text = strip(diseaseText)
  const matches = [...text.matchAll(PAREN_ABBREV)]

  let parts: string[]
  if (matches.length > 0) {
    // Rewrite from the last match backwards so each removal leaves the earlier
    // match offsets valid, then split the rewritten text and append the
    // abbreviations. A separator immediately after a parenthesis is consumed by
    // this rewrite and never reaches the split, which the fixture pins.
    let rewritten = text
    const abbreviations: string[] = []
    for (const match of [...matches].reverse()) {
      rewritten = rewritten.slice(0, match.index) + strip(match[1] ?? '') + rewritten.slice(match.index + match[0].length)
      abbreviations.push(strip(match[2] ?? ''))
    }
    parts = [...splitParts(rewritten), ...abbreviations]
  } else {
    parts = splitParts(text)
  }

  const seen = new Set<string>()
  const result: string[] = []
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part)
      result.push(part)
    }
  }
  return result
}

/**
 * Compute how well a disease text matches a target disease's synonyms.
 *
 * The text is split into names and each is compared against the synonyms. When
 * no split part matches, each synonym is also searched for inside the text, but
 * only where the match ends the text or is followed by a separator, so `糖尿病`
 * does not match inside `糖尿病肾病`.
 * @param diseaseText - the disease text to score.
 * @param targetSynonyms - the target disease's synonyms, as {@link getSynonyms} returns them.
 * @returns the {@link MatchLevel} of the strongest match found, or {@link MATCH_NONE}.
 */
export function computeMatchLevel(diseaseText: string, targetSynonyms: readonly string[]): MatchLevel {
  if (!hasContent(diseaseText) || targetSynonyms.length === 0) return MATCH_NONE

  const synonymSet = new Set(targetSynonyms.map(synonym => synonym.toLowerCase()))
  const parts = splitDiseaseNames(diseaseText)
  if (parts.length === 0) return MATCH_NONE

  const textLower = strip(diseaseText).toLowerCase()
  if (synonymSet.has(textLower)) return MATCH_EXACT

  const matchedIndices: number[] = []
  for (const [index, part] of parts.entries()) {
    if (synonymSet.has(part.toLowerCase())) matchedIndices.push(index)
  }

  if (matchedIndices.length === 0) {
    for (const synonym of targetSynonyms) {
      const synonymLower = synonym.toLowerCase()
      if (synonymLower.length < 2) continue
      const position = textLower.indexOf(synonymLower)
      if (position < 0) continue
      const endPosition = position + synonymLower.length
      const atStart = position === 0
      if (endPosition >= textLower.length) return atStart ? MATCH_PRIMARY : MATCH_SECONDARY
      const next = textLower[endPosition]
      if (next !== undefined && SEPARATOR_CHARS.has(next)) return atStart ? MATCH_PRIMARY : MATCH_SECONDARY
    }
    return MATCH_NONE
  }

  const firstMatch = matchedIndices[0] ?? 0
  if (firstMatch === 0 && parts.length === 1) return MATCH_EXACT
  if (firstMatch === 0) return MATCH_PRIMARY
  return MATCH_SECONDARY
}
