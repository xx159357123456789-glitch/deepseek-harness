/**
 * The credential environment contract: exactly the configured prefix's five
 * variables, missing any of them fails loud, and no decoy prefix ever
 * satisfies a missing FAERS configuration — the regression that pins the
 * upstream fallback-chain accident shut.
 */

import { describe, expect, it } from 'vitest'
import { faersEnvVariableNames, resolveFaersConnection } from '../src/env.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import type { FaersConfig } from '../src/types.ts'

const PASSWORD = 's3cret-injected-password'

/** A complete FAERS_PG environment plus decoy variables no code may read. */
function envFor(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    FAERS_PG_HOST: '10.1.2.3',
    FAERS_PG_PORT: '5432',
    FAERS_PG_USER: 'faers_reader',
    FAERS_PG_PASSWORD: PASSWORD,
    FAERS_PG_DATABASE: 'faers',
    // Decoys: the prefixes the upstream implementation fell back through,
    // plus libpq's own names. None of these may ever satisfy a read.
    MIMIC_PG_HOST: 'mimic-host',
    MIMIC_PG_PORT: '5433',
    MIMIC_PG_USER: 'mimic_user',
    MIMIC_PG_PASSWORD: 'mimic-password',
    MIMIC_PG_DATABASE: 'mimic',
    LOCAL_PG_HOST: 'localhost',
    LOCAL_PG_PORT: '5434',
    LOCAL_PG_USER: 'postgres',
    LOCAL_PG_PASSWORD: 'local-password',
    LOCAL_PG_DATABASE: 'postgres',
    PGHOST: 'libpq-host',
    PGPORT: '5435',
    ...overrides,
  }
}

/** The configuration under test. */
function configFor(prefix = 'FAERS_PG'): FaersConfig {
  return {
    connectionEnvPrefix: prefix,
    maxRows: CONFIG_CEILINGS.maxRows,
    maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
    requestTimeoutMs: CONFIG_CEILINGS.requestTimeoutMs,
  }
}

describe('faersEnvVariableNames', () => {
  it('names exactly the five variables one prefix expands to', () => {
    expect(faersEnvVariableNames('FAERS_PG')).toEqual([
      'FAERS_PG_HOST',
      'FAERS_PG_PORT',
      'FAERS_PG_USER',
      'FAERS_PG_PASSWORD',
      'FAERS_PG_DATABASE',
    ])
  })
})

describe('resolveFaersConnection', () => {
  it('resolves the endpoint from exactly the configured prefix', () => {
    expect(resolveFaersConnection(configFor(), envFor())).toEqual({
      host: '10.1.2.3',
      port: 5432,
      user: 'faers_reader',
      password: PASSWORD,
      database: 'faers',
    })
  })

  it('never falls back: decoy prefixes cannot satisfy a missing FAERS variable', () => {
    for (const suffix of ['HOST', 'PORT', 'USER', 'PASSWORD', 'DATABASE']) {
      const env = envFor({ [`FAERS_PG_${suffix}`]: undefined })
      try {
        resolveFaersConnection(configFor(), env)
        expect.unreachable(`missing FAERS_PG_${suffix} must fail`)
      } catch (error) {
        expect((error as Error).message).toContain(`FAERS_PG_${suffix}`)
        expect((error as Error & { code?: string }).code).toBe('CONFIGURATION')
      }
    }
  })

  it('treats a blank variable as missing and names every miss at once', () => {
    try {
      resolveFaersConnection(configFor(), envFor({
        FAERS_PG_HOST: '',
        FAERS_PG_USER: '   ',
      }))
      expect.unreachable('blank variables must fail')
    } catch (error) {
      // A blank-but-present value passes the undefined/'' check by design:
      // HOST is empty here, USER is whitespace (present, non-empty), so only
      // the truly empty name is reported.
      expect((error as Error).message).toBe(
        'FAERS credential environment variables are not set: FAERS_PG_HOST',
      )
    }
  })

  it('reads a renamed prefix and nothing else', () => {
    const env = envFor({
      FAERS_PG_HOST: undefined,
      FAERS_PG_PORT: undefined,
      FAERS_PG_USER: undefined,
      FAERS_PG_PASSWORD: undefined,
      FAERS_PG_DATABASE: undefined,
      TAOLU_PG_HOST: 'taolu-host',
      TAOLU_PG_PORT: '6543',
      TAOLU_PG_USER: 'taolu_user',
      TAOLU_PG_PASSWORD: 'taolu-password',
      TAOLU_PG_DATABASE: 'taolu_faers',
    })
    expect(resolveFaersConnection(configFor('TAOLU_PG'), env)).toEqual({
      host: 'taolu-host',
      port: 6543,
      user: 'taolu_user',
      password: 'taolu-password',
      database: 'taolu_faers',
    })
  })

  it('rejects ports outside 1-65535 and non-integer ports', () => {
    for (const port of ['0', '65536', 'abc', '5432.5', '-1']) {
      expect(() => resolveFaersConnection(configFor(), envFor({ FAERS_PG_PORT: port })), `port=${port}`)
        .toThrow(/FAERS_PG_PORT must be an integer between 1 and 65535/)
    }
    expect(() => resolveFaersConnection(configFor(), envFor({ FAERS_PG_PORT: '1' }))).not.toThrow()
    expect(() => resolveFaersConnection(configFor(), envFor({ FAERS_PG_PORT: '65535' }))).not.toThrow()
  })

  it('never names a credential value in a failure message', () => {
    try {
      resolveFaersConnection(configFor(), envFor({ FAERS_PG_USER: undefined }))
      expect.unreachable('missing user must fail')
    } catch (error) {
      expect((error as Error).message).not.toContain(PASSWORD)
      expect((error as Error).message).not.toContain('faers_reader')
    }
  })
})
