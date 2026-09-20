/**
 * The GEO data page's view state: what one `taoluGeo` or `taoluGeoDatasets`
 * projection read plus the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has, and the only module that
 * decides what a projected run shows. The Host folds the durable record; this
 * module presents its fields and derives nothing the record does not carry. A
 * field an outcome did not reach is presented as absent, never as a zero or an
 * empty claim, and no conclusion is computed here: the record's own conclusion
 * is shown verbatim.
 *
 * `pending` is deliberately not read. It counts every unsettled call with no
 * record of their order, so it cannot say whether another call is earlier or
 * later than the one shown; this page presents the latest call and says nothing
 * about any other.
 *
 * The dataset search's own bounds are the wire's, not a deployment's: they are
 * stated here as the copies they are, and `tests/geo-view.client.spec.ts` pins
 * each one against the Host's exported constant rather than against a preset.
 */

import type {
  TaoluGeoOutcome, TaoluGeoPresentedRun, TaoluGeoPresentedStatus, TaoluGeoProjection,
} from '@deepseek-ai/dsh-tool-geo/types'
import type {
  TaoluGeoDatasetMatch, TaoluGeoDatasetPresentedRun, TaoluGeoDatasetPresentedStatus,
  TaoluGeoDatasetProjection, TaoluGeoDatasetResult,
} from '@deepseek-ai/dsh-tool-geo-datasets/types'
import type { TaoluResearchKey } from './locales.ts'

/**
 * Characters one series accession may carry, as this panel's copy of the
 * protocol bound.
 *
 * The Host validates a request against `^GSE\d+$` with a 16-character wire
 * bound (`WIRE_BOUNDS.gseId`), a protocol constant rather than a deployment
 * field. This panel states that bound as the copy it is: a longer accession is
 * rejected here, and a malformed one is still rejected at the Host.
 * `tests/geo-view.client.spec.ts` pins the copy against the Host's own exported
 * bound rather than against any preset file.
 */
export const GEO_GSE_LIMIT = 16

/**
 * Disease terms one dataset search may carry, as this panel's copy of
 * `WIRE_BOUNDS.terms`, which is also the configuration ceiling `maxTerms`.
 */
export const GEO_DISEASE_TERM_LIMIT = 8

/**
 * Characters one disease term may carry, as this panel's copy of
 * `WIRE_BOUNDS.term.chars`, which is also the configuration ceiling
 * `maxTermChars`.
 */
export const GEO_DISEASE_TERM_CHARS = 64

/** Characters the tissue keyword may carry. The keyword is matched as a substring, so it is bounded here only. */
export const GEO_TISSUE_CHARS = 128

/** Characters the free-text requirement box may carry before the page refuses it. */
export const GEO_REQUIREMENT_CHARS = 2000

/**
 * The `物种` values a request may send, in the order the page offers them.
 *
 * These are wire literals of the tool's own request vocabulary, not copy: every
 * locale sends exactly these strings, and only the visible label comes from the
 * dictionary.
 */
export const GEO_SPECIES_VALUES = ['人', '小鼠', '大鼠'] as const

/**
 * The `测序类型` values a request may send, in the order the page offers them.
 *
 * Wire literals, as {@link GEO_SPECIES_VALUES} is.
 */
export const GEO_SEQ_TYPE_VALUES = ['转录组', '单细胞转录组', '空间转录组'] as const

/** The `是`/`否` answer the two information filters send. */
export type GeoYesNo = '是' | '否'

/**
 * The two answers the clinical and prognosis filters send.
 *
 * Wire literals of the tool's query language, not copy: both locales send
 * exactly these, and only the visible label comes from the dictionary.
 */
export const GEO_YES: GeoYesNo = '是'

/** The negative answer, as {@link GEO_YES} is the affirmative one. */
export const GEO_NO: GeoYesNo = '否'

/** One species value the request may carry. */
export type GeoSpeciesValue = (typeof GEO_SPECIES_VALUES)[number]

/** One sequencing-type value the request may carry. */
export type GeoSeqTypeValue = (typeof GEO_SEQ_TYPE_VALUES)[number]

/**
 * The form's own state, as the six filters plus the free-text requirement.
 *
 * Every field is a string because every control is one: an empty string is the
 * control's unselected state, and {@link composeGeoDatasetRequest} is the single
 * place that turns the form into the request the tool receives.
 */
export interface GeoDatasetForm {
  /** The disease synonyms as typed, one entry per line. */
  diseaseTerms: string
  /** The `组织来源` substring as typed. */
  tissueKeyword: string
  /** One of {@link GEO_SPECIES_VALUES}, or `''` when the filter is off. */
  species: string
  /** One of {@link GEO_SEQ_TYPE_VALUES}, or `''` when the filter is off. */
  seqType: string
  /** `是`, `否`, or `''` when the filter is off. */
  clinical: string
  /** `是`, `否`, or `''` when the filter is off. */
  prognosis: string
  /** The free-text requirement, submitted verbatim for the model to decompose. */
  requirement: string
}

/** The form with every filter off and nothing typed. */
export const EMPTY_GEO_DATASET_FORM: GeoDatasetForm = {
  diseaseTerms: '',
  tissueKeyword: '',
  species: '',
  seqType: '',
  clinical: '',
  prognosis: '',
  requirement: '',
}

/**
 * The separators one disease field is split on: a line break, a comma in either
 * width, or a semicolon in either width.
 *
 * The tool takes a list, so the page accepts the list a reader would type in one
 * box and splits it here rather than asking for one control per synonym.
 */
const TERM_SEPARATOR = /[\n\r,，;；]+/

/**
 * The disease terms one field holds, in the order they were typed.
 *
 * Empty pieces are dropped, so a trailing separator or a blank line adds no
 * term; equal terms are dropped after the first, so a term repeated twice
 * counts once, which is what the same request would send either way.
 * @param text - the disease field as typed.
 * @returns the distinct non-empty terms.
 */
export function splitDiseaseTerms(text: string): string[] {
  const seen = new Set<string>()
  const terms: string[] = []
  for (const piece of text.split(TERM_SEPARATOR)) {
    const term = piece.trim()
    if (term === '' || seen.has(term)) continue
    seen.add(term)
    terms.push(term)
  }
  return terms
}

/** Every reason the page refuses to submit a dataset search. */
export type GeoDatasetRefusal =
  | 'needDisease'
  | 'tooManyTerms'
  | 'termTooLong'
  | 'tissueTooLong'
  | 'requirementTooLong'

/**
 * Why a form cannot be submitted, or `undefined` when it can.
 *
 * The tool's only required input is at least one disease term, and the model
 * can derive those from a free-text requirement, so the two are alternatives:
 * the page refuses only when both are absent. The remaining refusals are the
 * wire bounds this panel copies, reported in the order the bounds are
 * published, so one submission reports one reason.
 * @param form - the form as typed.
 * @returns the first refusal that applies, or `undefined`.
 */
export function geoDatasetRefusal(form: GeoDatasetForm): GeoDatasetRefusal | undefined {
  const terms = splitDiseaseTerms(form.diseaseTerms)
  const requirement = form.requirement.trim()
  if (terms.length === 0 && requirement === '') return 'needDisease'
  if (terms.length > GEO_DISEASE_TERM_LIMIT) return 'tooManyTerms'
  if (terms.some(term => term.length > GEO_DISEASE_TERM_CHARS)) return 'termTooLong'
  if (form.tissueKeyword.trim().length > GEO_TISSUE_CHARS) return 'tissueTooLong'
  if (requirement.length > GEO_REQUIREMENT_CHARS) return 'requirementTooLong'
  return undefined
}

/** The optional filters of one request, each present only when the form selected it. */
export interface GeoDatasetFilters {
  species?: string | undefined
  tissueKeyword?: string | undefined
  seqType?: string | undefined
  hasClinical?: boolean | undefined
  hasPrognosis?: boolean | undefined
}

/**
 * The optional filters one form selects.
 *
 * Every value is a wire literal the tool's own request schema names; a control
 * left unselected contributes no field at all, so the tool matches on the
 * filters the request actually carries.
 * @param form - the form as typed.
 * @returns the filters to send, absent when the form selected none.
 */
export function geoDatasetFiltersOf(form: GeoDatasetForm): GeoDatasetFilters {
  const filters: GeoDatasetFilters = {}
  const tissue = form.tissueKeyword.trim()
  if (tissue !== '') filters.tissueKeyword = tissue
  if (form.species !== '') filters.species = form.species
  if (form.seqType !== '') filters.seqType = form.seqType
  if (form.clinical !== '') filters.hasClinical = form.clinical === GEO_YES
  if (form.prognosis !== '') filters.hasPrognosis = form.prognosis === GEO_YES
  return filters
}

/**
 * One dataset search as the page composes and measures it.
 *
 * The two fields are the same values the guard measured and the composer
 * receives, so the three can never disagree about what is being submitted.
 */
export interface GeoDatasetRequest {
  /** The disease terms, in typed order and deduplicated. */
  diseaseTerms: string[]
  /** The filters the form selected. */
  filters: GeoDatasetFilters
  /** The free-text requirement, trimmed. */
  requirement: string
  /** The complete message the composer receives. */
  message: string
}

/**
 * The name of the tool a dataset search asks the model for.
 *
 * The message the page composes is the only place this client names it, and the
 * Host's own constant is the authority for the string.
 */
export const GEO_DATASET_TOOL_NAME = 'taolu_geo_dataset_search'

/**
 * One dataset search request, or `''` when the form does not make one.
 *
 * The message names the tool the model is asked for and carries every chosen
 * condition as one line, in Chinese, as the request the product's own workflow
 * expects; the wire literals ride it unchanged, so no translated enum text ever
 * reaches the Host.
 * @param form - the form as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed message, or an empty string when the form is incomplete.
 */
export function composeGeoDatasetRequest(
  form: GeoDatasetForm,
  t: (key: TaoluResearchKey, params?: Record<string, string>) => string,
): string {
  if (geoDatasetRefusal(form) !== undefined) return ''
  const terms = splitDiseaseTerms(form.diseaseTerms)
  const requirement = form.requirement.trim()
  if (terms.length === 0) {
    return t('geo.dataset.request.decompose', { tool: GEO_DATASET_TOOL_NAME, requirement })
  }
  const filters = geoDatasetFiltersOf(form)
  const lines = [t('geo.dataset.request.disease', { terms: terms.join('、') })]
  if (filters.tissueKeyword !== undefined) lines.push(t('geo.dataset.request.tissue', { tissue: filters.tissueKeyword }))
  if (filters.species !== undefined) lines.push(t('geo.dataset.request.species', { species: filters.species }))
  if (filters.seqType !== undefined) lines.push(t('geo.dataset.request.seqType', { seqType: filters.seqType }))
  if (filters.hasClinical !== undefined) {
    lines.push(t('geo.dataset.request.clinical', { clinical: filters.hasClinical ? GEO_YES : GEO_NO }))
  }
  if (filters.hasPrognosis !== undefined) {
    lines.push(t('geo.dataset.request.prognosis', { prognosis: filters.hasPrognosis ? GEO_YES : GEO_NO }))
  }
  if (requirement !== '') lines.push(t('geo.dataset.request.requirement', { requirement }))
  return t('geo.dataset.request', { tool: GEO_DATASET_TOOL_NAME, conditions: lines.join('\n') })
}

/**
 * The page's state: no run yet, a run in flight, a failure, or one presented run.
 */
export type GeoView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'run'; readonly status: TaoluGeoPresentedStatus; readonly run: TaoluGeoPresentedRun }

/** One presented status folding: no run yet, the settled status, or liveness from the Session. */
function presentedRunStatus<S extends string>(
  run: { readonly status: S } | null,
  sessionRunning: boolean,
): S | 'interrupted' | undefined {
  if (run === null) return undefined
  const status: S = run.status
  if (status !== 'running') return status
  return sessionRunning ? status : 'interrupted'
}

/**
 * The status to present for one projected run.
 *
 * A durable `running` means a call whose result has not landed; the Session's
 * liveness decides how to read it, and an interrupted run is unreported work
 * rather than a settled one. The projection validates its own value against the
 * capability's schema before serving it, so the status read here is already one
 * the wire admits and needs no runtime re-check.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedGeoStatusOf(
  run: TaoluGeoPresentedRun | null,
  sessionRunning: boolean,
): TaoluGeoPresentedStatus | undefined {
  return presentedRunStatus(run, sessionRunning)
}

/**
 * The page's state for one projection read.
 * @param projection - the `taoluGeo` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented run.
 */
export function geoViewOf(
  projection: TaoluGeoProjection | undefined,
  sessionRunning: boolean,
): GeoView {
  const run = projection?.latest ?? null
  const status = presentedGeoStatusOf(run, sessionRunning)
  return status === undefined || run === null ? { kind: 'empty' } : { kind: 'run', status, run }
}

/**
 * The dataset page's state: no search yet, a search in flight, a failure, or one
 * settled result.
 *
 * `kind: 'matches'` carries the settled result, which is the only shape that
 * lists datasets; `no_match` carries the same result without a list, because it
 * is a bounded fact about the deployed index rather than an empty answer.
 */
export type GeoDatasetView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'interrupted' }
  | {
    readonly kind: 'noMatch'
    readonly result: TaoluGeoDatasetResult
    readonly run: TaoluGeoDatasetPresentedRun
  }
  | { readonly kind: 'matches'; readonly result: TaoluGeoDatasetResult; readonly run: TaoluGeoDatasetPresentedRun }
  | {
    readonly kind: 'failed'
    readonly status: 'failed' | 'cancelled'
    readonly run: TaoluGeoDatasetPresentedRun
  }

/**
 * The status to present for one projected dataset search.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the presented status, or `undefined` before any call.
 */
export function presentedGeoDatasetStatusOf(
  run: TaoluGeoDatasetPresentedRun | null,
  sessionRunning: boolean,
): TaoluGeoDatasetPresentedStatus | undefined {
  return presentedRunStatus(run, sessionRunning)
}

/**
 * The dataset page's state for one projection read.
 *
 * A settled run whose record the projection could not read is a failure the
 * record itself names, so it is presented as that failure rather than as an
 * empty result: the panel never invents a reading the record does not carry.
 * @param projection - the `taoluGeoDatasets` projection value; `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the empty state, or the presented search.
 */
export function geoDatasetViewOf(
  projection: TaoluGeoDatasetProjection | undefined,
  sessionRunning: boolean,
): GeoDatasetView {
  const run = projection?.latest ?? null
  const status = presentedGeoDatasetStatusOf(run, sessionRunning)
  if (run === null || status === undefined) return { kind: 'empty' }
  if (status === 'running') return { kind: 'pending' }
  if (status === 'interrupted') return { kind: 'interrupted' }
  if (status === 'failed' || status === 'cancelled') return { kind: 'failed', status, run }
  const result = run.result
  if (result === undefined) return { kind: 'failed', status: 'failed', run }
  return result.status === 'matches'
    ? { kind: 'matches', result, run }
    : { kind: 'noMatch', result, run }
}

/**
 * The result one dataset view carries, or `undefined` when the view has none.
 * Saves every block that renders a result the narrowing of the union.
 * @param view - the dataset page's state.
 * @returns the settled result, or `undefined`.
 */
export function geoDatasetResultOf(view: GeoDatasetView): TaoluGeoDatasetResult | undefined {
  switch (view.kind) {
    case 'matches':
    case 'noMatch':
      return view.result
    case 'empty':
    case 'pending':
    case 'interrupted':
    case 'failed':
      return undefined
  }
}

/**
 * The run one dataset view carries, or `undefined` when the view has none.
 *
 * A call whose result has not landed settles nothing, so its record is the
 * pending call itself rather than a run a reader can name.
 * @param view - the dataset page's state.
 * @returns the run, or `undefined`.
 */
export function geoDatasetRunOf(view: GeoDatasetView): TaoluGeoDatasetPresentedRun | undefined {
  switch (view.kind) {
    case 'matches':
    case 'noMatch':
    case 'failed':
      return view.run
    case 'empty':
    case 'pending':
    case 'interrupted':
      return undefined
  }
}

/**
 * Localized label key for every status the panel presents.
 *
 * Four of the six words are the workbench's shared status vocabulary
 * (`status.*`), which says exactly what this page needs; only `unavailable`
 * names a settlement the shared words do not cover, so it alone is page-scoped.
 */
export const GEO_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'status.completed',
  unavailable: 'geo.status.unavailable',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluGeoPresentedStatus, TaoluResearchKey>

/**
 * Localized label key for every status a dataset search presents.
 *
 * `completed` is the tool's word for a search that matched, so the page says so
 * in its own terms; the shared status vocabulary carries the other five.
 */
export const GEO_DATASET_STATUS_KEYS = {
  running: 'status.running',
  interrupted: 'status.interrupted',
  completed: 'geo.dataset.status.matched',
  no_match: 'geo.dataset.status.noMatch',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
} as const satisfies Record<TaoluGeoDatasetPresentedStatus, TaoluResearchKey>

/** Localized label key for every outcome the record states. */
export const GEO_OUTCOME_KEYS = {
  mapped: 'geo.outcome.mapped',
  notFound: 'geo.outcome.notFound',
  networkError: 'geo.outcome.networkError',
  parseError: 'geo.outcome.parseError',
  limitExceeded: 'geo.outcome.limitExceeded',
} as const satisfies Record<TaoluGeoOutcome, TaoluResearchKey>

/**
 * What a presented status means, in one sentence, for the statuses whose
 * meaning the shared status vocabulary already carries one line for. A
 * settlement the record itself explains — an outcome, a conclusion, a
 * limitation, a failure code — has no entry here.
 * @param status - the presented status.
 * @returns the localization key of the status's explanation, or `undefined`.
 */
export function geoStatusDetailKey(status: TaoluGeoPresentedStatus): TaoluResearchKey | undefined {
  switch (status) {
    case 'running': return 'status.detail.running'
    case 'interrupted': return 'status.detail.interrupted'
    case 'cancelled': return 'status.detail.cancelled'
    case 'completed':
    case 'unavailable':
    case 'failed':
      return undefined
  }
}

/**
 * The localized word for one species value, and for one sequencing type.
 *
 * The value is the wire literal and the label is the dictionary's, so the page
 * shows a translated word while every request carries the literal.
 */
export const GEO_SPECIES_KEYS = {
  '人': 'geo.dataset.species.human',
  '小鼠': 'geo.dataset.species.mouse',
  '大鼠': 'geo.dataset.species.rat',
} as const satisfies Record<GeoSpeciesValue, TaoluResearchKey>

/** The localized word for one sequencing-type value. */
export const GEO_SEQ_TYPE_KEYS = {
  '转录组': 'geo.dataset.seqType.bulk',
  '单细胞转录组': 'geo.dataset.seqType.singleCell',
  '空间转录组': 'geo.dataset.seqType.spatial',
} as const satisfies Record<GeoSeqTypeValue, TaoluResearchKey>

/**
 * The word for one dataset link, by the record field that carries it.
 *
 * The three addresses are the index's own text, and the label says which
 * address it is rather than claiming a verification the page did not perform.
 */
export const GEO_DATASET_LINK_KEYS = {
  geoLink: 'geo.dataset.link.geo',
  geo2rLink: 'geo.dataset.link.geo2r',
  pubmedLink: 'geo.dataset.link.pubmed',
} as const satisfies Record<'geoLink' | 'geo2rLink' | 'pubmedLink', TaoluResearchKey>

/**
 * The index text one dataset carries, or the absent marker when the record has
 * none. The provenance line is part of every dataset the tool returns, so a
 * blank field is a fact about the source workbook rather than a missing read.
 * @param value - the record's own text.
 * @param t - the workspace's translate thunk.
 * @returns the text, or the localized word for an unregistered field.
 */
export function geoDatasetFieldOr(value: string, t: (key: TaoluResearchKey) => string): string {
  return value === '' ? t('geo.dataset.field.none') : value
}

/**
 * The one-line identity of a dataset that matched no requested term.
 *
 * A dataset reaches the result either through a term or through the filters
 * alone; the second case has no term to name, so it says which of the two it
 * was instead of printing an empty list.
 * @param dataset - one returned dataset.
 * @param t - the workspace's translate thunk.
 * @returns the terms it matched, or the localized word for a filter-only hit.
 */
export function geoDatasetHitText(dataset: TaoluGeoDatasetMatch, t: (key: TaoluResearchKey) => string): string {
  return dataset.matchedTerms.length === 0 ? t('geo.dataset.hits.none') : dataset.matchedTerms.join('、')
}
