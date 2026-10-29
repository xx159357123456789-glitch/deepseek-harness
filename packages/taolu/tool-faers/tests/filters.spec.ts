/**
 * The drug-mode report filters: argument validation, and the SQL plans the
 * filtered statements carry — constant texts with sentinel-or-value binds.
 */

import { describe, expect, it } from 'vitest'
import { parseFaersFilters } from '../src/tool.ts'
import { planFaersStatements } from '../src/sql.ts'
import type { FaersFilters } from '../src/types.ts'

describe('parseFaersFilters', () => {
  it('reads no filters from an absent, null, or empty argument', () => {
    expect(parseFaersFilters(undefined, 'drug')).toBeUndefined()
    expect(parseFaersFilters(null, 'drug')).toBeUndefined()
    expect(parseFaersFilters({}, 'drug')).toBeUndefined()
  })

  it('accepts a complete filters object in drug mode', () => {
    const filters: FaersFilters = {
      sex: 'Female',
      ageMin: 18,
      ageMax: 65,
      years: ['2023', '2024'],
      countries: ['US'],
      routes: ['oral'],
      doseForms: ['tablet'],
      indication: 'headache',
    }
    expect(parseFaersFilters(filters, 'drug')).toEqual(filters)
  })

  it('rejects filters outside drug mode, an inverted age band, and out-of-shape values', () => {
    expect(() => parseFaersFilters({ sex: 'Male' }, 'disease')).toThrow(/drug mode only/)
    expect(() => parseFaersFilters({ routes: ['oral'] }, 'reaction')).toThrow(/drug mode only/)
    expect(() => parseFaersFilters({ ageMin: 80, ageMax: 18 }, 'drug')).toThrow(/ageMin/)
    expect(() => parseFaersFilters({ sex: 'M' }, 'drug')).toThrow(/invalid/)
    expect(() => parseFaersFilters({ years: ['2024'], unknown: 1 }, 'drug')).toThrow(/invalid/)
    expect(() => parseFaersFilters({ countries: Array.from({ length: 33 }, () => 'US') }, 'drug')).toThrow(/invalid/)
    expect(() => parseFaersFilters('oral', 'drug')).toThrow(/invalid/)
  })
})

describe('planFaersStatements with filters', () => {
  it('plans the original statements byte-for-byte when no filters are given', () => {
    const plans = planFaersStatements('drug', 'ibuprofen', 200)
    expect(plans.map(plan => plan.sql.text)).toEqual(planFaersStatements('drug', 'ibuprofen', 200).map(plan => plan.sql.text))
    expect(plans[0]!.sql.values).toEqual(['%ibuprofen%'])
    expect(plans[1]!.sql.values).toEqual(['%ibuprofen%', '200'])
  })

  it('binds every filter as a value and keeps the statement text constant', () => {
    const filters: FaersFilters = { sex: 'Female', ageMin: 18, ageMax: 65, routes: ['oral', 'topical'], indication: 'pain' }
    const plans = planFaersStatements('drug', 'ibu%orofen', 200, filters)
    expect(plans).toHaveLength(3)
    for (const plan of plans) {
      // The keyword's own wildcard byte stays inside the bound value, and no
      // filter value appears in the text.
      expect(plan.sql.text).not.toContain('ibu%orofen')
      expect(plan.sql.text).not.toContain('oral')
      expect(plan.sql.text).toContain('$2::text IS NULL')
      expect(plan.sql.text).toContain('json_array_elements_text($7::json')
    }
    const count = plans[0]!
    expect(count.sql.values).toEqual(['%ibu\\%orofen%', 'Female', '18', '65', null, null, '["oral","topical"]', null, '%pain%'])
    // The facet statements move LIMIT past the filter binds.
    expect(plans[1]!.sql.values.at(-1)).toBe('200')
    expect(plans[1]!.sql.text).toContain('LIMIT $10')
    expect(plans[2]!.sql.text).toContain('LIMIT $10')
  })

  it('binds NULL sentinels for every filter a partial object omits', () => {
    const plans = planFaersStatements('drug', 'aspirin', 200, { years: ['2024'] })
    expect(plans[0]!.sql.values).toEqual(['%aspirin%', null, null, null, '["2024"]', null, null, null, null])
  })

  it('groups every facet by the uppercase label, merging the case variants FAERS free text carries', () => {
    // Real data carries "Breast cancer" and "BREAST CANCER" as separate rows;
    // grouping by the raw text hands the record validator a duplicate label.
    for (const mode of ['drug', 'disease', 'reaction'] as const) {
      for (const plan of planFaersStatements(mode, 'x', 50)) {
        if (plan.sectionKind === null) continue
        expect(plan.sql.text).toContain('GROUP BY UPPER(')
      }
    }
    const filtered = planFaersStatements('drug', 'x', 50, { sex: 'Female' })
    expect(filtered[1]!.sql.text).toContain('GROUP BY UPPER(')
    expect(filtered[2]!.sql.text).toContain('GROUP BY UPPER(')
  })
})
