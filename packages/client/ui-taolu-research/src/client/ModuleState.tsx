/**
 * The workbench's status glyphs and their CSS-Module token classes.
 *
 * Icons and colour are supplementary to text everywhere they appear: each call
 * site also renders the localized status or availability label, and the glyph is
 * marked decorative. Keeping the mapping in one table is what stops the
 * navigator and the page from disagreeing about what a status looks like.
 */

import type { ComponentType } from 'react'
import { clsx } from 'clsx'
import {
  IconBranchOutline16, IconBrowseOutline16, IconDataOutline16, IconDatabaseOutline16, IconGlobeOutline14,
  IconGoalOutline16, IconListPenOutline16, IconQueueOutline14, IconQuestionOutline14, IconShieldOutline16,
  IconSparkle16,
  StateDot, type IconProps, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TaoluGbdPresentedStatus } from '@deepseek-ai/dsh-tool-gbd/types'
import type { TaoluModuleAvailability, TaoluModuleId } from './modules.ts'
import css from './ModuleState.module.css'

/** How one availability or run status renders as a dot plus text tone. */
interface StateTone {
  readonly dot: StateDotState
  readonly tone: string | undefined
}

/** Availability tones: a connected module is live, an unconnected one is inert. */
const AVAILABILITY_TONES = {
  connected: { dot: 'done', tone: css.connected },
  not_connected: { dot: 'idle', tone: css.inert },
} as const satisfies Record<TaoluModuleAvailability, StateTone>

/** Run-status tones: only a settlement that needs attention earns the warning or error colour. */
const STATUS_TONES = {
  running: { dot: 'ongoing', tone: css.running },
  interrupted: { dot: 'warning', tone: css.attention },
  completed: { dot: 'done', tone: css.settled },
  conditional: { dot: 'warning', tone: css.attention },
  no_match: { dot: 'idle', tone: css.inert },
  failed: { dot: 'error', tone: css.failed },
  cancelled: { dot: 'idle', tone: css.inert },
} as const satisfies Record<TaoluGbdPresentedStatus, StateTone>

/** Each module's glyph, drawn at the navigator's and the tab strip's icon size. */
const MODULE_GLYPHS = {
  gbd: IconDatabaseOutline16,
  qa: IconQuestionOutline14,
  phenotype: IconSparkle16,
  bibliometrics: IconGoalOutline16,
  'network-pharmacology': IconBrowseOutline16,
  geo: IconGlobeOutline14,
  mimic: IconDataOutline16,
  faers: IconShieldOutline16,
  mr: IconBranchOutline16,
  'cohort-dictionary': IconQueueOutline14,
  nhanes: IconDataOutline16,
  'scheme-design': IconListPenOutline16,
  learning: IconBrowseOutline16,
} as const satisfies Record<TaoluModuleId, ComponentType<IconProps>>

/**
 * The glyph for one module.
 * @param props.id - the module id.
 * @param props.size - requested square edge in pixels.
 * @returns the module's icon element.
 */
export function ModuleGlyph({ id, size }: { id: TaoluModuleId; size: number }) {
  const Glyph = MODULE_GLYPHS[id]
  return <Glyph size={size} />
}

/**
 * One availability dot.
 * @param props.availability - whether the module is connected.
 * @param props.label - the localized availability text the dot accompanies.
 * @returns the dot element carrying the availability tone.
 */
export function AvailabilityDot({ availability, label }: { availability: TaoluModuleAvailability; label: string }) {
  return (
    <span className={clsx(css.mark, AVAILABILITY_TONES[availability].tone)} title={label}>
      <StateDot state={AVAILABILITY_TONES[availability].dot} size={8} />
    </span>
  )
}

/**
 * One run-status dot.
 * @param props.status - the presented status.
 * @param props.label - the localized status text the dot accompanies.
 * @returns the dot element carrying the status tone.
 */
export function StatusDot({ status, label }: { status: TaoluGbdPresentedStatus; label: string }) {
  return (
    <span className={clsx(css.mark, STATUS_TONES[status].tone)} title={label}>
      <StateDot state={STATUS_TONES[status].dot} size={8} />
    </span>
  )
}
