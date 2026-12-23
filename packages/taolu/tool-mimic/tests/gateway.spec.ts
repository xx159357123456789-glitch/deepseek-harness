/**
 * Gateway-mode behavior: a non-empty `gatewayUrl` sends the cohort definition
 * to `{gatewayUrl}/api/mimic/check` and maps every non-200 answer to one
 * stable failure; an empty `gatewayUrl` never touches the network.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { runFeasibility } from '../src/tool.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { buildDefinition, DEFAULT_COUNT_ROWS, DEFAULT_IDENTITIES } from './helpers.ts'
import type { KnowledgeBaseSnapshot } from '../src/knowledge-base.ts'
import type { TaoluMimicConfig, TaoluMimicFeasibilityResult } from '../src/types.ts'

const BASE_CONFIG: TaoluMimicConfig = {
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
}

const REMOTE_CONFIG: TaoluMimicConfig = {
  ...BASE_CONFIG,
  gatewayUrl: 'http://192.168.90.77:3180',
  gatewayRequestTimeoutMs: 5_000,
}

/** Deps whose local readers throw: remote mode must never reach them. */
function remoteDeps(config: TaoluMimicConfig): Parameters<typeof runFeasibility>[1] {
  return {
    config,
    env: {},
    readKnowledgeBase: async () => {
      throw new Error('remote mode must not read the local knowledge base')
    },
    withSource: async () => {
      throw new Error('remote mode must not open a local source')
    },
    now: () => new Date('2026-02-11T08:00:00.000Z'),
  }
}

/** @returns the tool arguments carrying the default definition. */
function defaultArgs(): Parameters<typeof runFeasibility>[0] {
  return {
    cohortId: 'cohort-001',
    basePopulation: 'hospital',
    criteria: buildDefinition().criteria,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runFeasibility in gateway mode', () => {
  it('POSTs the cohort definition to the gateway check endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, gatewayResult()))
    vi.stubGlobal('fetch', fetchMock)
    await runFeasibility(defaultArgs(), remoteDeps(REMOTE_CONFIG), new AbortController().signal)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://192.168.90.77:3180/api/mimic/check')
    expect(init.method).toBe('POST')
    const definition = buildDefinition()
    expect(JSON.parse(init.body as string)).toEqual({
      id: 'cohort-001',
      basePopulation: definition.basePopulation,
      criteria: definition.criteria,
    })
  })

  it('returns the 200 body as the settled result', async () => {
    const result = gatewayResult()
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, result)))
    const settled = await runFeasibility(defaultArgs(), remoteDeps(REMOTE_CONFIG), new AbortController().signal)
    expect(settled).toEqual(result)
  })

  it('maps a 503 DB_NOT_CONFIGURED answer to GATEWAY_ERROR carrying the gateway code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(503, {
      error: 'PostgreSQL connection not configured in gateway',
      code: 'DB_NOT_CONFIGURED',
    })))
    await expect(runFeasibility(defaultArgs(), remoteDeps(REMOTE_CONFIG), new AbortController().signal))
      .rejects.toMatchObject({
        code: 'GATEWAY_ERROR',
        message: 'DB_NOT_CONFIGURED: PostgreSQL connection not configured in gateway',
      })
  })

  it('maps a 501 DB_NOT_WIRED answer to GATEWAY_ERROR carrying the gateway code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(501, {
      error: 'MIMIC PostgreSQL is configured but this gateway build does not include the database read path yet',
      code: 'DB_NOT_WIRED',
    })))
    await expect(runFeasibility(defaultArgs(), remoteDeps(REMOTE_CONFIG), new AbortController().signal))
      .rejects.toMatchObject({
        code: 'GATEWAY_ERROR',
        message: 'DB_NOT_WIRED: MIMIC PostgreSQL is configured but this gateway build does not include the database read path yet',
      })
  })

  it('maps a network failure to GATEWAY_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    try {
      await runFeasibility(defaultArgs(), remoteDeps(REMOTE_CONFIG), new AbortController().signal)
      expect.unreachable('a network failure must settle as GATEWAY_ERROR')
    } catch (error) {
      expect(error).toBeInstanceOf(TaoluMimicError)
      expect((error as TaoluMimicError).code).toBe('GATEWAY_ERROR')
      expect((error as TaoluMimicError).message).toContain('fetch failed')
    }
  })
})

describe('runFeasibility in local mode', () => {
  it('never touches the network and answers from the local source', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('local mode must not call fetch')
    }))
    const snapshot: KnowledgeBaseSnapshot = {
      entries: [{ kind: 'icd_codes', name: 'icd_codes.json', sha256: 'a'.repeat(64), bytes: 1_024 }],
      icdDiseaseNames: ['肺癌 (Lung Cancer)'],
      icdDiseaseNamesTruncated: false,
      icdCodeEntryCount: 12,
    }
    const result = await runFeasibility(defaultArgs(), {
      config: BASE_CONFIG,
      env: {
        MIMIC_PG_HOST: 'db.internal',
        MIMIC_PG_PORT: '5432',
        MIMIC_PG_USER: 'mimic_ro',
        MIMIC_PG_PASSWORD: 'secret',
        MIMIC_PG_DATABASE: 'mimiciv',
      },
      readKnowledgeBase: async () => snapshot,
      withSource: async (_connection, _signal, body) => await body({
        async query(text: string) {
          if (text.includes('information_schema') || text.includes('to_regclass')) return [{ present: '1' }]
          if (text.startsWith('WITH')) return [...DEFAULT_COUNT_ROWS]
          return []
        },
        async close(): Promise<void> {},
      }),
      now: () => new Date('2026-02-11T08:00:00.000Z'),
    }, new AbortController().signal)
    expect(result.status).toBe('observed')
    expect(result.finalCount).toBe(120_000)
    expect(result.funnel.map(step => step.criterionId)).toEqual(DEFAULT_IDENTITIES.map(identity => identity.criterionId))
  })
})

/** @returns a `Response` carrying `body` as JSON with the given status. */
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** @returns one settled gateway check result. */
function gatewayResult(): TaoluMimicFeasibilityResult {
  return {
    provenance: {
      sourceId: 'mimic-server', query: 'cohort-001', queriedAt: '2026-02-11T08:00:00.000Z',
      dataVersion: 'MIMIC-IV 3.0', toolName: 'taolu_mimic_cohort_feasibility',
    },
    status: 'observed',
    metaVersion: 1,
    tool: 'taolu_mimic_cohort_feasibility',
    conclusion: '网关返回的结论。',
    limitations: ['漏斗计数不等于合格样本量。'],
    cohortId: 'cohort-001',
    basePopulation: 'hospital',
    definitionHash: 'a'.repeat(64),
    source: { id: 'mimic-server', locator: 'mimic://gateway', version: 'MIMIC-IV 3.0' },
    knowledgeBase: {
      entries: [{ kind: 'icd_codes', name: 'icd_codes.json', sha256: 'b'.repeat(64), bytes: 1_024 }],
      icdDiseaseNames: ['肺癌 (Lung Cancer)'],
      icdDiseaseNamesTruncated: false,
      icdCodeEntryCount: 12,
    },
    fieldAvailability: [],
    funnel: DEFAULT_IDENTITIES.map((identity, index) => ({
      criterionId: identity.criterionId,
      label: identity.label,
      executed: true,
      count: Number(DEFAULT_COUNT_ROWS[index]?.cohort_count ?? 0),
      excluded: 0,
    })),
    finalCount: 120_000,
    verdict: 'met',
    threshold: { operator: 'gt', value: 1000 },
    observedAt: '2026-02-11T08:00:00.000Z',
  }
}
