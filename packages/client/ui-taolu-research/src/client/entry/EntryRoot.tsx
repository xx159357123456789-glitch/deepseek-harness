/**
 * The product's single sidebar-foot seat, in one of two states.
 *
 * Until this application lifetime has been through the entry step, this seat is
 * the blocking entry surface: a body-portaled stage that holds the application
 * inert until the user picks one of the four entries. Afterwards it is the
 * "更换模式" trigger, in the wide sidebar row and in the 56px rail alike. Both
 * states are one registration because the shell renders one occupant per
 * single-occupancy seat, and the seat's own fact decides which it is.
 *
 * The gate is not a claim that no Session exists: the shell auto-opens a blank
 * Session on cold start, which is deliberate and invisible. Neither is it a
 * claim about the Session on screen — the entry step governs the application
 * lifetime, so opening a conversation from history keeps the product usable and
 * shows that conversation with its own preset. The step is owed again after a
 * reload, and again after 更换模式.
 */

import { useState } from 'react'
import { clsx } from 'clsx'
import { OnboardingSurface } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the sidebar shell declares the `sidebar.settings` SlotMap entry.
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { ENTRY_OPTIONS } from './contract.ts'
import type { EntryRootInjected } from './contract.ts'
import type { createEntryChoiceStore } from './store.ts'
import css from './EntryRoot.module.css'

/** Full props of the sidebar-foot entry seat: owner column state, the declared store, the injected operations, and copy. */
export type EntryRootProps =
  & PropsRuntime<'sidebar.settings'>
  & PropsStore<ReturnType<typeof createEntryChoiceStore>>
  & InjectFace<EntryRootInjected>
  & PropsLocale<'taoluResearch'>

/**
 * Render the entry seat.
 * @param props - composed slot props: sidebar state, the entry store share, the injected operations, and copy.
 * @returns the blocking entry surface, or the 更换模式 trigger once the entry step has been completed.
 */
export function EntryRoot(props: EntryRootProps) {
  const { wide, useWorkspaces, useStore, enterEntry, chooseWorkspace, changeMode, t } = props
  const chosen = useStore(state => state.chosen)
  const workspaceCount = useWorkspaces(state => state.items.length)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (chosen) {
    return (
      <button
        type="button"
        className={clsx(css.trigger, !wide && css.triggerRail)}
        aria-label={t('entry.changeMode')}
        onClick={() => {
          if (pending) return
          setPending(true)
          setError(null)
          void changeMode().finally(() => { setPending(false) })
        }}
      >
        <span className={css.triggerGlyph} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M2.5 5.5h9M9.5 3.5l2 2-2 2M13.5 10.5h-9M6.5 8.5l-2 2 2 2"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        {wide && <span className={css.triggerLabel}>{t('entry.changeMode')}</span>}
      </button>
    )
  }

  const select = (id: string): void => {
    if (pending) return
    setPending(true)
    setError(null)
    void enterEntry(id).then((refusal) => {
      if (refusal !== undefined) setError(refusal)
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => { setPending(false) })
  }

  const addWorkspace = (): void => {
    if (pending) return
    setPending(true)
    setError(null)
    void chooseWorkspace()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { setPending(false) })
  }

  return (
    <OnboardingSurface>
      <div className={css.gate} data-entry-state="gate">
        <div className={css.identity}>
          <span className={css.product}>{t('brand.name')}</span>
          <p className={css.subtitle}>{t('entry.subtitle')}</p>
        </div>
        <h1 className={css.title}>{t('entry.title')}</h1>
        <div className={css.entries} role="group" aria-label={t('entry.group')}>
          {ENTRY_OPTIONS.map(option => (
            <button
              key={option.id}
              type="button"
              className={css.entry}
              disabled={pending}
              onClick={() => { select(option.id) }}
            >
              <span className={css.entryLabel}>{t(option.labelKey)}</span>
            </button>
          ))}
        </div>
        {workspaceCount === 0 && (
          <div className={css.workspaceStep} data-entry-state="workspace">
            <p className={css.hint}>{t('entry.noWorkspace')}</p>
            <button
              type="button"
              className={css.entrySecondary}
              disabled={pending}
              onClick={addWorkspace}
            >
              {t('entry.chooseWorkspace')}
            </button>
          </div>
        )}
        {error !== null && <p className={css.error} role="alert">{error}</p>}
      </div>
    </OnboardingSurface>
  )
}
