/**
 * Pure derivations for the scheme-design form's phenotype slot: the dedup
 * snapshot pre-screened by the form's disease value, and the composed value a
 * candidate selection writes back into the slot.
 *
 * The kept-candidate list is the phenotype-recommendation module's own
 * `screenPhenotypes`, so the form's dialog can never present a candidate set
 * that module would not. That exported screening states no exclusion counts,
 * so this module walks the same matched columns a second time to count what
 * the two rules removed, with the done-intersection reason taking precedence
 * over the tumor-direction one exactly as the module's filter orders them.
 */
import { screenPhenotypes, type PhenotypeCombineMode, type PhenotypeSheet } from './PhenotypeWorkspace.tsx'
import type { PhenotypeEntry, PhenotypeManifest } from './phenotype-manifest.generated.ts'
import type { TaoluResearchT } from './locales.ts'

/**
 * The marker names the scheme-design form treats as its phenotype slot. The
 * shipped templates carry `表型`; the two spelled-out names are admitted so a
 * future template does not silently lose the AI verb.
 */
const PHENOTYPE_MARKERS: readonly string[] = ['表型', '表型/研究焦点', '研究焦点']

/**
 * Whether a template marker is the phenotype slot the AI verb serves.
 * @param marker - the marker name as the template carries it.
 * @returns whether the marker names the phenotype slot.
 */
export function isSchemePhenotypeMarker(marker: string): boolean {
  return PHENOTYPE_MARKERS.includes(marker)
}

/**
 * Normalize a keyword the way the screening module does, so the counting pass
 * and the module's own matching agree on case and whitespace.
 * @param text - the raw text.
 * @returns the normalized form.
 */
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, '')
}

/** One sheet's screening outcome: the kept candidates plus what the rules removed. */
export interface SchemePhenotypeSheetScreening {
  /** The sheet screened. */
  readonly sheet: PhenotypeSheet
  /** Whether any disease column of this sheet matched the keyword. */
  readonly matched: boolean
  /** The kept candidates, in the phenotype module's display order. */
  readonly candidates: readonly PhenotypeEntry[]
  /** Rows removed because a matched column already did or forbids the phenotype. */
  readonly excludedDone: number
  /** Rows removed because the phenotype is tumor-only while no matched column is a tumor direction. */
  readonly excludedTumor: number
}

/**
 * Screen one sheet's snapshot rows by the form's disease value.
 *
 * A disease column matches when its name or one of its aliases contains the
 * normalized keyword; a row is counted done when its `doneAt` intersects the
 * matched columns, and tumor-direction-mismatched when it is tumor-only while
 * no matched column is a tumor direction. A sheet no column matched screens
 * nothing: it reports no candidates and no exclusions rather than counting
 * its rows as removed.
 * @param disease - the disease keyword the form carries, as typed.
 * @param sheet - the sheet whose rows and dictionary to screen.
 * @param manifest - the dedup-snapshot manifest to screen.
 * @returns the sheet's screening outcome.
 */
export function screenSchemePhenotypeSheet(
  disease: string,
  sheet: PhenotypeSheet,
  manifest: PhenotypeManifest,
): SchemePhenotypeSheetScreening {
  const needle = normalize(disease.trim())
  const targets = new Set<number>()
  let tumorDirection = false
  if (needle !== '') {
    for (const [column, disease0] of Object.entries(manifest.diseases[sheet])) {
      if ([disease0.name, ...disease0.aliases].some(text => normalize(text).includes(needle))) {
        targets.add(Number(column))
        if (disease0.tumor) tumorDirection = true
      }
    }
  }
  if (targets.size === 0) {
    return { sheet, matched: false, candidates: [], excludedDone: 0, excludedTumor: 0 }
  }
  const rows = sheet === 'single' ? manifest.single : manifest.multi
  let excludedDone = 0
  let excludedTumor = 0
  for (const row of rows) {
    if (row.doneAt.some(column => targets.has(column))) excludedDone += 1
    else if (!tumorDirection && row.tumorOnly) excludedTumor += 1
  }
  return {
    sheet,
    matched: true,
    candidates: screenPhenotypes({ query: disease, sheet, tumorOnly: false, manifest }),
    excludedDone,
    excludedTumor,
  }
}

/**
 * Compose the value the fill-back writes into the phenotype slot.
 * @param names - the selected candidate names, in selection order.
 * @param mode - intersection (one combined phenotype) or union (independent candidates).
 * @param t - the form's translate thunk, which owns the joiners and the combined suffix.
 * @returns one name verbatim; an intersection of several as `A 合并 B（组合表型）`; a union of several as `A；B`.
 */
export function composeSchemePhenotypeFill(
  names: readonly string[],
  mode: PhenotypeCombineMode,
  t: TaoluResearchT,
): string {
  if (names.length === 1) return names[0]!
  const joined = names.join(t(mode === 'intersection' ? 'schemePheno.fill.joiner.intersection' : 'schemePheno.fill.joiner.union'))
  return mode === 'intersection' ? joined + t('schemePheno.fill.intersectionSuffix') : joined
}
