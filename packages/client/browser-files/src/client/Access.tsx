/** Separate read/write authorization controls and exact one-use browser-operation review. */
import { useEffect, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { BrowserFileGrant, BrowserFileGrantId, BrowserFileMode, BrowserFileRequestId } from '../types.ts'
import type { LocalFilesView, LocalFileReview } from './store.ts'
import type {} from './locales.ts'
import css from './Access.module.css'

/** Framework-bound source plus this session's authorization operations. */
export interface LocalFilesInjected {
  readonly hooks: { readonly localFiles: ObservableSnapshot<LocalFilesView> }
  readonly supported: boolean
  authorize(mode: BrowserFileMode): Promise<BrowserFileGrant | undefined>
  /** Pick one local folder, authorize it (read + write), and create its browser Workspace. */
  authorizeWorkspace(): Promise<WorkspaceView | undefined>
  revoke(id: BrowserFileGrantId): Promise<void>
  decide(id: BrowserFileRequestId, approved: boolean): Promise<void>
  leave(): void
}
/** Derived component props, without filesystem handles or transport objects. */
export type LocalFilesAccessProps = PropsRuntime<'conversation.input.dock'> & InjectFace<LocalFilesInjected> & PropsLocale<'browserFiles'>

type ReviewProps = Pick<LocalFilesAccessProps, 'decide' | 'revoke' | 't'> & { readonly review: LocalFileReview }
/** Show the exact target and full text before accepting one operation. */
function OperationReview({ review, decide, revoke, t }: ReviewProps) {
  const [acknowledged, setAcknowledged] = useState(false)
  const { request, exportName, busy } = review
  const operation = request.operation
  const write = operation.kind === 'write' || operation.kind === 'workspaceWrite'
  const deny = (): void => { if (!busy) void decide(request.id, false) }
  return (
    <Modal open onClose={deny} title={t('reviewTitle')} closeLabel={t('close')}
      className={css.dialog ?? ''}
      footer={<><Button variant="ghost" onClick={() => { void revoke(request.grant.id) }}>{t('revoke')}</Button><Button variant="outline" onClick={deny} disabled={busy}>{t('cancel')}</Button><Button disabled={!acknowledged || busy} onClick={() => { void decide(request.id, true) }}>{busy ? t('busy') : t('confirm')}</Button></>}
    >
      <p>{t(write ? 'reviewWrite' : operation.kind === 'read' ? 'reviewRead' : 'reviewList')}</p>
      <dl className={css.details}>
        <dt>{t('folder')}</dt><dd>{request.grant.label}</dd>
        <dt>{t('target')}</dt><dd>{write ? exportName : operation.path || t('root')}</dd>
      </dl>
      {operation.kind === 'read' && <p>{t('range', { offset: String(operation.offset), length: String(operation.length), encoding: operation.encoding })}</p>}
      <p className={css.warning}>{t(write ? 'writeWarning' : 'readWarning')}</p>
      {write && <><h3>{t('writePreview')}</h3><pre className={css.preview}>{operation.text}</pre></>}
      <label className={css.acknowledgement}><input type="checkbox" checked={acknowledged} disabled={busy} onChange={(event) => { setAcknowledged(event.currentTarget.checked) }} />{t('acknowledge')}</label>
    </Modal>
  )
}

/**
 * Render local read/write entry points beside the composer; choosing a folder never sends a message.
 * @param props - Session hooks, private viewing source, actions, and localized copy.
 * @returns Two separate authorization buttons, grant management, and a pending owner review.
 */
export function LocalFilesAccess({ sessionId, useLocalFiles, useInput, inputActions, supported, authorize, authorizeWorkspace, revoke, decide, leave, t }: LocalFilesAccessProps) {
  const state = useLocalFiles(view => view)
  const input = useInput(view => ({ draft: view.draft, phase: view.phase }))
  const [manage, setManage] = useState(false)
  const [picking, setPicking] = useState<BrowserFileMode | null>(null)
  const [workspaceBusy, setWorkspaceBusy] = useState(false)
  const [workspaceDone, setWorkspaceDone] = useState<string | null>(null)
  const [draftBusy, setDraftBusy] = useState(false)
  const grants = state.grants.filter(grant => grant.sessionId === sessionId)
  const review = state.reviews.find(item => item.request.grant.sessionId === sessionId)
  useEffect(() => () => { leave() }, [leave])
  const choose = (mode: BrowserFileMode): void => {
    if (picking !== null) return
    setPicking(mode)
    void authorize(mode).then((grant) => { if (grant !== undefined) setManage(true) }).finally(() => { setPicking(null) })
  }
  const chooseWorkspace = (): void => {
    if (workspaceBusy || picking !== null) return
    setWorkspaceBusy(true)
    setWorkspaceDone(null)
    void authorizeWorkspace().then((workspace) => { if (workspace !== undefined) setWorkspaceDone(workspace.title) }).finally(() => { setWorkspaceBusy(false) })
  }
  const addDraft = (grant: BrowserFileGrant): void => {
    if (input.phase !== 'plain') { setDraftBusy(true); return }
    const text = t(grant.mode === 'read' ? 'draftRead' : 'draftWrite', { label: grant.label, id: grant.id })
    inputActions.setDraft(input.draft === '' ? text : `${input.draft}\n\n${text}`)
    setManage(false)
    setDraftBusy(false)
  }
  return (
    <div className={css.actions}>
      <Button variant="toolbar" disabled={!supported || picking !== null} title={t(supported ? 'accessHint' : 'unsupported')} onClick={() => { choose('read') }}>{picking === 'read' ? t('busy') : t('read')}</Button>
      <Button variant="toolbar" disabled={!supported || picking !== null} title={t(supported ? 'accessHint' : 'unsupported')} onClick={() => { choose('write') }}>{picking === 'write' ? t('busy') : t('write')}</Button>
      <Button variant="toolbar" disabled={!supported || workspaceBusy || picking !== null} title={t(supported ? 'workspaceHint' : 'unsupported')} onClick={chooseWorkspace}>{workspaceBusy ? t('busy') : t('workspace')}</Button>
      <Button variant="toolbar" onClick={() => { setManage(true) }}>{grants.length > 0 ? t('manageCount', { count: String(grants.length) }) : t('manage')}</Button>
      <Modal open={manage && review === undefined} onClose={() => { setManage(false) }} title={t('title')} closeLabel={t('close')} description={t('description')} className={css.dialog ?? ''}>
        <p className={css.warning}>{t('privacy')}</p>
        <p>{t('lifetime')}</p><p>{t('writeLimit')}</p>
        {!supported && <p role="alert">{t('unsupported')}</p>}
        {grants.length === 0 && <p>{t('empty')}</p>}
        <div className={css.grants}>{grants.map(grant => <div key={grant.id} className={css.grant}>
          <div><strong>{grant.label}</strong><span className={css.mode}>{t(grant.mode === 'read' ? 'readMode' : 'writeMode')}</span></div>
          <div className={css.grantActions}><Button variant="outline" onClick={() => { addDraft(grant) }}>{t('addDraft')}</Button><Button variant="ghost" onClick={() => { void revoke(grant.id) }}>{t('revoke')}</Button></div>
        </div>)}</div>
        {draftBusy && <p role="alert">{t('draftBusy')}</p>}
        {workspaceDone !== null && <p role="status">{t('workspaceDone', { title: workspaceDone })}</p>}
        {state.errorCode !== null && <p role="alert">{t('error', { code: state.errorCode })}</p>}
        {state.lastExport?.sessionId === sessionId && <p role="status">{t('exportDone', { name: state.lastExport.name, bytes: String(state.lastExport.bytes) })}</p>}
      </Modal>
      {review !== undefined && <OperationReview key={review.request.id} review={review} decide={decide} revoke={revoke} t={t} />}
    </div>
  )
}
