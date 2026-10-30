/** Global history route with the current Session bound by the framework. */
import { useMemo, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import css from './ResearchHistoryPanel.module.css'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** Real Chat-derived research history for the selected Session. */
    'taolu.history.session': { kind: 'keyed'; scope: 'session'; owner: { filter?: ((text: string) => boolean) | undefined; onOpenWorkspace?: (() => void) | undefined } }
  }
}

export type ResearchHistoryPanelProps =
  PropsRuntime<'main'>
  & PropsRenderSlots<'taolu.history.session'>
  & InjectFace<{ openWorkspace(): void }>
  & PropsLocale<'taoluResearch'>

/** Filter the same durable research cards the transcript and snapshot reader use. */
export function ResearchHistoryPanel({ useSessions, SessionProvider, renderSlot, openWorkspace, t }: ResearchHistoryPanelProps) {
  const title = useSessions(state => state.current === undefined ? undefined : state.byId[state.current]?.displayTitle)
  return (
    <main className={css.page}>
      <div className={css.inner}>
        <p className={css.eyebrow}>{t('history.eyebrow')}</p>
        <h1 className={css.title}>{t('workspace.history')}</h1>
        <p className={css.intro}>{t('history.intro')}</p>
        <div className={css.toolbar}><p className={css.session}>{title ?? t('history.noSession')}</p></div>
        <SessionProvider empty={() => <p className={css.empty}>{t('history.noSession')}</p>}>
          <ResearchHistoryRoute renderSlot={renderSlot} openWorkspace={openWorkspace} t={t} />
        </SessionProvider>
      </div>
    </main>
  )
}

/** Render the history child slot and its local query under the selected Session. */
function ResearchHistoryRoute({ renderSlot, openWorkspace, t }: Pick<ResearchHistoryPanelProps, 'renderSlot' | 'openWorkspace' | 't'>) {
  const [query, setQuery] = useState('')
  const normalized = query.trim().toLocaleLowerCase()
  const filter = useMemo(() => normalized === '' ? undefined : (text: string) => text.toLocaleLowerCase().includes(normalized), [normalized])
  return (
    <>
      <label className={css.search}>
        <IconSearchOutline16 size={15} />
        <input value={query} onChange={event => { setQuery(event.target.value) }} placeholder={t('history.search')} aria-label={t('history.search')} />
      </label>
      {renderSlot('taolu.history.session', { filter, onOpenWorkspace: openWorkspace }, { entryKey: 'research' })}
    </>
  )
}
