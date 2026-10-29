/**
 * The FAERS signal page's view state: what one `taoluFaers` projection read
 * plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has. The `no_match` settlement
 * keeps its own word: the database was reached and matched nothing, which is a
 * different fact from a failure and must not be read as one.
 */

import type {
  FaersFilters, FaersMode, FaersSection, TaoluFaersPresentedRun, TaoluFaersPresentedStatus, TaoluFaersProjection,
} from '@deepseek-ai/dsh-tool-faers/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one search keyword may carry, as this panel's copy of the Host's
 * ceiling (`WIRE_BOUNDS.keyword`, which is also `CONFIG_CEILINGS.maxQueryChars`).
 * A deployment configured below it still rejects a longer keyword at the Host,
 * and `tests/faers-view.client.spec.ts` pins this copy against that bound.
 */
export const FAERS_KEYWORD_LIMIT = 500

/** The page's state: no run yet, or one presented run. */
export type FaersView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluFaersPresentedStatus; readonly run: TaoluFaersPresentedRun }

/**
 * The status to present for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedFaersStatusOf(
  run: TaoluFaersPresentedRun | null,
  sessionRunning: boolean,
): TaoluFaersPresentedStatus | undefined {
  if (run === null) return undefined
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluFaers` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function faersViewOf(
  projection: TaoluFaersProjection | undefined,
  sessionRunning: boolean,
): FaersView {
  const run = projection?.latest ?? null
  const status = presentedFaersStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * Localized label key for every status the panel presents. `no_match` is
 * page-scoped because the shared word for an empty table would state the wrong
 * source: this settlement is about the reports a keyword matched.
 */
export const FAERS_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  no_match: 'faers.status.noMatch',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluFaersPresentedStatus, TaoluResearchKey>

/** Localized label key for every outcome the record states. */
export const FAERS_OUTCOME_KEYS = {
  completed: 'faers.outcome.completed',
  no_match: 'faers.outcome.noMatch',
} as const satisfies Record<'completed' | 'no_match', TaoluResearchKey>

/** Localized label key for every facet family a reading can carry. */
export const FAERS_SECTION_KEYS = {
  reaction_soc: 'faers.facet.reactionSoc',
  reaction_pt: 'faers.facet.reactionPt',
  indication: 'faers.facet.indication',
  drug: 'faers.facet.drug',
} as const satisfies Record<'reaction_soc' | 'reaction_pt' | 'indication' | 'drug', TaoluResearchKey>

/** The precheck modes the tool declares, in the selector's order. */
export const FAERS_MODES = ['drug', 'disease', 'reaction'] as const satisfies readonly FaersMode[]

/** Localized label key for every precheck mode the selector offers. */
export const FAERS_MODE_KEYS = {
  drug: 'faers.mode.drug',
  disease: 'faers.mode.disease',
  reaction: 'faers.mode.reaction',
} as const satisfies Record<FaersMode, TaoluResearchKey>

/** Quote one CSV cell when it carries a comma, quote, or line break. */
function csvCell(value: string): string {
  return /[",\n\r]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

/**
 * Serialize one facet family as CSV, BOM-prefixed so a spreadsheet opens the
 * UTF-8 text without mojibake. Labels are record data and stay verbatim.
 * @param section - the facet family to serialize.
 * @param header - the localized header cells for the label and count columns.
 * @returns the CSV text, CRLF-delimited, starting with the BOM.
 */
export function faersSectionCsv(section: FaersSection, header: { label: string; count: string }): string {
  const lines = [
    `${csvCell(header.label)},${csvCell(header.count)}`,
    ...section.buckets.map(bucket => `${csvCell(bucket.label)},${String(bucket.reportCount)}`),
  ]
  return `﻿${lines.join('\r\n')}\r\n`
}

/** Localized label key for every filter dimension the page offers. */
const FILTER_DIM_KEYS = {
  sex: 'faers.filters.dim.sex',
  age: 'faers.filters.dim.age',
  years: 'faers.filters.dim.years',
  countries: 'faers.filters.dim.countries',
  routes: 'faers.filters.dim.routes',
  doseForms: 'faers.filters.dim.doseForms',
  indication: 'faers.filters.dim.indication',
} as const satisfies Record<string, TaoluResearchKey>

/**
 * The one-line summary of the filters one run carried, for the input section.
 * Values are wire data and stay verbatim; only the dimension names localize.
 * @param filters - the run's validated filters.
 * @param t - the workspace's translate thunk.
 * @returns the ` · `-joined dimension summary.
 */
export function faersFiltersSummary(
  filters: FaersFilters,
  t: (key: TaoluResearchKey) => string,
): string {
  const parts: string[] = []
  if (filters.sex !== undefined) parts.push(`${t(FILTER_DIM_KEYS.sex)}=${filters.sex}`)
  if (filters.ageMin !== undefined || filters.ageMax !== undefined) {
    parts.push(`${t(FILTER_DIM_KEYS.age)}=${String(filters.ageMin ?? '')}–${String(filters.ageMax ?? '')}`)
  }
  if (filters.years !== undefined) parts.push(`${t(FILTER_DIM_KEYS.years)}=${filters.years.join(', ')}`)
  if (filters.countries !== undefined) parts.push(`${t(FILTER_DIM_KEYS.countries)}=${filters.countries.join(', ')}`)
  if (filters.routes !== undefined) parts.push(`${t(FILTER_DIM_KEYS.routes)}=${filters.routes.join(', ')}`)
  if (filters.doseForms !== undefined) parts.push(`${t(FILTER_DIM_KEYS.doseForms)}=${filters.doseForms.join(', ')}`)
  if (filters.indication !== undefined) parts.push(`${t(FILTER_DIM_KEYS.indication)}=${filters.indication}`)
  return parts.join(' · ')
}

/** The explanation keys the presented statuses carry. */
const STATUS_DETAIL_KEYS: Partial<Record<TaoluFaersPresentedStatus, TaoluResearchKey>> = {
  running: 'status.detail.running',
  interrupted: 'status.detail.interrupted',
  cancelled: 'status.detail.cancelled',
}

/**
 * The explanation of one presented status.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function faersStatusDetailKey(status: TaoluFaersPresentedStatus): TaoluResearchKey | undefined {
  return STATUS_DETAIL_KEYS[status]
}
