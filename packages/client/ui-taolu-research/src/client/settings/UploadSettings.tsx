import type { ProductSettingsProps } from './props.ts'
import css from './SettingsSections.module.css'

/** Explicit opt-in for official-model Session Log submission. */
export function UploadSettings({ useProductSettings, save, t }: ProductSettingsProps) {
  const state = useProductSettings(snapshot => snapshot)
  return (
    <section className={css.section} aria-labelledby="upload-heading">
      <p className={css.eyebrow}>{t('settings.upload.eyebrow')}</p>
      <h1 id="upload-heading" className={css.title}>{t('settings.upload.title')}</h1>
      <p className={css.intro}>{t('settings.upload.intro')}</p>
      <div className={css.privacyList}>
        <label className={css.preference}>
          <span><strong>{t('settings.upload.official')}</strong><small>{t('settings.upload.official.desc')}</small></span>
          <input type="checkbox" checked={state.officialLogUpload} disabled={!state.writable || !state.officialAvailable || state.status === 'saving'} onChange={event => { void save('session-log-deepseek', event.target.checked) }} />
        </label>
      </div>
      <p className={css.notice}>{t('settings.upload.notice')}</p>
      {!state.officialAvailable && <p className={css.notice} role="status">{t('settings.unavailable')}</p>}
      {state.saved && <p role="status">{t('settings.saved')}</p>}
      {state.message !== null && <p className={css.error} role="alert">{state.message}</p>}
    </section>
  )
}
