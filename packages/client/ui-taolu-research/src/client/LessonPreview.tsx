/**
 * The style-prototype lesson page: a goal card, three operable steps, an
 * evidence-checking example, and an independent exercise — built for a reader
 * who has never used a workspace, an agent, or a tool call. Structured
 * components replace the markdown pile: each step shows what to do, why, and
 * what success looks like; the evidence list carries its provenance marker; a
 * sample-project download lets the reader obtain the fixed input.
 */
import { useState } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaoluResearchKey } from './locales.ts'
import css from './LessonPreview.module.css'

/** The goal card: what this session is for, in one glance. */
interface PreviewGoalCard {
  readonly task: string
  readonly why: string
  readonly observableDone: string
}

/** One operable step: what to do, why, and the observable success sign. */
interface PreviewStep {
  readonly id: string
  readonly title: string
  readonly what: string
  readonly why: string
  readonly success: string
}

/** One evidence item with its real source file. */
interface PreviewEvidenceItem {
  readonly claim: string
  readonly source: string
  readonly file: string
}

/** The structured payload a preview lesson carries. */
export interface LessonPreviewData {
  readonly goalCard: PreviewGoalCard
  readonly steps: readonly PreviewStep[]
  readonly expectedEvidence: { readonly disclaimer: string; readonly items: readonly PreviewEvidenceItem[] }
  readonly exercise: { readonly fixedInput: string; readonly task: string; readonly checks: readonly string[] }
  readonly terms: readonly { readonly term: string; readonly plain: string }[]
}

/** Full props: the structured lesson payload, the sample downloader, and copy. */
export type LessonPreviewProps = PropsLocale<'taoluResearch'> & {
  /** The parsed preview lesson payload. */
  lesson: LessonPreviewData
  /** Download one sample project file through the asset Remote. */
  downloadAsset: (assetId: string) => void
}

/**
 * Render the style-prototype lesson.
 * @param props - the structured lesson payload, the downloader, and copy.
 * @returns the preview page element.
 */
export function LessonPreview({ lesson, downloadAsset, t }: LessonPreviewProps) {
  const [activeStep, setActiveStep] = useState(0)
  const step = lesson.steps[activeStep] ?? lesson.steps[0]
  return (
    <div className={css.page} data-lesson-preview>
      <section className={css.goalCard} aria-label={t('learning.preview.goal')}>
        <h2 className={css.goalTitle}>{t('learning.preview.goal')}</h2>
        <p className={css.goalTask}>{lesson.goalCard.task}</p>
        <p className={css.goalWhy}>{t('learning.preview.why')}: {lesson.goalCard.why}</p>
        <p className={css.goalDone}>{t('learning.preview.done')}: {lesson.goalCard.observableDone}</p>
      </section>

      <section className={css.steps} aria-label={t('learning.preview.steps')}>
        <h2 className={css.sectionTitle}>{t('learning.preview.steps')}</h2>
        <div className={css.stepTabs} role="tablist">
          {lesson.steps.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={index === activeStep}
              className={clsx(css.stepTab, index === activeStep && css.stepTabActive)}
              onClick={() => { setActiveStep(index) }}
            >
              {entry.title}
            </button>
          ))}
        </div>
        {step !== undefined && (
          <div className={css.stepBody} role="tabpanel">
            <p className={css.stepWhat}>{step.what}</p>
            <p className={css.stepWhy}>{t('learning.preview.why')}: {step.why}</p>
            <p className={css.stepSuccess}>{t('learning.preview.success')}: {step.success}</p>
          </div>
        )}
      </section>

      <section className={css.evidence} aria-label={t('learning.preview.evidence')}>
        <h2 className={css.sectionTitle}>{t('learning.preview.evidence')}</h2>
        <p className={css.disclaimer} role="note">{lesson.expectedEvidence.disclaimer}</p>
        <ul className={css.evidenceList}>
          {lesson.expectedEvidence.items.map(item => (
            <li key={item.claim} className={css.evidenceItem}>
              <span className={css.evidenceClaim}>{item.claim}</span>
              <span className={css.evidenceSource}>{item.source}</span>
              <code className={css.evidenceFile}>{item.file}</code>
            </li>
          ))}
        </ul>
      </section>

      <section className={css.exercise} aria-label={t('learning.preview.exercise')}>
        <h2 className={css.sectionTitle}>{t('learning.preview.exercise')}</h2>
        <p className={css.exerciseInput}>{t('learning.preview.fixedInput')}: {lesson.exercise.fixedInput}</p>
        <p className={css.exerciseTask}>{lesson.exercise.task}</p>
        <ul className={css.checkList}>
          {lesson.exercise.checks.map(check => (
            <li key={check} className={css.checkItem}>
              <label className={css.checkLabel}>
                <input type="checkbox" className={css.checkbox} />
                <span>{check}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className={css.terms} aria-label={t('learning.preview.terms')}>
        <h2 className={css.sectionTitle}>{t('learning.preview.terms')}</h2>
        <dl className={css.termList}>
          {lesson.terms.map(term => (
            <div key={term.term} className={css.termEntry}>
              <dt className={css.termName}>{term.term}</dt>
              <dd className={css.termPlain}>{term.plain}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={css.sample} aria-label={t('learning.preview.sample')}>
        <h2 className={css.sectionTitle}>{t('learning.preview.sample')}</h2>
        <p className={css.sampleHint}>{t('learning.preview.sample.hint')}</p>
        <ul className={css.sampleFiles}>
          <li>
            <span className={css.samplePath}>README.md</span>
            <button type="button" className={css.downloadButton} onClick={() => { downloadAsset('sample-readme') }}>
              {t('learning.preview.sample.download')}
            </button>
          </li>
          <li>
            <span className={css.samplePath}>src/greet.js</span>
            <button type="button" className={css.downloadButton} onClick={() => { downloadAsset('sample-greet') }}>
              {t('learning.preview.sample.download')}
            </button>
          </li>
          <li>
            <span className={css.samplePath}>src/main.js</span>
            <button type="button" className={css.downloadButton} onClick={() => { downloadAsset('sample-main') }}>
              {t('learning.preview.sample.download')}
            </button>
          </li>
        </ul>
      </section>
    </div>
  )
}