/**
 * Behaviour equivalence against the original Python module.
 *
 * `tests/fixtures/equivalence.json` records the answers the original
 * implementation gives for every input below, produced by
 * `tests/fixtures/generate_fixtures.py`. Each assertion therefore compares the
 * port against the source of truth rather than against a transcription of it,
 * and a mismatch means the port is wrong — the fixture is never edited to match
 * the port.
 *
 * The coverage block fails when the fixture shrinks below the recorded case
 * count or loses a category, so a fixture that stopped exercising a branch
 * cannot pass as an equivalence proof.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildLookupTables,
  computeMatchLevel,
  DISEASE_FAMILIES,
  getExpandedSynonyms,
  getSynonyms,
  isSameDisease,
  MATCH_EXACT,
  MATCH_NONE,
  MATCH_PRIMARY,
  MATCH_SECONDARY,
  splitDiseaseNames,
  type DiseaseFamilies,
  type MatchLevel,
} from '../src/index.ts'

interface EquivalenceFixture {
  readonly meta: { readonly sourcePath: string; readonly sourceSha256: string; readonly pythonVersion: string }
  readonly constants: { readonly MATCH_NONE: number; readonly MATCH_SECONDARY: number; readonly MATCH_PRIMARY: number; readonly MATCH_EXACT: number }
  readonly familyCount: number
  readonly diseaseCount: number
  readonly families: DiseaseFamilies
  readonly synonymDomain: readonly string[]
  readonly crossProductDomain: readonly string[]
  readonly synonymLists: readonly (readonly string[])[]
  readonly getSynonyms: readonly (readonly [string, readonly string[]])[]
  readonly getExpandedSynonyms: readonly (readonly [string, readonly string[]])[]
  readonly isSameDisease: readonly (readonly [string, string, boolean])[]
  readonly splitDiseaseNames: readonly (readonly [string, readonly string[]])[]
  readonly computeMatchLevel: readonly (readonly [string, readonly string[], number])[]
}

const fixture: EquivalenceFixture = JSON.parse(
  readFileSync(new URL('./fixtures/equivalence.json', import.meta.url), 'utf8'),
)

/** The smallest fixture this suite still accepts as an equivalence proof. */
const MINIMUM_CASES = 300

describe('behaviour equivalence with the Python original', () => {
  it('reports the same match-level constants', () => {
    expect({
      MATCH_NONE, MATCH_SECONDARY, MATCH_PRIMARY, MATCH_EXACT,
    }).toEqual(fixture.constants)
  })

  it('carries the same taxonomy structure, entry for entry', () => {
    // Deep equality covers family order, entry order, and every list in it, so a
    // table with the right counts but different terms fails here.
    expect(DISEASE_FAMILIES).toEqual(fixture.families)
  })

  it('resolves the same synonyms for every name in the taxonomy', () => {
    for (const [name, expected] of fixture.getSynonyms) expect(getSynonyms(name), `getSynonyms(${JSON.stringify(name)})`).toEqual(expected)
  })

  it('expands the same synonyms for every name in the taxonomy', () => {
    for (const [name, expected] of fixture.getExpandedSynonyms) {
      expect(getExpandedSynonyms(name), `getExpandedSynonyms(${JSON.stringify(name)})`).toEqual(expected)
    }
  })

  it('agrees on disease identity for every ordered name pair', () => {
    for (const [query, target, expected] of fixture.isSameDisease) {
      expect(isSameDisease(query, target), `isSameDisease(${JSON.stringify(query)}, ${JSON.stringify(target)})`).toBe(expected)
    }
  })

  it('splits every compound description the same way', () => {
    for (const [text, expected] of fixture.splitDiseaseNames) {
      expect(splitDiseaseNames(text), `splitDiseaseNames(${JSON.stringify(text)})`).toEqual(expected)
    }
  })

  it('scores every text against every synonym list the same way', () => {
    for (const [text, synonyms, expected] of fixture.computeMatchLevel) {
      expect(computeMatchLevel(text, synonyms), `computeMatchLevel(${JSON.stringify(text)}, ${synonyms.length} synonyms)`).toBe(expected)
    }
  })
})

describe('fixture coverage', () => {
  const totalCases = fixture.getSynonyms.length
    + fixture.getExpandedSynonyms.length
    + fixture.isSameDisease.length
    + fixture.splitDiseaseNames.length
    + fixture.computeMatchLevel.length

  it('exercises at least the declared minimum number of cases', () => {
    expect(totalCases).toBeGreaterThanOrEqual(MINIMUM_CASES)
  })

  it('keeps every category populated', () => {
    expect(fixture.getSynonyms.length).toBeGreaterThan(0)
    expect(fixture.getExpandedSynonyms.length).toBeGreaterThan(0)
    expect(fixture.isSameDisease.length).toBeGreaterThan(0)
    expect(fixture.splitDiseaseNames.length).toBeGreaterThan(0)
    expect(fixture.computeMatchLevel.length).toBeGreaterThan(0)
    expect(fixture.synonymDomain.length).toBeGreaterThan(0)
    expect(fixture.crossProductDomain.length).toBeGreaterThan(0)
  })

  it('records every match level', () => {
    const levels = new Set(fixture.computeMatchLevel.map(([, , level]) => level))
    expect([...levels].sort()).toEqual([MATCH_NONE, MATCH_SECONDARY, MATCH_PRIMARY, MATCH_EXACT])
  })

  it('records both outcomes of disease identity', () => {
    const outcomes = new Set(fixture.isSameDisease.map(([, , same]) => same))
    expect([...outcomes].sort()).toEqual([false, true])
  })

  it('records the separator, parenthetical, whitespace, and unmatched inputs', () => {
    const texts = new Set(fixture.splitDiseaseNames.map(([text]) => text))
    for (const probe of ['', '   ', '、', '（', '合并有', 'Rheumatoid Arthritis, Osteoarthritis']) {
      expect([...texts].some(text => text.includes(probe)), `fixture covers ${JSON.stringify(probe)}`).toBe(true)
    }
  })

  it('names the source it was generated from', () => {
    expect(fixture.meta.sourcePath).toMatch(/disease_taxonomy\.py$/)
    expect(fixture.meta.sourceSha256).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('taxonomy invariants', () => {
  it('never lists an excluded term among an entry\'s own synonyms', () => {
    for (const diseases of Object.values(DISEASE_FAMILIES)) {
      for (const [canonical, info] of Object.entries(diseases)) {
        const synonyms = getSynonyms(canonical)
        for (const excluded of info.excludes) {
          expect(synonyms.includes(excluded), `${canonical} must not claim excluded term ${excluded}`).toBe(false)
        }
      }
    }
  })

  it('resolves each canonical name to itself', () => {
    const lookup = buildLookupTables(DISEASE_FAMILIES)
    for (const diseases of Object.values(DISEASE_FAMILIES)) {
      for (const canonical of Object.keys(diseases)) {
        const resolved = getSynonyms(canonical)
        expect(resolved.includes(canonical), `${canonical} resolves to its own entry`).toBe(true)
        expect(lookup.synonyms.get(canonical)?.has(canonical), `${canonical} is its own synonym`).toBe(true)
      }
    }
  })

  it('scopes a caller-supplied table to that call only', () => {
    const narrow: DiseaseFamilies = {
      测试家族: { 测试病: { aliases: ['测试病', 'TESTDISEASE'], related_but_different: [], excludes: ['别的病'] } },
    }
    const lookup = buildLookupTables(narrow)
    expect(getSynonyms('TESTDISEASE', lookup)).toEqual(['TESTDISEASE', '测试病'])
    expect(computeMatchLevel('测试病', getSynonyms('TESTDISEASE', lookup))).toBe<MatchLevel>(MATCH_EXACT)
    // The shipped taxonomy is untouched by the narrow table.
    expect(getSynonyms('TESTDISEASE')).toEqual(['TESTDISEASE'])
    expect(getSynonyms('类风湿关节炎').includes('类风湿性关节炎')).toBe(true)
  })
})
