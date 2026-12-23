/**
 * The NHANES Step 1 research dialog: the shipped `Modal` primitive over the
 * live availability payload the gateway serves from the per-disease research
 * assets — block A (the indicator × cycle availability matrix) and block B
 * (the literature definition comparison table), both rendered from the fetch
 * response. No embedded snapshot remains.
 *
 * The primitive owns the mask, the Escape handler, the close control, and the
 * body portal. This component owns no product copy: the title, subtitle,
 * close verb, footnote, action labels, and the state and table chrome strings
 * all arrive through `labels` (verify-client-ui-i18n); every number, cycle
 * key, citation, PMID, and logic expression is response data rendered
 * verbatim. Opening the dialog with a non-empty `q` fetches
 * `/api/nhanes/availability?q=` over the same origin (the SchemeWorkspace
 * relative-path precedent); an empty `q` fetches nothing and shows the
 * need-keyword hint. The provenance line names the snapshot source and
 * generation time, so the page never presents the snapshot as a live query.
 *
 * The table markup reuses the artifact styling the sheet reaches through
 * `:global` hooks (`.sec`, `.cov-matrix`, `.defs`, and the token classes),
 * which apply to plain element names and literal artifact class names alike.
 */
import { Fragment, useEffect, useState } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './NhanesDictDialog.module.css'

/** One availability cell: cycle existence, the non-null count, and the weighted subsample count. */
export interface NhanesAvailabilityCell {
  /** Whether the cycle's table carries the indicator at all. */
  readonly exists: boolean
  /** The cycle's non-null COUNT, or `null` when the cycle has no such table. */
  readonly nn: number | null
  /** The cycle's rows with a positive subsample weight, or `null` when the table carries no weight column. */
  readonly weight_pos: number | null
}

/** One researched indicator: display label, table range, weight column, per-cycle cells, and totals. */
export interface NhanesAvailabilityIndicator {
  /** The indicator's display label. */
  readonly label: string
  /** The library table range the indicator spans (for example `DIQ_*`). */
  readonly table_range: string
  /** The weight column used for the weighted subsample. */
  readonly weight_col: string
  /** One cell per covered cycle key. */
  readonly cycles: Record<string, NhanesAvailabilityCell>
  /** The row totals over the covered cycles. */
  readonly totals: { readonly nn: number; readonly weight_pos: number | null }
}

/** Block A's payload: the researched indicators keyed by variable name. */
export interface NhanesAvailabilityData {
  /** The indicators, keyed by variable name in display order. */
  readonly indicators: Record<string, NhanesAvailabilityIndicator>
}

/** One logic condition: the variable, its expression, and its cycle coverage. */
export interface NhanesLogicCondition {
  /** The variable name (or a joined variable list) the condition applies to. */
  readonly 'var': string
  /** The expression applied to the variable (for example `IN (2, 3)`). */
  readonly expr: string
  /** The cycles the condition is evaluable in; `all` means every covered cycle. */
  readonly cycle_cover: 'all' | readonly string[]
  /** An optional clarifying note. */
  readonly note?: string
}

/** A nested condition group inside a definition's logic. */
export interface NhanesLogicGroup {
  /** The group's combinator. */
  readonly type: 'AND' | 'OR'
  /** The group's conditions, combined by the group's combinator. */
  readonly conditions: readonly NhanesLogicCondition[]
}

/** One definition's logic: a top-level combinator over conditions and optional nested groups. */
export interface NhanesDefinitionLogic {
  /** The top-level combinator. */
  readonly type: 'AND' | 'OR'
  /** The top-level conditions, combined by the type. */
  readonly conditions: readonly NhanesLogicCondition[]
  /** Optional nested condition groups. */
  readonly groups?: readonly NhanesLogicGroup[]
}

/** One literature definition: a named extraction criterion with its logic. */
export interface NhanesDefinition {
  /** The definition's display name. */
  readonly name: string
  /** The definition's logic. */
  readonly logic: NhanesDefinitionLogic
  /** The definition's clarifying note. */
  readonly note: string
}

/** One literature row: the citation, its provenance, and its definitions. */
export interface NhanesLiterature {
  /** The literature's stable id. */
  readonly id: string
  /** The full citation string. */
  readonly citation: string
  /** The journal name. */
  readonly journal: string
  /** The publication year, or `null` when the source carries none. */
  readonly year: number | null
  /** The PubMed id, or `null` when the source carries none. */
  readonly pmid: string | null
  /** The impact-factor statement, verbatim (an unverified IF states so). */
  readonly if_note: string
  /** The verbatim quote with its location, or `null` when no full-text quote is held. */
  readonly quote: { readonly text: string; readonly loc: string } | null
  /** Whether the pipeline recommends this literature. */
  readonly recommend: boolean
  /** The literature's definitions. */
  readonly definitions: readonly NhanesDefinition[]
}

/** The snapshot statement rendered as the dialog's provenance line. */
export interface NhanesProvenance {
  /** The snapshot's generation stamp. */
  readonly generatedAt: string
  /** The snapshot's source statement. */
  readonly source: string
}

/** The availability endpoint's response body. */
export interface NhanesAvailabilityResponse {
  /** The query as received. */
  readonly query: string
  /** `matched` carries the research payload; `no_research` carries only the limitations. */
  readonly status: 'matched' | 'no_research'
  /** The number of research assets matched (1 or 0). */
  readonly totalMatches: number
  /** The covered cycle keys, present only for `matched`. */
  readonly cycles?: readonly string[]
  /** Block A's payload, present only for `matched`. */
  readonly availability?: NhanesAvailabilityData
  /** Block B's payload, present only for `matched`. */
  readonly literature?: readonly NhanesLiterature[]
  /** The snapshot statement, present only for `matched`. */
  readonly provenance?: NhanesProvenance
  /** The endpoint's honest limits. */
  readonly limitations: readonly string[]
}

/** Every string the dialog shows; all of it is the caller's copy. */
export interface NhanesDictDialogLabels {
  /** Dialog heading; also the dialog's accessible name. */
  readonly title: string
  /** Supporting sentence under the heading. */
  readonly subtitle: string
  /** Accessible label of the close control. */
  readonly close: string
  /** The conclusion sentence in the action bar. */
  readonly footnote: string
  /** The secondary action label (export the research ticket). */
  readonly exportLabel: string
  /** The primary action label (confirm the picked literature). */
  readonly confirmLabel: string
  /** The hint shown when `q` is empty and nothing is fetched. */
  readonly needKeyword?: string
  /** The line shown while the availability fetch is in flight. */
  readonly loading?: string
  /** The line shown when the fetch fails; advises retrying. */
  readonly error?: string
  /** The retry button label. */
  readonly retry?: string
  /** Block A's heading. */
  readonly availabilityTitle?: string
  /** Block B's heading. */
  readonly literatureTitle?: string
  /** The availability table's totals column header. */
  readonly totalLabel?: string
  /** The literature table's pick column header. */
  readonly chooseColumnLabel?: string
  /** The literature table's literature column header. */
  readonly literatureColumnLabel?: string
  /** The literature table's definitions column header. */
  readonly definitionsColumnLabel?: string
  /** The literature table's evaluable-cycles column header. */
  readonly cyclesColumnLabel?: string
  /** The literature table's recommendation column header. */
  readonly recommendLabel?: string
}

/** Props of the Step 1 dialog: open state, close verb, copy, the disease keyword, actions. */
export interface NhanesDictDialogProps {
  /** Whether the dialog is showing. */
  readonly open: boolean
  /** Close the dialog; the mask, Escape, and the close control all call it. */
  readonly onClose: () => void
  /** Every string the dialog shows. */
  readonly labels: NhanesDictDialogLabels
  /** The disease keyword the availability endpoint is queried with; empty fetches nothing. */
  readonly q?: string
  /** The secondary action verb; without it the button has no handler. */
  readonly onExport?: () => void
  /** The primary action verb; without it the button has no handler. */
  readonly onConfirm?: () => void
}

/** The dialog body's fetch state. */
type NhanesDictDialogState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'needKeyword' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly body: NhanesAvailabilityResponse }

/** Group thousands the way the availability table displays counts. */
const group = (value: number): string => value.toLocaleString('en-US')

/**
 * One condition's rendering: the code expression plus its coverage marker.
 * @param condition - the condition to render.
 * @param cycles - the covered cycle keys, bounding the coverage denominator.
 * @returns the condition fragment.
 */
function Condition({ condition, cycles }: { condition: NhanesLogicCondition; cycles: readonly string[] }) {
  const covered = condition.cycle_cover === 'all' ? cycles.length : condition.cycle_cover.length
  const full = covered === cycles.length
  return (
    <>
      <code>{condition['var']} {condition.expr}</code>
      <span className={full ? 'st ok' : 'st warn'}>{full ? '✅' : '⚠️'} {String(covered)}/{String(cycles.length)}</span>
    </>
  )
}

/**
 * One definition's logic rendering: the combinator badge, the conditions, and any nested groups.
 * @param logic - the logic to render.
 * @param cycles - the covered cycle keys.
 * @returns the logic fragment.
 */
function DefinitionLogic({ logic, cycles }: { logic: NhanesDefinitionLogic; cycles: readonly string[] }) {
  return (
    <>
      <span className={`lg ${logic.type.toLowerCase()}`}>{logic.type}</span>
      {logic.conditions.map((condition, index) => <Condition key={index} condition={condition} cycles={cycles} />)}
      {logic.groups?.map((groupLogic, groupIndex) => (
        <span key={groupIndex}>
          （<span className={`lg ${groupLogic.type.toLowerCase()}`}>{groupLogic.type}</span>
          {groupLogic.conditions.map((condition, conditionIndex) => (
            <Fragment key={conditionIndex}>
              {conditionIndex > 0 ? ' / ' : ''}
              <Condition condition={condition} cycles={cycles} />
            </Fragment>
          ))}）
        </span>
      ))}
    </>
  )
}

/**
 * The evaluable cycle range one literature's definitions span: the intersection
 * of every constrained condition's coverage (the whole definition is bound by
 * its worst condition), or the full range when no condition constrains.
 * @param literature - the literature whose definitions are intersected.
 * @param cycles - the covered cycle keys.
 * @returns the display range and whether it spans every covered cycle.
 */
function evaluableCycles(literature: NhanesLiterature, cycles: readonly string[]): { text: string; full: boolean } {
  const covers: (readonly string[])[] = []
  for (const definition of literature.definitions) {
    for (const condition of definition.logic.conditions) {
      if (condition.cycle_cover !== 'all') covers.push(condition.cycle_cover)
    }
    for (const groupLogic of definition.logic.groups ?? []) {
      for (const condition of groupLogic.conditions) {
        if (condition.cycle_cover !== 'all') covers.push(condition.cycle_cover)
      }
    }
  }
  const shared = covers.length === 0
    ? cycles
    : cycles.filter(cycle => covers.every(cover => cover.includes(cycle)))
  if (shared.length === 0) return { text: '—', full: false }
  const first = shared[0]!
  const last = shared[shared.length - 1]!
  return { text: `20${first.slice(0, 2)}–20${last.slice(3, 5)}`, full: shared.length === cycles.length }
}

/** Props of the two matched tables: the response body and the caller's copy. */
function MatchedTables({ body, labels }: { body: NhanesAvailabilityResponse; labels: NhanesDictDialogLabels }) {
  const indicators = Object.entries(body.availability?.indicators ?? {})
  return (
    <>
      {body.provenance !== undefined && (
        <p className="legend">{body.provenance.source} · {body.provenance.generatedAt}</p>
      )}
      <div className="sec">
        {labels.availabilityTitle !== undefined && <h3>{labels.availabilityTitle}</h3>}
        <table className="cov-matrix">
            <tr>
              <th></th>
              {body.cycles?.map(cycle => <th key={cycle}>{cycle}</th>)}
              <th>{labels.totalLabel ?? ''}</th>
            </tr>
            {indicators.map(([name, indicator]) => {
              const hasWeights = indicator.totals.weight_pos !== null
                || Object.values(indicator.cycles).some(cell => cell.weight_pos !== null)
              return (
                <Fragment key={name}>
                  <tr>
                    <td>{indicator.label} <code>{name}</code>（{indicator.weight_col}）</td>
                    {body.cycles?.map(cycle => {
                      const cell = indicator.cycles[cycle]
                      return (
                        <td key={cycle}>
                          {cell === undefined || !cell.exists ? '○' : `● ${group(cell.nn ?? 0)}`}
                        </td>
                      )
                    })}
                    <td className="ok">{group(indicator.totals.nn)}</td>
                  </tr>
                  {hasWeights && (
                    <tr className="sub">
                      <th><code>{indicator.weight_col}</code></th>
                      {body.cycles?.map(cycle => {
                        const cell = indicator.cycles[cycle]
                        return <th key={cycle}>{cell !== undefined && cell.weight_pos !== null ? group(cell.weight_pos) : ''}</th>
                      })}
                      <th>{indicator.totals.weight_pos !== null ? group(indicator.totals.weight_pos) : ''}</th>
                    </tr>
                  )}
                </Fragment>
              )
            })}
        </table>
      </div>
      <div className="sec">
        {labels.literatureTitle !== undefined && <h3>{labels.literatureTitle}</h3>}
        <table className="defs">
            <tr className="sub">
              <th>{labels.chooseColumnLabel ?? ''}</th>
              <th>{labels.literatureColumnLabel ?? ''}</th>
              <th>{labels.definitionsColumnLabel ?? ''}</th>
              <th>{labels.cyclesColumnLabel ?? ''}</th>
              <th>{labels.recommendLabel ?? ''}</th>
            </tr>
            {body.literature?.map(literature => {
              const range = evaluableCycles(literature, body.cycles ?? [])
              return (
                <tr key={literature.id}>
                  <td><input type="radio" className="radio" name="lit" aria-label={literature.citation} /></td>
                  <td>
                    <span className="litname">{literature.citation}</span><br />
                    <span className="journal">{literature.journal}{literature.year !== null ? ` ${String(literature.year)}` : ''}</span><br />
                    {literature.pmid !== null && <span className="journal">PMID <a href={`https://pubmed.ncbi.nlm.nih.gov/${literature.pmid}/`}>{literature.pmid}</a></span>}<br />
                    <span className="if">{literature.if_note}</span>
                  </td>
                  <td>
                    {literature.definitions.map(definition => (
                      <p key={definition.name}>{definition.name}：<DefinitionLogic logic={definition.logic} cycles={body.cycles ?? []} /></p>
                    ))}
                    {literature.quote !== null && (
                      <div className="quote">{literature.quote.text}<span className="loc">{literature.quote.loc}</span></div>
                    )}
                  </td>
                  <td className={range.full ? 'ok' : 'warn'}>{range.text}</td>
                  <td>{literature.recommend ? <span className="rec">🏆</span> : null}</td>
                </tr>
              )
            })}
        </table>
      </div>
      {body.limitations.length > 0 && (
        <div className="sec"><p className="legend">{body.limitations.join('；')}</p></div>
      )}
    </>
  )
}

/**
 * Render the Step 1 research dialog over the fetched availability payload.
 * @param props - open state, close verb, copy, the disease keyword, actions.
 * @returns the dialog element, or `null` while it is closed.
 */
export function NhanesDictDialog({
  open, onClose, labels, q = '', onExport, onConfirm,
}: NhanesDictDialogProps) {
  const [state, setState] = useState<NhanesDictDialogState>({ kind: 'idle' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!open) return
    if (q.trim() === '') {
      setState({ kind: 'needKeyword' })
      return
    }
    let stale = false
    setState({ kind: 'loading' })
    fetch(`/api/nhanes/availability?q=${encodeURIComponent(q)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`GET /api/nhanes/availability answered ${String(response.status)}`)
        return response.json() as Promise<NhanesAvailabilityResponse>
      })
      .then((body) => {
        if (!stale) setState({ kind: 'ready', body })
      })
      .catch(() => {
        if (!stale) setState({ kind: 'error' })
      })
    return () => {
      stale = true
    }
  }, [open, q, attempt])
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.close}
      description={labels.subtitle}
      className={css.dialog as string}
      contentClassName={css.previewScroll as string}
      footer={(
        <div className={css.footbar}>
          <span className={css.footNote}>{labels.footnote}</span>
          <button type="button" className={css.secondaryAction} onClick={onExport}>{labels.exportLabel}</button>
          <button type="button" className={css.primaryAction} onClick={onConfirm}>{labels.confirmLabel}</button>
        </div>
      )}
    >
      <div className={css.preview}>
        {state.kind === 'needKeyword' && labels.needKeyword !== undefined && (
          <p className="legend">{labels.needKeyword}</p>
        )}
        {state.kind === 'loading' && labels.loading !== undefined && (
          <p className="legend" role="status" aria-busy="true">{labels.loading}</p>
        )}
        {state.kind === 'error' && (
          <div className="sec">
            <p className="legend" role="alert">{labels.error}</p>
            {labels.retry !== undefined && (
              <button type="button" className={css.secondaryAction} onClick={() => { setAttempt(current => current + 1) }}>{labels.retry}</button>
            )}
          </div>
        )}
        {state.kind === 'ready' && (
          state.body.status === 'matched' && state.body.availability !== undefined
            ? <MatchedTables body={state.body} labels={labels} />
            : (
              <div className="sec">
                {state.body.limitations.map(line => <p key={line} className="legend">{line}</p>)}
              </div>
            )
        )}
      </div>
    </Modal>
  )
}
