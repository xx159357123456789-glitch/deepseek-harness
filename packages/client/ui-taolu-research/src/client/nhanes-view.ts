/**
 * The NHANES dictionary page's view state: what one `taoluNhanesDictionary`
 * projection read plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has, and the only module that
 * decides what a projected run shows. The Host folds the durable record; this
 * module presents its fields and derives nothing the record does not carry. A
 * field an outcome did not reach is presented as absent, never as a zero or an
 * empty claim, and no conclusion is computed here: the record's own conclusion
 * is shown verbatim.
 *
 * `pending` is deliberately not read. It counts every unsettled call with no
 * record of their order, so it cannot say whether another call is earlier or
 * later than the one shown; this page presents the latest call and says nothing
 * about any other.
 */

import type {
  TaoluNhanesPresentedRun, TaoluNhanesPresentedStatus, TaoluNhanesProjection,
} from '@deepseek-ai/dsh-tool-nhanes-dictionary/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one keyword may carry, as this panel's copy of the request bound.
 *
 * The Host capability's `maxQueryChars` is a required deployment field whose
 * ceiling is the protocol's request bound of 512 characters. This panel cannot
 * read the deployment's value, so it states the ceiling as the copy it is: a
 * deployment configured below it still rejects a longer keyword at the Host.
 * The workspace spec pins this copy against the Host's own exported ceiling
 * rather than against any preset file.
 */
export const NHANES_KEYWORD_LIMIT = 512

/** The page's state: no run yet, or one presented run. */
export type NhanesView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluNhanesPresentedStatus; readonly run: TaoluNhanesPresentedRun }

/**
 * The status to present for one projected run.
 *
 * A durable `running` means a call whose result has not landed; the Session's
 * liveness decides how to read it, and an interrupted run is unreported work
 * rather than a settled one. The projection validates its own value against the
 * capability's schema before serving it, so the status read here is already one
 * the wire admits and needs no runtime re-check.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedNhanesStatusOf(
  run: TaoluNhanesPresentedRun | null,
  sessionRunning: boolean,
): TaoluNhanesPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluNhanesDictionary` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function nhanesViewOf(
  projection: TaoluNhanesProjection | undefined,
  sessionRunning: boolean,
): NhanesView {
  const run = projection?.latest ?? null
  const status = presentedNhanesStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * Localized label key for every status the panel presents.
 *
 * Five of the six words are the workbench's shared status vocabulary
 * (`status.*`); only `no_match` names a settlement whose shared word would
 * state the wrong source — the shared one speaks of a table, this one of the
 * one dictionary — so it alone is page-scoped.
 */
export const NHANES_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  no_match: 'nhanes.status.noMatch',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluNhanesPresentedStatus, TaoluResearchKey>

/**
 * What a presented status means, in one sentence, for the statuses whose
 * meaning is not carried by the label alone. A settlement the record itself
 * explains — a conclusion, a limitation, a failure code — has no entry here.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function nhanesStatusDetailKey(status: TaoluNhanesPresentedStatus): TaoluResearchKey | undefined {
  switch (status) {
    case 'running': return 'status.detail.running'
    case 'interrupted': return 'status.detail.interrupted'
    case 'cancelled': return 'status.detail.cancelled'
    case 'no_match': return 'nhanes.status.noMatch.detail'
    case 'completed':
    case 'failed':
      return undefined
  }
}
