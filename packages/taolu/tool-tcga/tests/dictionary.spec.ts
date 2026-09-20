/**
 * The disease dictionary and matching rules, pinned to the source's own
 * derivations: the minimal alias table's literals (:7-16 of
 * disease-aliases.ts), the TCGA code map (:278-281), the term derivation
 * (:95-103), and the case-insensitive substring match (:87-89, :105-108).
 */

import { describe, expect, it } from 'vitest'
import {
  diseaseAliasKey,
  diseaseCodeFor,
  findKnownDisease,
  normalizeDiseaseInput,
  TCGA_CODE_BY_DISEASE,
  textMatchesTerms,
  uniqueTerms,
} from '../src/dictionary.ts'
import { TaoluTcgaError } from '../src/errors.ts'

describe('the alias table (V1, source disease-aliases.ts:7-16)', () => {
  it('resolves the two ported canonical ids by their exact literals', () => {
    expect(findKnownDisease('乳腺癌')?.canonicalId).toBe('breast-cancer')
    expect(findKnownDisease('breast neoplasms')?.canonicalId).toBe('breast-cancer')
    expect(findKnownDisease('Breast cancer')?.canonicalId).toBe('breast-cancer')
    expect(findKnownDisease('三阴性乳腺癌')?.canonicalId).toBe('triple-negative-breast-cancer')
    expect(findKnownDisease('triple negative breast cancer')?.englishName).toBe('Triple-negative breast cancer')
  })

  it('matches by alias equality only: a canonical id is not itself an alias', () => {
    expect(findKnownDisease('breast-cancer')).toBeUndefined()
    expect(findKnownDisease('triple-negative-breast-cancer')).toBeUndefined()
  })

  it('normalizes casing and interior whitespace before the alias comparison', () => {
    expect(diseaseAliasKey('  Breast   CANCER ')).toBe('breast cancer')
    expect(findKnownDisease('  BREAST   cancer ')?.canonicalId).toBe('breast-cancer')
  })

  it('resolves nothing outside the minimal subset', () => {
    expect(findKnownDisease('肺癌')).toBeUndefined()
    expect(findKnownDisease('angelman syndrome')).toBeUndefined()
    expect(findKnownDisease('')).toBeUndefined()
  })

  it('carries the source code map verbatim', () => {
    expect(TCGA_CODE_BY_DISEASE).toEqual({
      'breast-cancer': 'BRCA',
      'triple-negative-breast-cancer': 'BRCA',
    })
    expect(diseaseCodeFor('乳腺癌')).toBe('BRCA')
    expect(diseaseCodeFor('三阴性乳腺癌')).toBe('BRCA')
    expect(diseaseCodeFor('肺癌')).toBeUndefined()
  })
})

describe('the query-term derivation (V1, source :95-103)', () => {
  it('trims and collapses whitespace in the topic', () => {
    expect(normalizeDiseaseInput('  breast   cancer\t')).toBe('breast cancer')
  })

  it('derives the topic alone for an unknown disease', () => {
    expect(uniqueTerms('肺癌')).toEqual(['肺癌'])
  })

  it('appends the known entry and its aliases, deduplicated and in source order', () => {
    expect(uniqueTerms('乳腺癌')).toEqual(['乳腺癌', 'Breast cancer', 'breast neoplasms'])
    // Deduplication is exact-match after normalization: casing differences stay.
    expect(uniqueTerms('Breast Cancer')).toEqual(['Breast Cancer', 'Breast cancer', '乳腺癌', 'breast neoplasms'])
    expect(uniqueTerms('triple-negative breast cancer')).toEqual([
      'triple-negative breast cancer',
      'Triple-negative breast cancer',
      '三阴性乳腺癌',
      'triple negative breast cancer',
    ])
  })

  it('rejects an empty or whitespace-only topic with the stable input code', () => {
    for (const topic of ['', '   ', '\t\n']) {
      expect(() => uniqueTerms(topic)).toThrowError(TaoluTcgaError)
      try {
        uniqueTerms(topic)
      } catch (error) {
        expect((error as TaoluTcgaError).code).toBe('INVALID_INPUT')
      }
    }
  })
})

describe('the file-name term match (V1, source :87-89, :105-108)', () => {
  it('matches substrings case-insensitively in either script', () => {
    expect(textMatchesTerms('TCGA-BRCA_clinical.xlsx', ['brca'])).toBe(true)
    expect(textMatchesTerms('TCGA-BRCA_clinical.xlsx', ['Brca'])).toBe(true)
    expect(textMatchesTerms('队列-乳腺癌临床.xlsx', ['乳腺癌'])).toBe(true)
    expect(textMatchesTerms('breast-neoplasms-cohort.xlsx', ['neoplasms'])).toBe(true)
  })

  it('misses when no term occurs in the file name', () => {
    expect(textMatchesTerms('TCGA-LUAD_clinical.xlsx', ['brca'])).toBe(false)
    expect(textMatchesTerms('TCGA-LUAD_clinical.xlsx', ['乳腺癌'])).toBe(false)
    expect(textMatchesTerms('anything.xlsx', [])).toBe(false)
  })
})
