/**
 * The scheme-answer module's workspace: the request controls, then the reading
 * of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluQa` record. The panel derives
 * no answer, no routing decision, and no citation from prose, and it states what
 * a reading does not carry instead of filling the gap: a revision belongs to the
 * knowledge audit alone, so the other readings say so.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path — the same draft write and submit the GBD panel and the
 * center composer's Send button perform — so this package talks to no Remote,
 * HTTP endpoint, or qa-service of its own.
 */

import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconCloseOutline16, IconPaperclipOutline16, IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DraftAttachmentId, DraftFileUploads } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  TaoluQaAnswerItem, TaoluQaKnowledgeEntry, TaoluQaProjection,
} from '@deepseek-ai/dsh-tool-qa/types'
import {
  OUTCOME_LABEL_KEYS, byTypeCounts, qaViewOf, type QaReading, type QaRunStatus, type QaView,
  type TaoluQaTriageItem,
} from './qa-view.ts'
import type { TaoluResearchKey } from './locales.ts'
import css from './QaWorkspace.module.css'

/**
 * Characters the composed request may carry.
 *
 * The ceiling qa-service applies to one request text, copied here so the panel
 * refuses locally what the adapter would refuse anyway. It is a copy, not a
 * mirror: a deployment may configure the adapter lower, and the Host still
 * rejects such a call — this panel cannot read that bound and does not claim to.
 * The bound covers the composed text alone; the text a `qa_answer` call reads
 * out of the attached files is measured at the Host, where those files are read.
 * `tests/qa-copy.client.spec.ts` pins the copy against the adapter's ceiling.
 */
export const QA_REQUEST_LIMIT = 30_000

/** File extensions the Host-side reader accepts; anything else is refused there. */
export const QA_FILE_ACCEPT = '.docx,.txt,.md'

/** Localized label key for each presented run state that names itself. */
const STATE_KEYS = {
  idle: 'qa.state.idle',
  running: 'qa.state.running',
  interrupted: 'qa.state.interrupted',
  completed: 'qa.state.completed',
  failed: 'qa.state.failed',
  cancelled: 'qa.state.cancelled',
} as const satisfies Record<QaRunStatus, TaoluResearchKey>

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'qa.needInput',
  tooLong: 'qa.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** Localized label key for each upload state a staged file can show. */
const FILE_STATE_KEYS = {
  uploading: 'qa.file.uploading',
  ready: 'qa.file.ready',
  error: 'qa.file.error',
} as const satisfies Record<'uploading' | 'ready' | 'error', TaoluResearchKey>

/** Localized message key for each refusal staging files can report. */
const NOTICE_KEYS = {
  busy: 'qa.upload.busy',
  unavailable: 'qa.upload.unavailable',
  refused: 'qa.upload.refused',
} as const satisfies Record<'busy' | 'unavailable' | 'refused', TaoluResearchKey>

/**
 * This panel's reading of the composer's file admission: the ids it created,
 * the two states that staged nothing, or a refusal the Host intake reported.
 */
export type QaFileAdmission =
  | { readonly status: 'added'; readonly ids: readonly string[] }
  | { readonly status: 'unavailable' | 'busy' }
  | { readonly status: 'refused' }

/** One file this panel staged, paired with the name the user picked it by. */
interface StagedFile {
  readonly id: string
  readonly name: string
}

/** The workspace's translate thunk. */
type QaT = PropsLocale<'taoluResearch'>['t']

/**
 * The one request string the input submits.
 *
 * The panel composes the string once — the same value the counter reports, the
 * guard measures, and the composer receives — so the three can never disagree
 * about what is being submitted. Staged files are named so the model passes
 * their saved paths to `qa_answer`; their text is read at the Host. With no
 * pasted text and no files this composes nothing at all, which is what the
 * guard refuses.
 * @param scheme - the pasted scheme text as typed.
 * @param fileNames - the names of the files this panel staged, in order.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when there is nothing to submit.
 */
export function composeQaRequest(scheme: string, fileNames: readonly string[], t: QaT): string {
  const parts = [
    fileNames.length === 0 ? undefined : t('qa.request.files', { names: fileNames.join(', ') }),
    scheme.trim() === '' ? undefined : t('qa.request.scheme', { text: scheme.trim() }),
  ].filter((part): part is string => part !== undefined)
  if (parts.length === 0) return ''
  return t('qa.request', { parts: parts.join('\n\n') })
}

/** Props of the scheme-answer workspace: liveness, the projection, the controls, copy. */
export interface QaWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluQa` projection, or `undefined` while the capability is absent. */
  projection: TaoluQaProjection | undefined
  /** Whether the Session composer's own draft text is empty. */
  draftEmpty: boolean
  /** Every draft attachment id the session composer holds, in order. */
  attachments: readonly string[]
  /** Upload state per draft attachment id (files upload on pick, not on send). */
  uploads: DraftFileUploads
  /** Stage browser files as draft attachments through the composer's own intake. */
  onAddFiles(files: readonly File[]): QaFileAdmission
  /** Drop one staged file id from the composer draft. */
  onRemoveAttachment(id: string): void
  /** Submit one scheme-answer request through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type QaResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's scheme-answer page: the tab's own reads, then the
 * workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function QaResearchPanel({
  useSession, useProjection, useInput, inputActions, useFileUploads, t,
}: QaResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const uploads = useFileUploads(state => state)
  const projection = useProjection('taoluQa')
  return (
    <section className={css.page} aria-label={t('qa.title')}>
      <QaWorkspace
        running={running}
        projection={projection as TaoluQaProjection | undefined}
        draftEmpty={input === undefined || input.draft.trim() === ''}
        attachments={input?.attachmentIds ?? []}
        uploads={uploads}
        onAddFiles={files => inputActions.addFiles(files)}
        onRemoveAttachment={(id) => { inputActions.removeAttachment(id as DraftAttachmentId) }}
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
 * Render the scheme-answer workspace.
 * @param props - liveness, projection, the controls' data and verbs, and copy.
 * @returns the workspace element.
 */
export function QaWorkspace({
  running, projection, draftEmpty, attachments, uploads, onAddFiles, onRemoveAttachment, onSubmitRequest, t,
}: QaWorkspaceProps) {
  const view = qaViewOf(projection, running)
  return (
    <>
      <QaControls
        draftEmpty={draftEmpty}
        attachments={attachments}
        uploads={uploads}
        onAddFiles={onAddFiles}
        onRemoveAttachment={onRemoveAttachment}
        onSubmitRequest={onSubmitRequest}
        t={t}
      />
      {view.kind === 'empty' ? <EmptyReading t={t} /> : <Reading view={view} t={t} />}
    </>
  )
}

/**
 * The request controls: one input region for the scheme material.
 *
 * Files may be picked or dropped — several at once, each uploaded on pick — and
 * pasted text may be added in the same region; the questions are extracted from
 * that material by the service, not typed in separately. The one verb submits
 * only while the Session composer is otherwise empty and idle, and only once
 * every staged file has finished uploading: a composer holding the user's own
 * draft or attachments is the user's, and this control refuses rather than
 * replacing it.
 */
function QaControls({
  draftEmpty, attachments, uploads, onAddFiles, onRemoveAttachment, onSubmitRequest, t,
}: {
  draftEmpty: boolean
  attachments: readonly string[]
  uploads: DraftFileUploads
  onAddFiles: (files: readonly File[]) => QaFileAdmission
  onRemoveAttachment: (id: string) => void
  onSubmitRequest: (request: string) => void
  t: QaT
}) {
  const [scheme, setScheme] = useState('')
  const [staged, setStaged] = useState<readonly StagedFile[]>([])
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const [notice, setNotice] = useState<'busy' | 'unavailable' | 'refused' | undefined>(undefined)
  const [dropping, setDropping] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  // One composed string for the counter, the guard, and the submission: what the
  // count reports is exactly what is submitted, wrapper text included.
  const request = composeQaRequest(scheme, staged.map(file => file.name), t)
  const stagedIds = new Set(staged.map(file => file.id))
  // Attachments this panel did not stage belong to the user's own draft, as does
  // any text already there: both refuse the submission rather than being replaced.
  const foreign = attachments.filter(id => !stagedIds.has(id))
  const pending = staged.filter(file => uploads[file.id]?.status !== 'ready').length
  const blocked = !draftEmpty || foreign.length > 0
  const stage = (files: readonly File[]): void => {
    if (files.length === 0) return
    setError(undefined)
    setNotice(undefined)
    const admission = onAddFiles(files)
    if (admission.status === 'added') {
      setStaged(current => [
        ...current,
        ...admission.ids
          .map((id, index) => ({ id, name: files[index]?.name ?? id }))
          .filter(entry => !current.some(seen => seen.id === entry.id)),
      ])
      return
    }
    setNotice(admission.status)
  }
  const submit = (): void => {
    if (blocked || pending > 0) return
    if (request === '') {
      setError('empty')
      return
    }
    if (request.length > QA_REQUEST_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('qa.title')}</p>
      <p className={css.intro}>{t('qa.intro')}</p>
      <div
        className={clsx(css.dropZone, dropping ? css.dropZoneActive : undefined)}
        data-qa-dropzone
        onDragOver={(event) => {
          event.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => { setDropping(false) }}
        onDrop={(event: DragEvent<HTMLDivElement>) => {
          event.preventDefault()
          setDropping(false)
          stage([...event.dataTransfer.files])
        }}
      >
        <p className={css.dropTitle}>{t('qa.upload.title')}</p>
        <p className={css.detail}>{dropping ? t('qa.upload.drop') : t('qa.upload.hint')}</p>
        <button type="button" className={css.pick} onClick={() => { picker.current?.click() }}>
          <IconPaperclipOutline16 className={css.pickGlyph} size={14} />
          {t('qa.upload.pick')}
        </button>
        <input
          ref={picker}
          className={css.fileInput}
          type="file"
          multiple
          accept={QA_FILE_ACCEPT}
          aria-label={t('qa.upload.pick')}
          onChange={(event) => {
            stage([...(event.target.files ?? [])])
            // Clear the input so picking the same file again stages it again.
            event.target.value = ''
          }}
        />
      </div>
      {staged.length > 0 && (
        <ul className={css.files} data-qa-files>
          {staged.map(file => (
            <li key={file.id} className={css.file}>
              <span className={css.fileName}>{file.name}</span>
              <span className={css.fileState}>
                {t(FILE_STATE_KEYS[uploads[file.id]?.status ?? 'uploading'])}
              </span>
              <button
                type="button"
                className={css.fileRemove}
                aria-label={t('qa.file.remove', { name: file.name })}
                onClick={() => {
                  onRemoveAttachment(file.id)
                  setStaged(current => current.filter(entry => entry.id !== file.id))
                }}
              >
                <IconCloseOutline16 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('qa.material')}</span>
        <textarea
          className={css.textarea}
          value={scheme}
          rows={5}
          placeholder={t('qa.material.placeholder')}
          aria-label={t('qa.material.aria')}
          onChange={(event) => {
            setScheme(event.target.value)
            setError(undefined)
          }}
        />
      </label>
      {/* The count is the composed request's characters, so it reports the same
          number the guard and the submission use. The bound is the adapter's
          ceiling; a deployment configured lower still rejects at the Host, and
          the text the files carry is measured where those files are read. */}
      <p
        className={clsx(css.counter, request.length > QA_REQUEST_LIMIT ? css.counterOver : undefined)}
        role="status"
      >
        {t('qa.counter', { used: String(request.length), limit: String(QA_REQUEST_LIMIT) })}
      </p>
      {/* This panel keeps its pasted text in local state alone, so the hint
          states the draft's lifetime rather than leaving the user to discover it. */}
      <p className={css.detail}>{t('qa.draftLifetime')}</p>
      {staged.length > 0 && <p className={css.detail}>{t('qa.files.note')}</p>}
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {notice !== undefined && <p className={css.error} role="alert">{t(NOTICE_KEYS[notice])}</p>}
      {pending > 0 && <p className={css.attention} role="status">{t('qa.upload.pending')}</p>}
      {blocked && <p className={css.attention} role="status">{t('qa.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={blocked || pending > 0} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('qa.start')}
      </button>
    </div>
  )
}

/** The state a Session with no qa record shows, then the artifacts it has not produced. */
function EmptyReading({ t }: { t: QaT }) {
  return (
    <>
      <div className={css.empty}>
        <p className={css.emptyTitle}>{t('qa.empty.title')}</p>
        <p className={css.detail}>{t('qa.empty.detail')}</p>
      </div>
      <Section title={t('qa.section.artifacts')}>
        <p className={css.muted}>{t('artifacts.none')}</p>
        <p className={css.detail}>{t('artifacts.noneDetail')}</p>
      </Section>
    </>
  )
}

/**
 * One reading of the folded record, in the order the panel contract fixes: the
 * state this run settled with, the triage overview, the per-question items, the
 * phenotype sources, the audit entries, the conclusion, and the stated limits.
 */
function Reading({ view, t }: { view: Exclude<QaView, { kind: 'empty' }>; t: QaT }) {
  return (
    <>
      <Section title={t('qa.section.state')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(STATE_KEYS[view.status])}</span>
        </p>
        {view.kind === 'running' && <p className={css.detail}>{t('qa.state.running.detail')}</p>}
        {view.kind === 'running' && view.status === 'interrupted' && (
          <p className={css.detail}>{t('qa.state.interrupted.detail')}</p>
        )}
        {view.kind === 'failed' && (
          <>
            <p className={css.error}>{t('failed.code', { code: view.code })}</p>
            {view.message !== '' && <p className={css.muted}>{view.message}</p>}
          </>
        )}
        {view.kind === 'settled' && <p className={css.muted}>{t('qa.tool', { tool: view.tool })}</p>}
      </Section>
      {view.kind === 'settled' && (
        <>
          {(view.reading.kind === 'answer' || view.reading.kind === 'triage') && (
            <Overview reading={view.reading} t={t} />
          )}
          {view.reading.kind === 'answer' && <AnswerItems items={view.reading.items} t={t} />}
          {view.reading.kind === 'triage' && <TriageItems items={view.reading.items} t={t} />}
          {view.reading.kind === 'phenotype' && <Phenotype reading={view.reading} t={t} />}
          {view.reading.kind === 'audit' && <Audit reading={view.reading} t={t} />}
          <Section title={t('qa.section.conclusion')}>
            <p className={css.text}>{view.conclusion}</p>
          </Section>
          <Limitations limitations={view.limitations} t={t} />
        </>
      )}
    </>
  )
}

/**
 * The triage overview: the counts the reading reports, then the histogram of the
 * seven types. Every type is stated even at zero, so a reader sees which types
 * this run did not classify rather than only the ones it did.
 */
function Overview({ reading, t }: {
  reading: Extract<QaReading, { kind: 'answer' | 'triage' }>
  t: QaT
}) {
  return (
    <Section title={t('qa.section.overview')}>
      {reading.kind === 'answer'
        ? (
          <dl className={css.stats}>
            <Stat label={t('qa.stats.total')} value={String(reading.stats.total)} />
            <Stat label={t('qa.stats.answered')} value={String(reading.stats.answered)} />
            <Stat label={t('qa.stats.routed')} value={String(reading.stats.routed)} />
          </dl>
        )
        : (
          <dl className={css.stats}>
            <Stat label={t('qa.stats.classified')} value={String(reading.items.length)} />
          </dl>
        )}
      <p className={css.muted}>{t('qa.stats.byType')}</p>
      <ul className={css.types}>
        {byTypeCounts(reading.kind === 'answer' ? reading.stats.byType : countByType(reading.items)).map(entry => (
          <li key={entry.type} className={css.type}>
            <span className={css.typeBadge}>{entry.type}</span>
            <span className={css.typeCount}>{String(entry.count)}</span>
          </li>
        ))}
      </ul>
      {(reading.itemsTruncated || reading.fieldsTruncated) && (
        <p className={css.attention}>{t('qa.truncated')}</p>
      )}
    </Section>
  )
}

/**
 * The type histogram of a classification-only run, which reports no counts.
 * @param items - the classifications the reading carries.
 * @returns one count per type, absent for a type that did not occur.
 */
function countByType(
  items: readonly TaoluQaTriageItem[],
): Partial<Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G', number>> {
  const counts: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G', number>> = {}
  for (const item of items) counts[item.type] = (counts[item.type] ?? 0) + 1
  return counts
}

/** One count of the overview. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={css.stat}>
      <dt className={css.statLabel}>{label}</dt>
      <dd className={css.statValue}>{value}</dd>
    </div>
  )
}

/** Every answered and routed item of one answer run, in the record's own order. */
function AnswerItems({ items, t }: { items: readonly TaoluQaAnswerItem[]; t: QaT }) {
  return (
    <Section title={t('qa.section.items', { n: String(items.length) })}>
      {items.length === 0
        ? <p className={css.muted}>{t('qa.items.none')}</p>
        : (
          <ul className={css.list}>
            {items.map(item => (
              <li key={item.id} className={css.item}>
                <p className={css.itemHead}>
                  <span className={css.typeBadge}>{item.type}</span>
                  <span className={clsx(css.outcome, item.outcome === 'routed' ? css.routed : css.answered)}>
                    {t(OUTCOME_LABEL_KEYS[item.outcome])}
                  </span>
                  <span className={css.itemId}>{item.id}</span>
                </p>
                <p className={css.itemQuestion}>{item.rawQuestion}</p>
                {item.outcome === 'answered'
                  ? <AnswerBody item={item} t={t} />
                  : <Route item={item} t={t} />}
                <Lines title={t('qa.boundaries')} lines={item.boundaries} />
                <Lines title={t('qa.advisories')} lines={item.advisories} />
                <Disclosure summary={t('qa.raw')} lines={rawLines(item, t)} />
              </li>
            ))}
          </ul>
        )}
    </Section>
  )
}

/** One answered item: its answer text when the record carries one, else that it does not. */
function AnswerBody({ item, t }: { item: TaoluQaAnswerItem; t: QaT }) {
  return (
    <>
      {item.answer === null || item.answer === ''
        ? <p className={css.muted}>{t('qa.answer.none')}</p>
        : <p className={css.answer}>{item.answer}</p>}
      {item.answerKind !== null && <p className={css.muted}>{t('qa.answerKind', { kind: item.answerKind })}</p>}
      {item.sourceEntryIds.length === 0
        ? <p className={css.muted}>{t('qa.sources.none')}</p>
        : <p className={css.muted}>{t('qa.sources', { ids: item.sourceEntryIds.join(', ') })}</p>}
      {item.evidence !== null && (
        <p className={css.muted}>
          {t('qa.evidence', { entryId: item.evidence.entryId })}
          {item.evidence.reviewer !== null && ` · ${t('qa.evidence.reviewer', { reviewer: item.evidence.reviewer })}`}
          {item.evidence.reviewedAt !== null && ` · ${item.evidence.reviewedAt}`}
        </p>
      )}
      {item.evidence !== null && item.evidence.sourceRefs.length > 0 && (
        <ul className={css.list}>
          {item.evidence.sourceRefs.map(ref => (
            <li key={`${ref.doc}:${ref.quote}`} className={css.sourceRef}>
              <p className={css.muted}>{ref.doc}</p>
              <p className={css.quote}>{ref.quote}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** One routed item: where it went and why, both stated verbatim or as unstated. */
function Route({ item, t }: { item: TaoluQaAnswerItem; t: QaT }) {
  return (
    <div className={css.route}>
      <p className={css.routeLine}>{t('qa.routeTo', { target: item.routeTo ?? t('qa.unstated') })}</p>
      <p className={css.routeLine}>{t('qa.routeReason', { reason: item.routeReason ?? t('qa.unstated') })}</p>
    </div>
  )
}

/**
 * The retained fields this panel does not show inline, still reachable: the
 * question's background, the source quote, the matched pattern, and the ids the
 * entry was also supported by.
 * @param item - one retained answer item.
 * @param t - the workspace's translate thunk.
 * @returns one labelled line per non-empty field.
 */
function rawLines(item: TaoluQaAnswerItem, t: QaT): readonly string[] {
  const lines: string[] = []
  if (item.background !== '') lines.push(t('qa.raw.background', { text: item.background }))
  if (item.sourceQuote !== '') lines.push(t('qa.raw.sourceQuote', { text: item.sourceQuote }))
  if (item.pattern !== null && item.pattern !== '') lines.push(t('qa.raw.pattern', { text: item.pattern }))
  if (item.supportingEntryIds.length > 0) {
    lines.push(t('qa.raw.supporting', { ids: item.supportingEntryIds.join(', ') }))
  }
  return lines
}

/** Every classification of one classification-only run. */
function TriageItems({ items, t }: { items: readonly TaoluQaTriageItem[]; t: QaT }) {
  return (
    <Section title={t('qa.section.triage', { n: String(items.length) })}>
      {items.length === 0
        ? <p className={css.muted}>{t('qa.items.none')}</p>
        : (
          <ul className={css.list}>
            {items.map(item => (
              <li key={item.id} className={css.item}>
                <p className={css.itemHead}>
                  <span className={css.typeBadge}>{item.type}</span>
                  <span className={css.itemId}>{item.id}</span>
                  <span className={css.muted}>{t('qa.confidence', { value: String(item.confidence) })}</span>
                </p>
                <p className={css.itemQuestion}>{item.rawQuestion}</p>
                <p className={css.text}>{item.nextAction}</p>
                <Lines title={t('qa.checklist')} lines={item.checklist} />
                {item.g !== null && (
                  <div className={css.route}>
                    <p className={css.routeLine}>{t('qa.risk', { level: item.g.riskLevel })}</p>
                    <Lines title={t('qa.presupposed')} lines={item.g.presupposedClaims} />
                    <Lines title={t('qa.fragile')} lines={item.g.fragileSteps} />
                    <Lines title={t('qa.fallback')} lines={item.g.fallbackAdvice} />
                    <p className={css.text}>{item.g.clientMessage}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
    </Section>
  )
}

/**
 * The phenotype reading: the phenotype the service resolved, then its PMIDs.
 *
 * The answer is PMIDs only, so that is all this block shows: the list is the
 * record's own answer and is rendered whole. A lookup the service could not
 * complete settles as a failure and reaches this panel as `latest.error`, whose
 * code and message are stated verbatim — this block invents no code of its own
 * for a list length it cannot explain.
 */
function Phenotype({ reading, t }: { reading: Extract<QaReading, { kind: 'phenotype' }>; t: QaT }) {
  return (
    <Section title={t('qa.section.phenotype')}>
      <p className={css.itemHead}>
        <span className={clsx(css.outcome, reading.record.outcome === 'routed' ? css.routed : css.answered)}>
          {t(OUTCOME_LABEL_KEYS[reading.record.outcome])}
        </span>
      </p>
      <p className={css.text}>
        {reading.phenotype === null || reading.phenotype === ''
          ? t('qa.phenotype.none')
          : t('qa.phenotype', { phenotype: reading.phenotype })}
      </p>
      {reading.record.routeReason !== null && (
        <p className={css.routeLine}>{t('qa.routeReason', { reason: reading.record.routeReason })}</p>
      )}
      {reading.pmids.length === 0
        ? <p className={css.muted}>{t('qa.pmids.none')}</p>
        : (
          <ul className={css.pmids} data-qa-pmids>
            {reading.pmids.map(pmid => <li key={pmid} className={css.pmid}>{pmid}</li>)}
          </ul>
        )}
      <dl className={css.stats}>
        <Stat label={t('qa.detail.total')} value={String(reading.record.detail.total)} />
        <Stat label={t('qa.detail.resolved')} value={String(reading.record.detail.resolved)} />
        <Stat label={t('qa.detail.ambiguous')} value={String(reading.record.detail.ambiguous)} />
        <Stat label={t('qa.detail.notFound')} value={String(reading.record.detail.notFound)} />
      </dl>
      {reading.fieldsTruncated && <p className={css.attention}>{t('qa.truncated')}</p>}
    </Section>
  )
}

/**
 * The knowledge-audit reading: its revision, and the entries it read.
 *
 * This is the one reading that carries a revision, which is why the panel states
 * that fact where the reading does not carry one.
 */
function Audit({ reading, t }: { reading: Extract<QaReading, { kind: 'audit' }>; t: QaT }) {
  return (
    <Section title={t('qa.section.audit', { n: String(reading.entryCount) })}>
      <p className={css.text}>{t('qa.revision', { revision: reading.revision })}</p>
      {reading.entriesTruncated && <p className={css.attention}>{t('qa.audit.truncated')}</p>}
      <ul className={css.list}>
        {reading.record.entries.map(entry => <AuditEntry key={entry.id} entry={entry} t={t} />)}
      </ul>
    </Section>
  )
}

/** One approved knowledge entry, with the fields the service publishes for it. */
function AuditEntry({ entry, t }: { entry: TaoluQaKnowledgeEntry; t: QaT }) {
  return (
    <li className={css.item}>
      <p className={css.itemHead}>
        <span className={css.itemId}>{entry.id}</span>
        <span className={css.muted}>{entry.track}</span>
        <span className={css.muted}>{entry.questionType}</span>
      </p>
      <p className={css.itemQuestion}>{entry.rawQuestion}</p>
      <p className={css.answer}>{entry.approvedAnswer}</p>
      <Lines title={t('qa.boundaries')} lines={entry.boundaries} />
    </li>
  )
}

/** The reading's stated limits, on the caution surface. */
function Limitations({ limitations, t }: { limitations: readonly string[]; t: QaT }) {
  return (
    <Section title={t('qa.section.limitations')}>
      <div className={css.limits}>
        <p className={css.limitsTitle}>{t('qa.section.limitations.title')}</p>
        {limitations.length === 0
          ? <p className={css.muted}>{t('noLimitations')}</p>
          : <ul className={css.list}>{limitations.map(line => <li key={line}>{line}</li>)}</ul>}
      </div>
    </Section>
  )
}

/** One titled list of record lines, omitted entirely when the record carries none. */
function Lines({ title, lines }: { title: string; lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <div className={css.lines}>
      <p className={css.linesTitle}>{title}</p>
      <ul className={css.list}>{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </div>
  )
}

/** Retained text the item keeps but the panel states on request. */
function Disclosure({ summary, lines }: { summary: string; lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <details className={css.disclosure}>
      <summary className={css.disclosureSummary}>{summary}</summary>
      <ul className={css.list}>{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </details>
  )
}

/** One titled block of the reading. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{title}</h3>
      {children}
    </section>
  )
}
