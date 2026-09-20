import { describe, expect, it } from 'vitest'
import { GEO_TERM_COVERAGE_LIMIT } from '../src/constants.ts'
import {
  buildTermIndex,
  expandTerm,
  matchesFilters,
  relevanceOf,
  selectMatches,
} from '../src/match.ts'
import { geoRecord } from './fixtures/library.ts'

/** The limits the tool passes: the shipped coverage limit and an open match bound. */
const LIMITS = { maxMatches: 50, coverageLimit: GEO_TERM_COVERAGE_LIMIT }

/** Every record passes, for the specs that test ranking rather than filtering. */
const unfiltered = (): boolean => true

describe('buildTermIndex', () => {
  it('reaches records through diseaseKeywords, terms, and the 疾病 text itself', () => {
    const index = buildTermIndex([
      geoRecord({ gse: 'GSE1', disease: '非小细胞肺癌（NSCLC）', diseaseKeywords: ['非小细胞肺癌'], terms: [] }),
      geoRecord({ gse: 'GSE2', disease: '乳腺癌', diseaseKeywords: [], terms: ['三阴性乳腺癌'] }),
      geoRecord({ gse: 'GSE3', disease: '', diseaseKeywords: [], terms: [] }),
    ])

    expect(index.get('非小细胞肺癌')).toEqual([0])
    expect(index.get('nsclc')).toEqual([0])
    expect(index.get('乳腺癌')).toEqual([1])
    expect(index.get('三阴性乳腺癌')).toEqual([1])
    expect(index.get('')).toBeUndefined()
  })

  it('trims and lowercases every key, and keeps library order in one bucket', () => {
    const index = buildTermIndex([
      geoRecord({ gse: 'GSE1', diseaseKeywords: [' Lung Cancer '] }),
      geoRecord({ gse: 'GSE2', diseaseKeywords: ['lung cancer'] }),
    ])

    expect(index.get('lung cancer')).toEqual([0, 1])
    expect(index.size).toBe(1)
  })
})

describe('expandTerm', () => {
  it('expands a taxonomy name into its aliases, lowercased', () => {
    const keys = expandTerm('非小细胞肺癌')

    expect(keys).toContain('非小细胞肺癌')
    expect(keys).toContain('nsclc')
    expect(keys).toContain('non-small cell lung cancer')
  })

  it('falls back to the term itself when the taxonomy does not know it', () => {
    expect(expandTerm('某不存在的疾病名')).toEqual(['某不存在的疾病名'])
  })
})

describe('relevanceOf', () => {
  it('ports the GEOAI rule: level, then term rank, then coverage', () => {
    // 3 * 100 + (2 - 0) * 25 + (200 - 10)
    expect(relevanceOf(3, 2, 0, 10)).toBe(540)
    // 3 * 100 + (2 - 1) * 25 + (200 - 10)
    expect(relevanceOf(3, 2, 1, 10)).toBe(515)
    // 0 * 100 + (1 - 0) * 25 + (200 - 10)
    expect(relevanceOf(0, 1, 0, 10)).toBe(215)
  })

  it('floors the coverage term at zero once a term covers the baseline', () => {
    expect(relevanceOf(1, 1, 0, 200)).toBe(125)
    expect(relevanceOf(1, 1, 0, 20_000)).toBe(125)
  })
})

describe('matchesFilters', () => {
  const record = geoRecord({
    gse: 'GSE1',
    species: ['人', '小鼠'],
    tissue: '肺组织',
    seqType: ['单细胞转录组'],
    seqTech: '芯片',
    tumorType: '肿瘤',
    hasClinical: true,
    hasPrognosis: false,
  })

  it('matches everything when no filter is stated', () => {
    expect(matchesFilters(record, {})).toBe(true)
  })

  it('excludes a record each stated filter does not hold for', () => {
    expect(matchesFilters(record, { species: '人' })).toBe(true)
    expect(matchesFilters(record, { species: '大鼠' })).toBe(false)
    expect(matchesFilters(record, { tissueKeyword: '肺' })).toBe(true)
    expect(matchesFilters(record, { tissueKeyword: '胃' })).toBe(false)
    expect(matchesFilters(record, { seqTech: '芯片' })).toBe(true)
    expect(matchesFilters(record, { seqTech: '测序' })).toBe(false)
    expect(matchesFilters(record, { tumorType: '肿瘤' })).toBe(true)
    expect(matchesFilters(record, { tumorType: '非肿瘤' })).toBe(false)
    expect(matchesFilters(record, { hasClinical: true })).toBe(true)
    expect(matchesFilters(record, { hasClinical: false })).toBe(false)
    expect(matchesFilters(record, { hasPrognosis: false })).toBe(true)
    expect(matchesFilters(record, { hasPrognosis: true })).toBe(false)
  })

  it('compares a tissue keyword case-insensitively', () => {
    expect(matchesFilters(geoRecord({ tissue: 'Lung tissue' }), { tissueKeyword: 'lung' })).toBe(true)
  })

  it('never substring-matches a 测序类型 segment', () => {
    expect(matchesFilters(record, { seqType: '单细胞转录组' })).toBe(true)
    expect(matchesFilters(record, { seqType: '转录组' })).toBe(false)
  })

  it('never matches a species filter against an empty species list', () => {
    expect(matchesFilters(geoRecord({ species: [] }), { species: '人' })).toBe(false)
  })

  it('requires every stated filter at once', () => {
    expect(matchesFilters(record, { species: '人', tumorType: '肿瘤', hasClinical: true })).toBe(true)
    expect(matchesFilters(record, { species: '人', tumorType: '非肿瘤' })).toBe(false)
  })
})

describe('selectMatches', () => {
  it('assigns the taxonomy level the disease text really reaches', () => {
    const levelFor = (disease: string): number | undefined => {
      const records = [geoRecord({ gse: 'GSE1', disease, diseaseKeywords: ['非小细胞肺癌'] })]
      const selection = selectMatches(['非小细胞肺癌'], records, buildTermIndex(records), unfiltered, LIMITS)
      return selection.ranked[0]?.level
    }

    // The whole text equals one synonym.
    expect(levelFor('非小细胞肺癌')).toBe(3)
    // A parenthesized abbreviation beside the name is a leading, not the only, part.
    expect(levelFor('非小细胞肺癌（NSCLC）')).toBe(2)
    // A synonym that is not the first part.
    expect(levelFor('肺腺癌、非小细胞肺癌')).toBe(1)
    // The text names a different disease: no synonym arm matches it, and there
    // is no prefix arm, so the level is 0 even though the index reached it.
    expect(levelFor('小细胞肺癌')).toBe(0)
    expect(levelFor('非小细胞肺癌转移')).toBe(0)
  })

  it('ranks by relevance, so an earlier request term outranks a later one', () => {
    const records = [
      geoRecord({ gse: 'GSE_LATE', disease: '某某综合征', diseaseKeywords: ['某某综合征'] }),
      geoRecord({ gse: 'GSE_EARLY', disease: '非小细胞肺癌', diseaseKeywords: ['非小细胞肺癌'] }),
    ]
    const selection = selectMatches(
      ['非小细胞肺癌', '某某综合征'],
      records,
      buildTermIndex(records),
      unfiltered,
      LIMITS,
    )

    expect(selection.ranked.map(entry => entry.gse)).toEqual(['GSE_EARLY', 'GSE_LATE'])
    // 3 * 100 + (2 - 0) * 25 + (200 - 1) for the first term,
    // 3 * 100 + (2 - 1) * 25 + (200 - 1) for the second.
    expect(selection.ranked.map(entry => entry.score)).toEqual([549, 524])
  })

  it('skips a term that covers more records than the coverage limit', () => {
    const records = [geoRecord({ gse: 'GSE1', diseaseKeywords: ['肺癌'] }), geoRecord({ gse: 'GSE2', diseaseKeywords: ['肺癌'] })]
    const index = buildTermIndex(records)
    const selection = selectMatches(['肺癌'], records, index, unfiltered, { maxMatches: 50, coverageLimit: 1 })

    expect(selection.ranked).toEqual([])
    expect(selection.totalMatched).toBe(0)
    expect(selection.termReport).toEqual([{ term: '肺癌', matched: 0 }])
    // Exactly at the limit is still scored.
    const atLimit = selectMatches(['肺癌'], records, index, unfiltered, { maxMatches: 50, coverageLimit: 2 })
    expect(atLimit.totalMatched).toBe(2)
  })

  it('deduplicates by accession, keeps the best relevance, and records every matching term', () => {
    const records = [
      geoRecord({ gse: 'GSE1', disease: '非小细胞肺癌', diseaseKeywords: ['非小细胞肺癌', '某某综合征'] }),
    ]
    const selection = selectMatches(
      ['某某综合征', '非小细胞肺癌'],
      records,
      buildTermIndex(records),
      unfiltered,
      LIMITS,
    )

    expect(selection.ranked).toHaveLength(1)
    expect(selection.totalMatched).toBe(1)
    expect(selection.ranked[0]?.matchedTerms).toEqual(['某某综合征', '非小细胞肺癌'])
    // The best of 0 * 100 + (2 - 0) * 25 + 199 and 3 * 100 + (2 - 1) * 25 + 199.
    expect(selection.ranked[0]?.score).toBe(524)
    expect(selection.termReport).toEqual([
      { term: '某某综合征', matched: 1 },
      { term: '非小细胞肺癌', matched: 1 },
    ])
  })

  it('orders equal scores by accession so the answer is reproducible', () => {
    const records = [
      geoRecord({ gse: 'GSE_B', disease: '非小细胞肺癌' }),
      geoRecord({ gse: 'GSE_A', disease: '非小细胞肺癌' }),
    ]
    const selection = selectMatches(['非小细胞肺癌'], records, buildTermIndex(records), unfiltered, LIMITS)

    expect(selection.ranked.map(entry => entry.gse)).toEqual(['GSE_A', 'GSE_B'])
    expect(selection.ranked[0]?.score).toBe(selection.ranked[1]?.score)
  })

  it('excludes ineligible records before ranking and counts them per term', () => {
    const records = [
      geoRecord({ gse: 'GSE1', disease: '非小细胞肺癌', species: ['人'] }),
      geoRecord({ gse: 'GSE2', disease: '非小细胞肺癌', species: ['小鼠'] }),
    ]
    const selection = selectMatches(
      ['非小细胞肺癌'],
      records,
      buildTermIndex(records),
      record => matchesFilters(record, { species: '人' }),
      LIMITS,
    )

    expect(selection.ranked.map(entry => entry.gse)).toEqual(['GSE1'])
    expect(selection.totalMatched).toBe(1)
    expect(selection.termReport).toEqual([{ term: '非小细胞肺癌', matched: 1 }])
  })

  it('bounds the ranked list while reporting the full matched total', () => {
    const records = [
      geoRecord({ gse: 'GSE1', disease: '非小细胞肺癌' }),
      geoRecord({ gse: 'GSE2', disease: '非小细胞肺癌' }),
    ]
    const selection = selectMatches(['非小细胞肺癌'], records, buildTermIndex(records), unfiltered, {
      maxMatches: 1,
      coverageLimit: GEO_TERM_COVERAGE_LIMIT,
    })

    expect(selection.ranked).toHaveLength(1)
    expect(selection.totalMatched).toBe(2)
  })
})
