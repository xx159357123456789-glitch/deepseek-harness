/**
 * The GEO data module's workspace: two ways in, then the reading of the run the
 * Host folded.
 *
 * The accession control asks for one series matrix check; the dataset controls
 * ask the local GEO dataset index for the datasets that fit a disease, a
 * tissue, a species, a sequencing type, and the two information filters. Both
 * verbs hand a localized request to the owning Session's own composer input
 * path — the same draft write and submit the other research panels perform — so
 * this package talks to no Remote, HTTP endpoint, or capability of its own.
 *
 * Everything shown is a durable field of the `taoluGeo` or the
 * `taoluGeoDatasets` record. A field an outcome did not reach is presented as
 * absent rather than as a zero, and the conclusion is the record's own text
 * verbatim: this panel translates nothing and computes no coverage judgement of
 * its own. The dataset index carries no sample count, so the page states none,
 * and the group text is presented as the index's own text rather than as a
 * verified sample composition.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluGeoGroupRole, TaoluGeoPresentedRun, TaoluGeoProjection,
} from '@deepseek-ai/dsh-tool-geo/types'
import type {
  TaoluGeoDatasetMatch, TaoluGeoDatasetProjection, TaoluGeoDatasetResult,
} from '@deepseek-ai/dsh-tool-geo-datasets/types'
import {
  GEO_DATASET_LINK_KEYS, GEO_DATASET_STATUS_KEYS, GEO_DISEASE_TERM_CHARS,
  GEO_DISEASE_TERM_LIMIT, GEO_GSE_LIMIT, GEO_NO, GEO_OUTCOME_KEYS, GEO_REQUIREMENT_CHARS,
  GEO_SEQ_TYPE_KEYS, GEO_SEQ_TYPE_VALUES, GEO_SPECIES_KEYS, GEO_SPECIES_VALUES, GEO_STATUS_KEYS,
  GEO_TISSUE_CHARS, GEO_YES, EMPTY_GEO_DATASET_FORM, composeGeoDatasetRequest,
  geoDatasetFieldOr, geoDatasetHitText, geoDatasetRefusal, geoDatasetResultOf, geoDatasetRunOf,
  geoDatasetViewOf, geoStatusDetailKey, geoViewOf, splitDiseaseTerms,
  type GeoDatasetForm, type GeoDatasetRefusal, type GeoDatasetView, type GeoView,
} from './geo-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './GeoWorkspace.module.css'

/** The workspace's translate thunk. */
type GeoT = PropsLocale<'taoluResearch'>['t']

/** Props of the GEO workspace: liveness, both projections, composer availability, submit verb, copy. */
export interface GeoWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluGeo` projection, or `undefined` while the capability is absent. */
  projection: TaoluGeoProjection | undefined
  /** The accepted `taoluGeoDatasets` projection, or `undefined` while the capability is absent. */
  datasetProjection: TaoluGeoDatasetProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one GEO request through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type GeoResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's GEO data page: the tab's own reads, then the
 * workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function GeoResearchPanel({
  useSession, useProjection, useInput, inputActions, t,
}: GeoResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluGeo')
  const datasetProjection = useProjection('taoluGeoDatasets')
  return (
    <section className={css.page} aria-label={t('geo.title')}>
      <GeoWorkspace
        running={running}
        projection={projection}
        datasetProjection={datasetProjection}
        composerFree={composerIsFree(input)}
        onSubmitRequest={(request) => {
          inputActions.setDraft(request)
          inputActions.submit()
        }}
        t={t}
      />
    </section>
  )
}

/**
 * The one request string a series accession submits.
 *
 * The same value the counter reports, the guard measures, and the composer
 * receives, so the three can never disagree about what is being submitted. The
 * message names the tool the model is asked for, in Chinese, as the request the
 * product's own workflow expects.
 * @param gseId - the series accession as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the accession is blank.
 */
export function composeGeoRequest(gseId: string, t: GeoT): string {
  const trimmed = gseId.trim()
  if (trimmed === '') return ''
  return t('geo.request', { gse: trimmed })
}

/**
 * Render the GEO data workspace.
 * @param props - liveness, both projections, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function GeoWorkspace({
  running, projection, datasetProjection, composerFree, onSubmitRequest, t,
}: GeoWorkspaceProps) {
  const view = geoViewOf(projection, running)
  const datasetView = geoDatasetViewOf(datasetProjection, running)
  return (
    <>
      <GeoControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      <DatasetControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
      <DatasetRecord view={datasetView} t={t} />
    </>
  )
}

/**
 * The accession control.
 *
 * The request starts only while the Session composer is empty and idle: a
 * composer holding a draft, an attachment, or a submission in flight is the
 * user's, and this control refuses rather than replacing it.
 */
function GeoControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: GeoT
}) {
  const [gseId, setGseId] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const trimmed = gseId.trim()
  const request = composeGeoRequest(gseId, t)
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('empty')
      return
    }
    // The bound the Host declares is the protocol's own accession length, so
    // the guard measures the accession; the composed message is what actually
    // reaches the composer.
    if (trimmed.length > GEO_GSE_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('geo.title')}</p>
      <p className={css.intro}>{t('geo.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('geo.gse')}</span>
        <input
          className={css.input}
          type="text"
          value={gseId}
          placeholder={t('geo.gse.placeholder')}
          aria-label={t('geo.gse.aria')}
          onChange={(event) => {
            setGseId(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      {/* The count is the accession's own characters, which is the protocol
          bound the Host validates. */}
      <p className={clsx(css.counter, trimmed.length > GEO_GSE_LIMIT ? css.counterOver : undefined)} role="status">
        {t('geo.counter', { used: String(trimmed.length), limit: String(GEO_GSE_LIMIT) })}
      </p>
      <p className={css.detail}>{t('geo.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('geo.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('geo.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'geo.needGse',
  tooLong: 'geo.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** Localized message key for each refusal a dataset search can report. */
const REFUSAL_KEYS = {
  needDisease: 'geo.dataset.needDisease',
  tooManyTerms: 'geo.dataset.tooManyTerms',
  termTooLong: 'geo.dataset.tooLong',
  tissueTooLong: 'geo.dataset.tooLong',
  requirementTooLong: 'geo.dataset.tooLong',
} as const satisfies Record<GeoDatasetRefusal, TaoluResearchKey>

/**
 * The dataset search controls: the six filters over one free-text requirement.
 *
 * Every option value is a wire literal the tool's request schema names; only
 * the visible label is translated, so a request carries the same literal in
 * either locale. The request starts only while the Session composer is empty
 * and idle, as the accession control does.
 */
function DatasetControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: GeoT
}) {
  const [form, setForm] = useState<GeoDatasetForm>(EMPTY_GEO_DATASET_FORM)
  const [refusal, setRefusal] = useState<GeoDatasetRefusal | undefined>(undefined)
  const set = (field: keyof GeoDatasetForm) => (value: string) => {
    setForm(current => ({ ...current, [field]: value }))
    setRefusal(undefined)
  }
  const terms = splitDiseaseTerms(form.diseaseTerms)
  const longestTerm = terms.reduce((longest, term) => Math.max(longest, term.length), 0)
  const requirement = form.requirement.trim()
  const submit = () => {
    if (!composerFree) return
    const refused = geoDatasetRefusal(form)
    if (refused !== undefined) {
      setRefusal(refused)
      return
    }
    setRefusal(undefined)
    onSubmitRequest(composeGeoDatasetRequest(form, t))
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('geo.dataset.title')}</p>
      <p className={css.intro}>{t('geo.dataset.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('geo.dataset.disease')}</span>
        <textarea
          className={css.textarea}
          rows={3}
          value={form.diseaseTerms}
          placeholder={t('geo.dataset.disease.placeholder')}
          aria-label={t('geo.dataset.disease.aria')}
          onChange={(event) => { set('diseaseTerms')(event.target.value) }}
        />
      </label>
      {/* The two counts are the list bound and the per-term bound the Host's own
          wire constant declares, measured on the same split the request uses. */}
      <p
        className={clsx(css.counter, terms.length > GEO_DISEASE_TERM_LIMIT ? css.counterOver : undefined)}
        role="status"
      >
        {t('geo.dataset.terms', {
          count: String(terms.length),
          limit: String(GEO_DISEASE_TERM_LIMIT),
        })}
      </p>
      <p
        className={clsx(css.counter, longestTerm > GEO_DISEASE_TERM_CHARS ? css.counterOver : undefined)}
        role="status"
      >
        {t('geo.dataset.termChars', {
          used: String(longestTerm),
          limit: String(GEO_DISEASE_TERM_CHARS),
        })}
      </p>
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('geo.dataset.tissue')}</span>
          <input
            className={css.input}
            type="text"
            value={form.tissueKeyword}
            placeholder={t('geo.dataset.tissue.placeholder')}
            aria-label={t('geo.dataset.tissue.aria')}
            onChange={(event) => { set('tissueKeyword')(event.target.value) }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('geo.dataset.species')}</span>
          <select
            className={css.input}
            value={form.species}
            aria-label={t('geo.dataset.species')}
            onChange={(event) => { set('species')(event.target.value) }}
          >
            <option value="">{t('geo.dataset.species.any')}</option>
            {GEO_SPECIES_VALUES.map(value => (
              <option key={value} value={value}>{t(GEO_SPECIES_KEYS[value])}</option>
            ))}
          </select>
        </label>
      </div>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('geo.dataset.seqType')}</span>
        <select
          className={css.input}
          value={form.seqType}
          aria-label={t('geo.dataset.seqType')}
          onChange={(event) => { set('seqType')(event.target.value) }}
        >
          <option value="">{t('geo.dataset.seqType.any')}</option>
          {GEO_SEQ_TYPE_VALUES.map(value => (
            <option key={value} value={value}>{t(GEO_SEQ_TYPE_KEYS[value])}</option>
          ))}
        </select>
      </label>
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('geo.dataset.clinical')}</span>
          <select
            className={css.input}
            value={form.clinical}
            aria-label={t('geo.dataset.clinical')}
            onChange={(event) => { set('clinical')(event.target.value) }}
          >
            <option value="">{t('geo.dataset.any')}</option>
            <option value={GEO_YES}>{t('geo.dataset.yes')}</option>
            <option value={GEO_NO}>{t('geo.dataset.no')}</option>
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('geo.dataset.prognosis')}</span>
          <select
            className={css.input}
            value={form.prognosis}
            aria-label={t('geo.dataset.prognosis')}
            onChange={(event) => { set('prognosis')(event.target.value) }}
          >
            <option value="">{t('geo.dataset.any')}</option>
            <option value={GEO_YES}>{t('geo.dataset.yes')}</option>
            <option value={GEO_NO}>{t('geo.dataset.no')}</option>
          </select>
        </label>
      </div>
      <p className={css.counter} role="status">
        {t('geo.dataset.tissueChars', {
          used: String(form.tissueKeyword.trim().length),
          limit: String(GEO_TISSUE_CHARS),
        })}
      </p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('geo.dataset.requirement')}</span>
        <textarea
          className={css.textarea}
          rows={4}
          value={form.requirement}
          placeholder={t('geo.dataset.requirement.placeholder')}
          aria-label={t('geo.dataset.requirement.aria')}
          onChange={(event) => { set('requirement')(event.target.value) }}
        />
      </label>
      {/* The request is whatever the model decomposes, so the page measures the
          field rather than restating the model's reading of it. */}
      <p
        className={clsx(css.counter, requirement.length > GEO_REQUIREMENT_CHARS ? css.counterOver : undefined)}
        role="status"
      >
        {t('geo.dataset.requirementChars', {
          used: String(requirement.length),
          limit: String(GEO_REQUIREMENT_CHARS),
        })}
      </p>
      <p className={css.detail}>{t('geo.draftLifetime')}</p>
      {refusal !== undefined && <p className={css.error} role="alert">{t(REFUSAL_KEYS[refusal])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('geo.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('geo.dataset.start')}
      </button>
    </div>
  )
}

/**
 * The dataset search record, in the order the panel contract fixes: the status
 * it settled with, the request it carried, the hit totals and term report, the
 * returned datasets, the index provenance, and the boundary the page states.
 */
function DatasetRecord({ view, t }: { view: GeoDatasetView; t: GeoT }) {
  const run = geoDatasetRunOf(view)
  const result = geoDatasetResultOf(view)
  return (
    <Section title={t('geo.dataset.section.status')}>
      <p className={css.badge}>
        <span className={css.badgeLabel}>{t(STATUS_KEYS_OF_VIEW[view.kind])}</span>
      </p>
      {view.kind === 'pending' && <p className={css.detail}>{t('geo.dataset.pending')}</p>}
      {view.kind === 'interrupted' && <p className={css.detail}>{t('geo.dataset.interrupted')}</p>}
      {view.kind === 'empty' && (
        <>
          <p className={css.emptyTitle}>{t('geo.dataset.empty.title')}</p>
          <p className={css.detail}>{t('geo.dataset.empty.detail')}</p>
        </>
      )}
      {run !== undefined && run.error !== undefined && (
        <>
          <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
          {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
        </>
      )}
      {result !== undefined && <p className={css.text}>{result.conclusion}</p>}
      <DatasetInput view={view} t={t} />
      {result !== undefined && (
        <>
          <DatasetTotals result={result} t={t} />
          <DatasetTerms result={result} t={t} />
          <DatasetArticles result={result} t={t} />
          <DatasetProvenance result={result} t={t} />
          <div className={css.limits}>
            <p className={css.limitsTitle}>{t('geo.dataset.section.limitations.title')}</p>
            <p>{t('geo.dataset.boundary')}</p>
          </div>
        </>
      )}
    </Section>
  )
}

/** The presented word for each state the dataset record can be in. */
const STATUS_KEYS_OF_VIEW = {
  empty: 'geo.dataset.empty.title',
  pending: GEO_DATASET_STATUS_KEYS.running,
  interrupted: GEO_DATASET_STATUS_KEYS.interrupted,
  noMatch: GEO_DATASET_STATUS_KEYS.no_match,
  matches: GEO_DATASET_STATUS_KEYS.completed,
  failed: GEO_DATASET_STATUS_KEYS.failed,
} as const satisfies Record<GeoDatasetView['kind'], TaoluResearchKey>

/** The request one dataset search carried, as the durable arguments state it. */
function DatasetInput({ view, t }: { view: GeoDatasetView; t: GeoT }) {
  const run = geoDatasetRunOf(view)
  if (run === undefined) return null
  const terms = run.input?.diseaseTerms ?? []
  const filters = run.input?.filters ?? {}
  const answer = (label: TaoluResearchKey, value: boolean | undefined) => value === undefined
    ? null
    : (
      <p className={css.muted}>
        {t('geo.dataset.input.yesNo', { label: t(label), value: value ? GEO_YES : GEO_NO })}
      </p>
    )
  return (
    <div className={css.group}>
      {terms.length === 0
        ? <p className={css.muted}>{t('geo.dataset.input.none')}</p>
        : <p className={css.text}>{t('geo.dataset.input.terms', { terms: terms.join('、') })}</p>}
      {filters.tissueKeyword !== undefined && (
        <p className={css.muted}>
          {t('geo.dataset.input.tissue', { tissue: filters.tissueKeyword })}
        </p>
      )}
      {filters.species !== undefined && (
        <p className={css.muted}>{t('geo.dataset.input.species', { species: filters.species })}</p>
      )}
      {filters.seqType !== undefined && (
        <p className={css.muted}>{t('geo.dataset.input.seqType', { seqType: filters.seqType })}</p>
      )}
      {answer('geo.dataset.clinical', filters.hasClinical)}
      {answer('geo.dataset.prognosis', filters.hasPrognosis)}
    </div>
  )
}

/** The hit totals and the three truncation disclosures. */
function DatasetTotals({ result, t }: { result: TaoluGeoDatasetResult; t: GeoT }) {
  return (
    <div className={css.group}>
      <p className={css.text}>
        {t('geo.dataset.datasets', {
          returned: String(result.datasets.length),
          total: String(result.totalMatched),
        })}
      </p>
      <p className={css.muted}>
        {t('geo.dataset.total', {
          total: String(result.totalMatched),
          returned: String(result.datasets.length),
        })}
      </p>
      {/* The three are separate facts about three different bounds, so each
          keeps its own line rather than one "truncated" flag. */}
      {result.sourceTruncated && <p className={css.attention}>{t('geo.dataset.truncated.source')}</p>}
      {result.matchTruncated && <p className={css.attention}>{t('geo.dataset.truncated.match')}</p>}
      {result.recordsTruncated > 0 && (
        <p className={css.attention}>
          {t('geo.dataset.truncated.groups', { count: String(result.recordsTruncated) })}
        </p>
      )}
    </div>
  )
}

/** The per-term hit report the result carries. */
function DatasetTerms({ result, t }: { result: TaoluGeoDatasetResult; t: GeoT }) {
  return (
    <div className={css.group}>
      <p className={css.limitsTitle}>{t('geo.dataset.terms.title')}</p>
      {result.terms.length === 0
        ? <p className={css.muted}>{t('geo.dataset.terms.none')}</p>
        : (
          <ul className={css.list}>
            {result.terms.map(term => (
              <li key={term.term}>
                {t('geo.dataset.term', { term: term.term, matched: String(term.matched) })}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

/** One returned dataset, in the order the envelope fixes. */
function DatasetArticles({ result, t }: { result: TaoluGeoDatasetResult; t: GeoT }) {
  if (result.datasets.length === 0) return null
  return (
    <ul className={css.list}>
      {result.datasets.map(dataset => (
        <li key={dataset.gse} className={css.article}>
          <p className={css.articleTitle}>
            {dataset.gse} · {t('geo.dataset.score', { score: String(dataset.score) })}
          </p>
          <p className={css.muted}>{t('geo.dataset.field.species', {
            species: dataset.species.length === 0
              ? t('geo.dataset.field.none')
              : dataset.species.join('、'),
          })}</p>
          <p className={css.muted}>{t('geo.dataset.field.tissue', {
            tissue: geoDatasetFieldOr(dataset.tissue, t),
          })}</p>
          <p className={css.muted}>{t('geo.dataset.field.seqType', {
            seqType: dataset.seqType.length === 0
              ? t('geo.dataset.field.none')
              : dataset.seqType.join('、'),
          })}</p>
          <p className={css.muted}>{t('geo.dataset.hits', { terms: geoDatasetHitText(dataset, t) })}</p>
          <p className={css.text}>{dataset.disease}</p>
          {/* The index's own text, never presented as a verified sample
              composition: the page states the boundary below. */}
          <p className={css.text}>
            {dataset.groups === ''
              ? t('geo.dataset.groups.none')
              : t('geo.dataset.groups', { groups: dataset.groups })}
            {dataset.groupsTruncated && t('geo.dataset.groups.truncated')}
          </p>
          <DatasetLinks dataset={dataset} t={t} />
        </li>
      ))}
    </ul>
  )
}

/** The three addresses one dataset carries, each rendered under its own word. */
function DatasetLinks({ dataset, t }: { dataset: TaoluGeoDatasetMatch; t: GeoT }) {
  const links = [
    { field: 'geoLink', href: dataset.geoLink },
    { field: 'geo2rLink', href: dataset.geo2rLink },
    { field: 'pubmedLink', href: dataset.pubmedLink },
  ] as const
  const present = links.filter(link => link.href !== '')
  if (present.length === 0) return <p className={css.muted}>{t('geo.dataset.link.none')}</p>
  return (
    <p className={css.list}>
      {present.map(link => (
        <a key={link.field} className={css.sourceLink} href={link.href} target="_blank" rel="noreferrer">
          {t(GEO_DATASET_LINK_KEYS[link.field])}
        </a>
      ))}
    </p>
  )
}

/** The index one result was answered from: its path, size, time, digest, and record count. */
function DatasetProvenance({ result, t }: { result: TaoluGeoDatasetResult; t: GeoT }) {
  const source = result.provenance
  return (
    <div className={css.group}>
      <p className={css.limitsTitle}>{t('geo.dataset.section.provenance')}</p>
      <p className={css.text}>{t('geo.dataset.provenance.path', { path: source.path })}</p>
      <p className={css.muted}>{t('geo.dataset.provenance.bytes', { bytes: String(source.bytes) })}</p>
      <p className={css.muted}>{t('geo.dataset.provenance.mtime', { at: String(source.mtimeMs) })}</p>
      <p className={css.muted}>{t('geo.dataset.provenance.sha', { sha256: source.sha256 })}</p>
      <p className={css.muted}>{t('geo.dataset.provenance.records', { records: String(source.recordsRead) })}</p>
    </div>
  )
}

/** The state a Session with no GEO record shows. */
function EmptyRun({ t }: { t: GeoT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('geo.empty.title')}</p>
      <p className={css.detail}>{t('geo.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the request it carried, the record's own conclusion, the
 * sample structure a mapped run measured, the source evidence it read from,
 * and the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<GeoView, { kind: 'run' }>; t: GeoT }) {
  const { run, status } = view
  const result = run.result
  const mapped = result?.outcome === 'mapped' ? result : undefined
  const limitations = result?.limitations ?? []
  return (
    <>
      <Section title={t('geo.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(GEO_STATUS_KEYS[status])}</span>
        </p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('geo.section.input')}>
        {run.input.gseId === ''
          ? <p className={css.muted}>{t('geo.input.unavailable')}</p>
          : <p className={css.text}>{t('geo.input.gse', { gse: run.input.gseId })}</p>}
        {run.input.gplId !== undefined && run.input.gplId !== ''
          && <p className={css.muted}>{t('geo.input.gpl', { gpl: run.input.gplId })}</p>}
      </Section>
      <Section title={t('geo.section.reading')}>
        {run.outcome !== undefined && <p className={css.muted}>{t(GEO_OUTCOME_KEYS[run.outcome])}</p>}
        {/* Every settled result carries the record's own conclusion; only a
            thrown failure or an unreadable result reaches the page without one. */}
        {run.result === undefined
          ? <p className={css.muted}>{t('geo.conclusion.none')}</p>
          : <p className={css.text}>{run.result.conclusion}</p>}
      </Section>
      <Section title={t('geo.section.structure')}>
        {mapped === undefined
          ? <p className={css.muted}>{t('geo.samples.none')}</p>
          : (
            <>
              <p className={css.text}>{t('geo.samples.total', { total: String(mapped.totalSamples) })}</p>
              {mapped.groupingKey === ''
                ? <p className={css.muted}>{t('geo.samples.grouping.none')}</p>
                : <p className={css.muted}>{t('geo.samples.grouping', { key: mapped.groupingKey })}</p>}
              <Groups groups={mapped.groups} t={t} />
            </>
          )}
      </Section>
      <Section title={t('geo.section.evidence')}>
        {result === undefined
          ? <p className={css.muted}>{t('geo.evidence.none')}</p>
          : (
            <>
              <p className={css.text}>{t('geo.evidence.url', { url: result.sourceUrl })}</p>
              <p className={css.muted}>{t('geo.evidence.retrievedAt', { at: result.retrievedAt })}</p>
            </>
          )}
      </Section>
      <Section title={t('geo.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('geo.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('geo.limitations.none')}</p>
            : (
              <ul className={css.list}>
                {limitations.map(line => <li key={line}>{line}</li>)}
              </ul>
            )}
        </div>
      </Section>
    </>
  )
}

/**
 * The one-line meaning of a status whose label alone does not carry it.
 * @param status - the presented status.
 * @param t - the workspace's translate thunk.
 * @returns the detail line, or null for a status the record itself explains.
 */
function detailLine(status: TaoluGeoPresentedRun['status'], t: GeoT): ReactNode {
  const key = geoStatusDetailKey(status)
  return key === undefined ? null : <p className={css.detail}>{t(key)}</p>
}

/** The word for one group role; the empty role is the unlabeled group's own word. */
const ROLE_KEYS = {
  control: 'geo.group.role.control',
  disease: 'geo.group.role.disease',
  '': 'geo.group.role.unlabeled',
} as const satisfies Record<TaoluGeoGroupRole, TaoluResearchKey>

/** One mapped run's group composition, in the widest-count-first order the record carries. */
function Groups({ groups, t }: { groups: Record<string, { count: number; role: TaoluGeoGroupRole }>; t: GeoT }) {
  return (
    <ul className={css.list}>
      {Object.entries(groups).map(([label, summary]) => (
        <li key={label} className={css.article}>
          <p className={css.articleTitle}>
            {t('geo.group.entry', {
              label,
              count: String(summary.count),
              role: t(ROLE_KEYS[summary.role]),
            })}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** One titled block of the run record. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{title}</h3>
      {children}
    </section>
  )
}
