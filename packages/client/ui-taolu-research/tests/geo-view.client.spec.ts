/**
 * The GEO data page's view mapping, asserted against durable record fixtures:
 * which status a projection read presents, what the outcomes are named, and the
 * bound this panel copies from the Host's wire.
 */
import { describe, expect, it } from 'vitest'
import { WIRE_BOUNDS } from '@deepseek-ai/dsh-tool-geo/src/wire.ts'
import {
  GEO_GSE_LIMIT, GEO_OUTCOME_KEYS, GEO_STATUS_KEYS, geoStatusDetailKey, geoViewOf, presentedGeoStatusOf,
} from '../src/client/geo-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { geoMappedResult, geoProjection, geoRun } from './geo-fixtures.client.ts'

describe('presentedGeoStatusOf', () => {
  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const pending = geoRun({ status: 'running', outcome: undefined, result: undefined })

    expect(presentedGeoStatusOf(pending, true)).toBe('running')
    expect(presentedGeoStatusOf(pending, false)).toBe('interrupted')
    expect(presentedGeoStatusOf(null, true)).toBeUndefined()
  })

  it('presents every settled status as itself', () => {
    for (const status of ['completed', 'unavailable', 'failed', 'cancelled'] as const) {
      expect(presentedGeoStatusOf(geoRun({ status }), true)).toBe(status)
    }
  })
})

describe('geoViewOf', () => {
  it('is empty before any call', () => {
    expect(geoViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(geoViewOf(geoProjection(null), true)).toEqual({ kind: 'empty' })
  })

  it('presents the latest run with the status the Session decides', () => {
    const pending = geoRun({ status: 'running', outcome: undefined, result: undefined })
    expect(geoViewOf(geoProjection(pending), true)).toMatchObject({ kind: 'run', status: 'running' })
    expect(geoViewOf(geoProjection(pending), false)).toMatchObject({ kind: 'run', status: 'interrupted' })
  })

  it('presents the same latest run whatever the pending count says', () => {
    // The projection's pending count covers every unsettled call with no order
    // record, so it establishes nothing about calls other than the one shown.
    const settled = geoRun()
    expect(geoViewOf(geoProjection(settled, 0), true)).toEqual(geoViewOf(geoProjection(settled, 1), true))
    expect(geoViewOf(geoProjection(settled, 0), true)).toMatchObject({ kind: 'run', status: 'completed' })
  })

  it('carries the record itself, so the panel renders the Host fields rather than a copy', () => {
    const run = geoRun({ result: geoMappedResult({ totalSamples: 12 }) })
    const view = geoViewOf(geoProjection(run), true)

    expect(view.kind).toBe('run')
    if (view.kind !== 'run') return
    expect(view.run).toBe(run)
    const result = view.run.result
    expect(result?.outcome).toBe('mapped')
    if (result?.outcome === 'mapped') expect(result.totalSamples).toBe(12)
  })
})

describe('the words the page states', () => {
  it('names every status in both dictionaries', () => {
    expect(zh[GEO_STATUS_KEYS.completed]).toBe('已完成')
    expect(zh[GEO_STATUS_KEYS.unavailable]).toBe('数据源不可用')
    expect(zh[GEO_STATUS_KEYS.failed]).toBe('失败')
    expect(en[GEO_STATUS_KEYS.unavailable]).toBe('Source unavailable')

    // Six distinct words: no status is folded into a neighbouring one.
    const words = Object.values(GEO_STATUS_KEYS).map(key => zh[key])
    expect(new Set(words).size).toBe(6)
  })

  it('labels every outcome the record can state', () => {
    expect(zh[GEO_OUTCOME_KEYS.mapped]).toBe('已读取样本结构。')
    expect(zh[GEO_OUTCOME_KEYS.notFound]).toContain('404')
    expect(zh[GEO_OUTCOME_KEYS.networkError]).toContain('请求未完成')
    expect(zh[GEO_OUTCOME_KEYS.parseError]).toContain('series matrix')
    expect(zh[GEO_OUTCOME_KEYS.limitExceeded]).toContain('上限')
  })

  it('states the one-line meaning only where the label alone does not carry it', () => {
    expect(geoStatusDetailKey('running')).toBe('status.detail.running')
    expect(geoStatusDetailKey('interrupted')).toBe('status.detail.interrupted')
    expect(geoStatusDetailKey('cancelled')).toBe('status.detail.cancelled')
    expect(geoStatusDetailKey('completed')).toBeUndefined()
    expect(geoStatusDetailKey('unavailable')).toBeUndefined()
    expect(geoStatusDetailKey('failed')).toBeUndefined()
  })
})

describe('the bound this panel copies', () => {
  it('copies the accession bound the Host wire declares', () => {
    // The Host validates a request against `^GSE\d+$` at this wire bound, a
    // protocol constant rather than a deployment field. Pinning the copy here
    // fails the build the day the two diverge rather than shipping a panel
    // bound the Host rejects.
    expect(GEO_GSE_LIMIT).toBe(WIRE_BOUNDS.gseId)
  })
})
