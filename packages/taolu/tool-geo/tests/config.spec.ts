/**
 * The configuration boundary: the schema a deployment's row is validated
 * against, the fact that no field carries a default, and the activation check
 * that rejects a bound no reader could honour.
 */

import { describe, expect, it } from 'vitest'
import { Config, assertConfigBounds } from '../src/config.ts'
import type { TaoluGeoConfig } from '../src/types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from '../src/wire.ts'
import { geoConfig } from './fixtures/stub.ts'

/** A complete row a deployment could write: every bound stated. */
const FULL_ROW: Record<string, unknown> = {
  ncbiEmail: 'geo@example.org',
  requestTimeoutMs: 15000,
  cacheTtlMs: 604_800_000,
  maxSamples: 5000,
  maxMatrixBytes: 33_554_432,
  userAgent: 'GEO-Dataset-Search',
}

/**
 * Validate one deployment row through the plugin's schema.
 * @param row - the configured fields.
 * @returns the validated row.
 */
function parseRow(row: Record<string, unknown>): Record<string, unknown> {
  return Config(row as unknown as TaoluGeoConfig) as unknown as Record<string, unknown>
}

describe('config schema', () => {
  it('accepts a complete row and defaults only the gateway fields', () => {
    const parsed = parseRow(FULL_ROW)
    // The dual-mode fields are the only defaulted ones: '' keeps local mode
    // and 90000 ms is the gateway request budget.
    expect(parsed).toEqual({ ...FULL_ROW, gatewayUrl: '', gatewayRequestTimeoutMs: 90_000 })
  })

  it('refuses a row that omits any field', () => {
    for (const field of Object.keys(FULL_ROW)) {
      const { [field]: _removed, ...without } = { ...FULL_ROW }
      expect(() => parseRow(without)).toThrow(new RegExp(field, 'u'))
    }
  })
})

describe('activation bounds', () => {
  it('accepts a configuration inside every ceiling', () => {
    expect(() => assertConfigBounds(geoConfig())).not.toThrow()
    expect(() => assertConfigBounds(geoConfig({
      requestTimeoutMs: CONFIG_CEILINGS.requestTimeoutMs,
      cacheTtlMs: CONFIG_CEILINGS.cacheTtlMs,
      maxSamples: CONFIG_CEILINGS.maxSamples,
      maxMatrixBytes: CONFIG_CEILINGS.maxMatrixBytes,
    }))).not.toThrow()
  })

  it('rejects a bound that could not produce a readable request', () => {
    expect(() => assertConfigBounds(geoConfig({ requestTimeoutMs: 0 })))
      .toThrow(/requestTimeoutMs must be a positive integer, got 0/)
    expect(() => assertConfigBounds(geoConfig({ maxSamples: 1.5 })))
      .toThrow(/maxSamples must be a positive integer/)
    expect(() => assertConfigBounds(geoConfig({ cacheTtlMs: -1 })))
      .toThrow(/cacheTtlMs must be a positive integer, got -1/)
  })

  it('rejects a bound wider than the reader enforces', () => {
    expect(() => assertConfigBounds(geoConfig({ requestTimeoutMs: CONFIG_CEILINGS.requestTimeoutMs + 1 })))
      .toThrow(new RegExp(`requestTimeoutMs must not exceed ${String(CONFIG_CEILINGS.requestTimeoutMs)}`, 'u'))
    expect(() => assertConfigBounds(geoConfig({ maxSamples: WIRE_BOUNDS.samples + 1 })))
      .toThrow(new RegExp(`maxSamples must not exceed ${String(WIRE_BOUNDS.samples)}`, 'u'))
    expect(() => assertConfigBounds(geoConfig({ maxMatrixBytes: CONFIG_CEILINGS.maxMatrixBytes + 1 })))
      .toThrow(/maxMatrixBytes must not exceed/)
    expect(() => assertConfigBounds(geoConfig({ cacheTtlMs: CONFIG_CEILINGS.cacheTtlMs + 1 })))
      .toThrow(/cacheTtlMs must not exceed/)
  })

  it('rejects a contact address the source cannot identify', () => {
    expect(() => assertConfigBounds(geoConfig({ ncbiEmail: 'not-an-address' })))
      .toThrow(/ncbiEmail must be a contact address/)
    expect(() => assertConfigBounds(geoConfig({ ncbiEmail: '' })))
      .toThrow(/ncbiEmail must be a contact address/)
  })

  it('rejects a user-agent that is blank, newline-carrying, or oversized', () => {
    expect(() => assertConfigBounds(geoConfig({ userAgent: '   ' }))).toThrow(/userAgent must not be blank/)
    expect(() => assertConfigBounds(geoConfig({ userAgent: 'agent\nX-Evil: 1' })))
      .toThrow(/userAgent must not carry a newline/)
    expect(() => assertConfigBounds(geoConfig({ userAgent: 'a'.repeat(129) })))
      .toThrow(/userAgent must be at most 128 characters, got 129/)
  })

  it('names every problem it found in one message', () => {
    const bad = geoConfig({ maxSamples: 0, ncbiEmail: 'x', userAgent: '' })
    const expected = 'dsh-tool-geo: invalid configuration: maxSamples must be a positive integer, got 0'
      + '; ncbiEmail must be a contact address[^;]*; userAgent must not be blank'
    expect(() => assertConfigBounds(bad)).toThrow(new RegExp(expected, 'u'))
  })
})
