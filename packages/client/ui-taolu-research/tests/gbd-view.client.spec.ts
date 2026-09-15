/**
 * The GBD page's presented-status vocabulary: which label each status carries,
 * and how a projected run's durable status becomes the presented one.
 *
 * The `interrupted` reading is the load-bearing case — a call with no result in
 * a Session that stopped is unreported work, never a completed run — and it can
 * only be derived here: the durable status is never `interrupted`, and the
 * projection's `latest` is typed as a presented run.
 */
import { describe, expect, it } from 'vitest'
import type { TaoluGbdPresentedRun, TaoluGbdPresentedStatus } from '@deepseek-ai/dsh-tool-gbd/types'
import { PRESENTED_STATUS_KEYS, presentedStatusOf, statusDetailKey } from '../src/client/gbd-view.ts'

function run(overrides: Partial<TaoluGbdPresentedRun> = {}): TaoluGbdPresentedRun {
  return {
    callId: 'call-1',
    input: { diseaseOrTopic: 'hypertension' },
    status: 'running',
    startedAt: 1,
    readingScope: 'none',
    ...overrides,
  }
}

describe('presentedStatusOf', () => {
  it('reads a pending durable run as running while the Session runs', () => {
    expect(presentedStatusOf(run(), true)).toBe('running')
  })

  it('reads the same pending run as interrupted once the Session stopped', () => {
    expect(presentedStatusOf(run(), false)).toBe('interrupted')
  })

  it('passes a settled status through regardless of Session liveness', () => {
    expect(presentedStatusOf(run({ status: 'completed' }), true)).toBe('completed')
    expect(presentedStatusOf(run({ status: 'cancelled' }), false)).toBe('cancelled')
  })

  it('has no status before any call', () => {
    expect(presentedStatusOf(null, true)).toBeUndefined()
  })
})

describe('statusDetailKey', () => {
  it('names the statuses whose meaning the label alone does not carry', () => {
    expect(statusDetailKey('running')).toBe('status.detail.running')
    expect(statusDetailKey('interrupted')).toBe('status.detail.interrupted')
    expect(statusDetailKey('cancelled')).toBe('status.detail.cancelled')
  })

  it('names none for a settlement the record itself explains', () => {
    for (const status of ['completed', 'conditional', 'no_match', 'failed'] as const) {
      expect(statusDetailKey(status)).toBeUndefined()
    }
  })
})

describe('PRESENTED_STATUS_KEYS', () => {
  it('labels every presented status, so no status renders as a bare glyph', () => {
    const statuses: readonly TaoluGbdPresentedStatus[] = [
      'running', 'interrupted', 'completed', 'conditional', 'no_match', 'failed', 'cancelled',
    ]
    expect(Object.keys(PRESENTED_STATUS_KEYS).sort()).toEqual([...statuses].sort())
    for (const status of statuses) expect(PRESENTED_STATUS_KEYS[status]).toMatch(/^status\./)
  })
})
