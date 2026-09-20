/**
 * The MIMIC feasibility page's view state: what one `taoluMimic` projection
 * read plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has. The Host folds the durable
 * record; this module presents its fields and derives nothing the record does
 * not carry. A field an outcome did not reach is presented as absent, never as
 * a zero, and the conclusion is the record's own text verbatim.
 *
 * `legacy` is the one status this page explains itself: a successful call
 * whose result carries no structured payload was recorded before the tool
 * persisted one, or came from a nested call, so the page states that instead
 * of presenting a reading or claiming the capability is missing.
 */

import type {
  TaoluMimicPresentedRun, TaoluMimicPresentedStatus, TaoluMimicProjection,
} from '@deepseek-ai/dsh-tool-mimic/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one cohort definition id may carry, as this panel's copy of the
 * Host's wire bound (`WIRE_BOUNDS.cohortId`). The Host validates the id at
 * that bound, and `tests/mimic-view.client.spec.ts` pins this copy against the
 * Host's own exported bound.
 */
export const MIMIC_COHORT_ID_LIMIT = 128

/** The page's state: no run yet, or one presented run. */
export type MimicView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluMimicPresentedStatus; readonly run: TaoluMimicPresentedRun }

/**
 * The status to present for one projected run.
 *
 * A durable `running` means a call whose result has not landed; the Session's
 * liveness decides how to read it, and an interrupted run is unreported work
 * rather than a settled one. The projection validates its own value against
 * the capability's schema before serving it, so the status read here is already
 * one the wire admits.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedMimicStatusOf(
  run: TaoluMimicPresentedRun | null,
  sessionRunning: boolean,
): TaoluMimicPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluMimic` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function mimicViewOf(
  projection: TaoluMimicProjection | undefined,
  sessionRunning: boolean,
): MimicView {
  const run = projection?.latest ?? null
  const status = presentedMimicStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * Localized label key for every status the panel presents.
 *
 * Five of the seven words are the workbench's shared status vocabulary
 * (`status.*`). `unavailable` names the explicit degradation of a source whose
 * fields are missing, and `legacy` names a record this build cannot read — not
 * a failure, so neither may borrow a neighbouring word.
 */
export const MIMIC_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  unavailable: 'mimic.status.unavailable',
  legacy: 'mimic.status.legacy',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluMimicPresentedStatus, TaoluResearchKey>

/**
 * The one-line meaning of a status whose label alone does not carry it. A
 * settlement the record itself explains — a funnel, a verdict, a limitation, a
 * failure code — has no entry here.
 */
const STATUS_DETAIL_KEYS: Partial<Record<TaoluMimicPresentedStatus, TaoluResearchKey>> = {
  running: 'status.detail.running',
  interrupted: 'status.detail.interrupted',
  cancelled: 'status.detail.cancelled',
  // A legacy record is the page's to explain: its payload predates the tool's
  // structured envelope, or the call was nested and never persisted one.
  legacy: 'mimic.projection.legacyNoMeta',
}

/**
 * The explanation of one presented status.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function mimicStatusDetailKey(status: TaoluMimicPresentedStatus): TaoluResearchKey | undefined {
  return STATUS_DETAIL_KEYS[status]
}
