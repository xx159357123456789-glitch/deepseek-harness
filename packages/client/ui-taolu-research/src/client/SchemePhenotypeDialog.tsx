/**
 * The phenotype-candidate dialog of the scheme-design form: the dedup
 * snapshot pre-screened by the form's disease value, one 查重核实 verb per
 * candidate, and a combine-mode selection that fills back into the form's
 * phenotype slot.
 *
 * The list and its exclusion statistics come from
 * `scheme-phenotype-candidates.ts` over the generated manifest — no request
 * leaves the page, so the dialog opens with the pre-screen already settled.
 * The per-candidate 查重核实 verb keeps the shipped interaction's shape: the
 * pressed row's verb disables for an in-flight phase and then settles. v1
 * settles from the screening data with an explicit 待核实 annotation, because
 * the phenotype-recommendation skill answers in the owning Session's
 * conversation, not back into this dialog; the await inside the verb is where
 * a real skill call would land.
 */

import { useEffect, useMemo, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { PHENOTYPE_MANIFEST } from './phenotype-manifest.generated.ts'
import type { PhenotypeEntry, PhenotypeManifest } from './phenotype-manifest.generated.ts'
import type { PhenotypeCombineMode } from './PhenotypeWorkspace.tsx'
import {
  composeSchemePhenotypeFill, screenSchemePhenotypeSheet,
  type SchemePhenotypeSheetScreening,
} from './scheme-phenotype-candidates.ts'
import type { TaoluResearchT } from './locales.ts'
import css from './SchemePhenotypeDialog.module.css'

/** Props of the phenotype-candidate dialog. */
export interface SchemePhenotypeDialogProps {
  /** Whether the dialog is showing. */
  readonly open: boolean
  /** The disease keyword the form carries, trimmed; the screening condition. */
  readonly disease: string
  /** The manifest to screen; the page hands the generated one, a test a fixture. */
  readonly manifest?: PhenotypeManifest
  /** Close the dialog without filling; the mask, Escape, and 取消 all call it. */
  readonly onClose: () => void
  /** Write the composed selection into the form's phenotype slot and close. */
  readonly onFill: (value: string) => void
  /** This package's translate thunk. */
  readonly t: TaoluResearchT
}

/** One candidate's verify-verb state; absent means the verb has not been pressed. */
type VerifyState = 'verifying' | 'pending'

/** One candidate row: its selector, name, grade, and verify verb with its annotation. */
function CandidateRow({ entry, disease, checked, verifyState, onToggle, onVerify, t }: {
  readonly entry: PhenotypeEntry
  readonly disease: string
  readonly checked: boolean
  readonly verifyState: VerifyState | undefined
  readonly onToggle: (name: string) => void
  readonly onVerify: (name: string) => void
  readonly t: TaoluResearchT
}) {
  return (
    <li className={css.row}>
      <span className={css.rowTop}>
        <input
          type="checkbox"
          className={css.select}
          checked={checked}
          aria-label={t('phenotype.select.aria', { name: entry.name })}
          onChange={() => { onToggle(entry.name) }}
        />
        <span className={css.name}>{entry.name}</span>
        {entry.grade !== null && <span className={css.tagGrade}>{t('schemePheno.grade', { grade: entry.grade })}</span>}
        {entry.tumorOnly && <span className={css.tagTumor}>{t('schemePheno.tumorTag')}</span>}
        <button
          type="button"
          className={css.verify}
          disabled={verifyState !== undefined}
          aria-label={t('schemePheno.verify.aria', { name: entry.name })}
          onClick={() => { onVerify(entry.name) }}
        >
          {verifyState === 'verifying'
            ? t('schemePheno.verifying')
            : verifyState === 'pending' ? t('schemePheno.pending') : t('schemePheno.verify')}
        </button>
      </span>
      {verifyState === 'pending' && (
        <span className={css.reason}>
          <p className={css.reasonText}>
            {t(entry.grade === null ? 'schemePheno.reason.ungraded' : 'schemePheno.reason.graded', {
              disease,
              grade: entry.grade ?? '',
            })}
          </p>
          {entry.tumorOnly && <p className={css.reasonNote}>{t('schemePheno.reason.tumorOnly')}</p>}
        </span>
      )}
    </li>
  )
}

/** One sheet's group: its heading, its no-match line or candidate rows. */
function SheetGroup({ screening, disease, selected, verify, onToggle, onVerify, t }: {
  readonly screening: SchemePhenotypeSheetScreening
  readonly disease: string
  readonly selected: readonly string[]
  readonly verify: Readonly<Record<string, VerifyState>>
  readonly onToggle: (name: string) => void
  readonly onVerify: (name: string) => void
  readonly t: TaoluResearchT
}) {
  const sheetName = t(screening.sheet === 'single' ? 'phenotype.sheet.single' : 'phenotype.sheet.multi')
  return (
    <section className={css.group} aria-label={sheetName}>
      <p className={css.groupTitle}>{t('schemePheno.group', { sheet: sheetName, n: String(screening.candidates.length) })}</p>
      {!screening.matched
        ? <p className={css.groupEmpty}>{t('schemePheno.stats.noMatch', { disease, sheet: sheetName })}</p>
        : (
          <ul className={css.rows}>
            {screening.candidates.map((entry, index) => (
              // The same name can repeat within one sheet, so the row number
              // inside one screening is part of the key.
              <CandidateRow
                key={`${entry.name}#${String(index)}`}
                entry={entry}
                disease={disease}
                checked={selected.includes(entry.name)}
                verifyState={verify[entry.name]}
                onToggle={onToggle}
                onVerify={onVerify}
                t={t}
              />
            ))}
          </ul>
        )}
    </section>
  )
}

/**
 * Render the phenotype-candidate dialog.
 * @param props - open state, the screening keyword, the manifest, the close and fill verbs, and copy.
 * @returns the dialog element; the shipped Modal renders nothing while closed.
 */
export function SchemePhenotypeDialog({
  open, disease, manifest = PHENOTYPE_MANIFEST, onClose, onFill, t,
}: SchemePhenotypeDialogProps) {
  const sheets = useMemo(
    () => (['single', 'multi'] as const).map(sheet => screenSchemePhenotypeSheet(disease, sheet, manifest)),
    [disease, manifest],
  )
  const [selected, setSelected] = useState<readonly string[]>([])
  const [mode, setMode] = useState<PhenotypeCombineMode>('intersection')
  const [verify, setVerify] = useState<Readonly<Record<string, VerifyState>>>({})

  useEffect(() => {
    // Each opening starts from an empty selection and unpressed verify verbs,
    // the shipped interaction's own reset.
    if (!open) return
    setSelected([])
    setMode('intersection')
    setVerify({})
  }, [open])

  const toggle = (name: string): void => {
    setSelected(current => current.includes(name) ? current.filter(item => item !== name) : [...current, name])
  }
  const verifyCandidate = async (name: string): Promise<void> => {
    setVerify(current => ({ ...current, [name]: 'verifying' }))
    // The settle seam: a real phenotype-recommendation skill call would
    // replace this wait; v1 annotates from the screening data already read.
    // A macrotask, so the in-flight state renders before the settle.
    await new Promise(resolve => { setTimeout(resolve, 0) })
    setVerify(current => ({ ...current, [name]: 'pending' }))
  }
  const fill = (): void => {
    onFill(composeSchemePhenotypeFill(selected, mode, t))
  }
  const excludedDone = sheets.reduce((sum, sheet) => sum + sheet.excludedDone, 0)
  const excludedTumor = sheets.reduce((sum, sheet) => sum + sheet.excludedTumor, 0)
  const kept = sheets.reduce((sum, sheet) => sum + sheet.candidates.length, 0)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('schemePheno.dialog.title')}
      closeLabel={t('schemePheno.dialog.close')}
      description={t('schemePheno.dialog.subtitle', { disease })}
      className={css.dialog ?? ''}
      contentClassName={css.content ?? ''}
      footer={(
        <>
          <span className={css.footInfo}>
            {selected.length > 1
              ? t('schemePheno.selected.withMode', {
                n: String(selected.length),
                mode: t(mode === 'intersection' ? 'schemePheno.combo.short.intersection' : 'schemePheno.combo.short.union'),
              })
              : t('schemePheno.selected', { n: String(selected.length) })}
          </span>
          <Button variant="ghost" size="md" onClick={onClose}>{t('schemePheno.cancel')}</Button>
          <Button variant="primary" size="md" disabled={selected.length === 0} onClick={fill}>{t('schemePheno.fill')}</Button>
        </>
      )}
    >
      <p className={css.stats} role="status">
        {t('schemePheno.stats', {
          excluded: String(excludedDone + excludedTumor),
          done: String(excludedDone),
          tumor: String(excludedTumor),
          kept: String(kept),
        })}
      </p>
      {sheets.map(sheet => (
        <SheetGroup
          key={sheet.sheet}
          screening={sheet}
          disease={disease}
          selected={selected}
          verify={verify}
          onToggle={toggle}
          onVerify={(name) => { void verifyCandidate(name) }}
          t={t}
        />
      ))}
      <fieldset className={css.combo}>
        <legend className={css.comboLabel}>{t('schemePheno.combo.label')}</legend>
        <label className={css.comboOption}>
          <input
            type="radio"
            name="schemePhenotypeCombine"
            checked={mode === 'intersection'}
            onChange={() => { setMode('intersection') }}
          />
          {t('schemePheno.combo.intersection')}
        </label>
        <label className={css.comboOption}>
          <input
            type="radio"
            name="schemePhenotypeCombine"
            checked={mode === 'union'}
            onChange={() => { setMode('union') }}
          />
          {t('schemePheno.combo.union')}
        </label>
      </fieldset>
    </Modal>
  )
}
