/**
 * The phenotype-recommendation module's workspace: a screening workbench over
 * the build-time dedup manifest.
 *
 * The page reads `PHENOTYPE_MANIFEST` — the generated projection of the Feishu
 * dedup snapshots — and lists only positive candidates: a phenotype whose
 * `doneAt` intersects the matched disease columns is excluded (a √, a
 * registration number, and the forbidden 0 all read as done), and a tumor-only
 * phenotype is excluded when every matched column is a non-tumor direction.
 *
 * Each row carries a selector on its right edge — single-choice on the
 * single-phenotype sheet, multi-choice on the multi-phenotype sheet — and the
 * filter bar holds the two submit verbs: 核对 (n) checks the current
 * selection (a multi-phenotype selection of two or more also picks a combine
 * mode, intersection by default), and 一键调研 covers the whole candidate
 * list. Every verb hands a pinned Chinese request to the owning Session's own
 * composer input path (the same draft write and submit the other research
 * panels perform), so this package talks to no Remote, HTTP endpoint, or
 * capability of its own. Submitting refuses while the composer holds a draft,
 * an attachment, or a submission in flight; the selectors themselves stay
 * operable, since selecting never touches the composer.
 *
 * The filtering itself lives in `screenPhenotypes`, a pure function a test can
 * hand a synthetic manifest to; the component is a thin shell over it.
 */

import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchT } from './locales.ts'
import { PHENOTYPE_MANIFEST } from './phenotype-manifest.generated.ts'
import type { PhenotypeEntry, PhenotypeManifest } from './phenotype-manifest.generated.ts'
import css from './PhenotypeWorkspace.module.css'

/** The sheet the workbench screens: the single-phenotype or the multi-phenotype snapshot. */
export type PhenotypeSheet = 'single' | 'multi'

/** One screening pass's inputs. */
export interface PhenotypeScreenInput {
  /** The disease keyword as typed. */
  readonly query: string
  /** Which sheet's rows and dictionary to screen. */
  readonly sheet: PhenotypeSheet
  /** Whether to list tumor-only phenotypes alone. */
  readonly tumorOnly: boolean
  /** The manifest to screen. */
  readonly manifest: PhenotypeManifest
}

/** Props of the phenotype screening workspace. */
export interface PhenotypeWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** The manifest to screen; the Panel hands the generated one, a test hands a fixture. */
  readonly manifest: PhenotypeManifest
  /** Whether the Session composer holds nothing this panel would have to replace. */
  readonly composerFree: boolean
  /** Submit one screening request through the owning Session's composer input. */
  readonly onSubmitRequest: (request: string) => void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type PhenotypeResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>

/**
 * Normalize a keyword or disease name for matching: letter case and all
 * whitespace are ignored, so「肺鳞癌」matches「肺鳞癌」however the user spaces
 * or cases it.
 * @param text - the raw text.
 * @returns the normalized form.
 */
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, '')
}

/** Code-unit ascending order, so the listing order is host-independent. */
function compareNames(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/** The single sheet's grade order: A first, an empty grade last. */
function gradeRank(grade: PhenotypeEntry['grade']): number {
  if (grade === null) return 5
  return { A: 0, B: 1, C: 2, D: 3, E: 4 }[grade]
}

/** Single-sheet order: grade A→E→empty, then the name. */
function compareSingle(left: PhenotypeEntry, right: PhenotypeEntry): number {
  const delta = gradeRank(left.grade) - gradeRank(right.grade)
  return delta !== 0 ? delta : compareNames(left.name, right.name)
}

/**
 * Screen the manifest down to the recommendable candidates of one direction.
 *
 * A disease column matches when its name or one of its aliases contains the
 * normalized keyword; the matched columns are the direction's target set. A
 * phenotype is excluded when its `doneAt` intersects the target set, and when
 * it is tumor-only while every target column is a non-tumor direction. The
 * tumor-only toggle then keeps tumor-only entries alone — which the multi
 * sheet never carries, so the toggle lists nothing there. The single sheet
 * sorts by grade, the multi sheet by name.
 * @param input - the query, the sheet, the toggle, and the manifest.
 * @returns the candidate rows, in display order.
 */
export function screenPhenotypes({ query, sheet, tumorOnly, manifest }: PhenotypeScreenInput): PhenotypeEntry[] {
  const needle = normalize(query.trim())
  if (needle === '') return []
  const dictionary = manifest.diseases[sheet]
  const targets = new Set<number>()
  let tumorDirection = false
  for (const [column, disease] of Object.entries(dictionary)) {
    if ([disease.name, ...disease.aliases].some(text => normalize(text).includes(needle))) {
      targets.add(Number(column))
      if (disease.tumor) tumorDirection = true
    }
  }
  if (targets.size === 0) return []
  const entries = sheet === 'single' ? manifest.single : manifest.multi
  return entries
    .filter((entry) => {
      if (entry.doneAt.some(column => targets.has(column))) return false
      // A tumor-only phenotype never serves an all-non-tumor direction.
      if (!tumorDirection && entry.tumorOnly) return false
      if (tumorOnly && !entry.tumorOnly) return false
      return true
    })
    .sort(sheet === 'single' ? compareSingle : (left, right) => compareNames(left.name, right.name))
}

/**
 * The one request a row's 核对 button submits: the pinned Chinese text the
 * workbench and the phenotype-recommendation skill agreed on.
 * @param name - the phenotype name.
 * @param query - the disease keyword as trimmed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeCheckRequest(name: string, query: string, t: TaoluResearchT): string {
  return t('phenotype.request.check', { name, query })
}

/**
 * The one request the 一键调研 button submits: the pinned Chinese text carrying
 * the whole candidate list, names joined by 、.
 * @param query - the disease keyword as trimmed.
 * @param names - the candidate names, in display order.
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeResearchAllRequest(query: string, names: readonly string[], t: TaoluResearchT): string {
  return t('phenotype.request.researchAll', { query, n: String(names.length), names: names.join('、') })
}

/** The combine mode of a multi-phenotype check: as one combined phenotype, or as independent candidates. */
export type PhenotypeCombineMode = 'intersection' | 'union'

/**
 * The request a single selected multi-sheet row submits: the pinned Chinese
 * text checked against the multi-phenotype dedup library.
 * @param name - the phenotype name.
 * @param query - the disease keyword as trimmed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeMultiCheckRequest(name: string, query: string, t: TaoluResearchT): string {
  return t('phenotype.request.checkMulti', { name, query })
}

/**
 * The request a multi-sheet selection of two or more submits: the pinned
 * Chinese text for the chosen combine mode, names joined by 、.
 * @param names - the selected names, in selection order.
 * @param query - the disease keyword as trimmed.
 * @param mode - intersection (one combined phenotype) or union (independent candidates).
 * @param t - the workspace's translate thunk.
 * @returns the composed request.
 */
export function composeMultiCombineRequest(
  names: readonly string[],
  query: string,
  mode: PhenotypeCombineMode,
  t: TaoluResearchT,
): string {
  const key = mode === 'intersection' ? 'phenotype.request.checkMultiIntersection' : 'phenotype.request.checkMultiUnion'
  return t(key, { names: names.join('、'), query })
}

/**
 * Render the right column's phenotype-recommendation page.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function PhenotypeResearchPanel({ useInput, inputActions, t }: PhenotypeResearchPanelProps) {
  const input = useInput(state => state)
  return (
    <PhenotypeWorkspace
      manifest={PHENOTYPE_MANIFEST}
      composerFree={composerIsFree(input)}
      onSubmitRequest={(request) => {
        inputActions.setDraft(request)
        inputActions.submit()
      }}
      t={t}
    />
  )
}

/**
 * Render the phenotype screening workbench.
 * @param props - the manifest, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function PhenotypeWorkspace({ manifest, composerFree, onSubmitRequest, t }: PhenotypeWorkspaceProps) {
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState<PhenotypeSheet>('single')
  const [tumorOnly, setTumorOnly] = useState(false)
  /**
   * The selected phenotype names. Stored by name, not by row: a request
   * carries names only, so two same-named rows (the real single sheet has
   * four such groups) yield the identical request and selecting either is
   * equivalent; a `name#index` identity would drift whenever the tumor-only
   * toggle or a new keyword reorders the list. The single sheet replaces the
   * selection (radio semantics), the multi sheet accumulates it, and
   * switching sheets clears it.
   */
  const [selected, setSelected] = useState<string[]>([])
  const [combineMode, setCombineMode] = useState<PhenotypeCombineMode>('intersection')
  const trimmed = query.trim()
  const hits = useMemo(
    () => screenPhenotypes({ query: trimmed, sheet, tumorOnly, manifest }),
    [trimmed, sheet, tumorOnly, manifest],
  )
  const switchSheet = (next: PhenotypeSheet): void => {
    if (next === sheet) return
    setSheet(next)
    setSelected([])
  }
  const toggleSelect = (name: string): void => {
    setSelected((current) => {
      if (sheet === 'single') return current.includes(name) ? current : [name]
      return current.includes(name) ? current.filter(item => item !== name) : [...current, name]
    })
  }
  const submitCheck = (): void => {
    if (selected.length === 0) return
    if (sheet === 'multi') {
      onSubmitRequest(selected.length === 1
        ? composeMultiCheckRequest(selected[0]!, trimmed, t)
        : composeMultiCombineRequest(selected, trimmed, combineMode, t))
      return
    }
    onSubmitRequest(composeCheckRequest(selected[0]!, trimmed, t))
  }
  return (
    <section className={css.page} aria-label={t('phenotype.title')}>
      <div className={css.header}>
        <p className={css.title}>{t('phenotype.title')}</p>
        <p className={css.intro}>{t('phenotype.intro', {
          single: String(manifest.meta.singleCount),
          multi: String(manifest.meta.multiCount),
          captured: manifest.meta.capturedAtUtc.slice(0, 10),
        })}</p>
      </div>
      <div className={css.filterBar}>
        <input
          className={css.search}
          type="text"
          value={query}
          placeholder={t('phenotype.search.placeholder')}
          aria-label={t('phenotype.search.aria')}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
        />
        <button
          type="button"
          className={clsx(css.chip, sheet === 'single' && css.chipOn)}
          aria-pressed={sheet === 'single'}
          onClick={() => {
            switchSheet('single')
          }}
        >
          {t('phenotype.sheet.single')}
        </button>
        <button
          type="button"
          className={clsx(css.chip, sheet === 'multi' && css.chipOn)}
          aria-pressed={sheet === 'multi'}
          onClick={() => {
            switchSheet('multi')
          }}
        >
          {t('phenotype.sheet.multi')}
        </button>
        <button
          type="button"
          className={clsx(css.toggle, tumorOnly && css.toggleOn)}
          aria-pressed={tumorOnly}
          onClick={() => {
            setTumorOnly(value => !value)
          }}
        >
          {t('phenotype.tumorOnly')}
        </button>
        <button
          type="button"
          className={css.checkAll}
          disabled={!composerFree || selected.length === 0}
          onClick={submitCheck}
        >
          {t('phenotype.check.count', { n: String(selected.length) })}
        </button>
        <button
          type="button"
          className={css.researchAll}
          disabled={!composerFree || hits.length === 0}
          onClick={() => {
            onSubmitRequest(composeResearchAllRequest(trimmed, hits.map(hit => hit.name), t))
          }}
        >
          {t('phenotype.researchAll')}
        </button>
      </div>
      {!composerFree && <p className={css.attention} role="status">{t('phenotype.composerBusy')}</p>}
      {selected.length >= 2 && (
        // Two or more selected implies the multi sheet: the single sheet
        // holds at most one selection and switching sheets clears it.
        <div className={css.selectionBar}>
          <span className={css.selectedCount}>{t('phenotype.selected', { n: String(selected.length) })}</span>
          <button
            type="button"
            className={clsx(css.combineChip, combineMode === 'intersection' && css.combineChipOn)}
            aria-pressed={combineMode === 'intersection'}
            onClick={() => {
              setCombineMode('intersection')
            }}
          >
            {t('phenotype.combine.intersection')}
          </button>
          <button
            type="button"
            className={clsx(css.combineChip, combineMode === 'union' && css.combineChipOn)}
            aria-pressed={combineMode === 'union'}
            onClick={() => {
              setCombineMode('union')
            }}
          >
            {t('phenotype.combine.union')}
          </button>
        </div>
      )}
      {trimmed === ''
        ? <p className={css.empty}>{t('phenotype.empty.needQuery')}</p>
        : (
          <>
            <p className={css.stats} role="status">{t('phenotype.stats', { query: trimmed, n: String(hits.length) })}</p>
            {hits.length === 0
              ? (
                <p className={css.empty}>{tumorOnly && sheet === 'multi'
                  ? t('phenotype.empty.tumorOnly')
                  : t('phenotype.empty.noMatch', { query: trimmed })}</p>
              )
              : (
                <ul className={css.rows}>
                  {hits.map((hit, index) => (
                    // The same name can repeat on the single sheet, so the row
                    // number inside one screening is part of the key.
                    <li key={`${hit.name}#${String(index)}`} className={css.row}>
                      <span className={css.rowName}>{hit.name}</span>
                      <input
                        type={sheet === 'single' ? 'radio' : 'checkbox'}
                        className={css.select}
                        checked={selected.includes(hit.name)}
                        aria-label={t('phenotype.select.aria', { name: hit.name })}
                        onChange={() => {
                          toggleSelect(hit.name)
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
    </section>
  )
}
