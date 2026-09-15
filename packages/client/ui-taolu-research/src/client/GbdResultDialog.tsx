/**
 * The GBD result dialog: the shipped `Modal` primitive over the full record.
 *
 * The primitive owns the mask, the Escape handler, the close control, and the
 * portal to `document.body`; this component owns only the two localized labels
 * the primitive requires and the record it renders. The primitive returns no
 * focus to the control that opened it, which is recorded as a known limitation
 * in this package's README and Agent Note.
 */
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { GbdResult } from './GbdResult.tsx'
import type { GbdResultReading } from './gbd-result.ts'
import type { TaoluResearchT } from './locales.ts'
import css from './GbdResult.module.css'

/** Props of the result dialog: its open state, the reading to present, and copy. */
export interface GbdResultDialogProps {
  /** Whether the dialog is showing. */
  readonly open: boolean
  /** Close the dialog; the mask, Escape, and the close control all call it. */
  readonly onClose: () => void
  /** The reading of the block this dialog belongs to. */
  readonly reading: GbdResultReading
  /** This package's translate thunk. */
  readonly t: TaoluResearchT
}

/**
 * Render the result dialog.
 * @param props - open state, close verb, the reading, and copy.
 * @returns the dialog element, or `null` while it is closed.
 */
export function GbdResultDialog({ open, onClose, reading, t }: GbdResultDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('card.dialogTitle')}
      closeLabel={t('card.dialogClose')}
      className={css.dialog as string}
      contentClassName={css.content as string}
    >
      <GbdResult reading={reading} t={t} />
    </Modal>
  )
}
