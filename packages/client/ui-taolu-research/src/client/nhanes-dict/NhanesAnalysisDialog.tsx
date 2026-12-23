/**
 * The NHANES Step 2 analysis dialog: the static preview of the analysis
 * configuration — population, cycle range, sampling design, and output
 * metrics — over the generated extract-SQL draft.
 *
 * Static-preview stage: the config rows and the SQL are the embedded Menke
 * 2015 artifact in previewAnalysisContent.ts, never a live generation. The
 * primitive owns the mask, the Escape handler, the close control, and the
 * body portal. This component owns no product copy: every string arrives
 * through `labels` (verify-client-ui-i18n); the SQL block is artifact data,
 * not copy. Confirm advances the wiring's flow; back returns to the
 * dictionary dialog.
 */
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { NHANES_STEP2_EXTRACT_SQL } from './previewAnalysisContent.ts'
import css from './NhanesAnalysisDialog.module.css'

/** One config row: the caller's facet label and its value sentence. */
export interface NhanesAnalysisConfigRow {
  /** The facet's label (population, cycles, design, outputs). */
  readonly label: string
  /** The fixed value sentence of the static preview. */
  readonly value: string
}

/** Every string the dialog shows; all of it is the caller's copy. */
export interface NhanesAnalysisDialogLabels {
  /** Dialog heading; also the dialog's accessible name. */
  readonly title: string
  /** Supporting sentence under the heading. */
  readonly subtitle: string
  /** Accessible label of the close control. */
  readonly close: string
  /** The four config rows, in the order the card presents them. */
  readonly configRows: readonly [
    NhanesAnalysisConfigRow,
    NhanesAnalysisConfigRow,
    NhanesAnalysisConfigRow,
    NhanesAnalysisConfigRow,
  ]
  /** The SQL block's heading. */
  readonly sqlTitle: string
  /** The static-preview note under the SQL heading. */
  readonly sqlNote: string
  /** The primary action label (advance past the preview). */
  readonly confirmLabel: string
  /** The secondary action label (back to the dictionary dialog). */
  readonly backLabel: string
}

/** Props of the Step 2 dialog: open state, close verb, copy, SQL body, actions. */
export interface NhanesAnalysisDialogProps {
  /** Whether the dialog is showing. */
  readonly open: boolean
  /** Close the dialog; the mask, Escape, and the close control all call it. */
  readonly onClose: () => void
  /** Every string the dialog shows. */
  readonly labels: NhanesAnalysisDialogLabels
  /** The SQL draft body; defaults to the embedded Menke 2015 extract draft. */
  readonly sqlDraft?: string
  /** The primary action verb; without it the button has no handler. */
  readonly onConfirm?: () => void
  /** The secondary action verb; without it the button has no handler. */
  readonly onBack?: () => void
}

/**
 * Render the Step 2 analysis dialog over the static config preview and the
 * extract-SQL draft.
 * @param props - open state, close verb, copy, the SQL body, actions.
 * @returns the dialog element, or `null` while it is closed.
 */
export function NhanesAnalysisDialog({
  open, onClose, labels, sqlDraft = NHANES_STEP2_EXTRACT_SQL, onConfirm, onBack,
}: NhanesAnalysisDialogProps) {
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
          <button type="button" className={css.secondaryAction} onClick={onBack}>{labels.backLabel}</button>
          <button type="button" className={css.primaryAction} onClick={onConfirm}>{labels.confirmLabel}</button>
        </div>
      )}
    >
      <dl className={css.configCard}>
        {labels.configRows.map(row => (
          <div key={row.label} className={css.configRow}>
            <dt className={css.configTerm}>{row.label}</dt>
            <dd className={css.configValue}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <section className={css.sqlBlock}>
        <h3 className={css.sqlTitle}>{labels.sqlTitle}</h3>
        <p className={css.sqlNote}>{labels.sqlNote}</p>
        {/* Generated artifact: markup emitted by sql_gen.py and embedded
            verbatim in previewAnalysisContent.ts — never component copy. */}
        <pre className={css.sqlPre}><code>{sqlDraft}</code></pre>
      </section>
    </Modal>
  )
}
