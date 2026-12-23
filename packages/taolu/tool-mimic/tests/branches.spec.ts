/**
 * Branch coverage for the defensive surfaces: every parse rejection, every
 * narrowing guard, and the degraded rendering paths the owner modules pin.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cohortDefinitionHash,
  deriveCohortCountVerdict,
  parseCohortDefinitionInput,
  type CohortCode,
} from '../src/contracts.ts'
import { aggregateFunnelRows, parseMimicCohortCountResult, type MimicCohortSourceSnapshot } from '../src/funnel.ts'
import { parseMimicBaselineResult } from '../src/baseline.ts'
import { renderFeasibilityResult } from '../src/result.ts'
import { runFeasibility, type RunFeasibilityDeps } from '../src/tool.ts'
import { buildFieldAvailabilityProbes, decodeFieldAvailability, requiredSourceFields } from '../src/availability.ts'
import { readKnowledgeBaseSnapshot } from '../src/knowledge-base.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { buildDefinition, codedCriterion, DEFAULT_IDENTITIES } from './helpers.ts'
import type { TaoluMimicConfig, TaoluMimicFeasibilityResult } from '../src/types.ts'

describe('cohort definition rejections', () => {
  const base = buildDefinition()

  /** @returns one rejection case per defensive branch of the parser. */
  function cases(): Array<[name: string, value: unknown]> {
    return [
      ['non-object definition', 'sepsis'],
      ['array definition', [base]],
      ['empty id', { ...base, id: '   ' }],
      ['long id', { ...base, id: 'x'.repeat(129) }],
      ['non-string id', { ...base, id: 7 }],
      ['criteria not an array', { ...base, criteria: 'all' }],
      ['criterion not an object', { ...base, criteria: ['sepsis'] }],
      ['criterion id non-string', { ...base, criteria: [{ ...base.criteria[0], id: 3 }] }],
      ['criterion mode invalid', { ...base, criteria: [{ ...base.criteria[0], mode: 'maybe' }] }],
      ['criterion label missing', { ...base, criteria: [{ ...base.criteria[0], label: '' }] }],
      ['criterion codes not an array', { ...base, criteria: [{ ...base.criteria[0], codes: 'A41' }] }],
      ['criterion codes empty', { ...base, criteria: [{ ...base.criteria[0], codes: [] }] }],
      ['criterion codes above the bound', {
        ...base,
        criteria: [{
          ...base.criteria[0],
          codes: Array.from({ length: 129 }, () => ({ system: 'icd10', code: 'A41', label: 'S', version: 'v' })),
        }],
      }],
      ['code not an object', { ...base, criteria: [{ ...base.criteria[0], codes: ['A41'] }] }],
      ['code label non-string', {
        ...base,
        criteria: [{ ...base.criteria[0], codes: [{ system: 'icd10', code: 'A41', label: 9, version: 'v' }] }],
      }],
      ['age min non-integer', { ...base, criteria: [{ kind: 'age', id: 'a', min: 1.5, max: 2 }] }],
      ['age min above the ceiling', { ...base, criteria: [{ kind: 'age', id: 'a', min: 121, max: 121 }] }],
      ['age min below the floor', { ...base, criteria: [{ kind: 'age', id: 'a', min: -1, max: 0 }] }],
      ['first admission value non-boolean', { ...base, criteria: [{ kind: 'first_admission', id: 'f', value: 'yes' }] }],
      ['hours non-finite', { ...base, criteria: [{ kind: 'min_admission_hours', id: 'h', hours: Number.NaN }] }],
      ['hours above the bound', { ...base, criteria: [{ kind: 'min_admission_hours', id: 'h', hours: 24 * 365 + 1 }] }],
      ['hours negative', { ...base, criteria: [{ kind: 'min_admission_hours', id: 'h', hours: -1 }] }],
    ]
  }

  for (const [name, value] of cases()) {
    it(`rejects: ${name}`, () => {
      expect(() => parseCohortDefinitionInput(value)).toThrow(TaoluMimicError)
    })
  }

  it('resolves hash tie-breaks through the full code comparison order', () => {
    const definitions: CohortCode[] = [
      { system: 'icd10', code: 'A41', label: 'Sepsis', version: 'v2' },
      { system: 'icd10', code: 'A41', label: 'Sepsis', version: 'v1' },
      { system: 'icd10', code: 'A41', label: 'aSepsis', version: 'v1' },
      { system: 'icd9', code: 'A41', label: 'aSepsis', version: 'v1' },
    ]
    const hashes = definitions.map(code => cohortDefinitionHash(buildDefinition({
      criteria: [{ ...codedCriterion(), codes: [code] }],
    })))
    expect(new Set(hashes).size).toBe(hashes.length)
  })
})

describe('funnel narrowing rejections', () => {
  const source: MimicCohortSourceSnapshot = { id: 's', locator: 'l', version: 'v' }

  /** @returns a valid observed result shell for mutation. */
  function observed(): Record<string, unknown> {
    return {
      source,
      observedAt: '2026-02-11T08:00:00.000Z',
      funnel: [
        { criterionId: 'base_population', label: 'Hospital population', executed: true, count: 100, excluded: 0 },
        { criterionId: 'sepsis', label: 'Sepsis', executed: true, count: 80, excluded: 20 },
      ],
      finalCount: 80,
      definitionHash: 'h',
    }
  }

  it('rejects an invalid timestamp', () => {
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), {
      ...observed(),
      observedAt: 'yesterday',
    })).toThrow(TaoluMimicError)
  })

  it('rejects a negative final count', () => {
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), {
      ...observed(),
      finalCount: -1,
    })).toThrow(TaoluMimicError)
  })

  it('rejects an empty source id and a missing definition hash', () => {
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), {
      ...observed(),
      source: { id: ' ', locator: 'l', version: 'v' },
    })).toThrow(TaoluMimicError)
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), {
      ...observed(),
      definitionHash: '',
    })).toThrow(TaoluMimicError)
  })

  it('rejects a first step whose exclusion is not zero', () => {
    const value = observed()
    ;(value.funnel as Record<string, unknown>[])[0]!.excluded = 5
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), value))
      .toThrow(TaoluMimicError)
  })

  it('rejects an executed step following an unexecuted one', () => {
    const value = observed()
    ;(value.funnel as Record<string, unknown>[])[0] = {
      criterionId: 'base_population',
      label: 'Hospital population',
      executed: false,
    }
    expect(() => parseMimicCohortCountResult(buildDefinition({ criteria: [buildDefinition().criteria[0]!] }), value))
      .toThrow(TaoluMimicError)
  })

  it('rejects non-object and miskeyed aggregate rows', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), ['zero'])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [null])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [{ step: 0, count: 1 }])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [{ step_index: 0, cohort_count: 1.5 }])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [{ step_index: 0, cohort_count: '12x' }])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [{ step_index: -1, cohort_count: '1' }])).toThrow(TaoluMimicError)
  })
})

describe('baseline narrowing rejections', () => {
  const SETTINGS = { outcome: 'hospital_mortality' as const, covariates: [] }
  const HASH = 'h'.repeat(64)

  /** @returns a minimal valid baseline result shell. */
  function baseline(): Record<string, unknown> {
    return {
      source: { id: 's', locator: 'l', version: 'v' },
      observedAt: '2026-02-11T09:00:00.000Z',
      definitionHash: HASH,
      outcome: 'hospital_mortality',
      variables: [{
        variableId: 'exposure',
        totalCount: 100,
        nonmissingCount: 90,
        eventTotalCount: 100,
        eventNonmissingCount: 90,
      }],
    }
  }

  it('rejects a variable whose totals disagree with the cohort size', () => {
    const value = baseline()
    ;(value.variables as Record<string, unknown>[])[0]!.totalCount = 99
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, value)).toThrow(TaoluMimicError)
  })

  it('rejects a variable missing a mandatory count', () => {
    const value = baseline()
    delete (value.variables as Record<string, unknown>[])[0]!.nonmissingCount
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, value)).toThrow(TaoluMimicError)
  })

  it('rejects an envelope with an unexpected key and a malformed source block', () => {
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, { ...baseline(), extra: 1 })).toThrow(TaoluMimicError)
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, { ...baseline(), source: { id: 's' } })).toThrow(TaoluMimicError)
  })

  it('rejects a non-object variable', () => {
    const value = baseline()
    ;(value as { variables: unknown[] }).variables = ['exposure']
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, value)).toThrow(TaoluMimicError)
  })
})

describe('degraded and boundary rendering', () => {
  const config: TaoluMimicConfig = {
    connectionEnvPrefix: 'MIMIC_PG',
    sourceId: 's',
    sourceLocator: 'l',
    sourceVersion: 'MIMIC-IV 3.0',
    icdCodesPath: 'icd.json',
    sqlTemplateDir: 'sql',
    sslMode: 'disable',
    connectTimeoutMs: 1_000,
    statementTimeoutMs: 1_000,
    maxConcurrentCalls: 1,
    maxIcdCodesBytes: 1_024,
    maxIcdDiseaseNames: 4,
    maxSqlTemplateFiles: 4,
    maxSqlTemplateBytes: 1_024,
  }

  /** @returns dependency stubs whose probe answers are scripted. */
  function makeDeps(availability: (values: readonly unknown[]) => string): { deps: RunFeasibilityDeps; aborter: AbortController } {
    const aborter = new AbortController()
    let calls = 0
    const stubDeps: RunFeasibilityDeps = {
      config,
      env: {
        MIMIC_PG_HOST: 'db',
        MIMIC_PG_PORT: '5432',
        MIMIC_PG_USER: 'ro',
        MIMIC_PG_PASSWORD: 'pw',
        MIMIC_PG_DATABASE: 'db',
      },
      readKnowledgeBase: async () => ({
        entries: [],
        icdDiseaseNames: [],
        icdDiseaseNamesTruncated: false,
        icdCodeEntryCount: 0,
      }),
      withSource: async (_connection, signal, body) => await body({
        async query(text, values) {
          if (signal.aborted) throw new DOMException('aborted', 'AbortError')
          calls += 1
          if (text.includes('set_config') || text.startsWith('BEGIN')) return []
          if (text.includes('information_schema') || text.includes('to_regclass')) {
            if (calls === 3) aborter.abort()
            return [{ present: availability(values) }]
          }
          if (text.startsWith('WITH')) return [{ step_index: 0, cohort_count: '5000' }]
          return []
        },
        async close(): Promise<void> {},
      }),
      now: () => new Date('2026-02-11T08:00:00.000Z'),
    }
    return { deps: stubDeps, aborter }
  }

  it('reports an ICU base population and the truncated knowledge-base note', async () => {
    const { deps } = makeDeps(() => '1')
    const result = await runFeasibility({
      cohortId: 'icu-001',
      basePopulation: 'icu',
      criteria: [],
    }, deps, new AbortController().signal) as TaoluMimicFeasibilityResult & { knowledgeBase: { icdDiseaseNamesTruncated: boolean } }
    result.knowledgeBase.icdDiseaseNamesTruncated = true
    const text = renderFeasibilityResult(result)
    expect(text).toContain('ICU population')
    expect(text).toContain('已截断')
  })

  it('degrades an ICU run when its stay table is missing', async () => {
    const { deps } = makeDeps(values => (values as string[]).some(value => value === 'icustays') ? '0' : '1')
    const result = await runFeasibility({
      cohortId: 'icu-002',
      basePopulation: 'icu',
      criteria: [],
    }, deps, new AbortController().signal)
    expect(result.status).toBe('incomplete_source')
    expect(result.funnel[0]).toMatchObject({ criterionId: 'base_population', label: 'ICU population', executed: false })
  })

  it('renders a result without limitations', () => {
    const text = renderFeasibilityResult({
      provenance: {
        sourceId: 's', query: 'x', queriedAt: '2026-02-11T08:00:00.000Z',
        dataVersion: 'v', toolName: 'taolu_mimic_cohort_feasibility',
      },
      status: 'observed',
      metaVersion: 1,
      tool: 'taolu_mimic_cohort_feasibility',
      conclusion: 'c',
      limitations: [],
      cohortId: 'x',
      basePopulation: 'hospital',
      definitionHash: 'h',
      source: { id: 's', locator: 'l', version: 'v' },
      knowledgeBase: { entries: [], icdDiseaseNames: [], icdDiseaseNamesTruncated: false, icdCodeEntryCount: 0 },
      fieldAvailability: [],
      funnel: [],
      finalCount: 0,
      verdict: 'not_met',
      threshold: { operator: 'gt', value: 1000 },
      observedAt: '2026-02-11T08:00:00.000Z',
    })
    expect(text).not.toContain('限制与边界')
  })

  it('degrades on a table-level missing field, naming it without a column', async () => {
    const { deps } = makeDeps(values => values.length === 1 ? '0' : '1')
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: [],
    }, deps, new AbortController().signal)
    expect(result.status).toBe('incomplete_source')
    expect(result.conclusion).toContain('mimiciv_hosp.admissions')
    expect(result.fieldAvailability.find(field => field.column === null)).toMatchObject({ available: false })
  })

  it('reports cancellation when the caller aborts during the probe sequence', async () => {
    const { deps, aborter } = makeDeps(() => '1')
    await expect(runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, aborter.signal)).rejects.toBeInstanceOf(DOMException)
  })

  it('never turns a rejected count into a met verdict', () => {
    expect(deriveCohortCountVerdict(-0.5).verdict).toBe('unable_to_determine')
  })
})

describe('remaining narrowing branches', () => {
  it('rejects codes outside the icd9/icd10 systems', () => {
    // The invalid system crosses as the raw input the parser must reject.
    expect(() => parseCohortDefinitionInput({
      ...buildDefinition(),
      criteria: [{
        kind: 'diagnosis',
        id: 'd',
        mode: 'include',
        label: 'D',
        codes: [{ system: 'icd11', code: 'A41', label: 'S', version: 'v' }],
      }],
    })).toThrow(TaoluMimicError)
  })

  it('resolves hash tie-breaks through the full comparison chain inside one criterion', () => {
    const codes: CohortCode[] = [
      { system: 'icd10', code: 'A41', label: 'B', version: 'v' },
      { system: 'icd10', code: 'A41', label: 'A', version: 'v' },
      { system: 'icd10', code: 'A40', label: 'Z', version: 'v' },
      { system: 'icd10', code: 'A42', label: 'L', version: 'v2' },
      { system: 'icd10', code: 'A42', label: 'L', version: 'v1' },
    ]
    const definition = buildDefinition({ criteria: [{ ...codedCriterion(), codes }] })
    const hash = cohortDefinitionHash(definition)
    expect(cohortDefinitionHash(definition)).toBe(hash)
    const sorted = [...codes].sort((left, right) =>
      left.system.localeCompare(right.system)
      || left.code.localeCompare(right.code)
      || left.version.localeCompare(right.version)
      || left.label.localeCompare(right.label))
    const canonical = buildDefinition({ criteria: [{ ...codedCriterion(), codes: sorted }] })
    expect(cohortDefinitionHash(canonical)).toBe(hash)
  })

  it('rejects unreadable aggregate cells in every shape', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [
      { step_index: 0, cohort_count: null },
    ])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [
      { step_index: 0, cohort_count: '99999999999999999999' },
    ])).toThrow(TaoluMimicError)
  })

  it('rejects a non-object observed result', () => {
    expect(() => parseMimicCohortCountResult(buildDefinition(), 'observed')).toThrow(TaoluMimicError)
  })

  it('rejects a probe row that is itself an array', () => {
    const probe = buildFieldAvailabilityProbes(requiredSourceFields(buildDefinition()))[1]!
    expect(() => decodeFieldAvailability(probe, [[{ present: '1' }]])).toThrow(TaoluMimicError)
  })

  it('rejects baseline envelopes that are not objects and non-finite statistics', () => {
    const HASH = 'h'.repeat(64)
    const SETTINGS = { outcome: 'hospital_mortality' as const, covariates: [] }
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, 'baseline')).toThrow(TaoluMimicError)
    const nonFinite = {
      source: { id: 's', locator: 'l', version: 'v' },
      observedAt: '2026-02-11T09:00:00.000Z',
      definitionHash: HASH,
      outcome: 'hospital_mortality',
      variables: [{
        variableId: 'exposure',
        totalCount: 100,
        nonmissingCount: 90,
        eventTotalCount: 100,
        eventNonmissingCount: 90,
        mean: Number.NaN,
      }],
    }
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, nonFinite)).toThrow(TaoluMimicError)
  })

  it('rejects baseline variables whose totals disagree across the variable list', () => {
    const HASH = 'h'.repeat(64)
    const SETTINGS = { outcome: 'hospital_mortality' as const, covariates: ['age'] }
    const mismatched = {
      source: { id: 's', locator: 'l', version: 'v' },
      observedAt: '2026-02-11T09:00:00.000Z',
      definitionHash: HASH,
      outcome: 'hospital_mortality',
      variables: [
        {
          variableId: 'exposure',
          totalCount: 100,
          nonmissingCount: 90,
          eventTotalCount: 100,
          eventNonmissingCount: 90,
        },
        {
          variableId: 'age',
          totalCount: 200,
          nonmissingCount: 190,
          eventTotalCount: 200,
          eventNonmissingCount: 190,
        },
      ],
    }
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, mismatched)).toThrow(TaoluMimicError)
  })

  it('rejects every malformed ICD knowledge-base shape', async () => {
    const malformed = [
      '{"a":1}',
      '["x"]',
      '[{"icd_codes":[]}]',
      '[{"disease_name":"","icd_codes":[]}]',
      '[{"disease_name":"x","icd_codes":["c"]}]',
      '[{"disease_name":"x","icd_codes":[{"code":""}]}]',
    ]
    for (const icd of malformed) {
      const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mimic-kb-bad-'))
      try {
        const templateDir = join(root, 'sql')
        await mkdir(templateDir)
        const icdPath = join(root, 'icd_codes.json')
        await writeFile(icdPath, icd)
        await writeFile(join(templateDir, 'a.sql'), 'SELECT 1;')
        await expect(readKnowledgeBaseSnapshot({
          icdCodesPath: icdPath,
          sqlTemplateDir: templateDir,
          maxIcdCodesBytes: 65_536,
          maxIcdDiseaseNames: 8,
          maxSqlTemplateFiles: 8,
          maxSqlTemplateBytes: 65_536,
        })).rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  })
})
