/**
 * The Mendelian-randomization page's view state: what one `taoluMr` projection
 * read plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has. Two settlements keep their
 * own words: `no_match` is a bounded fact about the three catalogs, and
 * `need_english_query` is a request for the English name rather than an empty
 * scan — neither may read as a failure.
 */

import type { TaoluMrPresentedRun, TaoluMrPresentedStatus, TaoluMrProjection } from '@deepseek-ai/dsh-tool-mr/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one query may carry, as this panel's copy of the Host's ceiling
 * (`WIRE_BOUNDS.requestField`, which is also `CONFIG_CEILINGS.maxQueryChars`).
 * A deployment configured below it still rejects a longer query at the Host,
 * and `tests/mr-view.client.spec.ts` pins this copy against that bound.
 */
export const MR_QUERY_LIMIT = 512

/** The page's state: no run yet, or one presented run. */
export type MrView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluMrPresentedStatus; readonly run: TaoluMrPresentedRun }

/**
 * The status to present for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedMrStatusOf(
  run: TaoluMrPresentedRun | null,
  sessionRunning: boolean,
): TaoluMrPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluMr` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function mrViewOf(
  projection: TaoluMrProjection | undefined,
  sessionRunning: boolean,
): MrView {
  const run = projection?.latest ?? null
  const status = presentedMrStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * Localized label key for every status the panel presents. The two
 * page-scoped words are the two settlements whose shared vocabulary would
 * state the wrong fact.
 */
export const MR_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  no_match: 'mr.status.noMatch',
  need_english_query: 'mr.status.needEnglish',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluMrPresentedStatus, TaoluResearchKey>

/** The explanation keys the presented statuses carry. */
const STATUS_DETAIL_KEYS: Partial<Record<TaoluMrPresentedStatus, TaoluResearchKey>> = {
  running: 'status.detail.running',
  interrupted: 'status.detail.interrupted',
  cancelled: 'status.detail.cancelled',
}

/**
 * The explanation of one presented status.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function mrStatusDetailKey(status: TaoluMrPresentedStatus): TaoluResearchKey | undefined {
  return STATUS_DETAIL_KEYS[status]
}
