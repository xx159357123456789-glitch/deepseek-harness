/**
 * The GBD module's workspace: the controls a next GBD run is submitted with.
 *
 * The page is an input surface. A run's conclusion, limitations, evidence, and
 * artifacts belong to the result card the settled call renders in the
 * conversation, so nothing here presents a run's readings; the panel's own
 * run block states which run is in flight or how the last one settled.
 *
 * A parameter edit changes only what the next run will ask for — the record a
 * run already produced keeps the text that produced it. The one verb here hands
 * a localized request to the owning Session's own composer input path; this
 * package talks to no Remote, HTTP endpoint, or Host provider.
 */

import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16, IconShieldOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './GbdWorkspace.module.css'

/** Props of the GBD workspace: the composer's availability, the submit verb, and copy. */
export interface GbdWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one GBD request through the owning Session's composer input. */
  onStartRun(diseaseOrTopic: string): void
}

/**
 * Render the GBD workspace.
 *
 * Only the disease or topic and the verification path the migrated source
 * supports are submittable. The multi-dimensional indicators are named as not
 * connected, carry no input, and cannot reach the submit verb. The run starts
 * only while the Session composer is empty and idle: a composer holding a draft,
 * an attachment, or a submission in flight is the user's, and this control
 * refuses rather than replacing it.
 * @param props - composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function GbdWorkspace({ composerFree, onStartRun, t }: GbdWorkspaceProps) {
  const [topic, setTopic] = useState('')
  const [error, setError] = useState(false)
  const trimmed = topic.trim()
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError(true)
      return
    }
    setError(false)
    onStartRun(trimmed)
  }
  return (
    <div className={css.controls}>
      <p className={css.groupLabel}>{t('controls.group')}</p>
      <p className={css.intro}>{t('controls.intro')}</p>
      {/* The topic and the search language are the two parameters a run is
          submitted with, so they share a row; the verification path and the
          reading scope below are what the deployment fixes. */}
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('controls.diseaseOrTopic')}</span>
          <input
            className={css.input}
            type="text"
            value={topic}
            placeholder={t('controls.diseaseOrTopic.placeholder')}
            aria-label={t('controls.diseaseOrTopic.aria')}
            onChange={(event) => {
              setTopic(event.target.value)
              setError(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
          />
        </label>
        {/* The language is what this deployment's Host is configured with, not a
            choice: a control that cannot change anything is drawn inert and
            states its value. */}
        <div className={css.field}>
          <span className={css.fieldLabel}>{t('controls.language')}</span>
          <select className={css.inertSelect} disabled aria-label={t('controls.language')}>
            <option>{t('controls.language.auto')}</option>
          </select>
        </div>
      </div>
      {/* The path is fixed for this deployment, so each route states in its own
          control what it checks and what that check does not establish. */}
      <div className={css.field}>
        <span className={css.fieldLabel}>{t('controls.verification')}</span>
        <label className={css.verification}>
          <input type="checkbox" checked readOnly aria-readonly="true" />
          <span className={css.verificationText}>
            <span>{t('controls.verification.table')}</span>
            <span className={css.verificationDetail}>{t('controls.verification.table.detail')}</span>
          </span>
        </label>
        <label className={css.verification}>
          <input type="checkbox" checked readOnly aria-readonly="true" />
          <span className={css.verificationText}>
            <span>{t('controls.verification.pubmed')}</span>
            <span className={css.verificationDetail}>{t('controls.verification.pubmed.detail')}</span>
          </span>
        </label>
        <p className={css.detail}>{t('controls.verification.readonly')}</p>
      </div>
      {/* The read range is a configured bound, not a choice: the control states
          it in the same field chrome the other fixed parameters use, and the
          value shown is the configured one (two abstracts), never a wider
          claim. */}
      <div className={css.field}>
        <span className={css.fieldLabel}>{t('controls.scope')}</span>
        <select className={css.inertSelect} disabled aria-label={t('controls.scope')}>
          <option>{t('controls.scope.twoAbstracts')}</option>
        </select>
      </div>
      {/* The multi-dimensional indicators are named as not connected, carry no
          input, and cannot reach the submit verb. The glyph is the icon set's
          locked-resource mark; the badge beside it states the same fact. */}
      <p className={css.locked} aria-disabled="true" title={t('controls.locked')}>
        <IconShieldOutline16 className={css.lock} size={14} />
        <span className={css.lockedLabel}>{t('controls.unsupported')}</span>
        <span className={css.lockedBadge}>{t('controls.unsupportedBadge')}</span>
      </p>
      {error && <p className={css.error} role="alert">{t('controls.needTopic')}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('controls.composerBusy')}</p>}
      <button
        type="button"
        className={css.start}
        disabled={!composerFree}
        onClick={submit}
      >
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('controls.start')}
      </button>
    </div>
  )
}
