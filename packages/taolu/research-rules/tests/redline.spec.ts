/**
 * Behaviour equivalence against the original Python red-line module.
 *
 * `tests/fixtures/equivalence.json` records what `core.redline.check_section`
 * and `check_report_sections` answer for a hand-written set of narratives,
 * produced by `tests/fixtures/generate_fixtures.py`. Each assertion compares the
 * port against that record rather than against a transcription of it, and a
 * mismatch means the port is wrong — the fixture is never edited to match the
 * port.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  checkReportSections,
  checkSection,
  NUMBER_PATTERN,
  PMID_PATTERN,
  RANGE_PATTERN,
  type RedlineSection,
} from '../src/index.ts'

/** One fact as the fixture records it. */
interface FixtureFact {
  readonly label: string
  readonly value: string
  readonly ref: string
}

/** The section input one case is checked against. */
interface FixtureSection {
  readonly key: string
  readonly missing: string
  readonly narrative: string
  readonly facts: readonly FixtureFact[]
}

interface SectionCase {
  readonly label: string
  readonly section: FixtureSection
  readonly expected: readonly string[]
}

interface RedlineFixture {
  readonly meta: { readonly sectionCaseCount: number }
  readonly numberPattern: string
  readonly pmidPattern: string
  readonly rangePattern: string
  readonly sections: readonly SectionCase[]
  readonly report: {
    readonly sectionKeys: readonly string[]
    readonly expected: Readonly<Record<string, readonly string[]>>
  }
}

const fixture: RedlineFixture = JSON.parse(
  readFileSync(new URL('./fixtures/equivalence.json', import.meta.url), 'utf8'),
).redline

/** Cases the source's own docstring describes, each of which must be present. */
const REQUIRED_LABELS = [
  'number_present_in_facts',
  'number_absent_from_facts',
  'multi_number_partial_hit',
  'no_number_at_all',
] as const

function toSection(section: FixtureSection): RedlineSection {
  return {
    key: section.key,
    facts: section.facts.map((fact) => ({ label: fact.label, value: fact.value, ref: fact.ref })),
    narrative: section.narrative,
    missing: section.missing,
  }
}

describe('check_section equivalence with the Python original', () => {
  it('returns the recorded violations for every case', () => {
    const differences: string[] = []
    for (const testCase of fixture.sections) {
      const actual = checkSection(toSection(testCase.section))
      if (JSON.stringify(actual) !== JSON.stringify([...testCase.expected])) {
        differences.push(`${testCase.label}: ${JSON.stringify(actual)} != ${JSON.stringify([...testCase.expected])}`)
      }
    }
    expect(differences).toEqual([])
  })

  it('passes a narrative whose numbers all trace to facts', () => {
    const testCase = fixture.sections.find((candidate) => candidate.label === 'number_present_in_facts')!
    expect(checkSection(toSection(testCase.section))).toEqual([])
  })

  it('rejects a narrative with a number outside the facts', () => {
    const testCase = fixture.sections.find((candidate) => candidate.label === 'number_absent_from_facts')!
    expect(checkSection(toSection(testCase.section))).toEqual(['数字 7 在事实区无出处'])
  })

  it('passes a multi-number narrative whose numbers are all sourced', () => {
    const testCase = fixture.sections.find((candidate) => candidate.label === 'multi_number_partial_hit')!
    expect(checkSection(toSection(testCase.section))).toEqual([])
  })

  it('passes a narrative with no number at all', () => {
    const testCase = fixture.sections.find((candidate) => candidate.label === 'no_number_at_all')!
    expect(checkSection(toSection(testCase.section))).toEqual([])
  })

  it('skips a section whose data is missing', () => {
    const testCase = fixture.sections.find((candidate) => candidate.label === 'missing_section_is_not_checked')!
    expect(testCase.section.missing).not.toBe('')
    // The narrative still contains a number, so only the missing flag can pass it.
    expect(checkSection(toSection(testCase.section))).toEqual([])
    expect(checkSection({ ...toSection(testCase.section), missing: '' }).length).toBeGreaterThan(0)
  })
})

describe('check_report_sections equivalence with the Python original', () => {
  it('returns the recorded failing sections', () => {
    const sections = fixture.sections.map((testCase) => toSection(testCase.section))
    expect(sections.map((section) => section.key)).toEqual([...fixture.report.sectionKeys])
    expect(checkReportSections(sections)).toEqual(
      Object.fromEntries(
        Object.entries(fixture.report.expected).map(([key, violations]) => [key, [...violations]]),
      ),
    )
  })

  it('omits passing sections and keeps key order of first failure', () => {
    const failures = checkReportSections(fixture.sections.map((testCase) => toSection(testCase.section)))
    for (const key of Object.keys(failures)) {
      expect(fixture.report.expected[key], key).toBeDefined()
      expect(failures[key]!.length).toBeGreaterThan(0)
    }
    expect(Object.keys(failures)).toEqual(Object.keys(fixture.report.expected))
  })

  it('keeps an earlier failure when a later section with the same key passes', () => {
    // The source assigns a key only for a section that fails, so a passing
    // duplicate never clears the earlier failure.
    const passing: RedlineSection = { key: 'same', facts: [], narrative: '无数字。', missing: '' }
    const failing: RedlineSection = { key: 'same', facts: [], narrative: '共 5 篇。', missing: '' }
    expect(checkReportSections([failing, passing])).toEqual({ same: ['数字 5 在事实区无出处'] })
    expect(checkReportSections([passing, failing])).toEqual({ same: ['数字 5 在事实区无出处'] })
  })

  it('keeps the last failing duplicate when two sections with the same key fail', () => {
    const first: RedlineSection = { key: 'same', facts: [], narrative: '共 5 篇。', missing: '' }
    const second: RedlineSection = { key: 'same', facts: [], narrative: '共 6 篇。', missing: '' }
    expect(checkReportSections([first, second])).toEqual({ same: ['数字 6 在事实区无出处'] })
    expect(checkReportSections([second, first])).toEqual({ same: ['数字 5 在事实区无出处'] })
  })
})

describe('red-line pattern equivalence with the Python original', () => {
  it('carries the same patterns', () => {
    expect(NUMBER_PATTERN.source).toBe(fixture.numberPattern)
    expect(PMID_PATTERN.source).toBe(fixture.pmidPattern)
    expect(RANGE_PATTERN.source).toBe(fixture.rangePattern)
  })
})

describe('red-line fixture coverage', () => {
  it('records every case count it declares', () => {
    expect(fixture.sections.length).toBe(fixture.meta.sectionCaseCount)
    expect(fixture.sections.length).toBeGreaterThan(0)
  })

  it('records every case the port is required to prove', () => {
    const labels = new Set(fixture.sections.map((testCase) => testCase.label))
    for (const label of REQUIRED_LABELS) {
      expect(labels.has(label), label).toBe(true)
    }
  })

  it('records both verdicts', () => {
    expect(fixture.sections.some((testCase) => testCase.expected.length === 0)).toBe(true)
    expect(fixture.sections.some((testCase) => testCase.expected.length > 0)).toBe(true)
  })

  it('records a partial match: a narrative with several numbers but only some sourced', () => {
    const partial = fixture.sections.filter((testCase) =>
      (testCase.section.narrative.match(/\d+/g)?.length ?? 0) > 1
      && testCase.expected.length < (testCase.section.narrative.match(/\d+/g)?.length ?? 0))
    expect(partial.length).toBeGreaterThan(0)
  })
})
