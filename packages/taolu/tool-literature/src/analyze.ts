/**
 * The product rules of literature feasibility: what one relayed structure
 * normalizes to, how a term slot expands into searchable English terms, how the
 * slots assemble into one PubMed expression, which evidence a repetition
 * pre-check rests on, and which neighbouring topics the candidate articles
 * suggest.
 *
 * The rules carried over from the archived taolu implementation are the phrase
 * quoting and field scoping of one term, the deduplication and subset removal
 * of a term group, the bibliometric conjunction, the candidate-seed filter, and
 * the ratio and coverage bounds that read the pre-check. The drafting rules —
 * structure normalization, proposal-first expansion, `omit`, and left-associative
 * assembly — are this capability's own, and they are the only place an
 * expression is built. Nothing here performs I/O;
 * {@link import('./pubmed.ts')} owns every request, and nothing here decides a
 * refusal's wire identity: an outcome is a value, and
 * {@link import('./tool.ts')} turns it into the registry's error.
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
  type TaoluLitStructureRefusalCode,
} from './constants.ts'
import type { TaoluLitEvidenceLevel } from './wire.ts'
import {
  type TaoluLitDraft,
  type TaoluLitDraftArgs,
  type TaoluLitPlan,
  type TaoluLitPlanArgs,
  type TaoluLitPlanSlot,
  type TaoluLitPlanTerm,
  type TaoluLitRelation,
  WIRE_BOUNDS,
} from './wire.ts'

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

/** One term slot's expansions under `OR`, wrapped in one group so it is one conjunct. */
function groupExpression(terms: readonly string[]): string {
  return `(${terms.map(term => quotePubmedTerm(term)).join(' OR ')})`
}

/**
 * Assemble one expression from the slot groups and the operators between them.
 *
 * Same-slot terms are alternated under `OR` inside one group; the groups are
 * then joined strictly left-associatively, so three slots and two operators
 * yield `((G1 op1 G2) op2 G3)`. The parenthesis placement is fixed by this
 * function, not by the caller: the structure the drafting step accepted cannot
 * express a right-nested group such as `A OR (B AND C)`, and a caller that
 * needs one supplies the finished expression instead.
 * @param groups - one term list per term slot, in slot order.
 * @param relations - one operator fewer than `groups`; `relations[i]` joins `groups[i]` and `groups[i + 1]`.
 * @returns the left-associative, fully parenthesized expression.
 */
export function assembleQuery(
  groups: readonly (readonly string[])[],
  relations: readonly TaoluLitRelation[],
): string {
  let expression = groupExpression(groups[0] as readonly string[])
  for (const [index, operator] of relations.entries()) {
    expression = `(${expression} ${operator} ${groupExpression(groups[index + 1] as readonly string[])})`
  }
  return expression
}

/** One structural refusal, as every drafting outcome states it. */
export interface TaoluLitStructureRefusal {
  kind: 'refused'
  code: TaoluLitStructureRefusalCode
  message: string
}

/** What normalizing one relayed draft produced. */
export type TaoluLitDraftOutcome =
  | { kind: 'draft'; draft: TaoluLitDraft }
  | TaoluLitStructureRefusal

/** What expanding one relayed plan produced. */
export type TaoluLitPlanOutcome =
  | { kind: 'plan'; plan: TaoluLitPlan }
  | TaoluLitStructureRefusal

/** One accepted structure, or the rule the caller's argument broke. */
type StructureOutcome =
  | { kind: 'structure'; topic: string; terms: string[]; relations: TaoluLitRelation[] }
  | TaoluLitStructureRefusal

/** One refusal outcome with its stable code. */
function refused(code: TaoluLitStructureRefusalCode, message: string): TaoluLitStructureRefusal {
  return { kind: 'refused', code, message }
}

/**
 * Validate and normalize one relayed structure.
 *
 * Normalization is length-preserving: the relation array is positional, so a
 * slot cannot be removed without re-pairing operators the caller never paired.
 * A blank or repeated slot is therefore refused rather than dropped, and only
 * whitespace is normalized away.
 * @param topic - the topic the caller relayed.
 * @param slotTexts - the slot texts the caller relayed, before trimming.
 * @param relations - the operators the caller relayed.
 * @param maxTopicChars - the deployment's bound on the topic text.
 * @returns the normalized structure, or the refusal that names the broken rule.
 */
function normalizeStructure(
  topic: string,
  slotTexts: readonly string[],
  relations: readonly TaoluLitRelation[],
  maxTopicChars: number,
): StructureOutcome {
  const normalizedTopic = normalizeTopic(topic)
  if (normalizedTopic.length === 0) {
    return refused('INVALID_TOPIC', 'the topic must be a non-empty string')
  }
  if (normalizedTopic.length > maxTopicChars) {
    return refused('INVALID_TOPIC', `the topic must be at most ${String(maxTopicChars)} characters`)
  }
  if (slotTexts.length < 1 || slotTexts.length > WIRE_BOUNDS.terms) {
    return refused('TERMS_OUT_OF_BOUNDS', `terms must carry 1 to ${String(WIRE_BOUNDS.terms)} term slots, got ${String(slotTexts.length)}`)
  }
  if (relations.length !== slotTexts.length - 1) {
    return refused(
      'RELATIONS_LENGTH_MISMATCH',
      `relations must carry ${String(slotTexts.length - 1)} operators for ${String(slotTexts.length)} term slots, got ${String(relations.length)}`,
    )
  }
  const terms: string[] = []
  const seen = new Set<string>()
  for (const raw of slotTexts) {
    const position = terms.length + 1
    const term = normalizeTopic(raw)
    if (term === '') return refused('EMPTY_TERM_SLOT', `term slot ${String(position)} is blank`)
    if (term.length > WIRE_BOUNDS.term) {
      return refused('TERM_TOO_LONG', `term slot ${String(position)} must be at most ${String(WIRE_BOUNDS.term)} characters`)
    }
    const key = term.toLocaleLowerCase('en-US')
    if (seen.has(key)) return refused('DUPLICATE_TERM_SLOT', `term slot ${String(position)} repeats「${term}」`)
    seen.add(key)
    terms.push(term)
  }
  return { kind: 'structure', topic: normalizedTopic, terms, relations: [...relations] }
}

/**
 * Normalize one relayed draft.
 *
 * The intelligence of splitting a topic into slots is the caller's; this
 * function infers nothing from the words it is handed. It checks the structure,
 * trims each slot and the topic, and returns the draft those rules produce.
 * @param input - the drafting call's arguments.
 * @param maxTopicChars - the deployment's bound on the topic text.
 * @returns the normalized draft, or the refusal that names the broken rule.
 */
export function normalizeDraft(input: TaoluLitDraftArgs, maxTopicChars: number): TaoluLitDraftOutcome {
  const structure = normalizeStructure(input.topic, input.terms, input.relations, maxTopicChars)
  if (structure.kind === 'refused') return structure
  return {
    kind: 'draft',
    draft: { topic: structure.topic, terms: structure.terms, relations: structure.relations },
  }
}

/**
 * Normalize the `omit` entries of one expansion call.
 *
 * An entry is trimmed and compared to an expansion term exactly and
 * case-sensitively, so `TCM` and `tcm` name different terms. Repeated entries
 * collapse to their first occurrence, and an entry that is blank after trimming
 * names no term at all and is dropped; it is not an unmatched entry, because it
 * never was one.
 * @param omit - the entries the caller relayed.
 * @returns the trimmed, deduplicated entries in input order.
 */
export function normalizeOmitEntries(omit: readonly string[]): string[] {
  const seen = new Set<string>()
  const entries: string[] = []
  for (const raw of omit) {
    const entry = raw.trim()
    if (entry === '' || seen.has(entry)) continue
    seen.add(entry)
    entries.push(entry)
  }
  return entries
}

/**
 * Expand one relayed plan into searchable English terms and one expression.
 *
 * English terms proposed for a slot take precedence; a curated entry supplies
 * terms only when the model supplied no searchable English proposal. A candidate
 * carrying Han text is never searchable and is dropped from the slot's
 * expansions; a slot left with no expansion is marked `unresolved` rather than
 * sent as Han text or silently removed from the structure. This step does not
 * verify proposed MeSH candidates. `omit` removes terms from within their slots
 * only: the slots and the operators between them keep their length
 * and order, and a slot that loses every expansion this way is refused instead
 * of becoming an empty conjunct.
 * @param input - the expansion call's arguments.
 * @param maxTopicChars - the deployment's bound on the topic text.
 * @returns the plan with every slot's expansions and the assembled expression, or the refusal that names the broken rule.
 */
export function expandPlan(input: TaoluLitPlanArgs, maxTopicChars: number): TaoluLitPlanOutcome {
  const structure = normalizeStructure(
    input.topic,
    input.terms.map(term => term.text),
    input.relations,
    maxTopicChars,
  )
  if (structure.kind === 'refused') return structure
  const omit = normalizeOmitEntries(input.omit)
  const omitted = new Set(omit)
  const matched = new Set<string>()
  const slots: TaoluLitPlanSlot[] = []
  for (const [index, term] of structure.terms.entries()) {
    const proposal = input.terms[index] as TaoluLitPlanTerm
    const proposedConcept = proposal.translated?.trim() ?? ''
    const proposedSynonyms = proposal.synonyms ?? []
    const proposedMeshTerms = proposal.meshTerms ?? []
    const position = index + 1
    for (const value of [proposedConcept, ...proposedSynonyms, ...proposedMeshTerms]) {
      if (value.trim().length > WIRE_BOUNDS.term) {
        return refused('TERM_TOO_LONG', `term slot ${String(position)} proposes a term longer than ${String(WIRE_BOUNDS.term)} characters`)
      }
    }
    if (proposedSynonyms.length > WIRE_BOUNDS.proposalTerms || proposedMeshTerms.length > WIRE_BOUNDS.proposalTerms) {
      return refused(
        'TERMS_OUT_OF_BOUNDS',
        `term slot ${String(position)} proposes at most ${String(WIRE_BOUNDS.proposalTerms)} synonyms and ${String(WIRE_BOUNDS.proposalTerms)} MeSH terms`,
      )
    }
    const proposed = [proposedConcept, ...proposedSynonyms, ...proposedMeshTerms]
    const hasEnglishProposal = proposed.some(value => value.trim() !== '' && !containsCjk(value))
    const curated = hasEnglishProposal ? undefined : CURATED_TOPIC_TRANSLATIONS[term.toLocaleLowerCase('en-US')]
    const concept = hasEnglishProposal
      ? (proposedConcept !== '' && !containsCjk(proposedConcept) ? proposedConcept : (containsCjk(term) ? '' : term))
      : (curated?.translatedKeyword ?? (containsCjk(term) ? '' : term))
    const synonyms = curated?.synonyms ?? proposedSynonyms
    const meshTerms = curated?.meshTerms ?? proposedMeshTerms
    // The group's single subset pass: a term a longer comma-bearing term
    // extends never reaches the expression twice.
    const searchable = removeSubsetTerms([concept, ...synonyms, ...meshTerms].filter(value => !containsCjk(value)))
    for (const value of searchable) if (omitted.has(value)) matched.add(value)
    const expansions = searchable.filter(value => !omitted.has(value))
    if (searchable.length > 0 && expansions.length === 0) {
      return refused('EMPTY_TERM_GROUP', `term slot ${String(position)}「${term}」lost every expansion term to omit`)
    }
    slots.push({
      term,
      translated: concept === '' ? null : concept,
      expansions,
      resolution: expansions.length === 0 ? 'unresolved' : 'resolved',
    })
  }
  const complete = slots.every(slot => slot.resolution === 'resolved')
  return {
    kind: 'plan',
    plan: {
      topic: structure.topic,
      relations: structure.relations,
      slots,
      query: complete ? assembleQuery(slots.map(slot => slot.expansions), structure.relations) : null,
      unmatchedOmit: omit.filter(entry => !matched.has(entry)),
    },
  }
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
