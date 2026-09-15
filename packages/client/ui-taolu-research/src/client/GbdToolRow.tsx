/**
 * The GBD feasibility call in the transcript: one thin progress row while the
 * call runs, and the settled run's result card under it once it lands.
 *
 * The tool's own work is a workbook lookup followed by one PubMed query: it
 * reports no per-item progress on the session log, and this row derives nothing
 * the log does not carry. What the row states is the phase (checking, settled,
 * stopped, failed); what the card states is the record the settled block
 * carries, and its dialog shows that record in full. The row keeps exactly one
 * live region — the progress line — and the card is its sibling, never inside
 * it, so a screen reader announces the phase and not the whole result.
 *
 * The card reads its payload from the settled block's own metadata rather than
 * from the `taoluGbd` projection: the projection keeps one `latest` record, so
 * a card built from it would show a later run's conclusion for an earlier run.
 */
import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  IconCheckOutline14, IconCopyOutline16, IconLoadingOutline16, IconStopFill16, StateDot, writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
// Type-only: the frozen call slice the row reads, and the keyed atomic Tool view
// contract it is registered against.
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { GbdOutcome, GbdStatusBadge } from './GbdResult.tsx'
import { GbdResultDialog } from './GbdResultDialog.tsx'
import { gbdResultOf, TOOL_NAME, type GbdResultReading } from './gbd-result.ts'
import type { TaoluResearchKey, TaoluResearchT } from './locales.ts'
import css from './ToolRow.module.css'
import card from './GbdResultCard.module.css'

/** The wire Tool name this row owns, and the name its result envelope carries. */
export const GBD_TOOL_NAME = TOOL_NAME

/** The row's full props: the atomic Tool view owner share and this package's copy. */
export type GbdToolRowProps = ToolCallViewProps & PropsLocale<'taoluResearch'>

/** Row states: the running call, and the three ways one settles. */
type GbdRowState = 'running' | 'done' | 'stopped' | 'failed'

/** Locale key stating each state that names itself. */
const STATE_KEYS = {
  running: 'tool.row.running',
  done: 'tool.row.done',
  stopped: 'tool.row.stopped',
  failed: 'tool.row.failed',
} as const satisfies Record<GbdRowState, TaoluResearchKey>

/**
 * Read the state off the frozen block: a call with no `kind` is still running,
 * an interrupted one was stopped by its caller, and any other settled error
 * failed.
 * @param block - the frozen call or result node.
 * @returns the row's state.
 */
function stateOf(block: ToolCallBlock): GbdRowState {
  if (!('kind' in block)) return 'running'
  if (block.error?.code === 'interrupted') return 'stopped'
  return block.isError ? 'failed' : 'done'
}

/**
 * Render the GBD progress row and, once the call settles, its result card.
 * @param props - the atomic Tool view owner share (block, inspect) and copy.
 * @returns the row element with the settled card and dialog beside its live region.
 */
export function GbdToolRow({ block, t }: GbdToolRowProps) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const state = stateOf(block)
  const reading = 'kind' in block ? gbdResultOf(block) : undefined
  return (
    <>
      <div className={css.row} data-gbd-tool-row={state} role="status">
        <span className={css.glyph} aria-hidden>
          {state === 'running'
            ? <IconLoadingOutline16 size={14} />
            : state === 'done'
              ? <IconCheckOutline14 size={14} />
              : state === 'stopped'
                ? <IconStopFill16 size={14} />
                : <StateDot state="error" />}
        </span>
        <span className={css.label}>{t(STATE_KEYS[state])}</span>
        {state === 'running' && <span className={css.rail} data-gbd-progress-rail />}
      </div>
      {reading !== undefined && (
        <>
          <ResultCard reading={reading} t={t} onOpen={() => { setDialogOpen(true) }} />
          <GbdResultDialog
            open={dialogOpen}
            onClose={() => { setDialogOpen(false) }}
            reading={reading}
            t={t}
          />
        </>
      )}
    </>
  )
}

/**
 * The settled run's card: its status, the conclusion the record states, how many
 * evidence sources it recorded, and the two verbs — open the record, or copy the
 * conclusion.
 *
 * The copy control is the card body's sibling rather than its child: a button
 * inside a button is invalid markup, and copying must not also open the dialog.
 */
function ResultCard({ reading, t, onOpen }: {
  reading: GbdResultReading
  t: TaoluResearchT
  onOpen: () => void
}) {
  const conclusion = reading.kind === 'result' && reading.record.conclusion.kind === 'text'
    ? reading.record.conclusion.text
    : undefined
  return (
    <div className={card.root} data-gbd-result-card={reading.kind}>
      <button type="button" className={card.body} onClick={onOpen}>
        <GbdStatusBadge reading={reading} t={t} />
        <span className={card.summary}>
          <GbdOutcome reading={reading} t={t} />
        </span>
        {reading.kind === 'result' && (
          <span className={card.count}>
            {t('section.evidence', {
              n: String(reading.record.sources.length + (reading.record.query === undefined ? 0 : 1)),
            })}
          </span>
        )}
        <span className={card.cta}>{t('card.open')}</span>
      </button>
      {conclusion !== undefined && (
        <button
          type="button"
          className={card.copy}
          aria-label={t('card.copy')}
          onClick={() => { void writeClipboard(conclusion) }}
        >
          <IconCopyOutline16 size={14} />
        </button>
      )}
    </div>
  )
}
