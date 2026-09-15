/**
 * Field-availability behavior: the deterministic derivation from a definition,
 * the parameterized probes, and the strict decoding of probe answers.
 */

import { describe, expect, it } from 'vitest'
import { buildFieldAvailabilityProbes, decodeFieldAvailability, requiredSourceFields } from '../src/availability.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { buildDefinition } from './helpers.ts'

describe('requiredSourceFields', () => {
  it('derives the hospital base fields plus one set per criterion kind', () => {
    const fields = requiredSourceFields(buildDefinition()).map(field => `${field.schema}.${field.table}.${field.column ?? ''}`)
    expect(fields).toEqual([
      'mimiciv_hosp.admissions.',
      'mimiciv_hosp.admissions.admittime',
      'mimiciv_hosp.admissions.dischtime',
      'mimiciv_hosp.diagnoses_icd.icd_code',
      'mimiciv_hosp.diagnoses_icd.icd_version',
      'mimiciv_hosp.patients.anchor_age',
    ])
  })

  it('derives ICU stay fields for an ICU base population', () => {
    const fields = requiredSourceFields(buildDefinition({
      basePopulation: 'icu',
      criteria: [],
    })).map(field => `${field.schema}.${field.table}.${field.column ?? ''}`)
    expect(fields).toEqual([
      'mimiciv_icu.icustays.',
      'mimiciv_icu.icustays.intime',
      'mimiciv_icu.icustays.outtime',
    ])
  })

  it('routes procedure criteria to the procedures table and dedupes repeated requirements', () => {
    const fields = requiredSourceFields(buildDefinition({
      criteria: [
        {
          kind: 'procedure',
          id: 'p1',
          mode: 'include',
          label: 'P1',
          codes: [{ system: 'icd10', code: '0DTJ4ZZ', label: 'X', version: 'v' }],
        },
        {
          kind: 'procedure',
          id: 'p2',
          mode: 'exclude',
          label: 'P2',
          codes: [{ system: 'icd9', code: '48.24', label: 'Y', version: 'v' }],
        },
        { kind: 'first_admission', id: 'first', value: true },
      ],
    }))
    const procedures = fields.filter(field => field.table === 'procedures_icd')
    expect(procedures).toHaveLength(2)
    // A first-admission criterion adds no field beyond the base relation.
    expect(fields).toHaveLength(5)
  })
})

describe('buildFieldAvailabilityProbes', () => {
  it('builds one parameterized catalog probe per field', () => {
    const probes = buildFieldAvailabilityProbes(requiredSourceFields(buildDefinition()))
    expect(probes).toHaveLength(6)
    for (const probe of probes) {
      expect(probe.values.length).toBeGreaterThan(0)
      expect(probe.text).not.toContain(probe.values[0] as string)
    }
    const tableProbe = probes.find(probe => probe.field.column === null)
    expect(tableProbe?.text).toContain('to_regclass($1)')
    const columnProbe = probes.find(probe => probe.field.column === 'admittime')
    expect(columnProbe?.text).toContain('table_schema = $1 AND table_name = $2 AND column_name = $3')
  })
})

describe('decodeFieldAvailability', () => {
  const probe = buildFieldAvailabilityProbes(requiredSourceFields(buildDefinition()))[1]!

  it('accepts the present flag in its text and boolean shapes', () => {
    for (const present of ['1', 't', 'true', 1, true]) {
      expect(decodeFieldAvailability(probe, [{ present }])).toMatchObject({ available: true })
    }
    for (const absent of ['0', 'f', false]) {
      expect(decodeFieldAvailability(probe, [{ present: absent }])).toMatchObject({ available: false })
    }
  })

  it('throws on missing rows, extra keys, or an unreadable flag', () => {
    expect(() => decodeFieldAvailability(probe, [])).toThrow(TaoluMimicError)
    expect(() => decodeFieldAvailability(probe, [{ present: '1' }, { present: '1' }])).toThrow(TaoluMimicError)
    expect(() => decodeFieldAvailability(probe, [{ present: 'maybe' }])).toThrow(TaoluMimicError)
    expect(() => decodeFieldAvailability(probe, [{ present: '1', extra: 1 }])).toThrow(TaoluMimicError)
  })

  it('echoes the probed field identity', () => {
    const result = decodeFieldAvailability(probe, [{ present: '1' }])
    expect(result).toEqual({
      schema: probe.field.schema,
      table: probe.field.table,
      column: probe.field.column,
      available: true,
    })
  })
})
