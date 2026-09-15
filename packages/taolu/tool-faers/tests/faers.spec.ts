/**
 * The adapted pure logic: source snapshots, keywords, timestamps, facet
 * buckets, and report counts, each with its rejection paths.
 */

import { describe, expect, it } from 'vitest'
import { WIRE_BOUNDS } from '../src/wire.ts'
import {
  isFaersTimestamp,
  parseFaersKeyword,
  parseFaersSourceSnapshot,
  safeReadingText,
} from '../src/faers-drug-search.ts'
import {
  parseFaersReportBuckets,
  parseFaersReportCount,
  reportCountFromCell,
} from '../src/faers-report-exploration.ts'

describe('parseFaersSourceSnapshot', () => {
  it('copies exactly the three fields', () => {
    expect(parseFaersSourceSnapshot({ id: 'faers-postgres', locator: 'h:1/db', version: '16.2' })).toEqual({
      id: 'faers-postgres',
      locator: 'h:1/db',
      version: '16.2',
    })
  })

  it('rejects a non-object, an array, extra keys, and missing keys', () => {
    expect(() => parseFaersSourceSnapshot(null)).toThrow(/source snapshot is invalid/)
    expect(() => parseFaersSourceSnapshot('text')).toThrow(/source snapshot is invalid/)
    expect(() => parseFaersSourceSnapshot([])).toThrow(/source snapshot is invalid/)
    expect(() => parseFaersSourceSnapshot({ id: 'a', locator: 'b', version: 'c', extra: 1 })).toThrow(/unexpected key set/)
    expect(() => parseFaersSourceSnapshot({ id: 'a', locator: 'b' })).toThrow(/unexpected key set/)
  })

  it('rejects blank and over-long fields', () => {
    expect(() => parseFaersSourceSnapshot({ id: '  ', locator: 'b', version: 'c' })).toThrow(/source\.id is invalid/)
    const long = 'x'.repeat(WIRE_BOUNDS.snapshotText + 1)
    expect(() => parseFaersSourceSnapshot({ id: 'a', locator: 'b', version: long })).toThrow(/source\.version is invalid/)
  })

  it('trims the surrounding whitespace it accepts', () => {
    expect(parseFaersSourceSnapshot({ id: ' a ', locator: ' b ', version: ' c ' })).toEqual({
      id: 'a',
      locator: 'b',
      version: 'c',
    })
  })
})

describe('isFaersTimestamp', () => {
  it('accepts an ISO-8601 timestamp inside the bound', () => {
    expect(isFaersTimestamp('2026-09-14T08:00:00.000Z')).toBe(true)
  })

  it('rejects non-strings, unparseable dates, and over-long values', () => {
    expect(isFaersTimestamp(123)).toBe(false)
    expect(isFaersTimestamp('not a date')).toBe(false)
    expect(isFaersTimestamp('2026-09-14T'.repeat(9))).toBe(false)
  })
})

describe('parseFaersKeyword', () => {
  it('trims and returns the keyword', () => {
    expect(parseFaersKeyword('  aspirin  ', 500)).toBe('aspirin')
  })

  it('rejects non-strings, blanks, and values over the configured bound', () => {
    expect(() => parseFaersKeyword(42, 500)).toThrow(/must be a string/)
    expect(() => parseFaersKeyword('   ', 500)).toThrow(/must not be blank/)
    expect(() => parseFaersKeyword('x'.repeat(11), 10)).toThrow(/at most 10 characters/)
  })
})

describe('safeReadingText', () => {
  it('trims an in-bound string', () => {
    expect(safeReadingText('  value  ', 'field', 10)).toBe('value')
  })

  it('rejects non-strings, blanks, and over-long values', () => {
    expect(() => safeReadingText(null, 'field', 10)).toThrow(/field is invalid/)
    expect(() => safeReadingText('  ', 'field', 10)).toThrow(/field is invalid/)
    expect(() => safeReadingText('01234567890', 'field', 10)).toThrow(/field is invalid/)
  })
})

describe('parseFaersReportBuckets', () => {
  it('copies well-formed buckets in order', () => {
    expect(parseFaersReportBuckets([
      { label: 'Headache', reportCount: 12 },
      { label: 'Nausea', reportCount: 3 },
    ], 'reaction_pt')).toEqual([
      { label: 'Headache', reportCount: 12 },
      { label: 'Nausea', reportCount: 3 },
    ])
  })

  it('rejects a non-array, an over-ceiling family, and duplicates case-insensitively', () => {
    expect(() => parseFaersReportBuckets('nope', 'reaction_pt')).toThrow(/buckets are invalid/)
    expect(() => parseFaersReportBuckets(Array.from({ length: WIRE_BOUNDS.facetValues + 1 }, (_, index) => ({
      label: `l${String(index)}`,
      reportCount: index,
    })), 'reaction_pt')).toThrow(/buckets are invalid/)
    expect(() => parseFaersReportBuckets([
      { label: 'Headache', reportCount: 1 },
      { label: 'HEADACHE', reportCount: 2 },
    ], 'reaction_pt')).toThrow(/buckets are duplicated/)
  })

  it('rejects malformed entries, bad labels, and bad counts', () => {
    expect(() => parseFaersReportBuckets([null], 'reaction_pt')).toThrow(/bucket is invalid/)
    expect(() => parseFaersReportBuckets([[1, 2]], 'reaction_pt')).toThrow(/bucket is invalid/)
    expect(() => parseFaersReportBuckets([{ label: 'a', reportCount: 1, extra: true }], 'reaction_pt')).toThrow(/unexpected key set/)
    expect(() => parseFaersReportBuckets([{ reportCount: 1 }], 'reaction_pt')).toThrow(/unexpected key set/)
    expect(() => parseFaersReportBuckets([{ label: '', reportCount: 1 }], 'reaction_pt')).toThrow(/label is invalid/)
    expect(() => parseFaersReportBuckets([{ label: 'a', reportCount: -1 }], 'reaction_pt')).toThrow(/reportCount is invalid/)
    expect(() => parseFaersReportBuckets([{ label: 'a', reportCount: 1.5 }], 'reaction_pt')).toThrow(/reportCount is invalid/)
    expect(() => parseFaersReportBuckets([{ label: 'a', reportCount: '12' }], 'reaction_pt')).toThrow(/reportCount is invalid/)
  })
})

describe('parseFaersReportCount', () => {
  it('accepts non-negative safe integers only', () => {
    expect(parseFaersReportCount(0, 'n')).toBe(0)
    expect(parseFaersReportCount(Number.MAX_SAFE_INTEGER, 'n')).toBe(Number.MAX_SAFE_INTEGER)
    expect(() => parseFaersReportCount(-1, 'n')).toThrow(/n is invalid/)
    expect(() => parseFaersReportCount(2.5, 'n')).toThrow(/n is invalid/)
    expect(() => parseFaersReportCount('12', 'n')).toThrow(/n is invalid/)
  })
})

describe('reportCountFromCell', () => {
  it('parses a decimal text cell', () => {
    expect(reportCountFromCell('120', 'n')).toBe(120)
    expect(reportCountFromCell('999999999999999', 'n')).toBe(999_999_999_999_999)
  })

  it('rejects null, non-decimal text, and values outside the count shape', () => {
    expect(() => reportCountFromCell(null, 'n')).toThrow(/not a usable count/)
    expect(() => reportCountFromCell('12x', 'n')).toThrow(/not a usable count/)
    expect(() => reportCountFromCell('-1', 'n')).toThrow(/not a usable count/)
    expect(() => reportCountFromCell('1234567890123456', 'n')).toThrow(/not a usable count/)
  })
})
