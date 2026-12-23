import { CONNECTOR_IDS } from './catalog.ts'
import type { ProductSettingsProps } from './props.ts'
import css from './SettingsSections.module.css'

/** Configure which OpenScience connector families this deployment exposes to Agents. */
export function ConnectorSettings({ useProductSettings, setEnabled, save, t }: ProductSettingsProps) {
  const state = useProductSettings(snapshot => snapshot)
  const enabled = new Set(state.enabled)
  return (
    <section className={css.section} aria-labelledby="openscience-heading">
      <p className={css.eyebrow}>{t('settings.connector.eyebrow')}</p>
      <h1 id="openscience-heading" className={css.title}>{t('settings.connector.title')}</h1>
      <p className={css.intro}>{t('settings.connector.intro')}</p>
      <div className={css.notice}>{t('settings.connector.notice')}</div>
      <div className={css.toolbar}>
        <span className={css.count}>{t('settings.connector.count', { enabled: String(enabled.size), total: String(CONNECTOR_IDS.length) })}</span>
        <button type="button" className={css.secondary} disabled={!state.writable || !state.connectorAvailable || state.status === 'saving'} onClick={() => { setEnabled(enabled.size === CONNECTOR_IDS.length ? [] : [...CONNECTOR_IDS]) }}>
          {enabled.size === CONNECTOR_IDS.length ? t('settings.connector.disableAll') : t('settings.connector.enableAll')}
        </button>
      </div>
      <div className={css.list}>
        {CONNECTOR_IDS.map(id => (
          <label className={css.connector} key={id}>
            <input
              type="checkbox"
              checked={enabled.has(id)}
              disabled={!state.writable || !state.connectorAvailable || state.status === 'saving'}
              onChange={() => {
                setEnabled(CONNECTOR_IDS.filter(candidate => candidate === id ? !enabled.has(candidate) : enabled.has(candidate)))
              }}
            />
            <span>{id}</span>
          </label>
        ))}
      </div>
      <div className={css.footer}>
        {!state.connectorAvailable && <p className={css.notice} role="status">{t('settings.unavailable')}</p>}
        {state.saved && <p role="status">{t('settings.saved')}</p>}
        {state.message !== null && <p className={css.error} role="alert">{state.message}</p>}
        <button type="button" className={css.primary} disabled={!state.writable || !state.connectorAvailable || state.status === 'saving'} onClick={() => { void save('connector-bridge', state.enabled) }}>
          {state.status === 'saving' ? t('settings.saving') : t('settings.save')}
        </button>
      </div>
    </section>
  )
}
