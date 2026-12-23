import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { TAOLU_SCHEME_DRAFT_TOOL_NAME } from './constants.ts'
import { SchemeTaskError } from './errors.ts'
import type { RunId, SchemeDraft, SchemeTaskCancelRequest, SchemeTaskCancelValue, SchemeTaskProposeRequest, SchemeTaskSelectRequest, SchemeTaskSelectValue, SchemeTaskStartRequest, SchemeTaskStartValue, SchemeTaskState, SchemeTemplateCatalog } from './types.ts'
import { REVISION_CEILING, WIRE_BOUNDS } from './wire.ts'

declare module '@deepseek-ai/cordis' { interface Context { taoluSchemeTask: TaoluSchemeTaskService } }

/** Validate a draft against real manifest ids and slot names before recording it.
 * @param catalog - Host-loaded manifest entries.
 * @param input - Template, human values, and recommendation.
 * @param source - Whether the AI tool or a person submitted the draft.
 * @returns A detached draft safe to record.
 * @throws {SchemeTaskError} For an unknown template or slot, or an over-bound value.
 */
export function validateSchemeDraft(catalog: SchemeTemplateCatalog, input: { templateId: string; values: Record<string, string>; rationale: string }, source: SchemeDraft['source']): SchemeDraft {
  const entry = catalog.find(item => item.id === input.templateId)
  if (entry === undefined) throw new SchemeTaskError('scheme-task/invalid-input', '模板不在已配置的清单中')
  const slots = new Set([...entry.curlyVars, ...entry.userMarkers])
  for (const key of Object.keys(input.values)) if (!slots.has(key)) throw new SchemeTaskError('scheme-task/invalid-input', `模板 ${entry.id} 不含参数 ${key}`)
  if (input.templateId.trim() === '' || input.templateId.length > WIRE_BOUNDS.templateId || input.rationale.length > WIRE_BOUNDS.rationale) throw new SchemeTaskError('scheme-task/invalid-input', '模板信息超过协议上限')
  for (const value of Object.values(input.values)) if (value.length > WIRE_BOUNDS.value) throw new SchemeTaskError('scheme-task/invalid-input', '参数值超过协议上限')
  return { templateId: input.templateId, values: { ...input.values }, rationale: input.rationale, source }
}

/** Host-owned draft commands and one shared in-process operation for the agent tool. */
export class TaoluSchemeTaskService extends TypertRemoteService {
  static inject = ['agents', 'sessions', 'sessionProjections'] as const
  /** Host-owned manifest; callers cannot substitute their own catalog. */
  readonly catalog: SchemeTemplateCatalog
  /** @param ctx - Host context. @param options - Loaded template catalog. */
  constructor(ctx: Context, options: { catalog: SchemeTemplateCatalog }) { super(ctx, 'taoluSchemeTask'); this.catalog = options.catalog }
  private stateOf(session: Session): SchemeTaskState {
    const state = this.ctx.sessionProjections.stateOf(session, 'taoluSchemeTask')
    if (state === undefined) throw new Error('taolu-scheme-task requires the taoluSchemeTask session projection')
    return state
  }
  private requireSession(id: Session['id']): Session {
    const session = this.ctx.sessions.get(id)
    if (session === undefined) throw new SchemeTaskError('scheme-task/unknown-run', '会话不在活动会话中，请重新打开')
    return session
  }
  /** Flush after the event commit; a response is never an unrecorded optimistic draft. */
  private async record(session: Session, draft: SchemeDraft): Promise<SchemeTaskSelectValue> {
    session.append('taolu/scheme-task/drafted', { draft })
    await this.ctx.sessions.flush(session)
    return { draft }
  }
  /** Record a human template selection and its edited values.
   * @param request - Target Session, manifest template, and complete human-value map.
   * @returns The committed draft.
   */
  @Remote async selectTemplate(request: SchemeTaskSelectRequest): Promise<SchemeTaskSelectValue> {
    return this.record(this.requireSession(request.sessionId), validateSchemeDraft(this.catalog, { ...request, rationale: '' }, 'human'))
  }
  /** Validate and record an AI proposal without generating a document.
   * @param request - Target Session and proposed template values.
   * @returns The committed draft.
   */
  async proposeDraft(request: SchemeTaskProposeRequest): Promise<SchemeTaskSelectValue> {
    return this.record(this.requireSession(request.sessionId), validateSchemeDraft(this.catalog, request, 'ai'))
  }
  /** Start a conversational template recommendation.
   * @param request - Requirement and observed revision.
   * @returns The new requirement revision and run identity.
   */
  @Remote async startMatch(request: SchemeTaskStartRequest): Promise<SchemeTaskStartValue> {
    const session = this.requireSession(request.sessionId)
    const state = this.stateOf(session)
    const requirement = request.requirement.trim()
    if (requirement === '' || requirement.length > WIRE_BOUNDS.requirement) throw new SchemeTaskError('scheme-task/invalid-input', '需求为空或超过长度上限')
    if (request.expectedRevision !== state.revision || state.revision >= REVISION_CEILING) throw new SchemeTaskError('scheme-task/revision-stale', '需求版本已变化，请刷新后重试')
    const agent = this.ctx.agents.get(request.sessionId)
    if (agent === undefined || agent.status === 'running') throw new SchemeTaskError('scheme-task/invalid-input', '请等待当前对话结束后再发起')
    const runId = brandString<RunId>(`run-${randomUUID()}`)
    if (state.currentRun?.status === 'active') session.append('taolu/scheme-task/cancelled', { runId: state.currentRun.runId, inputRevision: state.currentRun.revision, reason: 'superseded' })
    session.append('taolu/scheme-task/started', { inputRevision: state.revision + 1, runId, requirement })
    await this.ctx.sessions.flush(session)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: [`方案设计需求：${requirement}`, '', '请读取实际模板清单，选择最符合需求的模板。只依据本需求和对话已确认的事实填写参数；缺少关键参数时先在对话中询问。', `确定后调用 ${TAOLU_SCHEME_DRAFT_TOOL_NAME}，同步模板和已确认参数到方案设计页面；不要调用文献计量工具替代表型库查重，不要自行生成 docx，等待人工确认。`].join('\n') }], source: { kind: 'plugin', plugin: 'taolu-scheme-task', form: 'notice', summary: 'AI 推荐方案模板' } }))
    return { revision: state.revision + 1, runId }
  }
  /** Cancel an active request, leaving recorded drafts intact.
   * @param request - Active run and observed revision.
   * @returns The closed run identity and revision.
   */
  @Remote async cancel(request: SchemeTaskCancelRequest): Promise<SchemeTaskCancelValue> {
    const session = this.requireSession(request.sessionId)
    const state = this.stateOf(session)
    if (request.expectedRevision !== state.revision) throw new SchemeTaskError('scheme-task/revision-stale', '需求版本已变化')
    const run = state.currentRun
    if (run === null || run.runId !== request.runId || run.status !== 'active') throw new SchemeTaskError('scheme-task/unknown-run', '请求已结束')
    session.append('taolu/scheme-task/cancelled', { runId: run.runId, inputRevision: run.revision, reason: 'manual' })
    this.ctx.agents.get(request.sessionId)?.cancel({ kind: 'user' }, { keepInbox: true })
    await this.ctx.sessions.flush(session)
    return { revision: run.revision, runId: run.runId }
  }
}
