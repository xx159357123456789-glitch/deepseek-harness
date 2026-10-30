import { useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SkillEntry } from '@deepseek-ai/dsh-api-remotes/client'
import css from './SettingsSections.module.css'

export type SkillsSettingsProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'taoluResearch'>
  & InjectFace<{ loadSkills(sessionId: string | undefined): Promise<readonly SkillEntry[]> }>

/** Read and display the current Session's actual skills, with model visibility stated per entry. */
export function SkillsSettings({ useSessions, loadSkills, t }: SkillsSettingsProps) {
  const sessionId = useSessions(state => state.current)
  const [skills, setSkills] = useState<readonly SkillEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    void loadSkills(sessionId).then(result => {
      if (live) setSkills(result)
    }).catch((reason: unknown) => {
      if (live) setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => {
      if (live) setLoading(false)
    })
    return () => { live = false }
  }, [sessionId, loadSkills])
  return (
    <section className={css.section} aria-labelledby="skills-heading">
      <p className={css.eyebrow}>{t('settings.skills.eyebrow')}</p>
      <h1 id="skills-heading" className={css.title}>{t('settings.skills.title')}</h1>
      <p className={css.intro}>{t('settings.skills.intro')}</p>
      {sessionId === undefined && <p className={css.notice}>{t('settings.skills.noSession')}</p>}
      {loading && <p className={css.muted}>{t('settings.skills.loading')}</p>}
      {error !== null && <p className={css.error} role="alert">{error}</p>}
      {!loading && error === null && sessionId !== undefined && skills.length === 0 && <p className={css.notice}>{t('settings.skills.empty')}</p>}
      <div className={css.skillList}>
        {skills.map(skill => (
          <article className={css.skill} key={skill.name}>
            <div className={css.skillHead}><h2>/{skill.name}</h2><span className={css.badge}>{skill.modelInvocable ? t('settings.skills.model') : t('settings.skills.userOnly')}</span></div>
            <p>{skill.description}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
