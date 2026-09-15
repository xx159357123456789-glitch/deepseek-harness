/**
 * The bibliometrics page's view state: what one `taoluLit` projection read plus
 * the Session's liveness means for the panel.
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
  TaoluLitEvidenceLevel, TaoluLitOutcome, TaoluLitPresentedRun, TaoluLitPresentedStatus,
  TaoluLitProjection,
} from '@deepseek-ai/dsh-tool-literature/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one request may carry, as this panel's copy of the bound the Host
 * declares.
 *
 * The Host capability's `maxQueryChars` is a required deployment field whose
 * ceiling is `CONFIG_CEILINGS.maxQueryChars` (`WIRE_BOUNDS.requestField` = 300),
 * and the shipped presets configure exactly that ceiling. This panel cannot read
 * the deployment's value, so it states the ceiling as the copy it is: a
 * deployment configured below it still rejects a longer request at the Host.
 * `tests/lit-view.client.spec.ts` pins the copy against the Host's own exported
 * ceiling rather than against any preset file.
 */
export const LIT_QUERY_LIMIT = 300

/** The page's state: no run yet, a run in flight, a failure, or one presented run. */
export type LitView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluLitPresentedStatus; readonly run: TaoluLitPresentedRun }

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
export function presentedStatusOf(
  run: TaoluLitPresentedRun | null,
  sessionRunning: boolean,
): TaoluLitPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluLit` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function litViewOf(
  projection: TaoluLitProjection | undefined,
  sessionRunning: boolean,
): LitView {
  const run = projection?.latest ?? null
  const status = presentedStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/** Localized label key for every status the panel presents. */
export const LIT_STATUS_KEYS = {
  running: 'lit.status.running',
  interrupted: 'lit.status.interrupted',
  completed: 'lit.status.completed',
  no_results: 'lit.status.noResults',
  conditional: 'lit.status.conditional',
  failed: 'lit.status.failed',
  cancelled: 'lit.status.cancelled',
} as const satisfies Record<TaoluLitPresentedStatus, TaoluResearchKey>

/** Localized label key for every outcome the record states. */
export const LIT_OUTCOME_KEYS = {
  completed: 'lit.outcome.completed',
  no_results: 'lit.outcome.noResults',
  conditional: 'lit.outcome.conditional',
} as const satisfies Record<TaoluLitOutcome, TaoluResearchKey>

/** Localized label key for every coverage level the repetition pre-check reports. */
export const LIT_EVIDENCE_KEYS = {
  no_coverage_found: 'lit.evidence.noCoverageFound',
  possible_coverage: 'lit.evidence.possibleCoverage',
  clear_coverage: 'lit.evidence.clearCoverage',
  indeterminate: 'lit.evidence.indeterminate',
} as const satisfies Record<TaoluLitEvidenceLevel, TaoluResearchKey>

/**
 * The word for one coverage level, falling back to no label.
 *
 * The four levels are the record's own discriminant, so each has its own word in
 * the dictionary. A level this build does not know has none, and the panel then
 * states the raw value it read rather than folding it into a neighbouring word.
 * @param level - the level the record reported.
 * @returns the localization key of that level's label, or `undefined`.
 */
export function evidenceKeyOf(level: string): TaoluResearchKey | undefined {
  return (LIT_EVIDENCE_KEYS as Record<string, TaoluResearchKey>)[level]
}
