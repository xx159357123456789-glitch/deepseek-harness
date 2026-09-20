import { describe, expect, it } from 'vitest'
import { assertConfigBounds, Config } from '../src/config.ts'
import type { TaoluGeoDatasetConfig } from '../src/types.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'

/** The configuration the deployment rows carry, which activation must accept. */
const PRESET: TaoluGeoDatasetConfig = {
  libraryPath: 'D:/geo/datasets.jsonl',
  maxLibraryBytes: 201_326_592,
  maxRecords: 200_000,
  maxTerms: 8,
  maxTermChars: 64,
  maxMatches: 50,
  cacheTtlMs: 3_600_000,
}

/** Every configured numeric bound and the ceiling its own reads depend on. */
const NUMERIC_FIELDS: readonly (readonly [keyof TaoluGeoDatasetConfig, number])[] = [
  ['maxLibraryBytes', CONFIG_CEILINGS.maxLibraryBytes],
  ['maxRecords', CONFIG_CEILINGS.maxRecords],
  ['maxTerms', CONFIG_CEILINGS.maxTerms],
  ['maxTermChars', CONFIG_CEILINGS.maxTermChars],
  ['maxMatches', CONFIG_CEILINGS.maxMatches],
  ['cacheTtlMs', CONFIG_CEILINGS.cacheTtlMs],
]

/** One configuration with a single field replaced. */
function withField(field: keyof TaoluGeoDatasetConfig, value: number | string): TaoluGeoDatasetConfig {
  return { ...PRESET, [field]: value }
}

describe('assertConfigBounds', () => {
  it('accepts the configuration the deployment rows carry', () => {
    expect(() => assertConfigBounds(PRESET)).not.toThrow()
    // The 132,590,397-byte shipped index is under the preset byte bound.
    expect(PRESET.maxLibraryBytes).toBeGreaterThan(132_590_397)
    expect(PRESET.maxRecords).toBeGreaterThan(146_258)
  })

  it('rejects a blank library path by name', () => {
    expect(() => assertConfigBounds(withField('libraryPath', ''))).toThrow(/libraryPath must not be blank/u)
    expect(() => assertConfigBounds(withField('libraryPath', '   '))).toThrow(/libraryPath must not be blank/u)
  })

  it('accepts every numeric bound at exactly its ceiling', () => {
    for (const [field, ceiling] of NUMERIC_FIELDS) {
      expect(() => assertConfigBounds(withField(field, ceiling))).not.toThrow()
    }
  })

  it('rejects every numeric bound one over its ceiling, naming the field and the ceiling', () => {
    for (const [field, ceiling] of NUMERIC_FIELDS) {
      expect(() => assertConfigBounds(withField(field, ceiling + 1)))
        .toThrow(new RegExp(`${field} must be a positive integer no greater than ${String(ceiling)}`, 'u'))
    }
  })

  it('rejects every numeric bound left at zero or non-integral', () => {
    for (const [field, ceiling] of NUMERIC_FIELDS) {
      expect(() => assertConfigBounds(withField(field, 0)))
        .toThrow(new RegExp(`${field} must be a positive integer no greater than ${String(ceiling)}, got 0`, 'u'))
      expect(() => assertConfigBounds(withField(field, 1.5)))
        .toThrow(new RegExp(`${field} must be a positive integer no greater than ${String(ceiling)}, got 1.5`, 'u'))
    }
  })

  it('names every unusable field in one failure', () => {
    expect(() => assertConfigBounds({ ...PRESET, libraryPath: '', maxMatches: 0 })).toThrow(
      /invalid configuration: libraryPath must not be blank; maxMatches must be a positive integer no greater than 200, got 0/u,
    )
  })

  it('keeps the ceilings the preset configuration is admitted by', () => {
    expect(CONFIG_CEILINGS).toMatchObject({
      maxLibraryBytes: 268_435_456,
      maxRecords: 250_000,
      maxTerms: 8,
      maxTermChars: 64,
      maxMatches: 200,
      cacheTtlMs: 86_400_000,
    })
  })
})

describe('Config', () => {
  it('validates the preset configuration and requires every field', () => {
    expect(() => Config(PRESET)).not.toThrow()
    // The declared type already forbids a caller to omit a field, so the payload
    // this asserts on is the one a `cordis.yml` row can still hand the Loader:
    // a partial object asserted to the schema's own input type.
    const incomplete: Partial<TaoluGeoDatasetConfig> = { ...PRESET }
    delete incomplete.cacheTtlMs
    expect(() => Config(incomplete as TaoluGeoDatasetConfig)).toThrow()
  })
})
