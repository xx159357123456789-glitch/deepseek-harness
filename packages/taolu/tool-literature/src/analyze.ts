/**
 * The product rules of literature feasibility: how a request becomes a PubMed
 * expression, which evidence a repetition pre-check rests on, and which
 * neighbouring topics the candidate articles suggest.
 *
 * Every rule here is the archived taolu implementation's, carried over
 * unchanged: the phrase-quoting and field scoping of one term, the
 * deduplication and subset removal of a term group, the bibliometric
 * conjunction, the candidate-seed filter, and the ratio and coverage bounds that
 * read the pre-check. Nothing here performs I/O; {@link import('./pubmed.ts')}
 * owns every request.
 * @module @deepseek-ai/dsh-tool-literature/analyze
 */

import {
  BIBLIOMETRIC_SHARE_CLEAR_MIN,
  BIBLIOMETRIC_SHARE_RISK_MIN,
  BIBLIOMETRIC_TERMS,
  CANDIDATE_TOPIC_STOPWORDS,
  CJK_TEXT,
  CURATED_TOPIC_TRANSLATIONS,
  MAX_SEED_TERM_CHARS,
  MIN_SEED_TERM_CHARS,
} from './constants.ts'
import type { TaoluLitEvidenceLevel } from './wire.ts'

/** A definite coverage judgement; `indeterminate` is not a measurement. */
export type TaoluLitDefiniteEvidenceLevel = Exclude<TaoluLitEvidenceLevel, 'indeterminate'>

/**
 * How one request resolved into searchable terms.
 *
 * `untranslated` is the outcome the capability reports rather than searching: a
 * request carrying Han text and no curated English topic is never sent to
 * PubMed.
 */
export type TopicResolution =
  /** `term` is the primary English term a candidate expression scopes; `terms` is the group the volume expression alternates. */
  | { kind: 'resolved'; term: string; terms: string[] }
  | { kind: 'untranslated' }

/**
 * The request as the record and the expression use it: trimmed, with internal
 * whitespace collapsed, because a phrase literal cannot carry a line break.
 * @param value - the request text exactly as the model supplied it.
 * @returns the normalized request.
 */
export function normalizeTopic(value: string): string {
  return value.trim().replace(/\s+/gu, ' ')
}

/**
 * Whether a request carries Han text, which PubMed is never sent.
 * @param value - the normalized request text.
 * @returns true when the text holds at least one Han ideograph.
 */
export function containsCjk(value: string): boolean {
  return CJK_TEXT.test(value)
}

/**
 * Resolve one normalized request into the English terms a search may use.
 *
 * A request without Han text is its own search term, exactly as the archived
 * reader's fallback treated an unmapped Latin keyword. A request with Han text
 * is looked up in the curated table by its normalized form; a missing entry is
 * reported as untranslated rather than searched.
 * @param topic - the normalized request text.
 * @returns the primary term and the resolved group, or the untranslated outcome.
 */
export function resolveTopicTerms(topic: string): TopicResolution {
  if (!containsCjk(topic)) return { kind: 'resolved', term: topic, terms: [topic] }
  const curated = CURATED_TOPIC_TRANSLATIONS[topic.toLocaleLowerCase('en-US')]
  if (curated === undefined) return { kind: 'untranslated' }
  return {
    kind: 'resolved',
    term: curated.translatedKeyword,
    // The group is deduplicated here and subset-filtered once, by
    // `createLiteratureQuery`, which owns the volume expression.
    terms: dedupeTerms([curated.translatedKeyword, ...curated.synonyms, ...curated.meshTerms]),
  }
}

/**
 * Drop blank and case-insensitively repeated terms, keeping first-seen order.
 * @param terms - the terms to deduplicate.
 * @returns the retained terms.
 */
export function dedupeTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const rawTerm of terms) {
    const term = rawTerm.trim()
    const key = term.toLowerCase()
    if (term === '' || seen.has(key)) continue
    seen.add(key)
    result.push(term)
  }
  return result
}

/**
 * Drop a term that a longer comma-bearing term extends.
 *
 * The archived rule removes a term only when another term is longer, contains a
 * comma (a MeSH heading with a qualifier), and starts with it, so a plain short
 * term survives beside its qualified form.
 * @param terms - the terms to filter.
 * @returns the retained terms, in input order.
 */
export function removeSubsetTerms(terms: readonly string[]): string[] {
  const normalizedTerms = dedupeTerms(terms)
  return normalizedTerms.filter((candidate, index) => !normalizedTerms.some((other, otherIndex) => {
    if (index === otherIndex || !other.includes(',')) return false
    return other.length > candidate.length && other.toLowerCase().startsWith(candidate.toLowerCase())
  }))
}

/**
 * The volume expression of one topic: its resolved terms alternated under `OR`
 * and wrapped in one group, so a multi-term topic is one conjunct. This
 * function performs the group's single subset removal, so a term a longer
 * comma-bearing term extends never reaches the expression twice.
 * @param terms - the resolved topic terms.
 * @returns the complete expression.
 */
export function createLiteratureQuery(terms: readonly string[]): string {
  return `(${removeSubsetTerms(terms).join(' OR ')})`
}

/**
 * Quote one term as a title/abstract phrase. The archived rule strips embedded
 * double quotes, so request text cannot end the literal and change the
 * expression's operators.
 * @param term - one search term.
 * @returns the quoted, field-scoped term.
 */
export function quotePubmedTerm(term: string): string {
  return `"${term.replace(/"/gu, '')}"[Title/Abstract]`
}

/**
 * The repetition pre-check expression: the topic expression conjoined with the
 * nine bibliometric terms, so its result set is a subset of the topic's.
 * @param literatureQuery - the topic's volume expression.
 * @returns the complete expression.
 */
export function duplicateQuery(literatureQuery: string): string {
  return `(${literatureQuery}) AND (${BIBLIOMETRIC_TERMS.map(term => `"${term}"`).join(' OR ')})`
}

/**
 * The count expression of one neighbouring topic: the topic scoped to
 * title/abstract, conjoined with the candidate term scoped the same way.
 * @param topic - the normalized request text.
 * @param seed - the candidate term from one candidate article's title.
 * @returns the complete expression.
 */
export function candidateTopicQuery(topic: string, seed: string): string {
  return `(${quotePubmedTerm(topic)}) AND (${quotePubmedTerm(seed)})`
}

/**
 * Reduce one article title to a candidate topic term, or reject it.
 *
 * The archived rule strips bibliometric wording and generic research words,
 * removes punctuation, and keeps the result only when it is between
 * {@link MIN_SEED_TERM_CHARS} and {@link MAX_SEED_TERM_CHARS} characters and
 * carries none of the bibliometric vocabulary the strip step leaves behind.
 * The archived reader also stripped the article's own PubMed keywords; this
 * capability reads no keyword field, so the title is the only seed source.
 * @param title - one candidate article's title.
 * @returns the candidate term, or undefined when the title yields none.
 */
export function titleCandidateTerm(title: string): string | undefined {
  const candidate = title
    .replace(/bibliometric(?:s|al)?|scientometric(?:s|al)?|citation analysis/giu, ' ')
    .replace(/\b(?:a|an|the|and|or|of|in|with|using|based|on|for|from|to|review|analysis|study|research|mapping)\b/giu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  const normalized = candidate.toLocaleLowerCase('en-US')
  return candidate.length >= MIN_SEED_TERM_CHARS
    && candidate.length <= MAX_SEED_TERM_CHARS
    && !normalized.includes('citespace')
    && !normalized.includes('vosviewer')
    && !normalized.includes('visualization')
    ? candidate
    : undefined
}

/**
 * Rank the candidate topics a set of article titles suggests.
 *
 * A term repeated across more titles ranks first, ties break alphabetically,
 * and the list is cut at `maxSeeds`. Terms that are or contain a stopword are
 * rejected, which is what keeps a generic research word out of the list.
 * @param titles - the candidate articles' titles, in source order.
 * @param maxSeeds - the greatest number of seeds to return.
 * @returns the ranked candidate terms.
 */
export function buildCandidateSeeds(titles: readonly string[], maxSeeds: number): string[] {
  const terms = new Map<string, { display: string; count: number }>()
  for (const title of titles) {
    const term = titleCandidateTerm(title)
    if (term === undefined) continue
    const key = term.toLocaleLowerCase('en-US')
    if (CANDIDATE_TOPIC_STOPWORDS.has(key)) continue
    if ([...CANDIDATE_TOPIC_STOPWORDS].some(stopword => key.includes(stopword))) continue
    const current = terms.get(key) ?? { display: term, count: 0 }
    current.count += 1
    terms.set(key, current)
  }
  return [...terms.values()]
    .sort((left, right) => right.count - left.count || left.display.localeCompare(right.display))
    .slice(0, maxSeeds)
    .map(item => item.display)
}

/**
 * The coverage judgement of one measured repetition pre-check.
 *
 * The quantity measured here is the topic's own bibliometric share: of the
 * records the volume expression returned, the fraction the bibliometric
 * conjunction also matched. The compared object has therefore moved — the
 * archived rule compared two topics' volumes through a ratio window and two
 * coverage ratios, while this check reads one topic's proportion. The archived
 * window's 1.3 upper bound compares volumes and is unreachable at this position
 * (a conjunction of the volume expression cannot match more records than the
 * expression itself), so it is not carried, and no rule here reads an
 * intersection count or a coverage ratio.
 *
 * `clear_coverage` states that a high share of this topic's records are
 * bibliometric studies. It is not a confirmation that the topic is duplicated;
 * the record's limitations carry that distinction.
 * @param userCount - the topic's own record count, at least 1.
 * @param candidateCount - the record count the bibliometric expression returned for it.
 * @returns the definite coverage judgement.
 */
export function duplicateEvidenceLevel(userCount: number, candidateCount: number): TaoluLitDefiniteEvidenceLevel {
  if (candidateCount === 0) return 'no_coverage_found'
  const share = candidateCount / userCount
  if (share >= BIBLIOMETRIC_SHARE_CLEAR_MIN) return 'clear_coverage'
  return share >= BIBLIOMETRIC_SHARE_RISK_MIN ? 'possible_coverage' : 'no_coverage_found'
}

/**
 * The publication-date range the candidate articles actually cover, as the
 * source locator states it. It describes the records that were read, not a
 * filter the expression applied: this capability searches without a date range.
 * @param years - the articles' publication years, `null` where the source reported none.
 * @returns the ascending range, one year, or `unknown` when no year was read.
 */
export function publicationYearSpan(years: readonly (string | null)[]): string {
  const known = years.filter((year): year is string => year !== null).sort()
  if (known.length === 0) return 'unknown'
  const first = known[0] as string
  const last = known[known.length - 1] as string
  return first === last ? first : `${first}-${last}`
}
