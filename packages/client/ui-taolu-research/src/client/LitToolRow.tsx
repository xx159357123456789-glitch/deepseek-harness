/**
 * The literature feasibility call as one thin progress row.
 *
 * The capability's work is a series of PubMed requests: it reports no per-item
 * progress on the session log, and this row derives nothing the log does not
 * carry. What it states is the phase (measuring, settled, stopped, failed) and
 * it draws the progress rail while the call is in flight. The reading itself —
 * the volume, the coverage judgement, the articles, and the conclusion — belongs
 * to the right column's workspace, so this row never repeats it in the
 * transcript.
 */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  IconCheckOutline14, IconLoadingOutline16, IconStopFill16, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives'
// Type-only: the frozen call slice the row reads, and the keyed atomic Tool view
// contract it is registered against.
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { TaoluResearchKey } from './locales.ts'
import css from './ToolRow.module.css'

/**
 * The wire Tool name this row owns.
 *
 * The Host package exports it, but a client bundle may not carry a Host
 * package's runtime value, so the name is restated here and pinned against the
 * exported one by `tests/browser-plugin.client.spec.tsx`.
 */
export const LIT_TOOL_NAME = 'taolu_literature_feasibility'

/** The row's full props: the atomic Tool view owner share and this package's copy. */
export type LitToolRowProps = ToolCallViewProps & PropsLocale<'taoluResearch'>

/** Row states: the running call, and the three ways one settles. */
type LitRowState = 'running' | 'done' | 'stopped' | 'failed'

/** Locale key stating each state that names itself. */
const STATE_KEYS = {
  running: 'tool.row.lit.running',
  done: 'tool.row.lit.done',
  stopped: 'tool.row.lit.stopped',
  failed: 'tool.row.lit.failed',
} as const satisfies Record<LitRowState, TaoluResearchKey>

/**
 * Read the state off the frozen block: a call with no `kind` is still running,
 * an interrupted one was stopped by its caller, and any other settled error
 * failed.
 * @param block - the frozen call or result node.
 * @returns the row's state.
 */
function stateOf(block: ToolCallBlock): LitRowState {
  if (!('kind' in block)) return 'running'
  if (block.error?.code === 'interrupted') return 'stopped'
  return block.isError ? 'failed' : 'done'
}

/**
 * Render the literature progress row.
 * @param props - the atomic Tool view owner share (block, inspect) and copy.
 * @returns the row element.
 */
export function LitToolRow({ block, t }: LitToolRowProps) {
  const state = stateOf(block)
  return (
    <div className={css.row} data-lit-tool-row={state} role="status">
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
      {state === 'running' && <span className={css.rail} data-lit-progress-rail />}
    </div>
  )
}
