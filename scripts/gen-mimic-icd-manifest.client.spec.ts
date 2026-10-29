/**
 * Pins the MIMIC ICD picker manifest: the distiller's rules on inline
 * fixtures, and the committed generated module's structural invariants.
 *
 * The source file is the deployment's own `icd_codes.json`, which no clone
 * contains, so nothing here re-reads it: the distiller is pinned against an
 * inline fixture, and the committed module is held to measured constants (36
 * diseases, 306 codes) plus the per-code invariants the picker relies on. A
 * stale or hand-edited projection fails the measured counts; a generator rule
 * change fails the fixture cases.
 */

import { describe, expect, it } from 'vitest'
import { MIMIC_ICD_MANIFEST } from '../packages/client/ui-taolu-research/src/client/mimic-icd-manifest.generated.ts'
import { distillIcdManifest, inferCodeSystem, renderClientManifestModule } from './gen-mimic-icd-manifest.ts'

/** Measured from the deployment ICD list at generation time. */
const MEASURED_DISEASE_COUNT = 36
const MEASURED_CODE_ENTRY_COUNT = 306

describe('inferCodeSystem', () => {
  it('reads a letter-led code as icd10 and a digit-and-dot code as icd9', () => {
    expect(inferCodeSystem('C34.90')).toBe('icd10')
    expect(inferCodeSystem('E119')).toBe('icd10')
    expect(inferCodeSystem('162.9')).toBe('icd9')
    expect(inferCodeSystem('995.91')).toBe('icd9')
  })
})

describe('distillIcdManifest', () => {
  const fixture = [
    {
      disease_name: ' 脓毒症 (Sepsis) ',
      icd_codes: [
        { code: 'A41.9', description: '脓毒症，未特指', descriptionEn: 'Sepsis, unspecified' },
        { code: '995.91', descriptionEn: 'Sepsis' },
        // The source carries the no-dot ICD-9 form as bare integers.
        { code: 99591, description: '重症脓毒症' },
        { code: '  ', description: '空白编码应被跳过' },
        { description: '无编码条目应被跳过' },
      ],
    },
    { disease_name: '空编码疾病', icd_codes: [] },
    { disease_name: '无编码数组', icd_codes: null },
    { disease_name: '  ', icd_codes: [{ code: 'X12' }] },
  ]

  it('keeps usable codes, skips malformed entries, and sorts by name', () => {
    const manifest = distillIcdManifest(fixture, 'fixture.json', new Date('2026-01-01T00:00:00.000Z'))
    expect(manifest.entries.length).toBe(1)
    const entry = manifest.entries[0]!
    expect(entry.name).toBe('脓毒症 (Sepsis)')
    expect(entry.codes.map(code => code.code)).toEqual(['A41.9', '995.91', '99591'])
    expect(entry.codes[0]).toMatchObject({ system: 'icd10', label: '脓毒症，未特指', version: 'ICD-10' })
    // Label falls back to the English description, then to the code itself.
    expect(entry.codes[1]).toMatchObject({ system: 'icd9', label: 'Sepsis', version: 'ICD-9' })
    // A bare-integer code stringifies losslessly and stays icd9.
    expect(entry.codes[2]).toMatchObject({ system: 'icd9', label: '重症脓毒症', version: 'ICD-9' })
    expect(manifest.meta).toMatchObject({ sourceFile: 'fixture.json', diseaseCount: 1, codeEntryCount: 3 })
  })

  it('renders the distilled manifest as a TypeScript module carrying the data', () => {
    const manifest = distillIcdManifest(fixture, 'fixture.json', new Date('2026-01-01T00:00:00.000Z'))
    const text = renderClientManifestModule(manifest)
    expect(text).toContain('MIMIC_ICD_MANIFEST')
    expect(text).toContain("'脓毒症 (Sepsis)'")
    expect(text.endsWith('\n')).toBe(true)
  })
})

describe('MIMIC_ICD_MANIFEST (committed module)', () => {
  it('carries the measured disease and code counts of the deployment list', () => {
    expect(MIMIC_ICD_MANIFEST.meta.diseaseCount).toBe(MEASURED_DISEASE_COUNT)
    expect(MIMIC_ICD_MANIFEST.meta.codeEntryCount).toBe(MEASURED_CODE_ENTRY_COUNT)
    expect(MIMIC_ICD_MANIFEST.entries.length).toBe(MEASURED_DISEASE_COUNT)
    expect(MIMIC_ICD_MANIFEST.entries.reduce((total, entry) => total + entry.codes.length, 0)).toBe(MEASURED_CODE_ENTRY_COUNT)
  })

  it('keeps every code well-formed and consistent with the letter heuristic', () => {
    const names = new Set<string>()
    for (const entry of MIMIC_ICD_MANIFEST.entries) {
      expect(entry.name.trim()).not.toBe('')
      expect(names.has(entry.name)).toBe(false)
      names.add(entry.name)
      expect(entry.codes.length).toBeGreaterThan(0)
      for (const code of entry.codes) {
        expect(code.code.trim()).not.toBe('')
        expect(code.system).toBe(inferCodeSystem(code.code))
        expect(code.version).toBe(code.system === 'icd10' ? 'ICD-10' : 'ICD-9')
        expect(code.label.trim()).not.toBe('')
      }
    }
  })
})
