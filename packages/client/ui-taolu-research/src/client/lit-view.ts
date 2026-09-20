/**
 * The bibliometrics page's view state: what one `taoluLit` projection read plus
 * the Session's liveness means for the panel.
 *
 * The Host folds the three steps of one literature request into three segments —
 * the drafting call, the expansion call, and the measured run — and this module
 * is the only place that reads them into what the panel renders. It derives
 * nothing the records do not carry: a field an outcome did not reach stays
 * absent, the conclusion shown is the record's own text, and each segment's
 * status is its durable status with `running` read as `interrupted` once the
 * Session that owns it is no longer running.
 *
 * The structure readers normalize what a segment contributes to the builder, so
 * the builder's invariant — exactly one operator fewer than the slots — holds
 * for a record another build wrote as well as for one this build wrote.
 *
 * `pending` and `settled` are deliberately not read. `pending` counts every
 * unsettled call with no record of their order, so it cannot say whether another
 * call is earlier or later than the segment shown; each segment already names
 * the call it presents.
 */

import type {
  TaoluLitDraftRecord, TaoluLitEvidenceLevel, TaoluLitOutcome, TaoluLitPlanRecord, TaoluLitPresentedRun,
  TaoluLitPresentedStatus, TaoluLitProjection, TaoluLitRelation,
} from '@deepseek-ai/dsh-tool-literature/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one topic may carry, as this panel's copy of the bound the Host
 * declares.
 *
 * The Host capability's `maxQueryChars` is a required deployment field whose
 * ceiling is `CONFIG_CEILINGS.maxQueryChars` (`WIRE_BOUNDS.requestField` = 300),
 * and the shipped presets configure exactly that ceiling. This panel cannot read
 * the deployment's value, so it states the ceiling as the copy it is: a
 * deployment configured below it still rejects a longer topic at the Host. The
 * drafting tool is the only caller that carries a topic of this length, so the
 * bound governs the decompose step's input.
 * `tests/lit-view.client.spec.ts` pins the copy against the Host's own exported
 * ceiling rather than against any preset file.
 */
export const LIT_QUERY_LIMIT = 300

/**
 * Distinct term slots one structure may carry, as this panel's copy of the
 * Host's protocol bound.
 *
 * `WIRE_BOUNDS.terms` bounds the drafting and expansion calls' `terms` arrays,
 * and `tests/lit-view.client.spec.ts` pins this copy against that exported
 * bound. The builder refuses to add a slot past it rather than composing a call
 * the Host would refuse with `TERMS_OUT_OF_BOUNDS`.
 */
export const LIT_MAX_TERMS = 8

/**
 * How far one term slot's expansion has come, as the panel presents it.
 *
 * `pending` is the panel's own reading of a segment that carries no plan yet —
 * an expansion that is still running, or one the Host refused before it resolved
 * any slot. It is not a resolution the Host reported, and the panel never states
 * it as one.
 */
export type LitSlotResolution = 'resolved' | 'unresolved' | 'pending'

/** One term slot as the expansion detail presents it. */
export interface LitPlanSlotView {
  /** The slot's subject text, as the caller relayed it. */
  readonly term: string
  /** The English concept this slot searches, or `null` when the capability resolved none. */
  readonly translated: string | null
  /** English synonyms the caller proposed for this slot; empty when it proposed none. */
  readonly synonyms: readonly string[]
  /** MeSH terms the caller proposed for this slot; empty when it proposed none. */
  readonly meshTerms: readonly string[]
  /** Terms this slot contributes to the expression, in proposal order, after curation and `omit`. */
  readonly expansions: readonly string[]
  /** How far this slot's expansion has come. */
  readonly resolution: LitSlotResolution
}

/** The drafting segment as the panel presents it. */
export interface LitDraftView {
  /** The presented status. */
  readonly status: TaoluLitPresentedStatus
  /** The durable record, for the fields the panel states verbatim. */
  readonly record: TaoluLitDraftRecord
  /** The topic the draft is about, as normalized. */
  readonly topic: string
  /** The term slots the builder fills from. */
  readonly terms: readonly string[]
  /** The operators between the slots, one fewer than `terms`. */
  readonly relations: readonly TaoluLitRelation[]
}

/** The expansion segment as the panel presents it. */
export interface LitPlanView {
  /** The presented status. */
  readonly status: TaoluLitPresentedStatus
  /** The durable record, for the fields the panel states verbatim. */
  readonly record: TaoluLitPlanRecord
  /** One entry per term slot, in slot order. */
  readonly slots: readonly LitPlanSlotView[]
  /** The assembled expression, or `null` while a slot is unresolved or the plan was refused. */
  readonly query: string | null
  /** The `omit` entries that matched no expansion term, in input order. */
  readonly unmatchedOmit: readonly string[]
  /** The subject text of every slot the Host reported as unresolved. */
  readonly unresolved: readonly string[]
}

/** The execution segment as the panel presents it. */
export interface LitRunView {
  /** The presented status. */
  readonly status: TaoluLitPresentedStatus
  /** The projected run, including one an earlier build wrote. */
  readonly run: TaoluLitPresentedRun
}

/** The page's state: the segment of each step, each `null` before that step runs. */
export interface LitView {
  /** The most recent drafting call. */
  readonly draft: LitDraftView | null
  /** The most recent expansion call. */
  readonly plan: LitPlanView | null
  /** The most recent execution call. */
  readonly run: LitRunView | null
}

/**
 * The status to present for one projected segment.
 *
 * A durable `running` means a call whose result has not landed; the Session's
 * liveness decides how to read it, and an interrupted call is unreported work
 * rather than a settled one. The projection validates its own value against the
 * capability's schema before serving it, so the status read here is already one
 * the wire admits and needs no runtime re-check.
 * @param step - the projected segment, or `null` before its call.
 * @param sessionRunning - whether the Session that owns the call is running.
 * @returns the presented status, or `undefined` before that call.
 */
export function presentedStatusOf(
  step: { readonly status: TaoluLitPresentedStatus } | null,
  sessionRunning: boolean,
): TaoluLitPresentedStatus | undefined {
  return step === null ? undefined : segmentStatus(step, sessionRunning)
}

/**
 * The presented status of one segment the caller has already established exists.
 * @param step - the projected segment.
 * @param sessionRunning - whether the Session that owns the call is running.
 * @returns the presented status.
 */
function segmentStatus(
  step: { readonly status: TaoluLitPresentedStatus },
  sessionRunning: boolean,
): TaoluLitPresentedStatus {
  return step.status === 'running' && !sessionRunning ? 'interrupted' : step.status
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluLit` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the segments is running.
 * @returns the three segments, each presented under that liveness.
 */
export function litViewOf(
  projection: TaoluLitProjection | undefined,
  sessionRunning: boolean,
): LitView {
  const draft = projection?.draft ?? null
  const plan = projection?.plan ?? null
  const run = projection?.run ?? null
  return {
    draft: draft === null ? null : { status: segmentStatus(draft, sessionRunning), record: draft, ...draftStructure(draft) },
    plan: plan === null ? null : { status: segmentStatus(plan, sessionRunning), record: plan, ...planStructure(plan) },
    run: run === null ? null : { status: segmentStatus(run, sessionRunning), run },
  }
}

/**
 * The structure a drafting segment contributes to the builder.
 *
 * A settled call carries the draft this capability normalized; a call that is
 * still running, or one it refused, carries only the structure the caller
 * relayed, which is what a user then corrects on the panel.
 * @param record - the projected drafting record.
 * @returns the topic, slots, and operators the builder fills from.
 */
function draftStructure(
  record: TaoluLitDraftRecord,
): { topic: string; terms: readonly string[]; relations: readonly TaoluLitRelation[] } {
  const source = record.draft ?? record.input
  return { topic: source.topic, terms: source.terms, relations: relationsFor(source.terms, source.relations) }
}

/**
 * The operator list the builder can hold: exactly one per neighbouring slot pair.
 *
 * A record written by another build may carry a shorter or longer array than the
 * slots require, so this reader truncates and pads rather than handing the
 * builder a structure its own edits would then break.
 * @param terms - the term slots, in order.
 * @param relations - the operators the record carried.
 * @returns one operator per neighbouring pair, defaulting to `AND`.
 */
function relationsFor(
  terms: readonly string[],
  relations: readonly TaoluLitRelation[],
): readonly TaoluLitRelation[] {
  return terms.slice(0, -1).map((_term, index) => relations[index] ?? 'AND')
}

/**
 * The expansion segment's slots, whether or not it settled.
 *
 * A settled plan states each slot's resolution and the terms it contributes. A
 * segment that carries no plan yet states only what the caller relayed, so the
 * panel can still show the proposal and the user's own disabled terms.
 * @param record - the projected expansion record.
 * @returns one view per slot, in slot order.
 */
function planStructure(record: TaoluLitPlanRecord): {
  slots: readonly LitPlanSlotView[]
  query: string | null
  unmatchedOmit: readonly string[]
  unresolved: readonly string[]
} {
  const plan = record.plan
  if (plan === undefined) {
    return {
      slots: record.input.terms.map(term => ({
        term: term.text,
        translated: term.translated ?? null,
        synonyms: term.synonyms ?? [],
        meshTerms: term.meshTerms ?? [],
        expansions: [],
        resolution: 'pending',
      })),
      query: null,
      unmatchedOmit: [],
      unresolved: [],
    }
  }
  return {
    slots: plan.slots.map((slot, index) => ({
      term: slot.term,
      translated: slot.translated,
      synonyms: record.input.terms[index]?.synonyms ?? [],
      meshTerms: record.input.terms[index]?.meshTerms ?? [],
      expansions: slot.expansions,
      resolution: slot.resolution,
    })),
    query: plan.query,
    unmatchedOmit: plan.unmatchedOmit,
    unresolved: plan.slots.filter(slot => slot.resolution === 'unresolved').map(slot => slot.term),
  }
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
