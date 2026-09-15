/**
 * The GBD page's presented-status vocabulary: which label each status carries,
 * the one-line meaning of the statuses whose meaning is not carried by the
 * label, and the reading of a pending run that only a reader can make.
 *
 * Pure values and pure functions over what the panel already has. The Host fold
 * exposes a durable `running` status and a pending count; only a reader knows
 * whether the Session is still running, so the presented status is derived here
 * and nowhere else. Nothing in this module reads assistant prose: the record's
 * conclusion, limitations, evidence, and query record belong to the result card,
 * which reads them from the settled call's own metadata.
 */

import type { TaoluGbdPresentedRun, TaoluGbdPresentedStatus } from '@deepseek-ai/dsh-tool-gbd/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * The statuses whose one-line meaning this module names rather than deriving
 * from the record. A settlement the record itself explains — a conclusion, a
 * limitation, a failure code — is absent by construction.
 */
export type TaoluStatusDetailKey = Extract<
  TaoluResearchKey,
  'status.detail.running' | 'status.detail.interrupted' | 'status.detail.cancelled'
>

/** The localized label of every status the workbench presents. */
export const PRESENTED_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  conditional: 'status.conditional',
  no_match: 'status.no_match',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluGbdPresentedStatus, TaoluResearchKey>

/**
 * The status to present for one projected run.
 *
 * A durable `running` means a call whose result has not landed. It is the
 * Session's liveness that decides how to read it: a call still awaited while
 * the Session runs is `running`, and the same call in a Session that stopped is
 * `interrupted` — an interrupted run is unreported work, never a completed one.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedStatusOf(
  run: TaoluGbdPresentedRun | null,
  sessionRunning: boolean,
): TaoluGbdPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * What a presented status means, in one sentence, for the statuses whose meaning
 * is not carried by the label alone.
 *
 * A settlement the record itself explains — a conclusion, a limitation, a
 * failure code — has no entry here: repeating it would say the same thing twice.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function statusDetailKey(status: TaoluGbdPresentedStatus): TaoluStatusDetailKey | undefined {
  switch (status) {
    case 'running': return 'status.detail.running'
    case 'interrupted': return 'status.detail.interrupted'
    case 'cancelled': return 'status.detail.cancelled'
    case 'completed':
    case 'conditional':
    case 'no_match':
    case 'failed':
      return undefined
  }
}
