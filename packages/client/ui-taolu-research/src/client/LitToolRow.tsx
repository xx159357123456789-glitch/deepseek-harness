/**
 * One literature call as a thin progress row: the drafting, expansion, or
 * execution step of one literature request.
 *
 * The capability's three tools each do their work in one call and report no
 * per-item progress on the session log, and this row derives nothing the log does
 * not carry. What it states is the step and the phase (running, settled, stopped,
 * failed), and it draws the progress rail while the call is in flight. The
 * reading itself — the term slots, the expansion, the volume, the coverage
 * judgement, the articles, and the conclusion — belongs to the right column's
 * workspace, so this row never repeats it in the transcript.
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
 * The wire Tool names this row owns, in the flow's own order.
 *
 * The Host package exports these, but a client bundle may not carry a Host
 * package's runtime value, so the names are restated here and pinned against the
 * exported ones by `tests/lit-tool-row.client.spec.tsx`.
 */
export const LIT_TOOL_ROW_NAMES: readonly string[] = [
  'taolu_literature_decompose_topic',
  'taolu_literature_expand_plan',
  'taolu_literature_execute_query',
]

/** The label group one call belongs to: its own step, or one this build does not own. */
type LitToolKey = 'decompose' | 'expand' | 'execute' | 'other'

/** Row states: the running call, and the three ways one settles. */
type LitRowState = 'running' | 'done' | 'stopped' | 'failed'

/** Locale key stating each state of each step. */
const STATE_KEYS = {
  decompose: {
    running: 'tool.row.lit.decompose.running',
    done: 'tool.row.lit.decompose.done',
    stopped: 'tool.row.lit.decompose.stopped',
    failed: 'tool.row.lit.decompose.failed',
  },
  expand: {
    running: 'tool.row.lit.expand.running',
    done: 'tool.row.lit.expand.done',
    stopped: 'tool.row.lit.expand.stopped',
    failed: 'tool.row.lit.expand.failed',
  },
  execute: {
    running: 'tool.row.lit.execute.running',
    done: 'tool.row.lit.execute.done',
    stopped: 'tool.row.lit.execute.stopped',
    failed: 'tool.row.lit.execute.failed',
  },
  // A block whose wire name this build does not own — a call from an earlier
  // build of this capability, or a result whose call head a window cut left
  // outside — still states its phase rather than being dropped.
  other: {
    running: 'tool.row.lit.other.running',
    done: 'tool.row.lit.other.done',
    stopped: 'tool.row.lit.other.stopped',
    failed: 'tool.row.lit.other.failed',
  },
} as const satisfies Record<LitToolKey, Record<LitRowState, TaoluResearchKey>>

/** The row's full props: the atomic Tool view owner share and this package's copy. */
export type LitToolRowProps = ToolCallViewProps & PropsLocale<'taoluResearch'>

/**
 * The wire name of the call one block belongs to: the call's own name while it
 * runs, and the backfilled call head once it settles — absent when the window cut
 * left that head outside, which then belongs to no step this build knows.
 * @param block - the frozen call or result node.
 * @returns the wire tool name, or an empty string when the block carries none.
 */
function callNameOf(block: ToolCallBlock): string {
  return 'kind' in block ? block.call?.name ?? '' : block.name
}

/**
 * The step one wire name belongs to.
 * @param name - the wire tool name the block carried.
 * @returns the step's label group, or `other` for a name this build does not own.
 */
function toolKeyOf(name: string): LitToolKey {
  switch (name) {
    case LIT_TOOL_ROW_NAMES[0]: return 'decompose'
    case LIT_TOOL_ROW_NAMES[1]: return 'expand'
    case LIT_TOOL_ROW_NAMES[2]: return 'execute'
    default: return 'other'
  }
}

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
      <span className={css.label}>{t(STATE_KEYS[toolKeyOf(callNameOf(block))][state])}</span>
      {state === 'running' && <span className={css.rail} data-lit-progress-rail />}
    </div>
  )
}
