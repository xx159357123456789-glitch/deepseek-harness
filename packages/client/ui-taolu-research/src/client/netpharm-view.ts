/**
 * The network-pharmacology page's view state: what one
 * `taoluNetworkPharmacology` projection read plus the Session's liveness means
 * for the panel.
 *
 * Pure functions over values the panel already has. This envelope carries no
 * outcome discriminator: a run either settled with a reading or it did not, so
 * the page presents the two evidence levels the record keeps apart and never
 * promotes a name-level hit into target evidence.
 */

import type {
  TaoluNetworkPharmacologyPresentedRun, TaoluNetworkPharmacologyPresentedStatus, TaoluNetworkPharmacologyProjection,
} from '@deepseek-ai/dsh-tool-network-pharmacology/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one name may carry, as this panel's copy of the Host's request
 * bound (`WIRE_BOUNDS.query`, which is also `CONFIG_CEILINGS.maxQueryChars`).
 * A deployment configured below it still rejects a longer name at the Host,
 * and `tests/netpharm-view.client.spec.ts` pins this copy against that bound.
 */
export const NETPHARM_QUERY_LIMIT = 200

/** The page's state: no run yet, or one presented run. */
export type NetworkPharmacologyView =
  | { readonly kind: 'empty' }
  | {
    readonly kind: 'run'
    readonly status: TaoluNetworkPharmacologyPresentedStatus
    readonly run: TaoluNetworkPharmacologyPresentedRun
  }

/**
 * The status to present for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedNetworkPharmacologyStatusOf(
  run: TaoluNetworkPharmacologyPresentedRun | null,
  sessionRunning: boolean,
): TaoluNetworkPharmacologyPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluNetworkPharmacology` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function networkPharmacologyViewOf(
  projection: TaoluNetworkPharmacologyProjection | undefined,
  sessionRunning: boolean,
): NetworkPharmacologyView {
  const run = projection?.latest ?? null
  const status = presentedNetworkPharmacologyStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/** Localized label key for every status the panel presents. */
export const NETPHARM_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluNetworkPharmacologyPresentedStatus, TaoluResearchKey>

/** The explanation keys the presented statuses carry. */
const STATUS_DETAIL_KEYS: Partial<Record<TaoluNetworkPharmacologyPresentedStatus, TaoluResearchKey>> = {
  running: 'status.detail.running',
  interrupted: 'status.detail.interrupted',
  cancelled: 'status.detail.cancelled',
}

/**
 * The explanation of one presented status.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function networkPharmacologyStatusDetailKey(
  status: TaoluNetworkPharmacologyPresentedStatus,
): TaoluResearchKey | undefined {
  return STATUS_DETAIL_KEYS[status]
}
