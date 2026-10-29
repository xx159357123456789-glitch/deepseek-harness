/**
 * The bibliometrics module's workspace: the four steps of one literature
 * request, then the reading of the run the Host folded.
 *
 * The steps are the product's own sequence, and each one is a separate Session
 * message: the topic is decomposed into term slots, the user owns the slots and
 * the operators between them in the builder, the structure is expanded into
 * searchable English terms — where each expansion term can be disabled, and
 * disabling relays a new expansion — and only the confirmation spends real
 * PubMed requests. Everything the panel submits names the tool the model is
 * asked for, because the model is what calls the capability: this package talks
 * to no Remote, HTTP endpoint, or capability of its own.
 *
 * The builder's own state is local and the Query box's hand edit is
 * authoritative, so the expression measured is the one the user confirmed. Every
 * reading below the steps is a durable field of the `taoluLit` record: a field
 * an outcome did not reach is presented as absent rather than as a zero, and the
 * conclusion is the record's own text verbatim.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluLitArticle, TaoluLitProjection, TaoluLitRelation, TaoluLitSimilarTopic,
} from '@deepseek-ai/dsh-tool-literature/types'
import {
  LIT_OUTCOME_KEYS, LIT_STATUS_KEYS, LIT_QUERY_LIMIT, evidenceKeyOf, litViewOf,
  type LitDraftView, type LitPlanSlotView, type LitPlanView, type LitRunView,
} from './lit-view.ts'
import {
  EMPTY_BUILDER, LitBuilder, addSlot, builderDraftOf, removeSlot, setRelation, setSlotText, type BuilderDraft,
} from './LitBuilder.tsx'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey, TaoluResearchT } from './locales.ts'
import css from './LitWorkspace.module.css'
// Type sizes and spacing for the four steps' own blocks, which the builder module
// states beside the builder that shares them.
import flow from './LitBuilder.module.css'

/**
 * The Host's refusal code for an expansion whose every term a slot lost.
 *
 * The client states the code so it can present that one refusal in the user's
 * own words; `tests/lit-workspace.client.spec.tsx` pins it against the Host's
 * exported `TAOLU_LIT_STRUCTURE_REFUSALS`.
 */
const SLOT_LOST_EVERY_TERM_REFUSAL = 'EMPTY_TERM_GROUP'

/** Props of the bibliometrics workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface LitWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluLit` projection, or `undefined` while the capability is absent. */
  projection: TaoluLitProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one literature request through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type LitResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's bibliometrics page: the tab's own reads, then the
 * workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function LitResearchPanel({ useSession, useProjection, useInput, inputActions, t }: LitResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluLit')
  return (
    <section className={css.page} aria-label={t('lit.title')}>
      <LitWorkspace
        running={running}
        projection={projection as TaoluLitProjection | undefined}
        composerFree={composerIsFree(input)}
        onSubmitRequest={(request) => {
          inputActions.setDraft(request)
          inputActions.submit()
        }}
        t={t}
      />
    </section>
  )
}

/** One expansion term the user disabled, and the slot it belongs to. */
export interface LitDisabledTerm {
  /** The subject text of the slot the term came from. */
  readonly slot: string
  /** The expansion term itself, matched by the Host exactly and case-sensitively. */
  readonly term: string
}

/** One expansion relay: the structure the builder holds, and the terms the user disabled. */
export interface LitExpandRequest {
  /** The topic the structure is about. */
  readonly topic: string
  /** The slot texts, in expression order. */
  readonly slots: readonly string[]
  /** The operators between them. */
  readonly relations: readonly TaoluLitRelation[]
  /** The disabled terms, which the Host applies to their own slots. */
  readonly omit: readonly string[]
}

/**
 * The `omit` list for the slots a structure currently carries.
 *
 * A term disabled under a slot the user has since removed names no expansion
 * term any more, so it is dropped here rather than relayed as an entry the Host
 * would report back as unmatched.
 * @param slots - the slot texts, in expression order.
 * @param disabled - every term the user has disabled, with its slot.
 * @returns the disabled terms of the carried slots, in slot order.
 */
export function omittedTerms(slots: readonly string[], disabled: readonly LitDisabledTerm[]): readonly string[] {
  return slots.flatMap(slot => disabled.filter(entry => entry.slot === slot).map(entry => entry.term))
}

/** One slot's term list as a message states it: the slots in order, numbered. */
function termsText(slots: readonly string[]): string {
  return slots.map((slot, index) => `${String(index + 1)}. ${slot}`).join(' / ')
}

/** One operator list as a message states it, or the dictionary's word for none. */
function relationsText(relations: readonly TaoluLitRelation[], t: TaoluResearchT): string {
  return relations.length === 0 ? t('lit.listNone') : relations.join('、')
}

/** One disabled-term list as a message states it, or the dictionary's word for none. */
function omitText(omit: readonly string[], t: TaoluResearchT): string {
  return omit.length === 0 ? t('lit.listNone') : omit.join('、')
}

/**
 * The message one topic submits: the drafting request.
 *
 * The message names the tool the model must call, in Chinese, as the request the
 * product's own workflow expects, and carries the topic as typed and trimmed.
 * The same value the counter reports and the guard measures is the value the
 * composer receives, so the three can never disagree.
 * @param topic - the topic as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the topic is blank.
 */
export function composeDecomposeRequest(topic: string, t: TaoluResearchT): string {
  const trimmed = topic.trim()
  if (trimmed === '') return ''
  return t('lit.request.decompose', { topic: trimmed })
}

/**
 * The topic a hand-filled builder submits: the slot texts joined, for a user
 * who skipped the drafting step and whose structure already states the topic.
 *
 * The Host requires a non-empty topic on every call, and the drafting step
 * fills it from the topic field; this is the builder's own source for the same
 * field, so hand-filled slots are never refused for a topic they already carry.
 * The joined text obeys the Host's bound the same way a typed topic does: an
 * over-long join is refused there with its own message.
 * @param slots - the slot texts, in expression order.
 * @returns the joined slot texts, or '' when no slot carries text.
 */
export function topicOfSlots(slots: readonly string[]): string {
  return slots.map(slot => slot.trim()).filter(slot => slot !== '').join('、')
}

/**
 * The message one expansion submits: the structure the user confirmed, relayed
 * verbatim, with the terms the user disabled.
 * @param request - the topic, the slots, the operators, and the disabled terms.
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeExpandRequest(request: LitExpandRequest, t: TaoluResearchT): string {
  return t('lit.request.expand', {
    topic: request.topic,
    terms: termsText(request.slots),
    relations: relationsText(request.relations, t),
    omit: omitText(request.omit, t),
  })
}

/**
 * The message one confirmation submits: the expression the user confirmed,
 * verbatim, including any hand edit the Query box carries.
 * @param request - the topic and the confirmed expression.
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeExecuteRequest(request: { topic: string; query: string }, t: TaoluResearchT): string {
  return t('lit.request.execute', { topic: request.topic, query: request.query })
}

/**
 * Render the bibliometrics workspace: the four steps over the projected reading.
 *
 * Every verb that writes into the composer is drawn disabled while that composer
 * holds a draft, an attachment, or a submission in flight, and the panel states
 * why. The topic field also submits on Enter, which no `disabled` attribute can
 * gate, so that one path repeats the refusal in its own handler.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function LitWorkspace({ running, projection, composerFree, onSubmitRequest, t }: LitWorkspaceProps) {
  const view = litViewOf(projection, running)
  const [topic, setTopic] = useState('')
  const [topicError, setTopicError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const [edited, setEdited] = useState<BuilderDraft | null>(null)
  const [disabled, setDisabled] = useState<readonly LitDisabledTerm[]>([])
  const [handEdit, setHandEdit] = useState<{ query: string; structure: string } | null>(null)
  const [expandError, setExpandError] = useState<'needTopic' | 'needSlots' | undefined>(undefined)
  const [confirmError, setConfirmError] = useState<'needTopic' | 'needQuery' | 'staleQuery' | undefined>(undefined)

  const projected = builderDraftOf(view.draft)
  // The user's own edits win until a newer draft arrives; a draft they have
  // already begun editing keeps their structure rather than resetting it.
  const builder = edited !== null && (projected === null || projected.callId === edited.callId)
    ? edited
    : projected ?? EMPTY_BUILDER
  // An edited topic must supersede a projected draft rather than making a newer
  // expansion look current under the old draft's topic.
  const requestTopic = topic.trim() !== '' ? topic.trim() : view.draft?.topic ?? ''
  const omit = omittedTerms(builder.slots, disabled)
  const relayTopic = requestTopic !== '' ? requestTopic : topicOfSlots(builder.slots)
  const structure = JSON.stringify([relayTopic, builder.slots, builder.relations, omit])
  const planInput = view.plan?.record.input
  const planMatches = planInput !== undefined
    && planInput.topic === relayTopic
    && planInput.terms.length === builder.slots.length
    && planInput.terms.every((term, index) => term.text === builder.slots[index])
    && planInput.relations.length === builder.relations.length
    && planInput.relations.every((relation, index) => relation === builder.relations[index])
    && planInput.omit.length === omit.length
    && planInput.omit.every((term, index) => term === omit[index])
  const query = handEdit?.query ?? (planMatches ? view.plan?.query : null) ?? ''
  const stalePlan = !planMatches && view.plan?.query != null
  const changedHandEdit = handEdit !== null && handEdit.structure !== structure

  const edit = (next: BuilderDraft) => {
    setEdited(next)
    setExpandError(undefined)
    setConfirmError(undefined)
  }
  const decompose = () => {
    if (!composerFree) return
    const trimmed = topic.trim()
    if (trimmed === '') {
      setTopicError('empty')
      return
    }
    // The bound the Host declares is on the topic it receives as this call's
    // topic field, so the guard measures the topic; the composed message names
    // the tool beside it.
    if (trimmed.length > LIT_QUERY_LIMIT) {
      setTopicError('tooLong')
      return
    }
    setTopicError(undefined)
    onSubmitRequest(composeDecomposeRequest(trimmed, t))
  }
  const expand = () => {
    if (relayTopic === '') {
      setExpandError('needTopic')
      return
    }
    if (builder.slots.length === 0 || builder.slots.some(slot => slot.trim() === '')) {
      setExpandError('needSlots')
      return
    }
    setExpandError(undefined)
    onSubmitRequest(composeExpandRequest(
      { topic: relayTopic, slots: builder.slots, relations: builder.relations, omit },
      t,
    ))
  }
  // Disabling a term is a submit of its own: the Host applies `omit` to the
  // structure it is relayed, so the expression is reassembled where it is owned.
  const toggleTerm = (slot: string, term: string) => {
    const off = disabled.some(entry => entry.slot === slot && entry.term === term)
      ? disabled.filter(entry => !(entry.slot === slot && entry.term === term))
      : [...disabled, { slot, term }]
    setDisabled(off)
    setExpandError(undefined)
    setConfirmError(undefined)
    onSubmitRequest(composeExpandRequest(
      { topic: relayTopic, slots: builder.slots, relations: builder.relations, omit: omittedTerms(builder.slots, off) },
      t,
    ))
  }
  const confirm = () => {
    if (relayTopic === '') {
      setConfirmError('needTopic')
      return
    }
    if (query.trim() === '') {
      setConfirmError(stalePlan ? 'staleQuery' : 'needQuery')
      return
    }
    setConfirmError(undefined)
    onSubmitRequest(composeExecuteRequest({ topic: relayTopic, query }, t))
  }
  return (
    <>
      <div className={css.controls}>
        <p className={css.controlsTitle}>{t('lit.title')}</p>
        <p className={css.intro}>{t('lit.intro')}</p>
        <h3 className={css.sectionTitle}>{t('lit.step.topic')}</h3>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('lit.topic')}</span>
          <input
            className={css.input}
            type="text"
            value={topic}
            placeholder={t('lit.topic.placeholder')}
            aria-label={t('lit.topic.aria')}
            onChange={(event) => {
              setTopic(event.target.value)
              setTopicError(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') decompose()
            }}
          />
        </label>
        {/* The count is the topic's own characters, which is the value the Host's
            `maxQueryChars` bounds. The bound is this panel's copy of the ceiling
            the Host declares; a deployment configured below it still rejects at
            the Host. */}
        <p
          className={clsx(css.counter, topic.trim().length > LIT_QUERY_LIMIT ? css.counterOver : undefined)}
          role="status"
        >
          {t('lit.counter', { used: String(topic.trim().length), limit: String(LIT_QUERY_LIMIT) })}
        </p>
        <p className={css.detail}>{t('lit.draftLifetime')}</p>
        {topicError !== undefined && <p className={css.error} role="alert">{t(TOPIC_ERROR_KEYS[topicError])}</p>}
        {!composerFree && <p className={css.attention} role="status">{t('lit.composerBusy')}</p>}
        <button
          type="button"
          className={css.start}
          disabled={!composerFree}
          onClick={decompose}
        >
          <IconSearchOutline16 className={css.startGlyph} size={14} />
          {t('lit.decompose')}
        </button>
        {view.draft !== null && <DraftState view={view.draft} t={t} />}
      </div>

      <LitBuilder
        draft={builder}
        query={query}
        handEdited={handEdit !== null}
        onAddSlot={() => { edit(addSlot(builder)) }}
        onRemoveSlot={(index) => { edit(removeSlot(builder, index)) }}
        onSetSlotText={(index, text) => { edit(setSlotText(builder, index, text)) }}
        onSetRelation={(index, relation) => { edit(setRelation(builder, index, relation)) }}
        onEditQuery={(value) => {
          setHandEdit({ query: value, structure })
          setConfirmError(undefined)
        }}
        onResetQuery={() => { setHandEdit(null) }}
        t={t}
      />

      <div className={flow.action}>
        <p className={css.detail}>{t('lit.expand.hint')}</p>
        <button type="button" className={css.start} disabled={!composerFree} onClick={expand}>
          {t('lit.expand')}
        </button>
        {expandError !== undefined && <p className={css.error} role="alert">{t(FLOW_ERROR_KEYS[expandError])}</p>}
      </div>

      <PlanDetail
        view={view.plan}
        current={planMatches}
        disabled={disabled}
        composerFree={composerFree}
        onToggle={toggleTerm}
        t={t}
      />

      <div className={flow.action}>
        <h3 className={css.sectionTitle}>{t('lit.step.confirm')}</h3>
        <p className={css.detail}>{t('lit.confirm.hint')}</p>
        {stalePlan && handEdit === null && (
          <p className={css.attention} role="status">{t('lit.plan.stale')}</p>
        )}
        {changedHandEdit && (
          <p className={css.attention} role="status">{t('lit.builder.changedHandEdit')}</p>
        )}
        <button type="button" className={css.start} disabled={!composerFree} onClick={confirm}>
          {t('lit.confirm')}
        </button>
        {confirmError !== undefined && <p className={css.error} role="alert">{t(FLOW_ERROR_KEYS[confirmError])}</p>}
      </div>

      {view.run === null ? <EmptyRun t={t} /> : <RunRecord view={view.run} t={t} />}
    </>
  )
}

/** Localized message key for each refusal the topic control can report. */
const TOPIC_ERROR_KEYS = {
  empty: 'lit.needTopic',
  tooLong: 'lit.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** Localized message key for each refusal a relay can report. */
const FLOW_ERROR_KEYS = {
  needTopic: 'lit.needTopic',
  needSlots: 'lit.needSlots',
  needQuery: 'lit.needQuery',
  staleQuery: 'lit.plan.stale',
} as const satisfies Record<'needTopic' | 'needSlots' | 'needQuery' | 'staleQuery', TaoluResearchKey>

/**
 * The drafting step's result: how the call the builder is showing settled.
 *
 * The structure itself is drawn by the builder above, and a refusal names the
 * rule the model's argument broke, so the user can correct the one thing that
 * was wrong rather than guessing.
 */
function DraftState({ view, t }: { view: LitDraftView; t: TaoluResearchT }) {
  return (
    <div className={flow.step}>
      <p className={flow.stepState}>{t(LIT_STATUS_KEYS[view.status])}</p>
      {view.status === 'running' && <p className={css.detail}>{t('lit.draft.running')}</p>}
      {view.status === 'completed' && <p className={css.detail}>{t('lit.draft.done')}</p>}
      {view.status === 'interrupted' && <p className={css.detail}>{t('lit.draft.interrupted')}</p>}
      {(view.status === 'failed' || view.status === 'cancelled') && (
        <>
          <p className={css.detail}>{t('lit.draft.failed')}</p>
          {view.record.error !== undefined && (
            <p className={css.error}>{t('failed.code', { code: view.record.error.code })}</p>
          )}
          {view.record.error !== undefined && view.record.error.message !== '' && (
            <p className={css.muted}>{view.record.error.message}</p>
          )}
        </>
      )}
    </div>
  )
}

/** Localized word for each way one term slot's expansion can have come. */
const RESOLUTION_KEYS = {
  resolved: 'lit.plan.slotResolved',
  unresolved: 'lit.plan.slotUnresolved',
  pending: 'lit.plan.slotPending',
} as const satisfies Record<LitPlanSlotView['resolution'], TaoluResearchKey>

/**
 * The expansion step's result: every slot's proposal, the terms it contributes,
 * and the two facts the Host reports separately — disabled entries that matched
 * no term, and slots it could not resolve.
 */
function PlanDetail({ view, current, disabled, composerFree, onToggle, t }: {
  view: LitPlanView | null
  current: boolean
  disabled: readonly LitDisabledTerm[]
  composerFree: boolean
  onToggle: (slot: string, term: string) => void
  t: TaoluResearchT
}) {
  if (view === null) {
    return (
      <section className={css.section}>
        <h3 className={css.sectionTitle}>{t('lit.step.plan')}</h3>
        <p className={css.muted}>{t('lit.plan.none')}</p>
      </section>
    )
  }
  const emptyGroup = view.record.error?.code === SLOT_LOST_EVERY_TERM_REFUSAL
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{t('lit.step.plan')}</h3>
      <p className={flow.stepState}>{t(LIT_STATUS_KEYS[view.status])}</p>
      {view.status === 'running' && <p className={css.detail}>{t('lit.plan.running')}</p>}
      {view.status === 'completed' && <p className={css.detail}>{t(current ? 'lit.plan.done' : 'lit.plan.outdated')}</p>}
      {view.status === 'interrupted' && <p className={css.detail}>{t('lit.plan.interrupted')}</p>}
      {(view.status === 'failed' || view.status === 'cancelled') && (
        <>
          <p className={css.detail}>{t('lit.plan.refused')}</p>
          {view.record.error !== undefined && (
            <p className={css.error}>{t('failed.code', { code: view.record.error.code })}</p>
          )}
          {view.record.error !== undefined && view.record.error.message !== '' && (
            <p className={css.muted}>{view.record.error.message}</p>
          )}
          {emptyGroup && <p className={css.attention} role="status">{t('lit.plan.emptyGroup')}</p>}
        </>
      )}
      {view.unmatchedOmit.length > 0 && (
        <p className={css.attention} role="status">
          {t('lit.plan.unmatchedOmit', { terms: view.unmatchedOmit.join('、') })}
        </p>
      )}
      {view.unresolved.length > 0 && (
        <p className={css.attention} role="status">
          {t('lit.plan.unresolved', { terms: view.unresolved.join('、') })}
        </p>
      )}
      <ul className={css.list}>
        {view.slots.map((slot, index) => (
          <PlanSlot
            key={index}
            slot={slot}
            index={index}
            disabled={disabled}
            composerFree={composerFree}
            onToggle={onToggle}
            t={t}
          />
        ))}
      </ul>
    </section>
  )
}

/**
 * One slot's expansion detail: the concept it resolves to, the proposal the
 * caller relayed, and one toggle per expansion term.
 *
 * The toggles are the terms the expression actually carries, plus the terms the
 * user has disabled — a disabled term leaves the expression, and it is that list
 * which lets the user put it back.
 */
function PlanSlot({ slot, index, disabled, composerFree, onToggle, t }: {
  slot: LitPlanSlotView
  index: number
  disabled: readonly LitDisabledTerm[]
  composerFree: boolean
  onToggle: (slot: string, term: string) => void
  t: TaoluResearchT
}) {
  const off = disabled.filter(entry => entry.slot === slot.term).map(entry => entry.term)
  const shown = [...slot.expansions, ...off.filter(term => !slot.expansions.includes(term))]
  return (
    <li className={css.article}>
      <p className={css.articleTitle}>{t('lit.plan.slot', { n: String(index + 1), term: slot.term })}</p>
      <p className={css.muted}>{t(RESOLUTION_KEYS[slot.resolution])}</p>
      <p className={css.muted}>
        {slot.translated === null
          ? t('lit.plan.translatedNone')
          : t('lit.plan.translated', { term: slot.translated })}
      </p>
      {slot.synonyms.length > 0 && (
        <p className={css.muted}>{t('lit.plan.synonyms', { terms: slot.synonyms.join('、') })}</p>
      )}
      {slot.meshTerms.length > 0 && (
        <p className={css.muted}>{t('lit.plan.mesh', { terms: slot.meshTerms.join('、') })}</p>
      )}
      {shown.length === 0
        ? <p className={css.muted}>{t('lit.plan.noTerms')}</p>
        : (
          <>
            <p className={css.muted}>{t('lit.plan.terms')}</p>
            <div className={flow.terms}>
              {shown.map(term => (
                <button
                  key={term}
                  type="button"
                  className={clsx(flow.term, off.includes(term) ? flow.termOff : undefined)}
                  disabled={!composerFree}
                  aria-pressed={off.includes(term)}
                  aria-label={t(off.includes(term) ? 'lit.plan.termOn' : 'lit.plan.termOff', { term })}
                  onClick={() => { onToggle(slot.term, term) }}
                >
                  {term}
                </button>
              ))}
            </div>
          </>
        )}
    </li>
  )
}

/** The state a Session with no literature record shows. */
function EmptyRun({ t }: { t: TaoluResearchT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('lit.empty.title')}</p>
      <p className={css.detail}>{t('lit.empty.detail')}</p>
    </div>
  )
}

/**
 * The execution step's reading, in the order the panel contract fixes: the
 * status the run settled with, the literature volume with its source, the
 * coverage judgement, the candidate articles, the similar topics, the record's
 * own conclusion, and the limits it states.
 */
function RunRecord({ view, t }: { view: LitRunView; t: TaoluResearchT }) {
  const { run, status } = view
  // A field an outcome did not reach is absent rather than empty: each list is
  // read once, so the count the section title states and the rows it draws are
  // the same value.
  const articles = run.topArticles ?? []
  const topics = run.similarTopics ?? []
  const limitations = run.limitations ?? []
  return (
    <>
      <Section title={t('lit.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(LIT_STATUS_KEYS[status])}</span>
        </p>
        {status === 'running' && <p className={css.detail}>{t('lit.status.running.detail')}</p>}
        {status === 'interrupted' && <p className={css.detail}>{t('lit.status.interrupted.detail')}</p>}
        {status === 'no_results' && <p className={css.detail}>{t('lit.status.noResults.detail')}</p>}
        {status === 'conditional' && <p className={css.detail}>{t('lit.status.conditional.detail')}</p>}
        {status === 'cancelled' && <p className={css.detail}>{t('lit.status.cancelled.detail')}</p>}
        {run.topic !== undefined && run.topic !== '' && (
          <p className={css.detail}>{t('lit.topicOf', { topic: run.topic })}</p>
        )}
        {run.outcome !== undefined && <p className={css.muted}>{t(LIT_OUTCOME_KEYS[run.outcome])}</p>}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('lit.section.volume')}>
        {run.volume === undefined
          ? <p className={css.muted}>{t('lit.volume.none')}</p>
          : (
            <>
              <p className={css.text}>{t('lit.volume.total', { total: String(run.volume.totalResults) })}</p>
              <p className={css.muted}>{t('lit.volume.source', { source: run.volume.source })}</p>
              <p className={css.muted}>{t('lit.volume.retrievedAt', { at: run.volume.retrievedAt })}</p>
            </>
          )}
        {/* The locator is the record's own evidence of where the reading came
            from, so it is stated verbatim with the version of the descriptor it
            was read under: a reader reproducing this run needs both. */}
        {run.source !== undefined && (
          <>
            <p className={css.text}>{run.source.locator}</p>
            <p className={css.muted}>
              {t('lit.source.version', { id: run.source.id, version: String(run.source.version) })}
            </p>
          </>
        )}
        {run.query !== undefined && run.query !== '' && (
          <p className={css.muted}>{t('lit.volume.query', { query: run.query })}</p>
        )}
      </Section>
      <Section title={t('lit.section.coverage')}>
        {run.duplicateCheck === undefined
          ? <p className={css.muted}>{t('lit.coverage.none')}</p>
          : (
            <>
              <p className={css.text}>
                {t('lit.coverage.level', { level: coverageWord(run.duplicateCheck.evidenceLevel, t) })}
              </p>
              <p className={css.muted}>{t('lit.coverage.notDuplicate')}</p>
              <p className={css.muted}>
                {t('lit.coverage.detail', { total: String(run.duplicateCheck.totalResults) })}
              </p>
            </>
          )}
      </Section>
      <Section title={t('lit.section.articles', { n: String(articles.length) })}>
        {articles.length === 0
          ? <p className={css.muted}>{t('lit.articles.none')}</p>
          : <Articles articles={articles} t={t} />}
      </Section>
      <Section title={t('lit.section.similar', { n: String(topics.length) })}>
        {topics.length === 0
          ? <p className={css.muted}>{t('lit.similar.none')}</p>
          : <SimilarTopics topics={topics} t={t} />}
      </Section>
      <Section title={t('lit.section.conclusion')}>
        {run.conclusion === undefined || run.conclusion === ''
          ? <p className={css.muted}>{t('lit.conclusion.none')}</p>
          : <p className={css.text}>{run.conclusion}</p>}
      </Section>
      <Section title={t('lit.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('lit.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('lit.limitations.none')}</p>
            : (
              <ul className={css.list}>
                {limitations.map(line => <li key={line}>{line}</li>)}
              </ul>
            )}
        </div>
      </Section>
    </>
  )
}

/**
 * The word for one coverage level.
 *
 * A level this build has no label for is stated by the raw value it read: that
 * keeps a record written by another build readable without inventing a word for
 * it.
 * @param level - the level the record reported.
 * @param t - the workspace's translate thunk.
 * @returns the localized word, or the raw level.
 */
function coverageWord(level: string, t: TaoluResearchT): string {
  const key = evidenceKeyOf(level)
  return key === undefined ? level : t(key)
}

/** One candidate article: its identifier, title, journal, and year, each when the record carries it. */
function Articles({ articles, t }: { articles: readonly TaoluLitArticle[]; t: TaoluResearchT }) {
  return (
    <ul className={css.list}>
      {articles.map(article => (
        <li key={article.pmid} className={css.article}>
          <p className={css.articleTitle}>{article.title}</p>
          <p className={css.muted}>{t('lit.article.pmid', { pmid: article.pmid })}</p>
          {article.journal !== null && article.journal !== '' && (
            <p className={css.muted}>{t('lit.article.journal', { journal: article.journal })}</p>
          )}
          {article.year !== null && article.year !== '' && (
            <p className={css.muted}>{t('lit.article.year', { year: article.year })}</p>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One neighbouring topic: its own count and the ratio the record measured. */
function SimilarTopics({ topics, t }: { topics: readonly TaoluLitSimilarTopic[]; t: TaoluResearchT }) {
  return (
    <ul className={css.list}>
      {topics.map(topic => (
        <li key={topic.topic} className={css.article}>
          <p className={css.articleTitle}>{topic.topic}</p>
          <p className={css.muted}>
            {t('lit.similar.measured', {
              total: String(topic.totalResults),
              ratio: topic.ratio.toFixed(2),
            })}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** One titled block of the run record. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{title}</h3>
      {children}
    </section>
  )
}
