/** The current Session's research cards, filtered and reopened as durable snapshots. */
import { useMemo, useState } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { ResearchCardBody } from './ResearchCardNodeView.tsx'
import { researchHistory } from './research-history.ts'
import css from './ResearchHistoryPanelView.module.css'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** History filters and navigation supplied by the global history route. */
    'taolu.history.session': {
      kind: 'keyed'
      scope: 'session'
      owner: { filter?: ((text: string) => boolean) | undefined; onOpenWorkspace?: (() => void) | undefined }
    }
  }
}

export type ResearchHistoryViewProps =
  Pick<PropsRuntime<'taolu.history.session'>, 'useChat' | 'filter' | 'onOpenWorkspace'>
  & PropsLocale<'taoluResearch'>

/** Render real research cards from the Chat projection; no second history store is introduced. */
export function ResearchHistoryView({ useChat, filter, onOpenWorkspace, t }: ResearchHistoryViewProps) {
  const chat = useChat(snapshot => snapshot)
  const entries = useMemo(() => {
    const all = researchHistory(chat.nodes.values())
    return filter === undefined ? all : all.filter(entry => filter(`${entry.card.topic}\n${entry.card.conclusion}`))
  }, [chat, filter])
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open = entries.find(entry => entry.key === openKey)
  return (
    <section className={css.history} aria-label={t('history.title')} data-research-history>
      <div className={css.heading}>
        <h2 className={css.title}>{t('history.recent')}</h2>
        {onOpenWorkspace !== undefined && <button type="button" className={css.back} onClick={onOpenWorkspace}>{t('history.back')}</button>}
      </div>
      {entries.length === 0
        ? <p className={css.empty}>{t(filter === undefined ? 'history.empty' : 'history.noMatch')}</p>
        : (
          <ol className={css.list}>
            {entries.map(entry => (
              <li key={entry.key}>
                <button
                  type="button"
                  className={css.row}
                  data-history-turn={entry.turn}
                  aria-label={t('history.open', { topic: entry.card.topic })}
                  onClick={() => { setOpenKey(entry.key) }}
                >
                  <span className={css.marker} aria-hidden />
                  <span className={css.content}>
                    <span className={css.topic}>{entry.card.topic}</span>
                    <span className={css.conclusion}>{entry.card.conclusion}</span>
                    <span className={css.meta}>{t('history.row.turn', { turn: entry.turn })} · {t('history.evidence', { count: entry.card.rows.reduce((sum, row) => sum + (row.evidenceCount ?? 0), 0) })}</span>
                  </span>
                  <span className={css.arrow} aria-hidden>→</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      <Modal
        open={open !== undefined}
        onClose={() => { setOpenKey(null) }}
        title={t('history.dialogTitle')}
        closeLabel={t('history.dialogClose')}
        className={css.dialog ?? ''}
        contentClassName={css.dialogContent ?? ''}
      >
        {open !== undefined && <ResearchCardBody data={open.card} t={t} />}
      </Modal>
    </section>
  )
}
