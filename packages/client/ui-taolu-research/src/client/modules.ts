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
  | 'phenotype'
  | 'bibliometrics'
  | 'network-pharmacology'
  | 'geo'
  | 'mimic'
  | 'faers'
  | 'mr'
  | 'cohort-dictionary'
  | 'nhanes'
  | 'scheme-design'
  | 'learning'

/**
 * Whether a module is connected to something this workbench can reach in this
 * increment: a Host capability a session can call, or a standing page this
 * workbench registers itself.
 *
 * A page-only module needs no deployment input to be in place, so
 * `scheme-design` and `phenotype` — which own a page and call nothing — are
 * connected by the same rule as the modules that name a tool.
 */
export type TaoluModuleAvailability = 'connected' | 'not_connected'

/**
 * The group a module is listed under in the command palette.
 *
 * A group is a presentation axis over the registry rather than a second
 * capability vocabulary: it names what a reader is looking for, and it survives
 * a module being connected or pageless. The axis is not limited to research
 * directions — `scheme` lists the modules that answer or draft a scheme rather
 * than checking a research question, and `misc` holds what fits no other axis.
 */
export type TaoluModuleGroup = 'clinical' | 'omics' | 'scheme' | 'misc'

/** The groups the palette lists, in the order it renders their headings. */
export const TAOLU_MODULE_GROUPS: readonly TaoluModuleGroup[] = [
  'clinical',
  'omics',
  'scheme',
  'misc',
]

/** One module as the navigator and the panel's tab strip present it. */
export interface TaoluModule {
  readonly id: TaoluModuleId
  readonly availability: TaoluModuleAvailability
  /** The group this module is listed under. */
  readonly group: TaoluModuleGroup
}

/**
 * Every module, in navigator order. Every entry here is connected and owns a
 * page: REQ-W3-005 shares the research modules with every entry, so each names
 * a Host capability a session can call, and each has a `taolu*` Session
 * projection whose key the workbench's own page folds. `scheme-design` and
 * `phenotype` are the entries that name no capability: each is a page this
 * workbench registers itself, and a standing page is in place without any
 * deployment input. A module that is not wired stays out of this list rather
 * than masquerading as connected: "not shipped yet" and "connected" are
 * different facts.
 */
export const TAOLU_MODULES: readonly TaoluModule[] = [
  { id: 'gbd', availability: 'connected', group: 'clinical' },
  { id: 'qa', availability: 'connected', group: 'scheme' },
  { id: 'phenotype', availability: 'connected', group: 'scheme' },
  { id: 'bibliometrics', availability: 'connected', group: 'misc' },
  { id: 'scheme-design', availability: 'connected', group: 'scheme' },
  { id: 'network-pharmacology', availability: 'connected', group: 'omics' },
  { id: 'geo', availability: 'connected', group: 'omics' },
  { id: 'mimic', availability: 'connected', group: 'clinical' },
  { id: 'faers', availability: 'connected', group: 'clinical' },
  { id: 'mr', availability: 'connected', group: 'omics' },
  { id: 'cohort-dictionary', availability: 'connected', group: 'clinical' },
  { id: 'nhanes', availability: 'connected', group: 'clinical' },
  // Learning is a global read-only page: it joins the registry so the palette
  // can list it, but it owns no research capability and no scope vote.
  { id: 'learning', availability: 'connected', group: 'misc' },
]

/** Localized key naming each module wherever the registry is presented. */
export const MODULE_LABEL_KEYS = {
  gbd: 'module.gbd',
  qa: 'module.qa',
  phenotype: 'module.phenotype',
  bibliometrics: 'module.bibliometrics',
  'network-pharmacology': 'module.networkPharmacology',
  geo: 'module.geo',
  mimic: 'module.mimic',
  faers: 'module.faers',
  mr: 'module.mr',
  'cohort-dictionary': 'module.cohortDictionary',
  nhanes: 'module.nhanes',
  'scheme-design': 'module.schemeDesign',
  learning: 'module.learning',
} as const satisfies Record<TaoluModuleId, TaoluResearchKey>

/** Localized key naming each availability state. */
export const AVAILABILITY_LABEL_KEYS = {
  connected: 'module.availability.connected',
  not_connected: 'module.availability.notConnected',
} as const satisfies Record<TaoluModuleAvailability, TaoluResearchKey>

/** Localized key naming each palette group. */
export const GROUP_LABEL_KEYS = {
  clinical: 'navigator.group.clinical',
  omics: 'navigator.group.omics',
  scheme: 'navigator.group.scheme',
  misc: 'navigator.group.misc',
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
  phenotype: 'module.phenotype.desc',
  bibliometrics: 'module.bibliometrics.desc',
  'network-pharmacology': 'module.networkPharmacology.desc',
  geo: 'module.geo.desc',
  mimic: 'module.mimic.desc',
  faers: 'module.faers.desc',
  mr: 'module.mr.desc',
  'cohort-dictionary': 'module.cohortDictionary.desc',
  nhanes: 'module.nhanes.desc',
  'scheme-design': 'module.schemeDesign.desc',
  learning: 'module.learning.desc',
} as const satisfies Record<TaoluModuleId, TaoluResearchKey>

/**
 * Whether one module's palette row refuses the click.
 *
 * A module the registry does not mark connected refuses whatever else holds, so
 * a future disconnect cannot leave an openable row behind; a connected module
 * with no injected opener is the one the registry calls connected but
 * pageless. There is no Session-less rule to state: the palette renders only
 * inside the composer's Session-scoped seat, so no row of it is ever rendered
 * without one.
 * @param module - the registry row being rendered.
 * @param open - the module's injected opener, absent when this composition injects none.
 * @returns the row's disabled flag.
 */
export function rowState(
  module: TaoluModule,
  open: (() => void) | undefined,
): { readonly disabled: boolean } {
  if (module.availability !== 'connected') return { disabled: true }
  return { disabled: open === undefined }
}

/** This package's right-Sidebar page kind for the GBD module, and the value `openTab` names. */
export const TAOLU_RESEARCH_KIND = 'taolu-research'

/** This package's right-Sidebar page kind for the scheme-answer module. */
export const TAOLU_QA_KIND = 'taolu-qa'

/** This package's right-Sidebar page kind for the bibliometrics module. */
export const TAOLU_LIT_KIND = 'taolu-lit'

/** This package's right-Sidebar page kind for the scheme-design module. */
export const TAOLU_SCHEME_KIND = 'taolu-scheme'

/** This package's right-Sidebar page kind for the GEO data module. */
export const TAOLU_GEO_KIND = 'taolu-geo'

/** This package's right-Sidebar page kind for the cohort-dictionary module. */
export const TAOLU_COHORT_KIND = 'taolu-cohort-dictionary'

/** This package's right-Sidebar page kind for the NHANES dictionary module. */
export const TAOLU_NHANES_KIND = 'taolu-nhanes-dictionary'

/** This package's right-Sidebar page kind for the MIMIC feasibility module. */
export const TAOLU_MIMIC_KIND = 'taolu-mimic'

/** This package's right-Sidebar page kind for the FAERS signal module. */
export const TAOLU_FAERS_KIND = 'taolu-faers'

/** This package's right-Sidebar page kind for the Mendelian-randomization module. */
export const TAOLU_MR_KIND = 'taolu-mr'

/** This package's right-Sidebar page kind for the network-pharmacology module. */
export const TAOLU_NETWORK_PHARMACOLOGY_KIND = 'taolu-network-pharmacology'

/** This package's right-Sidebar page kind for the phenotype-recommendation module. */
export const TAOLU_PHENOTYPE_KIND = 'taolu-phenotype'

/** This package's right-Sidebar page kind for the learning center. */
export const TAOLU_LEARNING_KIND = 'taolu-learning'

/** This package's right-Sidebar page kind for one lesson's controlled video tab. */
export const TAOLU_LEARNING_VIDEO_KIND = 'taolu-learning-video'
