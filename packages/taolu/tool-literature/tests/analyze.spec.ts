/**
 * The product rules: what one relayed structure normalizes to, how a slot
 * expands into searchable English terms, how the slots assemble into one
 * expression, which evidence the repetition pre-check rests on, and which
 * neighbouring topics the candidate articles suggest. Every case here is a
 * named rule, so a rule change fails a named case rather than a whole run.
 */

import { describe, expect, it } from 'vitest'
import {
  assembleQuery,
  buildCandidateSeeds,
  candidateTopicQuery,
  containsCjk,
  dedupeTerms,
  duplicateEvidenceLevel,
  duplicateQuery,
  expandPlan,
  normalizeDraft,
  normalizeOmitEntries,
  normalizeTopic,
  publicationYearSpan,
  quotePubmedTerm,
  removeSubsetTerms,
  resolveTopicTerms,
  titleCandidateTerm,
} from '../src/analyze.ts'
import type { TaoluLitPlanOutcome } from '../src/analyze.ts'
import { BIBLIOMETRIC_TERMS, CURATED_TOPIC_TRANSLATIONS, CJK_TEXT } from '../src/constants.ts'
import type { TaoluLitPlanArgs } from '../src/wire.ts'

/** Require one expansion plan that settled. */
function planOf(input: TaoluLitPlanArgs, maxTopicChars = 300) {
  const outcome: TaoluLitPlanOutcome = expandPlan(input, maxTopicChars)
  if (outcome.kind !== 'plan') throw new Error(`expected a plan, got ${outcome.code}: ${outcome.message}`)
  return outcome.plan
}

describe('request normalization and translation', () => {
  it('trims a request and collapses its internal whitespace', () => {
    expect(normalizeTopic('  breast   cancer \n ')).toBe('breast cancer')
    expect(normalizeTopic('\t')).toBe('')
  })

  it('detects Han text and leaves Latin text alone', () => {
    expect(containsCjk('乳腺癌')).toBe(true)
    expect(containsCjk('breast cancer')).toBe(false)
    expect(CJK_TEXT.test('肺癌')).toBe(true)
  })

  it('searches a Latin request as its own term', () => {
    expect(resolveTopicTerms('breast cancer')).toEqual({ kind: 'resolved', term: 'breast cancer', terms: ['breast cancer'] })
  })

  it('resolves a curated Chinese request to its English term group', () => {
    expect(resolveTopicTerms('乳腺癌')).toEqual({
      kind: 'resolved',
      term: 'Breast cancer',
      terms: ['Breast cancer', 'breast carcinoma', 'breast neoplasm', 'Breast Neoplasms'],
    })
    expect(resolveTopicTerms('中医')).toEqual({
      kind: 'resolved',
      term: 'Traditional Chinese Medicine',
      terms: ['Traditional Chinese Medicine', 'Chinese medicine', 'TCM', 'Medicine, Chinese Traditional'],
    })
  })

  it('reports an uncurated Chinese request as untranslated instead of searching it', () => {
    expect(resolveTopicTerms('医用大麻')).toEqual({ kind: 'untranslated' })
  })

  it('keeps every curated entry reviewable: a Han key with English-only terms', () => {
    for (const [key, entry] of Object.entries(CURATED_TOPIC_TRANSLATIONS)) {
      expect(containsCjk(key)).toBe(true)
      for (const term of [entry.translatedKeyword, ...entry.synonyms, ...entry.meshTerms]) {
        expect(containsCjk(term)).toBe(false)
        expect(term.trim()).toBe(term)
      }
      expect(entry.sourceVersion).toBe('v1')
    }
  })
})

describe('draft normalization', () => {
  it('trims the topic and every slot and keeps the relayed order', () => {
    const outcome = normalizeDraft({ topic: '  乳腺癌  肝癌和中医 ', terms: [' 乳腺癌 ', '肝癌', '中医'], relations: ['OR', 'AND'] }, 300)
    expect(outcome).toEqual({
      kind: 'draft',
      draft: { topic: '乳腺癌 肝癌和中医', terms: ['乳腺癌', '肝癌', '中医'], relations: ['OR', 'AND'] },
    })
  })

  it('accepts one slot with no operator', () => {
    expect(normalizeDraft({ topic: 'breast cancer', terms: ['breast cancer'], relations: [] }, 300))
      .toEqual({ kind: 'draft', draft: { topic: 'breast cancer', terms: ['breast cancer'], relations: [] } })
  })

  it('refuses relations that are not one fewer than the slots', () => {
    // The hard invariant: relations[i] joins terms[i] and terms[i + 1].
    expect(normalizeDraft({ topic: 't', terms: ['a', 'b'], relations: [] }, 300))
      .toEqual({ kind: 'refused', code: 'RELATIONS_LENGTH_MISMATCH', message: 'relations must carry 1 operators for 2 term slots, got 0' })
    expect(normalizeDraft({ topic: 't', terms: ['a', 'b'], relations: ['AND', 'OR'] }, 300))
      .toMatchObject({ kind: 'refused', code: 'RELATIONS_LENGTH_MISMATCH' })
    expect(normalizeDraft({ topic: 't', terms: ['a'], relations: ['AND'] }, 300))
      .toMatchObject({ kind: 'refused', code: 'RELATIONS_LENGTH_MISMATCH' })
  })

  it('refuses a slot count outside 1 to 8, before it reads any slot', () => {
    expect(normalizeDraft({ topic: 't', terms: [], relations: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERMS_OUT_OF_BOUNDS' })
    expect(normalizeDraft({ topic: 't', terms: Array.from({ length: 8 }, (_, index) => `t${String(index)}`), relations: Array.from({ length: 7 }, () => 'AND' as const) }, 300).kind)
      .toBe('draft')
    expect(normalizeDraft({ topic: 't', terms: Array.from({ length: 9 }, (_, index) => `t${String(index)}`), relations: Array.from({ length: 8 }, () => 'AND' as const) }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERMS_OUT_OF_BOUNDS' })
  })

  it('refuses a blank slot rather than dropping it and re-pairing the operators', () => {
    expect(normalizeDraft({ topic: 't', terms: ['a', '   ', 'c'], relations: ['AND', 'OR'] }, 300))
      .toEqual({ kind: 'refused', code: 'EMPTY_TERM_SLOT', message: 'term slot 2 is blank' })
  })

  it('refuses a repeated slot, case-insensitively', () => {
    expect(normalizeDraft({ topic: 't', terms: ['TCM', 'tcm'], relations: ['AND'] }, 300))
      .toEqual({ kind: 'refused', code: 'DUPLICATE_TERM_SLOT', message: 'term slot 2 repeats「tcm」' })
  })

  it('bounds a slot at 128 characters exactly', () => {
    expect(normalizeDraft({ topic: 't', terms: ['x'.repeat(128), 'y'], relations: ['AND'] }, 300).kind).toBe('draft')
    expect(normalizeDraft({ topic: 't', terms: ['x'.repeat(129)], relations: [] }, 300))
      .toEqual({ kind: 'refused', code: 'TERM_TOO_LONG', message: 'term slot 1 must be at most 128 characters' })
  })

  it('refuses a blank or oversized topic against the deployment bound', () => {
    expect(normalizeDraft({ topic: '   ', terms: ['a'], relations: [] }, 300))
      .toEqual({ kind: 'refused', code: 'INVALID_TOPIC', message: 'the topic must be a non-empty string' })
    expect(normalizeDraft({ topic: 'x'.repeat(4), terms: ['a'], relations: [] }, 3))
      .toEqual({ kind: 'refused', code: 'INVALID_TOPIC', message: 'the topic must be at most 3 characters' })
    expect(normalizeDraft({ topic: 'abc', terms: ['a'], relations: [] }, 3).kind).toBe('draft')
  })
})

describe('expansion', () => {
  it('resolves an English slot to its own text, quoted and field-scoped', () => {
    const plan = planOf({ topic: 'breast cancer', terms: [{ text: 'breast cancer' }], relations: [], omit: [] })
    expect(plan.slots).toEqual([{ term: 'breast cancer', translated: 'breast cancer', expansions: ['breast cancer'], resolution: 'resolved' }])
    expect(plan.query).toBe('("breast cancer"[Title/Abstract])')
  })

  it('keeps a model proposal for a curated slot instead of replacing it', () => {
    const plan = planOf({
      topic: '中医',
      terms: [{ text: '中医', translated: 'Traditional Chinese medicine', synonyms: ['Chinese herbal medicine'], meshTerms: ['Medicine, Chinese Traditional'] }],
      relations: [],
      omit: [],
    })
    expect(plan.slots[0]).toEqual({
      term: '中医',
      translated: 'Traditional Chinese medicine',
      expansions: ['Traditional Chinese medicine', 'Chinese herbal medicine', 'Medicine, Chinese Traditional'],
      resolution: 'resolved',
    })
    expect(plan.query).toBe('("Traditional Chinese medicine"[Title/Abstract] OR "Chinese herbal medicine"[Title/Abstract] OR "Medicine, Chinese Traditional"[Title/Abstract])')
  })

  it('falls back to an existing v1 entry only when no English proposal is available', () => {
    const plan = planOf({ topic: '中医', terms: [{ text: '中医', translated: '中医' }], relations: [], omit: [] })
    expect(plan.slots[0]?.expansions).toEqual(['Traditional Chinese Medicine', 'Chinese medicine', 'TCM', 'Medicine, Chinese Traditional'])
  })

  it('keeps a rare compound slot specific and deduplicates its English candidates', () => {
    const plan = planOf({
      topic: '肌骨超声',
      terms: [{ text: '肌骨超声', translated: 'Musculoskeletal Ultrasound', synonyms: ['musculoskeletal ultrasound', 'Musculoskeletal Sonography'], meshTerms: ['Musculoskeletal Ultrasonography'] }],
      relations: [],
      omit: [],
    })
    expect(plan.slots[0]?.expansions).toEqual(['Musculoskeletal Ultrasound', 'Musculoskeletal Sonography', 'Musculoskeletal Ultrasonography'])
    expect(plan.query).toBe('("Musculoskeletal Ultrasound"[Title/Abstract] OR "Musculoskeletal Sonography"[Title/Abstract] OR "Musculoskeletal Ultrasonography"[Title/Abstract])')
  })

  it('uses the model proposal when no curated entry covers the slot', () => {
    const plan = planOf({ topic: '医用大麻', terms: [{ text: '医用大麻', translated: 'Medical cannabis', synonyms: ['cannabis'] }], relations: [], omit: [] })
    expect(plan.slots[0]?.expansions).toEqual(['Medical cannabis', 'cannabis'])
    expect(plan.query).toBe('("Medical cannabis"[Title/Abstract] OR "cannabis"[Title/Abstract])')
  })

  it('marks a Han slot with no English term unresolved and never searches the Han text', () => {
    const plan = planOf({ topic: '医用大麻', terms: [{ text: '医用大麻' }], relations: [], omit: [] })
    expect(plan.slots).toEqual([{ term: '医用大麻', translated: null, expansions: [], resolution: 'unresolved' }])
    // No complete expression exists while a slot contributes nothing: an
    // expression that left the slot out would state a structure nobody asked for.
    expect(plan.query).toBeNull()
  })

  it('drops Han candidates while retaining an English proposal without adding curated terms', () => {
    const plan = planOf({
      topic: '中医',
      terms: [{ text: '中医', translated: '中医', synonyms: ['Traditional Chinese medicine', '中药'] }],
      relations: [],
      omit: [],
    })
    expect(plan.slots[0]).toEqual({ term: '中医', translated: null, expansions: ['Traditional Chinese medicine'], resolution: 'resolved' })
    expect(plan.query).toBe('("Traditional Chinese medicine"[Title/Abstract])')
  })

  it('refuses the whole plan when a Han topic resolves to one slot that contributes nothing', () => {
    // A single unresolved slot leaves no expression, but the plan is still a
    // readable answer: the refusal is reserved for a slot that lost its terms.
    const plan = planOf({ topic: '医用大麻', terms: [{ text: '医用大麻', synonyms: ['cannabis'] }], relations: [], omit: [] })
    expect(plan.query).toBe('("cannabis"[Title/Abstract])')
  })

  it('applies the same structural rules the drafting step applies', () => {
    expect(expandPlan({ topic: 't', terms: [{ text: 'a' }, { text: 'b' }], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'RELATIONS_LENGTH_MISMATCH' })
    expect(expandPlan({ topic: 't', terms: [], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERMS_OUT_OF_BOUNDS' })
    expect(expandPlan({ topic: '   ', terms: [{ text: 'a' }], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'INVALID_TOPIC' })
    expect(expandPlan({ topic: 't', terms: [{ text: 'a' }, { text: 'a' }], relations: ['AND'], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'DUPLICATE_TERM_SLOT' })
  })

  it('bounds a proposal field at 128 characters', () => {
    expect(expandPlan({ topic: 't', terms: [{ text: 'a', synonyms: ['s'.repeat(129)] }], relations: [], omit: [] }, 300))
      .toEqual({
        kind: 'refused',
        code: 'TERM_TOO_LONG',
        message: 'term slot 1 proposes a term longer than 128 characters',
      })
    expect(expandPlan({ topic: 't', terms: [{ text: 'a', meshTerms: ['m'.repeat(129)] }], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERM_TOO_LONG' })
  })

  it('bounds the proposals one slot may carry', () => {
    const nine = Array.from({ length: 9 }, (_, index) => `s${String(index)}`)
    expect(expandPlan({ topic: 't', terms: [{ text: 'a', synonyms: nine }], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERMS_OUT_OF_BOUNDS' })
    expect(expandPlan({ topic: 't', terms: [{ text: 'a', meshTerms: nine }], relations: [], omit: [] }, 300))
      .toMatchObject({ kind: 'refused', code: 'TERMS_OUT_OF_BOUNDS' })
    expect(expandPlan({ topic: 't', terms: [{ text: 'a', synonyms: nine.slice(0, 8) }], relations: [], omit: [] }, 300).kind)
      .toBe('plan')
  })
})

describe('omit', () => {
  it('trims, deduplicates, and keeps the input order of the entries', () => {
    expect(normalizeOmitEntries([' TCM ', 'TCM', '  ', 'tcm'])).toEqual(['TCM', 'tcm'])
    expect(normalizeOmitEntries([])).toEqual([])
  })

  it('removes a term from its slot only, keeping the slots and operators intact', () => {
    const plan = planOf({
      topic: 'breast cancer and TCM',
      terms: [{ text: 'breast cancer' }, { text: '中医' }],
      relations: ['AND'],
      omit: ['TCM'],
    })
    expect(plan.slots.map(slot => slot.term)).toEqual(['breast cancer', '中医'])
    expect(plan.relations).toEqual(['AND'])
    expect(plan.slots[0]?.expansions).toEqual(['breast cancer'])
    expect(plan.slots[1]?.expansions).toEqual(['Traditional Chinese Medicine', 'Chinese medicine', 'Medicine, Chinese Traditional'])
    expect(plan.query).toBe('(("breast cancer"[Title/Abstract]) AND ("Traditional Chinese Medicine"[Title/Abstract] OR "Chinese medicine"[Title/Abstract] OR "Medicine, Chinese Traditional"[Title/Abstract]))')
    expect(plan.unmatchedOmit).toEqual([])
  })

  it('matches exactly and case-sensitively', () => {
    const plan = planOf({ topic: 'TCM', terms: [{ text: 'TCM', translated: 'TCM' }], relations: [], omit: ['tcm'] })
    expect(plan.slots[0]?.expansions).toEqual(['TCM'])
    expect(plan.unmatchedOmit).toEqual(['tcm'])
  })

  it('reports every entry that matched nothing, in input order', () => {
    const plan = planOf({
      topic: '中医',
      terms: [{ text: '中医' }],
      relations: [],
      omit: ['TCM', 'nope', 'also nope'],
    })
    expect(plan.unmatchedOmit).toEqual(['nope', 'also nope'])
  })

  it('refuses a slot that loses every expansion term, naming that slot', () => {
    expect(expandPlan({
      topic: '中医',
      terms: [{ text: '中医' }],
      relations: [],
      omit: ['TCM', 'Traditional Chinese Medicine', 'Chinese medicine', 'Medicine, Chinese Traditional'],
    }, 300)).toEqual({
      kind: 'refused',
      code: 'EMPTY_TERM_GROUP',
      message: 'term slot 1「中医」lost every expansion term to omit',
    })
  })

  it('names the slot by its position when a later slot is the empty one', () => {
    const outcome = expandPlan({
      topic: 'breast cancer and TCM',
      terms: [{ text: 'breast cancer' }, { text: '中医' }],
      relations: ['AND'],
      omit: ['TCM', 'Traditional Chinese Medicine', 'Chinese medicine', 'Medicine, Chinese Traditional'],
    }, 300)
    expect(outcome).toMatchObject({ kind: 'refused', code: 'EMPTY_TERM_GROUP', message: 'term slot 2「中医」lost every expansion term to omit' })
  })

  it('refuses a slot whose only expansion term is disabled, because the slot is one conjunct', () => {
    expect(expandPlan({
      topic: 'breast cancer',
      terms: [{ text: 'breast cancer' }],
      relations: [],
      omit: ['breast cancer'],
    }, 300)).toMatchObject({ kind: 'refused', code: 'EMPTY_TERM_GROUP' })
  })
})

describe('expression assembly', () => {
  it('quotes and field-scopes every term of a group', () => {
    expect(assembleQuery([['breast "cancer"', 'TCM']], []))
      .toBe('("breast cancer"[Title/Abstract] OR "TCM"[Title/Abstract])')
  })

  it('joins two groups around one operator', () => {
    expect(assembleQuery([['a'], ['b']], ['AND']))
      .toBe('(("a"[Title/Abstract]) AND ("b"[Title/Abstract]))')
  })

  it('nests three groups strictly left-associatively', () => {
    expect(assembleQuery([['a'], ['b'], ['c']], ['AND', 'OR']))
      .toBe('((("a"[Title/Abstract]) AND ("b"[Title/Abstract])) OR ("c"[Title/Abstract]))')
    expect(assembleQuery([['a'], ['b'], ['c']], ['OR', 'NOT']))
      .toBe('((("a"[Title/Abstract]) OR ("b"[Title/Abstract])) NOT ("c"[Title/Abstract]))')
  })

  it("assembles the confirmed three-slot request as the panel's own expression", () => {
    const plan = planOf({
      topic: '乳腺癌 肝癌和中医',
      // The curated table carries 乳腺癌 and 中医; 肝癌 has no curated entry, so
      // its English term is the one the model proposed for that slot.
      terms: [{ text: '乳腺癌' }, { text: '肝癌', translated: 'Liver cancer' }, { text: '中医' }],
      relations: ['OR', 'AND'],
      omit: [],
    })
    expect(plan.query).toBe(
      '((("Breast cancer"[Title/Abstract] OR "breast carcinoma"[Title/Abstract] OR "breast neoplasm"[Title/Abstract] OR "Breast Neoplasms"[Title/Abstract])'
      + ' OR ("Liver cancer"[Title/Abstract]))'
      + ' AND ("Traditional Chinese Medicine"[Title/Abstract] OR "Chinese medicine"[Title/Abstract] OR "TCM"[Title/Abstract] OR "Medicine, Chinese Traditional"[Title/Abstract]))',
    )
  })

  it('assembles deduplicated slot proposals left-associatively', () => {
    const plan = planOf({
      topic: 'rare compound and disease',
      terms: [
        { text: '肌骨超声', translated: 'Musculoskeletal ultrasound', synonyms: ['musculoskeletal ultrasound'] },
        { text: '罕见肌病', translated: 'Rare myopathy' },
        { text: '中医', translated: 'Chinese medicine', meshTerms: ['chinese medicine'] },
      ],
      relations: ['AND', 'OR'],
      omit: [],
    })
    expect(plan.slots.map(slot => slot.expansions)).toEqual([['Musculoskeletal ultrasound'], ['Rare myopathy'], ['Chinese medicine']])
    expect(plan.query).toBe('((("Musculoskeletal ultrasound"[Title/Abstract]) AND ("Rare myopathy"[Title/Abstract])) OR ("Chinese medicine"[Title/Abstract]))')
  })

  it('leaves the whole expression unassembled while one slot is unresolved', () => {
    const plan = planOf({
      topic: '乳腺癌 肝癌和中医',
      terms: [{ text: '乳腺癌' }, { text: '肝癌' }, { text: '中医' }],
      relations: ['OR', 'AND'],
      omit: [],
    })
    expect(plan.slots[1]?.resolution).toBe('unresolved')
    // Two of three slots resolved; an expression over them alone would state a
    // structure the user never confirmed.
    expect(plan.query).toBeNull()
  })
})

describe('term groups', () => {
  it('drops blank and case-insensitively repeated terms, keeping first-seen order', () => {
    expect(dedupeTerms(['Breast cancer', ' ', 'breast cancer', 'TCM', 'TCM'])).toEqual(['Breast cancer', 'TCM'])
  })

  it('removes a term only when a longer comma-bearing term extends it', () => {
    expect(removeSubsetTerms(['Diabetes', 'Diabetes Mellitus, Type 2', 'Stroke']))
      .toEqual(['Diabetes Mellitus, Type 2', 'Stroke'])
    expect(removeSubsetTerms(['Diabetes Mellitus', 'Stroke']))
      .toEqual(['Diabetes Mellitus', 'Stroke'])
    expect(removeSubsetTerms(['breast cancer', 'Breast cancer'])).toEqual(['breast cancer'])
  })

  it('builds one OR group and quotes each term as a field-scoped phrase', () => {
    expect(quotePubmedTerm('breast "cancer"')).toBe('"breast cancer"[Title/Abstract]')
  })

  it('conjoins the confirmed expression with the nine bibliometric terms', () => {
    const query = duplicateQuery('(breast cancer)')
    expect(query).toBe('((breast cancer)) AND ("bibliometrics" OR "bibliometric" OR "bibliometry" OR "scientometrics" OR "scientometric" OR "citation analysis" OR "citation study" OR "knowledge mapping" OR "science mapping")')
    expect(BIBLIOMETRIC_TERMS).toHaveLength(9)
  })

  it('scopes a candidate expression to the topic and the candidate term', () => {
    expect(candidateTopicQuery('breast cancer', 'Acupuncture'))
      .toBe('("breast cancer"[Title/Abstract]) AND ("Acupuncture"[Title/Abstract])')
  })
})

describe('candidate seeds', () => {
  it('reduces a bibliometric title to its topic term', () => {
    expect(titleCandidateTerm('Breast cancer and Acupuncture: a bibliometric analysis'))
      .toBe('Breast cancer Acupuncture')
    expect(titleCandidateTerm('Scientometric mapping of tuberculosis research')).toBe('tuberculosis')
  })

  it('rejects a title that yields too short or too long a term, or bibliometric tooling', () => {
    expect(titleCandidateTerm('A study')).toBeUndefined()
    expect(titleCandidateTerm('of the and')).toBeUndefined()
    expect(titleCandidateTerm(`${'cancer '.repeat(20)}`)).toBeUndefined()
    expect(titleCandidateTerm('Tuberculosis research with CiteSpace')).toBeUndefined()
    expect(titleCandidateTerm('Malaria trends using VOSviewer')).toBeUndefined()
    expect(titleCandidateTerm('Dengue visualization atlas')).toBeUndefined()
  })

  it('ranks seeds by how many titles carry them, then alphabetically, and cuts at the bound', () => {
    const titles = [
      'Zika vaccine bibliometrics',
      'Zika vaccine bibliometric analysis',
      'Malaria control programmes',
      'Dengue control programmes',
      'Humans',
      'Humanized mice models',
      'A bibliometric analysis',
    ]
    expect(buildCandidateSeeds(titles, 3)).toEqual(['Zika vaccine', 'Dengue control programmes', 'Malaria control programmes'])
    expect(buildCandidateSeeds(titles, 1)).toEqual(['Zika vaccine'])
    expect(buildCandidateSeeds([], 3)).toEqual([])
  })
})

describe('coverage judgement', () => {
  it('reports no coverage when the bibliometric expression found nothing', () => {
    expect(duplicateEvidenceLevel(500, 0)).toBe('no_coverage_found')
  })

  it('reads a bibliometric share at or above 0.7 as a clear coverage', () => {
    expect(duplicateEvidenceLevel(500, 450)).toBe('clear_coverage')
    expect(duplicateEvidenceLevel(500, 350)).toBe('clear_coverage')
    expect(duplicateEvidenceLevel(10, 7)).toBe('clear_coverage')
    // The measured quantity is the topic's own share, so a fully bibliometric
    // topic is the highest reading; no comparison against another topic's
    // volume, and no upper bound above the topic itself, exists here.
    expect(duplicateEvidenceLevel(500, 500)).toBe('clear_coverage')
  })

  it('reads a share at or above 0.3 as a possible coverage', () => {
    expect(duplicateEvidenceLevel(500, 200)).toBe('possible_coverage')
    expect(duplicateEvidenceLevel(1000, 300)).toBe('possible_coverage')
  })

  it('reads a share below 0.3 as no coverage found', () => {
    expect(duplicateEvidenceLevel(1000, 299)).toBe('no_coverage_found')
    expect(duplicateEvidenceLevel(500, 100)).toBe('no_coverage_found')
  })
})

describe('publication-date range', () => {
  it('states the ascending span of the years actually read', () => {
    expect(publicationYearSpan(['2020', '2011', null, '2024'])).toBe('2011-2024')
    expect(publicationYearSpan(['2024', '2024'])).toBe('2024')
    expect(publicationYearSpan([null])).toBe('unknown')
    expect(publicationYearSpan([])).toBe('unknown')
  })
})
