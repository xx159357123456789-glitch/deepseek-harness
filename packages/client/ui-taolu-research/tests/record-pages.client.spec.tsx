// @vitest-environment jsdom
/**
 * The four record pages the last batch adds — MIMIC, FAERS, Mendelian
 * randomization, and network pharmacology — as a user sees them: the view
 * mapping, the controls with their refusals, the run record's fixed section
 * order, and the panel's read of its projection.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale
 * runtime.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type {
  TaoluFaersPresentedRun, TaoluFaersProjection,
} from '@deepseek-ai/dsh-tool-faers/types'
import type { TaoluMimicPresentedRun, TaoluMimicProjection } from '@deepseek-ai/dsh-tool-mimic/types'
import type { TaoluMrPresentedRun, TaoluMrProjection } from '@deepseek-ai/dsh-tool-mr/types'
import type {
  TaoluNetworkPharmacologyPresentedRun, TaoluNetworkPharmacologyProjection,
} from '@deepseek-ai/dsh-tool-network-pharmacology/types'
import { FaersResearchPanel, FaersWorkspace, composeFaersRequest, type FaersResearchPanelProps } from '../src/client/FaersWorkspace.tsx'
import { MimicResearchPanel, MimicWorkspace, composeMimicRequest, type MimicResearchPanelProps } from '../src/client/MimicWorkspace.tsx'
import { MrResearchPanel, MrWorkspace, composeMrRequest, type MrResearchPanelProps } from '../src/client/MrWorkspace.tsx'
import {
  NetworkPharmacologyResearchPanel, NetworkPharmacologyWorkspace, composeNetworkPharmacologyRequest,
  type NetworkPharmacologyResearchPanelProps,
} from '../src/client/NetworkPharmacologyWorkspace.tsx'
import {
  FAERS_OUTCOME_KEYS, FAERS_SECTION_KEYS, FAERS_STATUS_KEYS, faersFiltersSummary, faersSectionCsv, faersStatusDetailKey,
  faersViewOf, presentedFaersStatusOf,
} from '../src/client/faers-view.ts'
import {
  MIMIC_STATUS_KEYS, mimicStatusDetailKey, mimicViewOf, presentedMimicStatusOf,
} from '../src/client/mimic-view.ts'
import { MR_STATUS_KEYS, mrStatusDetailKey, mrViewOf, presentedMrStatusOf } from '../src/client/mr-view.ts'
import {
  NETPHARM_STATUS_KEYS, networkPharmacologyStatusDetailKey, networkPharmacologyViewOf,
  presentedNetworkPharmacologyStatusOf,
} from '../src/client/netpharm-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

/** One settled MIMIC envelope. */
function mimicMeta(overrides: Partial<TaoluMimicPresentedRun['result'] & object> = {}) {
  return {
    status: 'observed' as const,
    metaVersion: 1 as const,
    tool: 'taolu_mimic_cohort_feasibility' as const,
    cohortId: 'sepsis-icu',
    basePopulation: 'icu' as const,
    conclusion: '最终 1234 例，超过 1000，判定为可行。',
    source: { id: 'mimic-local', locator: 'mimic://configured', version: 'MIMIC-IV 3.0' },
    observedAt: '2026-01-01T00:00:00.000Z',
    funnel: [
      { criterionId: 'base_population', label: 'ICU population', executed: true as const, count: 5000, excluded: 0 },
      { criterionId: 'sepsis', label: '脓毒症', executed: false as const },
    ],
    finalCount: 1234,
    verdict: 'met' as const,
    threshold: { operator: 'gt' as const, value: 1000 as const },
    limitations: ['漏斗计数不等于合格样本量。'],
    ...overrides,
  }
}

/** One projected MIMIC run. */
function mimicRun(overrides: Partial<TaoluMimicPresentedRun> = {}): TaoluMimicPresentedRun {
  return {
    callId: 'call-1',
    input: { cohortId: 'sepsis-icu', basePopulation: 'icu', criteriaCount: 2 },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    result: mimicMeta(),
    ...overrides,
  }
}

/** One `taoluMimic` projection value. */
function mimicProjection(latest: TaoluMimicPresentedRun | null): TaoluMimicProjection {
  return { tool: 'taolu_mimic_cohort_feasibility', metaVersion: 1, latest, pending: 0, settled: latest === null ? 0 : 1 }
}

/** One settled FAERS record. */
function faersRecord() {
  return {
    tool: 'taolu_faers_signal_precheck' as const,
    metaVersion: 1 as const,
    engine: 'faers-postgres' as const,
    mode: 'drug' as const,
    provenance: {
      sourceId: 'faers-postgres', query: 'aspirin', queriedAt: '2026-01-01T00:00:00Z',
      dataVersion: '17.4', toolName: 'taolu_faers_signal_precheck',
    },
    query: 'aspirin',
    outcome: 'completed' as const,
    matchedReportCount: 42,
    sections: [{ kind: 'reaction_pt' as const, buckets: [{ label: 'Nausea', reportCount: 12 }] }],
    source: { id: 'faers-postgres', locator: 'postgres://faers', version: '17.4' },
    retrievedAt: '2026-01-01T00:00:00Z',
    conclusion: 'aspirin 命中 42 份报告；不是发生率，也不是因果证据。',
    limitations: ['报告计数不等于发生率。'],
  }
}

/** One projected FAERS run. */
function faersRun(overrides: Partial<TaoluFaersPresentedRun> = {}): TaoluFaersPresentedRun {
  return {
    callId: 'call-1',
    input: { mode: 'drug', query: 'aspirin' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    result: faersRecord(),
    ...overrides,
  }
}

/** One `taoluFaers` projection value. */
function faersProjection(latest: TaoluFaersPresentedRun | null): TaoluFaersProjection {
  return { tool: 'taolu_faers_signal_precheck', metaVersion: 1, latest, pending: 0, settled: latest === null ? 0 : 1 }
}

/** One settled MR result. */
function mrResult() {
  return {
    status: 'matches' as const,
    metaVersion: 1 as const,
    tool: 'taolu_mr_catalog_search' as const,
    queriedAt: '2026-01-01T00:00:00Z',
    query: 'Parkinson',
    conclusion: 'Found 1 candidate outcome GWAS entry matching "Parkinson".',
    limitations: ['A catalog hit is a catalog entry only.'],
    sources: [{
      source: 'ukb' as const,
      file: 'UKB.xlsx',
      sha256: 'a'.repeat(64),
      modifiedAt: '2026-01-01T00:00:00Z',
      byteSize: 1024,
      sheet: 'Sheet1',
      totalDataRows: 2,
      rowsRead: 2,
      rowsTruncated: false,
      rowsWithoutAccession: 0,
      license: { columnPresent: false, agreed: null, notAgreed: null, undeclared: null },
    }],
    matches: [{
      source: 'ukb' as const,
      file: 'UKB.xlsx',
      sheet: 'Sheet1',
      rowNumber: 2,
      accession: 'G6_PARKINSON',
      phenotype: "Parkinson's disease",
      title: null,
      population: null,
      sampleSize: null,
      licenseStatus: 'unknown' as const,
      matchedField: 'phenotype' as const,
    }],
    matchedTotal: 1,
    matchesTruncated: true,
  }
}

/** One projected MR run. */
function mrRun(overrides: Partial<TaoluMrPresentedRun> = {}): TaoluMrPresentedRun {
  return {
    callId: 'call-1',
    input: { query: 'Parkinson' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    result: mrResult(),
    ...overrides,
  }
}

/** One `taoluMr` projection value. */
function mrProjection(latest: TaoluMrPresentedRun | null): TaoluMrProjection {
  return { tool: 'taolu_mr_catalog_search', metaVersion: 1, latest, pending: 0, settled: latest === null ? 0 : 1 }
}

/** One settled network-pharmacology envelope. */
function netpharmMeta() {
  return {
    tool: 'taolu_network_pharmacology_feasibility' as const,
    metaVersion: 1 as const,
    query: '黄芪',
    nameLevel: {
      sources: [{ source: 'TCMSP' as const, matched: true, hasIngredientColumn: true, hasTargetColumn: false }],
    },
    targetLevel: {
      sources: [{ source: 'BATMAN-TCM' as const, targetCount: 3, sampleTargets: ['AKT1'] }],
      ctd: { matched: true, targetCount: 12, sampleTargets: ['AKT1'] },
    },
    limitations: ['药名命中不构成靶点证据。'],
    retrievedAt: '2026-01-01T00:00:00Z',
  }
}

/** One projected network-pharmacology run. */
function netpharmRun(overrides: Partial<TaoluNetworkPharmacologyPresentedRun> = {}): TaoluNetworkPharmacologyPresentedRun {
  return {
    callId: 'call-1',
    input: { query: '黄芪' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    result: netpharmMeta(),
    ...overrides,
  }
}

/** One `taoluNetworkPharmacology` projection value. */
function netpharmProjection(latest: TaoluNetworkPharmacologyPresentedRun | null): TaoluNetworkPharmacologyProjection {
  return { tool: 'taolu_network_pharmacology_feasibility', metaVersion: 1, latest, pending: 0, settled: latest === null ? 0 : 1 }
}

/** A panel's standard kit over one projection read. */
function panelProps(key: string, value: unknown, setDraft = vi.fn(), submit = vi.fn()) {
  return {
    sessionId: 'session-1',
    useSession: ((selector: (state: { running: boolean }) => unknown) => selector({ running: true })),
    useProjection: ((read: string, selector?: (value: unknown) => unknown) => {
      const projected = read === key ? value : undefined
      return selector === undefined ? projected : selector(projected)
    }),
    useInput: ((selector: (value: unknown) => unknown) => selector({
      draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
    })),
    inputActions: { setDraft, submit },
    t: enSeat,
  }
}

describe('the four record pages: view mapping', () => {
  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const mimic = mimicRun({ status: 'running', result: undefined })
    expect(presentedMimicStatusOf(mimic, true)).toBe('running')
    expect(presentedMimicStatusOf(mimic, false)).toBe('interrupted')
    expect(presentedMimicStatusOf(null, true)).toBeUndefined()

    const faers = faersRun({ status: 'running', result: undefined })
    expect(presentedFaersStatusOf(faers, true)).toBe('running')
    expect(presentedFaersStatusOf(faers, false)).toBe('interrupted')
    expect(presentedFaersStatusOf(null, true)).toBeUndefined()

    const mr = mrRun({ status: 'running', result: undefined })
    expect(presentedMrStatusOf(mr, true)).toBe('running')
    expect(presentedMrStatusOf(mr, false)).toBe('interrupted')
    expect(presentedMrStatusOf(null, true)).toBeUndefined()

    const netpharm = netpharmRun({ status: 'running', result: undefined })
    expect(presentedNetworkPharmacologyStatusOf(netpharm, true)).toBe('running')
    expect(presentedNetworkPharmacologyStatusOf(netpharm, false)).toBe('interrupted')
    expect(presentedNetworkPharmacologyStatusOf(null, true)).toBeUndefined()
  })

  it('presents every settled status as itself and is empty before any call', () => {
    for (const status of ['completed', 'unavailable', 'legacy', 'failed', 'cancelled'] as const) {
      expect(presentedMimicStatusOf(mimicRun({ status }), true)).toBe(status)
    }
    for (const status of ['completed', 'no_match', 'failed', 'cancelled'] as const) {
      expect(presentedFaersStatusOf(faersRun({ status }), true)).toBe(status)
    }
    for (const status of ['completed', 'no_match', 'need_english_query', 'failed', 'cancelled'] as const) {
      expect(presentedMrStatusOf(mrRun({ status }), true)).toBe(status)
    }
    for (const status of ['completed', 'failed', 'cancelled'] as const) {
      expect(presentedNetworkPharmacologyStatusOf(netpharmRun({ status }), true)).toBe(status)
    }

    expect(mimicViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(mimicViewOf(mimicProjection(null), true)).toEqual({ kind: 'empty' })
    expect(faersViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(faersViewOf(faersProjection(null), true)).toEqual({ kind: 'empty' })
    expect(mrViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(mrViewOf(mrProjection(null), true)).toEqual({ kind: 'empty' })
    expect(networkPharmacologyViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(networkPharmacologyViewOf(netpharmProjection(null), true)).toEqual({ kind: 'empty' })
  })

  it('carries the record itself, so each panel renders the Host fields rather than a copy', () => {
    const run = mimicRun()
    const view = mimicViewOf(mimicProjection(run), true)
    expect(view.kind).toBe('run')
    if (view.kind !== 'run') return
    expect(view.run).toBe(run)
    expect(view.run.result?.finalCount).toBe(1234)
    expect(mimicViewOf(mimicProjection(mimicRun({ status: 'running', result: undefined })), false))
      .toMatchObject({ kind: 'run', status: 'interrupted' })
    expect(faersViewOf(faersProjection(faersRun()), true)).toMatchObject({ kind: 'run', status: 'completed' })
    expect(mrViewOf(mrProjection(mrRun()), true)).toMatchObject({ kind: 'run', status: 'completed' })
    expect(networkPharmacologyViewOf(netpharmProjection(netpharmRun()), true)).toMatchObject({ kind: 'run', status: 'completed' })
  })

  it('names every status and outcome in both dictionaries, with one word per state', () => {
    const mimicWords = Object.values(MIMIC_STATUS_KEYS).map(key => zh[key])
    expect(new Set(mimicWords).size).toBe(7)
    expect(en[MIMIC_STATUS_KEYS.legacy]).toBe('Recorded before structured data')
    expect(mimicStatusDetailKey('legacy')).toBe('mimic.projection.legacyNoMeta')
    expect(mimicStatusDetailKey('running')).toBe('status.detail.running')
    expect(mimicStatusDetailKey('interrupted')).toBe('status.detail.interrupted')
    expect(mimicStatusDetailKey('cancelled')).toBe('status.detail.cancelled')
    expect(mimicStatusDetailKey('completed')).toBeUndefined()

    expect(new Set(Object.values(FAERS_STATUS_KEYS).map(key => zh[key])).size).toBe(6)
    expect(zh[FAERS_OUTCOME_KEYS.no_match]).toContain('没有命中任何报告')
    for (const key of Object.values(FAERS_SECTION_KEYS)) expect(en[key]).toBeTruthy()
    expect(faersStatusDetailKey('failed')).toBeUndefined()

    expect(new Set(Object.values(MR_STATUS_KEYS).map(key => zh[key])).size).toBe(7)
    expect(mrStatusDetailKey('no_match')).toBeUndefined()

    expect(new Set(Object.values(NETPHARM_STATUS_KEYS).map(key => zh[key])).size).toBe(5)
    expect(networkPharmacologyStatusDetailKey('completed')).toBeUndefined()
  })
})

describe('MimicWorkspace', () => {
  it('states the empty record and every control it offers', () => {
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={vi.fn()} t={enSeat} />)
    expect(screen.getByText('No MIMIC precheck yet')).toBeTruthy()
    expect(screen.getByText('MIMIC feasibility')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Base population' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Code type' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Include / exclude' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Search ICD codes by disease name' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Custom ICD code entry' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Code system' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add coded criterion' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Age lower bound' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Age upper bound' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'First admission only' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Minimum admission hours' })).toBeTruthy()
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('0 / 128 characters')
    expect(screen.getAllByRole('status')[1]!.textContent).toBe('0 criteria will be submitted')
    expect(screen.getByRole('button', { name: 'Start the MIMIC precheck' }).querySelector('svg')).not.toBeNull()
  })

  it('builds a coded criterion through the disease picker and submits the contract JSON', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { target: { value: 'sepsis-icu' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search ICD codes by disease name' }), { target: { value: '1型糖尿病' } })
    fireEvent.click(screen.getByRole('button', { name: /^1型糖尿病 \(Type 1 Diabetes Mellitus\) \(8 codes\)$/ }))
    expect(screen.getByText('Include · Diagnosis · 1型糖尿病 (Type 1 Diabetes Mellitus) (8 codes)')).toBeTruthy()
    // A second click on the same disease is a no-op, not a duplicate criterion.
    fireEvent.change(screen.getByRole('textbox', { name: 'Search ICD codes by disease name' }), { target: { value: '1型糖尿病' } })
    fireEvent.click(screen.getByRole('button', { name: /^1型糖尿病 \(Type 1 Diabetes Mellitus\) \(8 codes\)$/ }))
    expect(screen.getAllByRole('status')[1]!.textContent).toBe('1 criteria will be submitted')
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    const message = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(message).toContain('cohortId=sepsis-icu')
    expect(message).toContain('basePopulation=icu')
    const criteria = JSON.parse(message.slice(message.indexOf('\n') + 1)) as Array<Record<string, unknown>>
    expect(criteria.length).toBe(1)
    expect(criteria[0]).toMatchObject({ kind: 'diagnosis', id: 'c1', mode: 'include', label: '1型糖尿病 (Type 1 Diabetes Mellitus)' })
    const codes = criteria[0]!['codes'] as Array<Record<string, unknown>>
    expect(codes.length).toBe(8)
    // The source lists the no-dot ICD-9 forms (bare integers) before the ICD-10 ones.
    expect(codes[0]).toMatchObject({ system: 'icd9', code: '25000', version: 'ICD-9' })
    expect(codes.map(code => code['code'])).toContain('E1022')
  })

  it('adds custom codes with the selected system, rejects bad input, and removes a criterion', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const custom = screen.getByRole('textbox', { name: 'Custom ICD code entry' })
    fireEvent.change(custom, { target: { value: 'bad!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add coded criterion' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter at least one code (letters, digits, and dots only).')
    expect(onSubmitRequest).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('combobox', { name: 'Code system' }), { target: { value: 'icd9' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Include / exclude' }), { target: { value: 'exclude' } })
    fireEvent.change(custom, { target: { value: '995.91, 995.92' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add coded criterion' }))
    expect(screen.getByText('Exclude · Diagnosis · 995.91, 995.92 (2 codes)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove criterion 995.91, 995.92' }))
    expect(screen.getAllByRole('status')[1]!.textContent).toBe('0 criteria will be submitted')

    fireEvent.change(custom, { target: { value: '995.91, 995.92' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add coded criterion' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { target: { value: 'sepsis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    const message = onSubmitRequest.mock.calls[0]?.[0] as string
    const criteria = JSON.parse(message.slice(message.indexOf('\n') + 1)) as Array<Record<string, unknown>>
    expect(criteria[0]).toMatchObject({ kind: 'diagnosis', mode: 'exclude' })
    expect(criteria[0]!['codes']).toEqual([
      { code: '995.91', system: 'icd9', label: '995.91', version: 'ICD-9' },
      { code: '995.92', system: 'icd9', label: '995.92', version: 'ICD-9' },
    ])
  })

  it('adds the scalar criteria in fixed funnel order and validates their bounds', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { target: { value: 'sepsis' } })

    // An age band needs both bounds, in order.
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '89' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    expect(screen.getByRole('alert').textContent).toBe('Ages must be integers between 0 and 120, and the lower bound must not exceed the upper.')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    expect(onSubmitRequest).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '89' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'First admission only' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum admission hours' }), { target: { value: '-5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    expect(screen.getByRole('alert').textContent).toBe('Admission hours must be a number between 0 and 8760.')

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum admission hours' }), { target: { value: '24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    const message = onSubmitRequest.mock.calls[0]?.[0] as string
    const criteria = JSON.parse(message.slice(message.indexOf('\n') + 1)) as Array<Record<string, unknown>>
    expect(criteria).toEqual([
      { kind: 'age', id: 'age-range', min: 18, max: 89 },
      { kind: 'first_admission', id: 'first-admission', value: true },
      { kind: 'min_admission_hours', id: 'min-admission-hours', hours: 24 },
    ])
  })

  it('refuses a blank definition, an empty criteria list, and an over-bound id', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const id = screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' })
    const start = screen.getByRole('button', { name: 'Start the MIMIC precheck' })

    fireEvent.click(start)
    expect(screen.getByRole('alert').textContent).toBe('Enter a cohort definition id first.')

    fireEvent.change(id, { target: { value: 'sepsis' } })
    fireEvent.click(start)
    expect(screen.getByRole('alert').textContent).toBe('Add at least one criterion first (codes, age band, first admission, or admission hours).')

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '89' } })
    fireEvent.change(id, { target: { value: 'x'.repeat(129) } })
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('129 / 128 characters')
    fireEvent.click(start)
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
    expect(onSubmitRequest).not.toHaveBeenCalled()

    fireEvent.change(id, { target: { value: 'sepsis' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Base population' }), { target: { value: 'hospital' } })
    fireEvent.click(start)
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('basePopulation=hospital')
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('"min": 18')
  })

  it('submits on Enter, and never overwrites a composer in use', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree={false} onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const id = screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' })
    fireEvent.change(id, { target: { value: 'sepsis' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '89' } })
    fireEvent.keyDown(id, { key: 'Enter' })

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
    expect(screen.getByRole('button', { name: 'Start the MIMIC precheck' }).getAttribute('disabled')).not.toBeNull()
  })

  it('presents the funnel, the verdict, the source, the conclusion, and the limits', () => {
    render(<MimicWorkspace running projection={mimicProjection(mimicRun())} composerFree onSubmitRequest={vi.fn()} t={enSeat} />)
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('Cohort definition: sepsis-icu')).toBeTruthy()
    expect(screen.getByText('Base population: icu')).toBeTruthy()
    expect(screen.getByText('2 criteria')).toBeTruthy()
    expect(screen.getByText('最终 1234 例，超过 1000，判定为可行。')).toBeTruthy()
    expect(screen.getByText('Final count 1234')).toBeTruthy()
    expect(screen.getByText('Above 1,000, judged feasible')).toBeTruthy()
    expect(screen.getByText('1. ICU population: 5000 cases (0 excluded here)')).toBeTruthy()
    expect(screen.getByText('2. 脓毒症: not executed (no count)')).toBeTruthy()
    expect(screen.getByText('Source: mimic-local (mimic://configured · MIMIC-IV 3.0)')).toBeTruthy()
    expect(screen.getByText('Observed at: 2026-01-01T00:00:00.000Z')).toBeTruthy()
    expect(screen.getByText('漏斗计数不等于合格样本量。')).toBeTruthy()
  })

  it('explains a legacy record instead of presenting a reading or claiming the capability is missing', () => {
    render(
      <MimicWorkspace
        running
        projection={mimicProjection(mimicRun({ status: 'legacy', result: undefined }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Recorded before structured data')).toBeTruthy()
    expect(screen.getByText(/run the precheck again to see the structured funnel/i)).toBeTruthy()
    expect(screen.queryByText('No MIMIC precheck yet')).toBeNull()
  })

  it('states each absent field as absent, and renders the same record in Chinese', () => {
    render(
      <MimicWorkspace
        running
        projection={mimicProjection(mimicRun({
          input: { cohortId: '', basePopulation: '', criteriaCount: 0 },
          status: 'failed',
          result: undefined,
          error: { code: 'SOURCE_UNAVAILABLE', message: 'the source is gone' },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: SOURCE_UNAVAILABLE')).toBeTruthy()
    expect(screen.getByText('the source is gone')).toBeTruthy()
    expect(screen.getByText('The arguments of this call are no longer readable.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This run carries no funnel reading.')).toBeTruthy()
    expect(screen.getByText('This run carries no source record.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()

    cleanup()
    render(<MimicWorkspace running projection={mimicProjection(mimicRun())} composerFree onSubmitRequest={vi.fn()} t={zhSeat} />)
    expect(screen.getByText('MIMIC 可行性')).toBeTruthy()
    expect(screen.getByText('最终 1234 例')).toBeTruthy()

    cleanup()
    render(<MimicWorkspace running projection={undefined} composerFree onSubmitRequest={vi.fn()} t={zhSeat} />)
    expect(screen.getByText('尚无 MIMIC 预检记录')).toBeTruthy()
  })

  it('composes the request the panel hands to the composer', () => {
    const criteria = [{ kind: 'age', id: 'age-range', min: 18, max: 89 }] as const
    const message = composeMimicRequest(' sepsis ', 'icu', criteria, enSeat)
    expect(message).toContain('cohortId=sepsis')
    expect(message).toContain('"min": 18')
    expect(JSON.parse(message.slice(message.indexOf('\n') + 1))).toEqual([...criteria])
    expect(composeMimicRequest('   ', 'icu', criteria, enSeat)).toBe('')
    expect(composeMimicRequest('sepsis', 'icu', [], enSeat)).toBe('')
  })

  it('reads the taoluMimic projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    render(<MimicResearchPanel {...panelProps('taoluMimic', mimicProjection(mimicRun()), setDraft, submit) as unknown as MimicResearchPanelProps} />)
    expect(screen.getByRole('region', { name: 'MIMIC feasibility' })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { target: { value: 'sepsis' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '89' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MIMIC precheck' }))
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect(setDraft.mock.calls[0]?.[0]).toContain('taolu_mimic_cohort_feasibility')
  })
})

describe('FaersWorkspace', () => {
  it('states its empty record and submits the keyword it counted', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    expect(screen.getByText('No FAERS precheck yet')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Precheck mode' })).toBeTruthy()
    const field = screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' })
    fireEvent.change(field, { target: { value: ' aspirin ' } })
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('7 / 500 characters')
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('aspirin')
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('mode=drug')
    expect(composeFaersRequest('drug', '   ', undefined, enSeat)).toBe('')
  })

  it('names the selected mode in the request, and appends the translation hint for a CJK keyword', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Precheck mode' }), { target: { value: 'reaction' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' }), { target: { value: '头痛' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    const message = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(message).toContain('mode=reaction')
    expect(message).toContain('头痛')
    expect(message).toContain(zh['faers.request.translate'])
    // An English keyword carries no translation hint.
    expect(composeFaersRequest('drug', 'aspirin', undefined, enSeat)).not.toContain('MedDRA')
    expect(composeFaersRequest('drug', '布洛芬', undefined, enSeat)).toContain(zh['faers.request.translate'])
  })

  it('offers the advanced filters in drug mode only, and embeds them as verbatim JSON', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    // Hidden outside drug mode.
    fireEvent.change(screen.getByRole('combobox', { name: 'Precheck mode' }), { target: { value: 'disease' } })
    expect(screen.queryByRole('button', { name: 'Advanced filters (drug mode)' })).toBeNull()
    fireEvent.change(screen.getByRole('combobox', { name: 'Precheck mode' }), { target: { value: 'drug' } })

    const toggle = screen.getByRole('button', { name: 'Advanced filters (drug mode)' })
    expect(screen.queryByRole('combobox', { name: 'Sex' })).toBeNull()
    fireEvent.click(toggle)
    fireEvent.change(screen.getByRole('combobox', { name: 'Sex' }), { target: { value: 'Female' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Reporting years' }), { target: { value: '2023, 2024' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Administration routes' }), { target: { value: 'oral' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' }), { target: { value: 'ibuprofen' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    const message = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(message).toContain('mode=drug')
    expect(message).toContain('filters')
    const filters = JSON.parse(message.slice(message.indexOf('\n') + 1)) as Record<string, unknown>
    expect(filters).toEqual({ sex: 'Female', years: ['2023', '2024'], routes: ['oral'] })
  })

  it('rejects an inverted age band and validates the summary builder', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Advanced filters (drug mode)' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '80' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' }), { target: { value: 'aspirin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    expect(screen.getByRole('alert').textContent).toBe('Ages must be integers between 0 and 120, and the lower bound must not exceed the upper.')
    expect(onSubmitRequest).not.toHaveBeenCalled()

    expect(faersFiltersSummary({ sex: 'Female', ageMin: 18, ageMax: 65, years: ['2023'] }, enSeat))
      .toBe('Sex=Female · Age=18–65 · Reporting years=2023')
    expect(faersFiltersSummary({}, enSeat)).toBe('')
  })

  it('exports one facet family as a BOM-prefixed CSV', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={faersProjection(faersRun())} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:faers-csv')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Export the Preferred term (PT) CSV' }))
      expect(create).toHaveBeenCalledOnce()
      const blob = create.mock.calls[0]?.[0] as Blob
      expect(blob.type).toBe('text/csv;charset=utf-8')
      expect(revoke).toHaveBeenCalledWith('blob:faers-csv')
    } finally {
      create.mockRestore()
      revoke.mockRestore()
    }
  })

  it('serializes a facet family as CSV with a BOM, quoting, and row order', () => {
    const csv = faersSectionCsv(
      {
        kind: 'reaction_pt',
        buckets: [
          { label: 'Nausea, with comma', reportCount: 12 },
          { label: 'Quoted "term"', reportCount: 3 },
        ],
      },
      { label: '条目', count: '报告数' },
    )
    expect(csv.charCodeAt(0)).toBe(0xFEFF)
    expect(csv).toBe('﻿条目,报告数\r\n"Nausea, with comma",12\r\n"Quoted ""term""",3\r\n')
  })

  it('refuses a blank and an over-bound keyword, and submits on Enter', () => {
    const onSubmitRequest = vi.fn()
    render(<FaersWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const field = screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter a search keyword first.')

    fireEvent.change(field, { target: { value: 'x'.repeat(501) } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)

    fireEvent.change(field, { target: { value: 'aspirin' } })
    fireEvent.keyDown(field, { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSubmitRequest).toHaveBeenCalledOnce()
  })

  it('presents the facets, the outcome, the conclusion, and the limits', () => {
    render(<FaersWorkspace running projection={faersProjection(faersRun())} composerFree onSubmitRequest={vi.fn()} t={enSeat} />)
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('Keyword: aspirin')).toBeTruthy()
    expect(screen.getByText('Precheck mode: drug')).toBeTruthy()
    expect(screen.getByText('This search matched reports.')).toBeTruthy()
    expect(screen.getByText('aspirin 命中 42 份报告；不是发生率，也不是因果证据。')).toBeTruthy()
    expect(screen.getByText('42 reports matched')).toBeTruthy()
    expect(screen.getByText('Preferred term (PT) · 1 labels')).toBeTruthy()
    expect(screen.getByText('Nausea: 12 reports')).toBeTruthy()
    expect(screen.getByText('Source: faers-postgres (postgres://faers · server 17.4)')).toBeTruthy()
    expect(screen.getByText('报告计数不等于发生率。')).toBeTruthy()
  })

  it('presents a no-match settlement as itself and states each absent field', () => {
    render(
      <FaersWorkspace
        running
        projection={faersProjection(faersRun({
          status: 'no_match',
          input: { mode: '', query: '' },
          result: { ...faersRecord(), outcome: 'no_match', matchedReportCount: null, sections: [] },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('No match in the database')).toBeTruthy()
    expect(screen.getByText(/matched no report/)).toBeTruthy()
    expect(screen.getByText('The arguments of this call are no longer readable.')).toBeTruthy()
    expect(screen.getByText('This run carries no per-report count (only drug mode reports one).')).toBeTruthy()
    expect(screen.getByText('This run carries no facet reading.')).toBeTruthy()

    cleanup()
    render(
      <FaersWorkspace
        running
        projection={faersProjection(faersRun({ status: 'cancelled', result: undefined, error: { code: 'ABORTED', message: '' } }))}
        composerFree={false}
        onSubmitRequest={vi.fn()}
        t={zhSeat}
      />,
    )
    expect(screen.getByText('已取消')).toBeTruthy()
    expect(screen.getByText('错误代码：ABORTED')).toBeTruthy()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain(zh['faers.composerBusy'])
    expect(screen.getByText('本次运行没有结论文本。')).toBeTruthy()
    expect(screen.getByText('本次运行没有来源记录。')).toBeTruthy()
    expect(screen.getByText('该记录未声明限制。')).toBeTruthy()
  })

  it('reads the taoluFaers projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    render(<FaersResearchPanel {...panelProps('taoluFaers', faersProjection(faersRun()), setDraft, submit) as unknown as FaersResearchPanelProps} />)
    expect(screen.getByRole('region', { name: 'FAERS signal precheck' })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' }), { target: { value: 'aspirin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the FAERS precheck' }))
    expect(setDraft.mock.calls[0]?.[0]).toContain('taolu_faers_signal_precheck')
    expect(submit).toHaveBeenCalledOnce()
  })
})

describe('MrWorkspace', () => {
  it('states its empty record and submits the keyword it counted', () => {
    const onSubmitRequest = vi.fn()
    render(<MrWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    expect(screen.getByText('No MR search yet')).toBeTruthy()
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('0 / 512 characters')
    const field = screen.getByRole('textbox', { name: 'English disease or phenotype keyword for the next MR search' })
    fireEvent.change(field, { target: { value: 'Parkinson' } })
    fireEvent.keyDown(field, { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('taolu_mr_catalog_search')
    expect(composeMrRequest('  ', enSeat)).toBe('')
  })

  it('refuses a blank and an over-bound keyword', () => {
    const onSubmitRequest = vi.fn()
    render(<MrWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const field = screen.getByRole('textbox', { name: 'English disease or phenotype keyword for the next MR search' })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MR search' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter an English disease or phenotype keyword first.')
    fireEvent.change(field, { target: { value: 'x'.repeat(513) } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MR search' }))
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('presents the catalog reads, the candidate entries, and the limits', () => {
    render(<MrWorkspace running projection={mrProjection(mrRun())} composerFree onSubmitRequest={vi.fn()} t={enSeat} />)
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('Keyword: Parkinson')).toBeTruthy()
    expect(screen.getByText(/candidate outcome GWAS entry/)).toBeTruthy()
    expect(screen.getByText('1 matches')).toBeTruthy()
    expect(screen.getByText('The configured bound was reached and some candidate entries were truncated.')).toBeTruthy()
    expect(screen.getByText('ukb · UKB.xlsx · 2 data rows')).toBeTruthy()
    expect(screen.getByText(/modified 2026-01-01/)).toBeTruthy()
    expect(screen.getByText("ukb G6_PARKINSON: Parkinson's disease")).toBeTruthy()
    expect(screen.getByText('UKB.xlsx Sheet1, row 2 · matched field phenotype')).toBeTruthy()
    expect(screen.getByText('Licensing: unknown')).toBeTruthy()
    expect(screen.getByText('A catalog hit is a catalog entry only.')).toBeTruthy()
  })

  it('presents a summary call and a no-match settlement, and the Chinese copy of an empty record', () => {
    render(
      <MrWorkspace
        running
        projection={mrProjection(mrRun({
          input: { query: '' },
          status: 'no_match',
          result: { ...mrResult(), status: 'no_match', query: null, matches: [], matchedTotal: 0 },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('No match in these catalogs')).toBeTruthy()
    expect(screen.getByText('This call read the catalogs without a keyword.')).toBeTruthy()
    expect(screen.getByText('This run returned no candidate entry.')).toBeTruthy()

    cleanup()
    render(
      <MrWorkspace
        running
        projection={mrProjection(mrRun({
          status: 'need_english_query',
          result: { ...mrResult(), status: 'need_english_query', query: '帕金森', matches: [], matchedTotal: 0, sources: [] },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={zhSeat}
      />,
    )
    expect(screen.getByText('需要英文关键词')).toBeTruthy()
    expect(screen.getByText('本次运行没有目录来源记录。')).toBeTruthy()

    cleanup()
    render(<MrWorkspace running projection={undefined} composerFree onSubmitRequest={vi.fn()} t={zhSeat} />)
    expect(screen.getByText('尚无 MR 检索记录')).toBeTruthy()

    cleanup()
    render(
      <MrWorkspace
        running
        projection={mrProjection(mrRun({ status: 'failed', result: undefined, error: { code: 'INVALID_CATALOG', message: 'drifted' } }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Error code: INVALID_CATALOG')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
  })

  it('reads the taoluMr projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    render(<MrResearchPanel {...panelProps('taoluMr', mrProjection(mrRun()), setDraft, submit) as unknown as MrResearchPanelProps} />)
    expect(screen.getByRole('region', { name: 'Mendelian randomization' })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'English disease or phenotype keyword for the next MR search' }), { target: { value: 'Parkinson' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the MR search' }))
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
  })
})

describe('NetworkPharmacologyWorkspace', () => {
  it('states its empty record, submits the name, and refuses a blank or over-bound one', () => {
    const onSubmitRequest = vi.fn()
    render(<NetworkPharmacologyWorkspace running projection={undefined} composerFree onSubmitRequest={onSubmitRequest} t={enSeat} />)
    expect(screen.getByText('No network-pharmacology precheck yet')).toBeTruthy()
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('0 / 200 characters')
    const field = screen.getByRole('textbox', { name: 'Herb or compound name for the next network-pharmacology precheck' })
    const start = screen.getByRole('button', { name: 'Start the precheck' })

    fireEvent.click(start)
    expect(screen.getByRole('alert').textContent).toBe('Enter a herb or compound name first.')

    fireEvent.change(field, { target: { value: 'x'.repeat(201) } })
    fireEvent.click(start)
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)

    fireEvent.change(field, { target: { value: '黄芪' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSubmitRequest.mock.calls[0]?.[0]).toContain('taolu_network_pharmacology_feasibility')
    expect(composeNetworkPharmacologyRequest('  ', enSeat)).toBe('')
  })

  it('presents the two evidence levels apart, with the source and the limits', () => {
    render(
      <NetworkPharmacologyWorkspace
        running
        projection={netpharmProjection(netpharmRun())}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('Name: 黄芪')).toBeTruthy()
    expect(screen.getByText(/states no conclusion sentence/)).toBeTruthy()
    expect(screen.getByText('药名命中不构成靶点证据。')).toBeTruthy()
    expect(screen.getByText('TCMSP: matched; ingredient column yes; target column no')).toBeTruthy()
    expect(screen.getByText('BATMAN-TCM: 3 targets')).toBeTruthy()
    // The source hit and the CTD cache hit each carry their own sample list.
    expect(screen.getAllByText('Sample targets: AKT1')).toHaveLength(2)
    expect(screen.getByText('CTD (compound_cache.json index): 12 targets')).toBeTruthy()
    expect(screen.getByText('Retrieved at: 2026-01-01T00:00:00Z')).toBeTruthy()
  })

  it('states each absent level and the Chinese copy of an empty record', () => {
    render(
      <NetworkPharmacologyWorkspace
        running
        projection={netpharmProjection(netpharmRun({
          input: { query: '' },
          status: 'failed',
          result: undefined,
          error: { code: 'RESULT_UNREADABLE', message: 'no payload' },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Error code: RESULT_UNREADABLE')).toBeTruthy()
    expect(screen.getByText('The arguments of this call are no longer readable.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This run carries no name-level hit.')).toBeTruthy()
    expect(screen.getByText('This run carries no target-level evidence.')).toBeTruthy()
    expect(screen.getByText('This run carries no source record.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()

    cleanup()
    render(
      <NetworkPharmacologyWorkspace
        running
        projection={netpharmProjection(netpharmRun({
          result: {
            ...netpharmMeta(),
            nameLevel: { sources: [] },
            targetLevel: { sources: [], ctd: { matched: false, targetCount: 0, sampleTargets: [] } },
          },
        }))}
        composerFree={false}
        onSubmitRequest={vi.fn()}
        t={zhSeat}
      />,
    )
    expect(screen.getByText('本次运行没有药名级命中记录。')).toBeTruthy()
    expect(screen.getByText('本次运行没有靶点级证据。')).toBeTruthy()
    expect(screen.getByText('CTD（compound_cache.json 索引）：未命中')).toBeTruthy()
    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(zh['netpharm.composerBusy'])
  })

  it('reads the taoluNetworkPharmacology projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    render(<NetworkPharmacologyResearchPanel {...panelProps('taoluNetworkPharmacology', netpharmProjection(netpharmRun()), setDraft, submit) as unknown as NetworkPharmacologyResearchPanelProps} />)
    expect(screen.getByRole('region', { name: 'Network-pharmacology precheck' })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Herb or compound name for the next network-pharmacology precheck' }), { target: { value: '黄芪' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the precheck' }))
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
  })
})

describe('the four record pages: the remaining control paths', () => {
  it('refuses every submit while the composer is in use, on the click and the Enter path alike', () => {
    const onSubmitRequest = vi.fn()
    render(<MimicWorkspace running projection={undefined} composerFree={false} onSubmitRequest={onSubmitRequest} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { target: { value: 'sepsis' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age lower bound' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age upper bound' }), { target: { value: '89' } })
    // A key that is not Enter is typing, not submitting.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { key: 'a' })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Cohort definition id for the next MIMIC precheck' }), { key: 'Enter' })
    expect(onSubmitRequest).not.toHaveBeenCalled()

    cleanup()
    render(<FaersWorkspace running projection={undefined} composerFree={false} onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const keyword = screen.getByRole('textbox', { name: 'Search keyword for the next FAERS precheck' })
    fireEvent.change(keyword, { target: { value: 'aspirin' } })
    // A disabled button dispatches no click, so the guard is reached through
    // the field's own Enter path.
    fireEvent.keyDown(keyword, { key: 'Enter' })
    expect(onSubmitRequest).not.toHaveBeenCalled()

    cleanup()
    render(
      <NetworkPharmacologyWorkspace running projection={undefined} composerFree={false} onSubmitRequest={onSubmitRequest} t={enSeat} />,
    )
    const field = screen.getByRole('textbox', { name: 'Herb or compound name for the next network-pharmacology precheck' })
    fireEvent.change(field, { target: { value: '黄芪' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start the precheck' }))
    expect(onSubmitRequest).not.toHaveBeenCalled()
    // The Enter path runs the same guard, and only Enter submits.
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.keyDown(field, { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()

    cleanup()
    render(<MrWorkspace running projection={undefined} composerFree={false} onSubmitRequest={onSubmitRequest} t={enSeat} />)
    const topic = screen.getByRole('textbox', { name: 'English disease or phenotype keyword for the next MR search' })
    fireEvent.change(topic, { target: { value: 'Parkinson' } })
    fireEvent.keyDown(topic, { key: 'Enter' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(en['mr.composerBusy'])
  })

  it('states the failure message a settled error carried, and explains a running status', () => {
    render(
      <FaersWorkspace
        running={false}
        projection={faersProjection(faersRun({
          status: 'running',
          result: undefined,
          error: { code: 'SOURCE_UNAVAILABLE', message: 'the database refused the connection' },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
    expect(screen.getByText('Error code: SOURCE_UNAVAILABLE')).toBeTruthy()
    expect(screen.getByText('the database refused the connection')).toBeTruthy()

    cleanup()
    render(
      <NetworkPharmacologyWorkspace
        running
        projection={netpharmProjection(netpharmRun({
          status: 'cancelled',
          result: undefined,
          error: { code: 'ABORTED', message: '' },
        }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )
    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('The caller aborted this run. A retry is a new call and does not rewrite this record.')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
    expect(screen.getByText('This run carries no target-level evidence.')).toBeTruthy()

    cleanup()
    render(
      <MrWorkspace
        running={false}
        projection={mrProjection(mrRun({ status: 'running', result: undefined }))}
        composerFree
        onSubmitRequest={vi.fn()}
        t={zhSeat}
      />,
    )
    expect(screen.getByText('已中断')).toBeTruthy()
    expect(screen.getByText('本次运行没有返回结果，且该会话已不再运行。中断不等于完成。')).toBeTruthy()
  })
})
