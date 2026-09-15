/**
 * Keyword search behavior: normalization, substring reach over variable names
 * and meanings, deterministic queue order, and the reported-hit bound that
 * counts what it cuts.
 */

import { describe, expect, it } from 'vitest'
import { normalizeTerm, searchDictionaries } from '../src/match.ts'
import type { TaoluCohortDictionaryRead } from '../src/types.ts'

/** One in-memory dictionary read, as the readers produce it. */
function read(queue: 'CHARLS' | 'CLHLS', file: string, entries: readonly { variable: string; meaning: string }[]): TaoluCohortDictionaryRead {
  return {
    queue,
    file,
    sha256: `${queue.toLowerCase()}-digest`,
    byteSize: 1,
    encoding: queue === 'CHARLS' ? 'gbk' : 'utf-8',
    modifiedAt: '2026-09-14T00:00:00.000Z',
    records: entries.length,
    recordsTruncated: false,
    entries: entries.map((entry, index) => ({ ...entry, rowNumber: index + 2 })),
  }
}

const CHARLS = read('CHARLS', 'CHARLS.csv', [
  { variable: 'gender', meaning: '性别' },
  { variable: 'srh', meaning: '自评健康' },
  { variable: 'cesd10', meaning: '心理健康(30分,越大越差)' },
])

const CLHLS = read('CLHLS', 'CLHLS.xlsx', [
  { variable: 'trueage_18', meaning: 'validated age' },
  { variable: 'b12_18', meaning: 'self-reported health' },
  { variable: 'g511_18', meaning: 'blood pressure test for the 1st time: systolic' },
])

describe('keyword search', () => {
  it('normalizes width, case, and whitespace runs', () => {
    expect(normalizeTerm('  B12_18  ')).toBe('b12_18')
    expect(normalizeTerm('ＧＥＮＤＥＲ')).toBe('gender')
    expect(normalizeTerm('blood   PRESSURE')).toBe('blood pressure')
  })

  it('hits a variable name and a meaning in either language', () => {
    expect(searchDictionaries('gender', CHARLS, CLHLS, 16).matches.map(hit => hit.queue)).toEqual(['CHARLS'])
    expect(searchDictionaries('健康', CHARLS, CLHLS, 16).matches.map(hit => hit.variable)).toEqual(['srh', 'cesd10'])
    expect(searchDictionaries('blood pressure', CHARLS, CLHLS, 16).matches.map(hit => hit.variable)).toEqual(['g511_18'])
  })

  it('reaches a hit through width and case alone', () => {
    expect(searchDictionaries('Ｂ１２_18', CHARLS, CLHLS, 16).matches.map(hit => hit.variable)).toEqual(['b12_18'])
  })

  it('reports CHARLS hits before CLHLS hits, each in source order', () => {
    const search = searchDictionaries('e', CHARLS, CLHLS, 16)
    expect(search.matches.map(hit => `${hit.queue}:${hit.variable}`)).toEqual([
      'CHARLS:gender',
      'CHARLS:cesd10',
      'CLHLS:trueage_18',
      'CLHLS:b12_18',
      'CLHLS:g511_18',
    ])
    expect(search.totalMatches).toBe(5)
    expect(search.truncated).toBe(false)
  })

  it('carries each hit queue, row provenance, and its dictionary digest', () => {
    const [hit] = searchDictionaries('gender', CHARLS, CLHLS, 16).matches
    expect(hit).toMatchObject({
      queue: 'CHARLS',
      variable: 'gender',
      meaning: '性别',
      file: 'CHARLS.csv',
      sha256: 'charls-digest',
      rowNumber: 2,
    })
  })

  it('counts what the reported-hit bound cuts', () => {
    const search = searchDictionaries('e', CHARLS, CLHLS, 2)
    expect(search.matches).toHaveLength(2)
    expect(search.totalMatches).toBe(5)
    expect(search.truncated).toBe(true)
  })

  it('matches nothing for a keyword that reduces to nothing', () => {
    const search = searchDictionaries('!!!', CHARLS, CLHLS, 16)
    expect(search.matches).toEqual([])
    expect(search.totalMatches).toBe(0)
    expect(search.truncated).toBe(false)
  })

  it('reports no match for a keyword the dictionaries do not carry', () => {
    const search = searchDictionaries('不存在变量xyz', CHARLS, CLHLS, 16)
    expect(search.matches).toEqual([])
    expect(search.totalMatches).toBe(0)
  })
})
