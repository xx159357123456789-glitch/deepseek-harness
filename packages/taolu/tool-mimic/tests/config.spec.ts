/**
 * Configuration behavior: the required schema, the activation bounds, and the
 * concurrency gate.
 */

import { describe, expect, it } from 'vitest'
import { Config, assertConfigBounds } from '../src/config.ts'
import { MimicCallGate } from '../src/tool.ts'
import { TaoluMimicError } from '../src/errors.ts'
import type { TaoluMimicConfig } from '../src/types.ts'

/** @returns a valid configuration, with the given fields overridden. */
function validConfig(overrides?: Partial<TaoluMimicConfig>): TaoluMimicConfig {
  return {
    connectionEnvPrefix: 'MIMIC_PG',
    sourceId: 'mimic-local',
    sourceLocator: 'mimic://configured-source',
    sourceVersion: 'MIMIC-IV 3.0',
    icdCodesPath: '/srv/taolu/assets/mimic/icd_codes.json',
    sqlTemplateDir: '/srv/taolu/assets/SQL代码',
    sslMode: 'require',
    connectTimeoutMs: 5_000,
    statementTimeoutMs: 30_000,
    maxConcurrentCalls: 2,
    maxIcdCodesBytes: 33_554_432,
    maxIcdDiseaseNames: 256,
    maxSqlTemplateFiles: 32,
    maxSqlTemplateBytes: 1_048_576,
    ...overrides,
  }
}

describe('Config schema', () => {
  it('accepts a full configuration and rejects a missing field', () => {
    expect(Config(validConfig())).toMatchObject({ connectionEnvPrefix: 'MIMIC_PG', sslMode: 'require' })
    const incomplete = validConfig()
    // The deletion is the point: the record view lets the required field go.
    delete (incomplete as unknown as Record<string, unknown>).connectionEnvPrefix
    expect(() => Config(incomplete)).toThrow()
  })
})

describe('assertConfigBounds', () => {
  it('accepts the reference configuration', () => {
    expect(() => {
      assertConfigBounds(validConfig())
    }).not.toThrow()
  })

  it('rejects a mistyped prefix, a blank path, and an unknown ssl mode', () => {
    expect(() => {
      assertConfigBounds(validConfig({ connectionEnvPrefix: 'mimic-pg' }))
    }).toThrow(/connectionEnvPrefix/)
    expect(() => {
      assertConfigBounds(validConfig({ icdCodesPath: '  ' }))
    }).toThrow(/icdCodesPath/)
    expect(() => {
      // The payload deliberately carries a mode outside the declared pair.
      assertConfigBounds({ ...validConfig(), sslMode: 'prefer' } as unknown as TaoluMimicConfig)
    }).toThrow(/sslMode/)
  })

  it('rejects a statement timeout too short to be meaningful and out-of-ceiling bounds', () => {
    expect(() => {
      assertConfigBounds(validConfig({ statementTimeoutMs: 10 }))
    }).toThrow(/statementTimeoutMs/)
    expect(() => {
      assertConfigBounds(validConfig({ maxConcurrentCalls: 5 }))
    }).toThrow(/maxConcurrentCalls/)
    expect(() => {
      assertConfigBounds(validConfig({ maxIcdCodesBytes: 0 }))
    }).toThrow(/maxIcdCodesBytes/)
  })
})

describe('MimicCallGate', () => {
  it('admits runs up to the bound and releases slots on the way out', () => {
    const gate = new MimicCallGate(2)
    gate.acquire()
    gate.acquire()
    expect(() => {
      gate.acquire()
    }).toThrow(TaoluMimicError)
    try {
      gate.acquire()
      expect.unreachable('the gate must reject at capacity')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('SOURCE_UNAVAILABLE')
    }
    gate.release()
    expect(() => {
      gate.acquire()
    }).not.toThrow()
    gate.release()
    gate.release()
  })

  it('never counts below zero after an unbalanced release', () => {
    const gate = new MimicCallGate(1)
    gate.release()
    gate.acquire()
    gate.release()
    gate.release()
    gate.acquire()
    expect(() => {
      gate.acquire()
    }).toThrow(TaoluMimicError)
  })
})
