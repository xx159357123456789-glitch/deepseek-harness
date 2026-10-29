/**
 * The configuration bounds: every field required, every ceiling enforced, and
 * the credential prefix constrained to the environment-variable namespace.
 */

import { describe, expect, it } from 'vitest'
import { assertConfigBounds, withinConfigCeiling } from '../src/config.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import type { FaersConfig } from '../src/types.ts'

/** A configuration at the shipped ceilings. */
function configFor(overrides: Partial<FaersConfig> = {}): FaersConfig {
  return {
    connectionEnvPrefix: 'FAERS_PG',
    maxRows: CONFIG_CEILINGS.maxRows,
    maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
    requestTimeoutMs: CONFIG_CEILINGS.requestTimeoutMs,
    ...overrides,
  }
}

describe('assertConfigBounds', () => {
  it('accepts the shipped ceilings and a valid prefix', () => {
    expect(() => {
      assertConfigBounds(configFor())
    }).not.toThrow()
  })

  it('rejects each numeric bound at zero, negative, and non-integer', () => {
    for (const field of ['maxRows', 'maxQueryChars', 'requestTimeoutMs'] as const) {
      for (const value of [0, -1, 1.5, Number.NaN]) {
        expect(() => {
          assertConfigBounds(configFor({ [field]: value }))
        }, `${field}=${String(value)}`).toThrow(new RegExp(`${field} must be a positive integer|${field} must not exceed`))
      }
    }
  })

  it('rejects each numeric bound above its ceiling and names the ceiling', () => {
    expect(() => {
      assertConfigBounds(configFor({ maxRows: CONFIG_CEILINGS.maxRows + 1 }))
    }).toThrow(/maxRows must not exceed 50/)
    expect(() => {
      assertConfigBounds(configFor({ maxQueryChars: CONFIG_CEILINGS.maxQueryChars + 1 }))
    }).toThrow(/maxQueryChars must not exceed 500/)
    expect(() => {
      assertConfigBounds(configFor({ requestTimeoutMs: CONFIG_CEILINGS.requestTimeoutMs + 1 }))
    }).toThrow(/requestTimeoutMs must not exceed 300000/)
  })

  it('rejects a facet row bound above the wire bound the record validates against', () => {
    // The row-bound ceiling is the wire's per-family facet bound itself: a
    // wider limit produces readings the record validation refuses at call time.
    expect(CONFIG_CEILINGS.maxRows).toBe(50)
    expect(() => {
      assertConfigBounds(configFor({ maxRows: 51 }))
    }).toThrow(/maxRows must not exceed 50/)
    expect(() => {
      assertConfigBounds(configFor({ maxRows: 50 }))
    }).not.toThrow()
  })

  it('rejects an empty, lowercase, over-long, or punctuated prefix', () => {
    expect(() => {
      assertConfigBounds(configFor({ connectionEnvPrefix: '' }))
    }).toThrow(/connectionEnvPrefix must match/)
    expect(() => {
      assertConfigBounds(configFor({ connectionEnvPrefix: 'faers_pg' }))
    }).toThrow(/connectionEnvPrefix must match/)
    expect(() => {
      assertConfigBounds(configFor({ connectionEnvPrefix: 'FAERS-PG' }))
    }).toThrow(/connectionEnvPrefix must match/)
    expect(() => {
      assertConfigBounds(configFor({ connectionEnvPrefix: '9PG' }))
    }).toThrow(/connectionEnvPrefix must match/)
    expect(() => {
      assertConfigBounds(configFor({ connectionEnvPrefix: 'F'.repeat(65) }))
    }).toThrow(/connectionEnvPrefix must match/)
  })

  it('accepts the exact-limit values every ceiling allows', () => {
    expect(() => {
      assertConfigBounds(configFor({
        maxRows: 1,
        maxQueryChars: 1,
        requestTimeoutMs: 1,
      }))
    }).not.toThrow()
  })
})

describe('withinConfigCeiling', () => {
  it('accepts the exact ceiling and rejects one above it', () => {
    expect(withinConfigCeiling('maxRows', CONFIG_CEILINGS.maxRows)).toBe(true)
    expect(withinConfigCeiling('maxRows', CONFIG_CEILINGS.maxRows + 1)).toBe(false)
    expect(withinConfigCeiling('maxQueryChars', CONFIG_CEILINGS.maxQueryChars)).toBe(true)
    expect(withinConfigCeiling('maxQueryChars', CONFIG_CEILINGS.maxQueryChars + 1)).toBe(false)
    expect(withinConfigCeiling('requestTimeoutMs', CONFIG_CEILINGS.requestTimeoutMs)).toBe(true)
    expect(withinConfigCeiling('requestTimeoutMs', CONFIG_CEILINGS.requestTimeoutMs + 1)).toBe(false)
  })

  it('accepts any safe integer for a field without a ceiling', () => {
    expect(withinConfigCeiling('connectionEnvPrefix', 5)).toBe(true)
  })
})
