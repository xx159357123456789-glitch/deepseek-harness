/**
 * The literature expression builder: the term slots, the operator between each
 * neighbouring pair, and the Query box.
 *
 * The builder is the user's half of the boolean structure. A slot is one
 * searchable concept and the operators are the product's own words, so the
 * structure is held locally and handed to the owning Session verbatim — this
 * component composes no expression and calls no capability.
 *
 * The structure rules below are the panel's own and are stated once, here: a new
 * slot is joined by `AND`, removing a slot removes exactly one adjacent operator,
 * and the invariant `relations.length === slots.length - 1` holds after every
 * edit. The Query box shows what the projection assembled; a hand edit replaces
 * it as the text the confirm verb submits, which is why the box is editable at
 * all: a right-nested group such as `A OR (B AND C)` cannot be expressed by the
 * slots, and the box is the only way to state one.
 */

import type { TaoluLitRelation } from '@deepseek-ai/dsh-tool-literature/types'
import { LIT_MAX_TERMS, type LitDraftView } from './lit-view.ts'
import type { TaoluResearchT } from './locales.ts'
import css from './LitBuilder.module.css'

/**
 * The operators the builder offers, in the order the Host's own vocabulary
 * states them (`relationSchema` in `@deepseek-ai/dsh-tool-literature/wire`).
 * `tests/lit-workspace.client.spec.tsx` pins this list against that schema.
 */
export const LIT_RELATIONS: readonly TaoluLitRelation[] = ['AND', 'OR', 'NOT']

/**
 * One builder structure: the term slots and the operators between them.
 *
 * `callId` names the drafting call this structure came from, or `null` for a
 * structure the user started. It is what tells a later draft apart from the one
 * the user has already begun editing.
 */
export interface BuilderDraft {
  /** The drafting call this structure came from, or `null` when the user started it. */
  readonly callId: string | null
  /** The term slots, in the left-to-right order of the expression. */
  readonly slots: readonly string[]
  /** The operators; always exactly one fewer than `slots`. */
  readonly relations: readonly TaoluLitRelation[]
}

/** The structure before any draft or edit: no slot, and therefore no operator. */
export const EMPTY_BUILDER: BuilderDraft = { callId: null, slots: [], relations: [] }

/**
 * The builder structure one drafting segment contributes.
 *
 * A segment that carries no slot — before any call, or after one whose arguments
 * were unreadable — contributes nothing, and the builder keeps whatever the user
 * has already entered rather than being emptied under them.
 * @param draft - the drafting segment, or `null` before any draft.
 * @returns the structure to show, or `null` when the segment carries none.
 */
export function builderDraftOf(draft: LitDraftView | null): BuilderDraft | null {
  if (draft === null || draft.terms.length === 0) return null
  return { callId: draft.record.callId, slots: [...draft.terms], relations: [...draft.relations] }
}

/**
 * Append one blank slot, joined to the last by `AND` when there is a last.
 *
 * The first slot of a structure has nothing to its left, so it adds no
 * operator; the invariant `relations.length === slots.length - 1` therefore
 * holds from the empty structure on, which is what the Host's
 * `RELATIONS_LENGTH_MISMATCH` refusal checks.
 * @param draft - the structure to extend.
 * @returns the extended structure.
 */
export function addSlot(draft: BuilderDraft): BuilderDraft {
  if (draft.slots.length === 0) return { ...draft, slots: [''], relations: [] }
  return { ...draft, slots: [...draft.slots, ''], relations: [...draft.relations, 'AND'] }
}

/**
 * Remove one slot and one adjacent operator.
 *
 * The operator removed is the one joining this slot to its right neighbour; the
 * last slot has none, so its left neighbour's operator is the one that goes.
 * Either way the pair count follows the slot count, which is what the Host's
 * `RELATIONS_LENGTH_MISMATCH` refusal checks. The only slot of a structure is
 * never removed: the Host requires at least one.
 * @param draft - the structure to edit.
 * @param index - the slot to remove.
 * @returns the edited structure.
 */
export function removeSlot(draft: BuilderDraft, index: number): BuilderDraft {
  if (draft.slots.length <= 1) return draft
  const cut = index < draft.relations.length ? index : index - 1
  return {
    ...draft,
    slots: draft.slots.filter((_slot, at) => at !== index),
    relations: draft.relations.filter((_relation, at) => at !== cut),
  }
}

/**
 * Replace one slot's text.
 * @param draft - the structure to edit.
 * @param index - the slot to replace.
 * @param text - the slot's new subject text.
 * @returns the edited structure.
 */
export function setSlotText(draft: BuilderDraft, index: number, text: string): BuilderDraft {
  return { ...draft, slots: draft.slots.map((slot, at) => (at === index ? text : slot)) }
}

/**
 * Replace one operator.
 * @param draft - the structure to edit.
 * @param index - the operator to replace.
 * @param relation - the operator to place between the two slots.
 * @returns the edited structure.
 */
export function setRelation(draft: BuilderDraft, index: number, relation: TaoluLitRelation): BuilderDraft {
  return { ...draft, relations: draft.relations.map((current, at) => (at === index ? relation : current)) }
}

/** Props of the builder: the structure, the Query box, the edit verbs, and copy. */
export interface LitBuilderProps {
  /** The structure the rows render. */
  readonly draft: BuilderDraft
  /** The Query box text: the user's own when they edited it, else the assembled expression. */
  readonly query: string
  /** Whether the Query box text is the user's own rather than the projection's. */
  readonly handEdited: boolean
  /** Append one slot. */
  readonly onAddSlot: () => void
  /** Remove one slot and one adjacent operator. */
  readonly onRemoveSlot: (index: number) => void
  /** Replace one slot's text. */
  readonly onSetSlotText: (index: number, text: string) => void
  /** Replace one operator. */
  readonly onSetRelation: (index: number, relation: TaoluLitRelation) => void
  /** Take the Query box text as the user's own. */
  readonly onEditQuery: (value: string) => void
  /** Drop the hand edit and show the assembled expression again. */
  readonly onResetQuery: () => void
  /** The panel's copy. */
  readonly t: TaoluResearchT
}

/**
 * Render the expression builder.
 * @param props - the structure, the Query box text, the edit verbs, and copy.
 * @returns the builder element.
 */
export function LitBuilder({
  draft, query, handEdited, onAddSlot, onRemoveSlot, onSetSlotText, onSetRelation, onEditQuery, onResetQuery, t,
}: LitBuilderProps) {
  return (
    <section className={css.builder}>
      <h3 className={css.title}>{t('lit.step.builder')}</h3>
      <p className={css.note}>{t('lit.builder.note')}</p>
      <p className={css.note}>{t('lit.builder.leftAssociative')}</p>
      {draft.slots.length === 0
        ? <p className={css.muted}>{t('lit.builder.empty')}</p>
        : (
          <ol className={css.slots}>
            {draft.slots.map((slot, index) => (
              // Index keys: every row is a controlled input keyed by its position
              // in the expression, which is what the operator array pairs with.
              <li key={index} className={css.slotRow}>
                <label className={css.slotField}>
                  <span className={css.slotLabel}>{t('lit.builder.slot', { n: String(index + 1) })}</span>
                  <input
                    className={css.slotInput}
                    type="text"
                    value={slot}
                    aria-label={t('lit.builder.slotAria', { n: String(index + 1) })}
                    onChange={(event) => { onSetSlotText(index, event.target.value) }}
                  />
                </label>
                {index < draft.relations.length && (
                  <label className={css.relationField}>
                    <span className={css.slotLabel}>{t('lit.builder.relation', { n: String(index + 1) })}</span>
                    <select
                      className={css.relationSelect}
                      value={draft.relations[index]}
                      aria-label={t('lit.builder.relationAria', { n: String(index + 1) })}
                      // The options below are the Host's own operator vocabulary,
                      // so the value is one of its members by construction.
                      onChange={(event) => { onSetRelation(index, event.target.value as TaoluLitRelation) }}
                    >
                      {LIT_RELATIONS.map(relation => <option key={relation} value={relation}>{relation}</option>)}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  className={css.removeSlot}
                  disabled={draft.slots.length <= 1}
                  aria-label={t('lit.builder.removeAria', { n: String(index + 1) })}
                  onClick={() => { onRemoveSlot(index) }}
                >
                  {t('lit.builder.removeSlot')}
                </button>
              </li>
            ))}
          </ol>
        )}
      <div className={css.slotActions}>
        <button
          type="button"
          className={css.addSlot}
          disabled={draft.slots.length >= LIT_MAX_TERMS}
          onClick={onAddSlot}
        >
          {t('lit.builder.addSlot')}
        </button>
        <p className={css.slotCount}>
          {t('lit.builder.slotCount', { n: String(draft.slots.length), max: String(LIT_MAX_TERMS) })}
        </p>
      </div>
      <label className={css.queryField}>
        <span className={css.slotLabel}>{t('lit.builder.query')}</span>
        <textarea
          className={css.queryBox}
          rows={3}
          value={query}
          aria-label={t('lit.builder.queryAria')}
          placeholder={t('lit.builder.queryPlaceholder')}
          onChange={(event) => { onEditQuery(event.target.value) }}
        />
      </label>
      {handEdited
        ? (
          <>
            <p className={css.attention} role="status">{t('lit.builder.handEdited')}</p>
            <button type="button" className={css.resetQuery} onClick={onResetQuery}>
              {t('lit.builder.resetQuery')}
            </button>
          </>
        )
        : query === '' && <p className={css.muted}>{t('lit.builder.queryNone')}</p>}
    </section>
  )
}
