import { describe, expect, it } from 'vitest'
import { Config, assertKnownConnectors } from '../src/config.ts'
import { DEFAULT_CONNECTORS } from '../src/constants.ts'

describe('Config', () => {
  it('defaults to all twenty connectors and a bounded timeout', () => {
    const config = Config()
    expect(config.enabledConnectors).toEqual([...DEFAULT_CONNECTORS])
    expect(config.requestTimeoutMs).toBe(120000)
  })

  it('accepts a narrowed connector list', () => {
    const config = Config({ ...Config(), enabledConnectors: ['pubmed'] })
    expect(config.enabledConnectors).toEqual(['pubmed'])
  })
})

describe('assertKnownConnectors', () => {
  it('fails loud on an unknown id', () => {
    expect(() => assertKnownConnectors({ enabledConnectors: ['pubmed', 'fantasy-db'], requestTimeoutMs: 1 }))
      .toThrow(/"fantasy-db"/)
  })

  it('accepts every default connector', () => {
    expect(() => assertKnownConnectors({ enabledConnectors: [...DEFAULT_CONNECTORS], requestTimeoutMs: 1 }))
      .not.toThrow()
  })
})
