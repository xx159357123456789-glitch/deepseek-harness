/**
 * The product rules: how a request becomes expressions, which evidence the
 * repetition pre-check rests on, and which neighbouring topics the candidate
 * articles suggest. Every case here is the archived taolu rule this package
 * migrates, so a rule change fails a named case rather than a whole run.
 */

import { describe, expect, it } from 'vitest'
import {
  buildCandidateSeeds,
  candidateTopicQuery,
  containsCjk,
  createLiteratureQuery,
  dedupeTerms,
  duplicateEvidenceLevel,
  duplicateQuery,
  normalizeTopic,
  publicationYearSpan,
  quotePubmedTerm,
  removeSubsetTerms,
  resolveTopicTerms,
  titleCandidateTerm,
} from '../src/analyze.ts'
import { BIBLIOMETRIC_TERMS, CURATED_TOPIC_TRANSLATIONS, CJK_TEXT } from '../src/constants.ts'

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

  it('filters a term group once, inside the volume expression', () => {
    const resolved = resolveTopicTerms('中医')
    if (resolved.kind !== 'resolved') throw new Error('expected a resolved topic')
    // The resolved group is deduplicated; the expression owns the single
    // subset pass, so the same group is never filtered twice.
    expect(resolved.terms).toEqual(['Traditional Chinese Medicine', 'Chinese medicine', 'TCM', 'Medicine, Chinese Traditional'])
    expect(createLiteratureQuery(resolved.terms))
      .toBe('(Traditional Chinese Medicine OR Chinese medicine OR TCM OR Medicine, Chinese Traditional)')
    expect(createLiteratureQuery(['Diabetes', 'Diabetes Mellitus, Type 2', 'Diabetes'])).toBe('(Diabetes Mellitus, Type 2)')
  })

  it('builds one OR group and quotes each term as a field-scoped phrase', () => {
    expect(createLiteratureQuery(['Breast cancer', 'TCM'])).toBe('(Breast cancer OR TCM)')
    expect(quotePubmedTerm('breast "cancer"')).toBe('"breast cancer"[Title/Abstract]')
  })

  it('conjoins the topic expression with the nine bibliometric terms', () => {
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
