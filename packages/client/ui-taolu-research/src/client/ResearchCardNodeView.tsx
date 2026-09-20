/**
 * The transcript's aggregate research card: one Turn's library sweep.
 *
 * The card states what the session did before what the report claims. Every
 * library row leads with the call this Turn made and how it settled, then the
 * report's own claim — marked when the two disagree — so a reader never reads a
 * claim as a reading.
 *
 * The body is its own component because the right column's history reopens the
 * same payload in a dialog: one card, rendered twice, from one derivation.
 */
import { StateDot, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaoluResearchKey, TaoluResearchT } from './locales.ts'
import type {
  ResearchCardChatData, ResearchCardRow, ResearchLibraryStatus, ResearchReportStatus,
  TaoluResearchLibrary,
} from './research-card.ts'
import css from './ResearchCard.module.css'

/** Full props of the keyed Chat renderer for one aggregate research card. */
export type ResearchCardNodeViewProps =
  PropsRuntime<'conversation.chat.node', 'taolu-research-card'>
  & PropsLocale<'taoluResearch'>

/** Localized name of each roster library, which the module registry does not cover. */
const LIBRARY_KEYS = {
  gbd: 'card.library.gbd',
  bibliometrics: 'card.library.bibliometrics',
  geo: 'card.library.geo',
  nhanes: 'card.library.nhanes',
  mr: 'card.library.mr',
  mimic: 'card.library.mimic',
  faers: 'card.library.faers',
  tcga: 'card.library.tcga',
} as const satisfies Record<TaoluResearchLibrary, TaoluResearchKey>

/** What this Turn's events establish, in words. */
const STATUS_KEYS = {
  completed: 'card.status.completed',
  failed: 'card.status.failed',
  running: 'card.status.running',
  not_executed: 'card.status.notExecuted',
} as const satisfies Record<ResearchLibraryStatus, TaoluResearchKey>

/** What the report claims, in words. */
const CLAIM_KEYS = {
  完成: 'card.report.status.done',
  部分完成: 'card.report.status.partial',
  失败: 'card.report.status.failed',
  未执行: 'card.report.status.notExecuted',
} as const satisfies Record<ResearchReportStatus, TaoluResearchKey>

/** The status mark each event-derived state rides. */
const DOT_STATES = {
  completed: 'done',
  failed: 'error',
  running: 'ongoing',
  not_executed: 'idle',
} as const satisfies Record<ResearchLibraryStatus, StateDotState>

/**
 * The report's own claim for one row, and whether it disagrees with the events.
 * @param row - the library row.
 * @param t - this package's translate thunk.
 * @returns the claim line.
 */
function claimLine(row: ResearchCardRow, t: TaoluResearchT): string {
  const claim = row.claim === undefined
    ? t('card.deviation.unlisted')
    : t('card.report.claim', { claim: t(CLAIM_KEYS[row.claim]) })
  return row.deviates ? t('card.claimDisagrees', { claim }) : claim
}

/**
 * Render one library row.
 * @param props - the row and copy.
 * @returns the row element.
 */
function LibraryRow({ row, t }: { readonly row: ResearchCardRow; readonly t: TaoluResearchT }) {
  return (
    <li
      className={css.row}
      data-library={row.library}
      data-status={row.status}
      data-deviation={row.deviates ? 'true' : undefined}
    >
      <p className={css.rowHead}>
        <StateDot state={DOT_STATES[row.status]} />
        <span className={css.rowLibrary}>{t(LIBRARY_KEYS[row.library])}</span>
        <span className={css.rowStatus}>{t(STATUS_KEYS[row.status])}</span>
      </p>
      {row.summary !== undefined && <p className={css.rowSummary}>{row.summary}</p>}
      {row.reason !== undefined && <p className={css.rowReason}>{t('card.reason', { reason: row.reason })}</p>}
      <p className={css.rowClaim}>{claimLine(row, t)}</p>
      {row.evidenceCount !== undefined && (
        <p className={css.evidence}>{t('card.evidence', { count: row.evidenceCount })}</p>
      )}
    </li>
  )
}

/**
 * Render one aggregate card payload, without its own frame.
 * @param props - the payload and copy.
 * @returns the card body.
 */
export function ResearchCardBody({ data, t }: { readonly data: ResearchCardChatData; readonly t: TaoluResearchT }) {
  return (
    <>
      <p className={css.topic}>{t('card.topic', { topic: data.topic })}</p>
      <p className={css.scope}>{t('card.scope', { n: data.rows.length })}</p>
      <ul className={css.rows}>
        {data.rows.map(row => <LibraryRow key={row.library} row={row} t={t} />)}
      </ul>
      <section className={css.section}>
        <h3 className={css.sectionTitle}>{t('card.conclusion.title')}</h3>
        <p className={css.text}>{data.conclusion}</p>
      </section>
      <section className={css.limits}>
        <h3 className={css.limitsTitle}>{t('card.limitations.title')}</h3>
        {data.limitations.length === 0
          ? <p className={css.text}>{t('noLimitations')}</p>
          : (
            <ul className={css.limitList}>
              {data.limitations.map(limitation => <li key={limitation}>{limitation}</li>)}
            </ul>
          )}
      </section>
    </>
  )
}

/**
 * Render one Turn's aggregate research card as a transcript row.
 * @param props - the Chat node and copy.
 * @returns the card element.
 */
export function ResearchCardNodeView({ node, t }: ResearchCardNodeViewProps) {
  return (
    <section className={css.card} aria-label={t('card.title')} data-research-card>
      <h3 className={css.title}>{t('card.title')}</h3>
      <ResearchCardBody data={node.data} t={t} />
    </section>
  )
}
