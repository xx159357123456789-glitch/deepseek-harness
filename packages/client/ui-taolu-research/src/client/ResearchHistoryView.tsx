/**
 * The right column's research history: the session's settled cards, newest
 * first, at the bottom of the column.
 *
 * The strip lists the same derived value the transcript renders — the Chat
 * target's own research-card nodes — so it holds no state of its own beyond
 * which snapshot is open, and a card can never be missing from the history that
 * lists it. Clicking a row reopens that card's payload in the shipped `Modal`.
 *
 * `withResearchHistory` is the seat this package fills: the pane body keeps the
 * height the strip leaves, and the strip stays at the column's bottom while the
 * page scrolls inside itself.
 */
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useMemo, useState, type ReactNode } from 'react'
import { ResearchCardBody } from './ResearchCardNodeView.tsx'
import { researchHistory } from './research-history.ts'
import css from './ResearchCard.module.css'

/** The pane props one taolu page body and the history strip both read. */
export type TaoluPaneBodyProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/** Full props of the history strip. */
export type ResearchHistoryViewProps = TaoluPaneBodyProps

/**
 * Render the session's research history.
 * @param props - the Chat seat it derives from and copy.
 * @returns the strip element.
 */
export function ResearchHistoryView({ useChat, t }: ResearchHistoryViewProps) {
  const chat = useChat(snapshot => snapshot)
  const entries = useMemo(() => researchHistory(chat.nodes.values()), [chat])
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open = entries.find(entry => entry.key === openKey)

  return (
    <section className={css.history} aria-label={t('history.title')} data-research-history>
      <h2 className={css.historyTitle}>{t('history.title')}</h2>
      {entries.length === 0
        ? <p className={css.historyEmpty}>{t('history.empty')}</p>
        : (
          <ol className={css.historyList}>
            {entries.map(entry => (
              <li key={entry.key}>
                <button
                  type="button"
                  className={css.historyRow}
                  data-history-turn={entry.turn}
                  aria-label={t('history.open', { topic: entry.card.topic })}
                  onClick={() => { setOpenKey(entry.key) }}
                >
                  <span className={css.historyTopic}>{entry.card.topic}</span>
                  <span className={css.historyTurn}>{t('history.row.turn', { turn: entry.turn })}</span>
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
        className={css.dialog as string}
        contentClassName={css.dialogContent as string}
      >
        {open !== undefined && <ResearchCardBody data={open.card} t={t} />}
      </Modal>
    </section>
  )
}

/**
 * Wrap one page body with the history strip below it.
 * @param Body - the page body this seat renders, with its own props.
 * @returns the pane component carrying the body and the strip.
 */
export function withResearchHistory<P extends TaoluPaneBodyProps>(
  Body: (props: P) => ReactNode,
): (props: P) => ReactNode {
  return function TaoluPageWithHistory(props: P) {
    return (
      <div className={css.host} data-research-page>
        <div className={css.body}>
          <Body {...props} />
        </div>
        <ResearchHistoryView {...props} />
      </div>
    )
  }
}
