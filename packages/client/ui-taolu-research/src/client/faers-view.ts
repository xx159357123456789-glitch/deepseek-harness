/**
 * The FAERS signal page's view state: what one `taoluFaers` projection read
 * plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has. The `no_match` settlement
 * keeps its own word: the database was reached and matched nothing, which is a
 * different fact from a failure and must not be read as one.
 */

import type {
  TaoluFaersPresentedRun, TaoluFaersPresentedStatus, TaoluFaersProjection,
} from '@deepseek-ai/dsh-tool-faers/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one search keyword may carry, as this panel's copy of the Host's
 * ceiling (`WIRE_BOUNDS.keyword`, which is also `CONFIG_CEILINGS.maxQueryChars`).
 * A deployment configured below it still rejects a longer keyword at the Host,
 * and `tests/faers-view.client.spec.ts` pins this copy against that bound.
 */
export const FAERS_KEYWORD_LIMIT = 500

/** The page's state: no run yet, or one presented run. */
export type FaersView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluFaersPresentedStatus; readonly run: TaoluFaersPresentedRun }

/**
 * The status to present for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedFaersStatusOf(
  run: TaoluFaersPresentedRun | null,
  sessionRunning: boolean,
): TaoluFaersPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluFaers` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function faersViewOf(
  projection: TaoluFaersProjection | undefined,
  sessionRunning: boolean,
): FaersView {
  const run = projection?.latest ?? null
  const status = presentedFaersStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * Localized label key for every status the panel presents. `no_match` is
 * page-scoped because the shared word for an empty table would state the wrong
 * source: this settlement is about the reports a keyword matched.
 */
export const FAERS_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  no_match: 'faers.status.noMatch',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluFaersPresentedStatus, TaoluResearchKey>

/** Localized label key for every outcome the record states. */
export const FAERS_OUTCOME_KEYS = {
  completed: 'faers.outcome.completed',
  no_match: 'faers.outcome.noMatch',
} as const satisfies Record<'completed' | 'no_match', TaoluResearchKey>

/** Localized label key for every facet family a reading can carry. */
export const FAERS_SECTION_KEYS = {
  reaction_soc: 'faers.facet.reactionSoc',
  reaction_pt: 'faers.facet.reactionPt',
  indication: 'faers.facet.indication',
  drug: 'faers.facet.drug',
} as const satisfies Record<'reaction_soc' | 'reaction_pt' | 'indication' | 'drug', TaoluResearchKey>

/** The explanation keys the presented statuses carry. */
const STATUS_DETAIL_KEYS: Partial<Record<TaoluFaersPresentedStatus, TaoluResearchKey>> = {
  running: 'status.detail.running',
  interrupted: 'status.detail.interrupted',
  cancelled: 'status.detail.cancelled',
}

/**
 * The explanation of one presented status.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function faersStatusDetailKey(status: TaoluFaersPresentedStatus): TaoluResearchKey | undefined {
  return STATUS_DETAIL_KEYS[status]
}
