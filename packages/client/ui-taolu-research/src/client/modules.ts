/**
 * The research modules the workbench navigates between.
 *
 * Availability is a property of the shipped increment, not of a run: a module
 * is either connected to a Host research capability or it is not, and an
 * unavailable module owns no controls and no results. Nothing here reads a
 * Session, a projection, or a store.
 */

import type { TaoluResearchKey } from './locales.ts'

/** Stable identity of one research module. */
export type TaoluModuleId =
  | 'gbd'
  | 'qa'
  | 'bibliometrics'
  | 'network-pharmacology'
  | 'geo'
  | 'mimic'
  | 'faers'
  | 'mr'
  | 'cohort-dictionary'

/** Whether a module is connected to a Host capability in this increment. */
export type TaoluModuleAvailability = 'connected' | 'not_connected'

/**
 * The research direction a module is listed under in the command palette.
 *
 * A direction is a presentation axis over the registry rather than a second
 * capability vocabulary: it names what a reader is looking for, and it survives
 * a module being connected or pageless.
 */
export type TaoluModuleGroup = 'feasibility' | 'evidence' | 'real-world' | 'mechanism'

/** The directions the palette lists, in the order it renders their headings. */
export const TAOLU_MODULE_GROUPS: readonly TaoluModuleGroup[] = [
  'feasibility',
  'evidence',
  'real-world',
  'mechanism',
]

/** One module as the navigator and the panel's tab strip present it. */
export interface TaoluModule {
  readonly id: TaoluModuleId
  readonly availability: TaoluModuleAvailability
  /** The research direction this module is listed under. */
  readonly group: TaoluModuleGroup
}

/**
 * Every module, in navigator order. Every entry here is connected: REQ-W3-005
 * shares the research modules with every entry, so each names a Host
 * capability a session can call. Only `gbd`, `qa`, and `bibliometrics` own a
 * workbench page of their own; the other six are session-callable without one,
 * and the navigator states that instead of offering a click it cannot honour.
 * A module that is not wired stays out of this list rather than masquerading
 * as connected: "not shipped yet" and "connected" are different facts.
 */
export const TAOLU_MODULES: readonly TaoluModule[] = [
  { id: 'gbd', availability: 'connected', group: 'feasibility' },
  { id: 'qa', availability: 'connected', group: 'evidence' },
  { id: 'bibliometrics', availability: 'connected', group: 'evidence' },
  { id: 'network-pharmacology', availability: 'connected', group: 'mechanism' },
  { id: 'geo', availability: 'connected', group: 'feasibility' },
  { id: 'mimic', availability: 'connected', group: 'feasibility' },
  { id: 'faers', availability: 'connected', group: 'real-world' },
  { id: 'mr', availability: 'connected', group: 'mechanism' },
  { id: 'cohort-dictionary', availability: 'connected', group: 'real-world' },
]

/** Localized key naming each module wherever the registry is presented. */
export const MODULE_LABEL_KEYS = {
  gbd: 'module.gbd',
  qa: 'module.qa',
  bibliometrics: 'module.bibliometrics',
  'network-pharmacology': 'module.networkPharmacology',
  geo: 'module.geo',
  mimic: 'module.mimic',
  faers: 'module.faers',
  mr: 'module.mr',
  'cohort-dictionary': 'module.cohortDictionary',
} as const satisfies Record<TaoluModuleId, TaoluResearchKey>

/** Localized key naming each availability state. */
export const AVAILABILITY_LABEL_KEYS = {
  connected: 'module.availability.connected',
  not_connected: 'module.availability.notConnected',
} as const satisfies Record<TaoluModuleAvailability, TaoluResearchKey>

/** Localized key naming each research direction. */
export const GROUP_LABEL_KEYS = {
  feasibility: 'navigator.group.feasibility',
  evidence: 'navigator.group.evidence',
  'real-world': 'navigator.group.realWorld',
  mechanism: 'navigator.group.mechanism',
} as const satisfies Record<TaoluModuleGroup, TaoluResearchKey>

/**
 * Localized key holding each module's one-line description.
 *
 * Written out rather than derived from the id: the literal keeps the key union
 * checkable, so the palette cannot ask for a key the dictionary does not carry.
 */
export const MODULE_DESCRIPTION_KEYS = {
  gbd: 'module.gbd.desc',
  qa: 'module.qa.desc',
  bibliometrics: 'module.bibliometrics.desc',
  'network-pharmacology': 'module.networkPharmacology.desc',
  geo: 'module.geo.desc',
  mimic: 'module.mimic.desc',
  faers: 'module.faers.desc',
  mr: 'module.mr.desc',
  'cohort-dictionary': 'module.cohortDictionary.desc',
} as const satisfies Record<TaoluModuleId, TaoluResearchKey>

/**
 * Whether one module's palette row refuses the click.
 *
 * The order is the navigator's existing one. A module the registry does not
 * mark connected refuses whatever else holds, so a future disconnect cannot
 * leave an openable row behind; a Session-less composition cannot open any
 * page, because a module page is Session-scoped; and a connected module with no
 * injected opener is the one the registry calls connected but pageless.
 * @param module - the registry row being rendered.
 * @param hasSession - whether a Session is current.
 * @param open - the module's injected opener, absent when this composition injects none.
 * @returns the row's disabled flag.
 */
export function rowState(
  module: TaoluModule,
  hasSession: boolean,
  open: (() => void) | undefined,
): { readonly disabled: boolean } {
  if (module.availability !== 'connected') return { disabled: true }
  if (!hasSession) return { disabled: true }
  return { disabled: open === undefined }
}

/**
 * The module the right column opens on when nothing else is selected.
 *
 * A default page is a registry fact, not this run's scope: it says which page an
 * empty pane falls back to, and it stays true while the user views another
 * module's page. Nothing here tracks which page the column currently shows.
 */
export const TAOLU_DEFAULT_MODULE: TaoluModuleId = 'gbd'

/** This package's right-Sidebar page kind for the GBD module, and the value `openTab` names. */
export const TAOLU_RESEARCH_KIND = 'taolu-research'

/** This package's right-Sidebar page kind for the scheme-answer module. */
export const TAOLU_QA_KIND = 'taolu-qa'

/** This package's right-Sidebar page kind for the bibliometrics module. */
export const TAOLU_LIT_KIND = 'taolu-lit'
