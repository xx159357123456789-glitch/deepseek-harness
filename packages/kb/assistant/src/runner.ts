import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import { installModelSelection, type ModelSelectionRef } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { SessionQueryError } from '@deepseek-ai/dsh-session-query'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type Session, type SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { KbMemoryStore } from '@deepseek-ai/dsh-kb-memory'
import { applyKbTools, KB_STORE_SERVICE } from './tools.ts'
import { KB_ASSISTANT_RULES, KB_RULES_SECTION_NAME } from './rules.ts'
import { todayReport, formatTodayReport } from './knowledge.ts'
import { KB_STARTUP_SERVICE, type KbStartupValues } from './startup.ts'

/**
 * The KB assistant runner (M3 task C): it attaches the user's session through
 * the framework's create-or-adopt seam — a persisted session is resumed, an
 * unknown id creates one — so the same user keeps one conversation across
 * question rounds and process restarts. Knowledge reaches the model through
 * the registered kb_* tools; the rules section fixes the external-data and
 * memory treatment before any content exists.
 *
 * After the agent goes idle, the runner appends a durable same-day knowledge
 * snapshot via `agent.inject` so the next model request sees today's records
 * without a tool call, flushes the session, prints the final assistant text,
 * and exits.
 * @module runner
 */

/** Stable Cordis plugin name. */
export const name = 'kb-assistant'

/** Core services required before the turn can start. */
export const inject = ['agentDefaultModel', 'agents', 'sessions', 'sessionQuery', 'sessionPersistence', 'systemPrompt', 'tools']

/** Plugin config. */
export interface Config {
  /** The KB data root (SQLite + snapshots). */
  dataRoot: string
  /** The persisted session id this profile attaches to (stable across restarts). */
  sessionId: string
  /** The workspace directory recorded for the session (must match across restarts). */
  workspaceDir: string
  /** Whether the runner appends the same-day knowledge snapshot before the first step. */
  injectTodaySnapshot: boolean
}

export const Config: z<Config> = z.object({
  dataRoot: z.string().required(),
  sessionId: z.string().default('kb-session-local'),
  workspaceDir: z.string().default(process.cwd()),
  injectTodaySnapshot: z.boolean().default(true),
})

/** Aggregate the last assistant text and turn outcome in one owned interval. */
function summarize(session: Session, firstSeq: SessionLogOffset): { text: string; reason: string | undefined } {
  let started = false
  let text = ''
  let reason: string | undefined
  const length = session.seq
  for (let seq = firstSeq; seq < length; seq++) {
    // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
    const event = session.eventAt(SessionSeq(seq))
    if (event === undefined) continue
    if (event.type === 'turn/start') {
      started = true
      continue
    }
    if (!started) continue
    if (event.type === 'assistant/message') {
      const joined = event.data.message.content
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('')
      if (joined !== '') text = joined
    }
    if (event.type === 'turn/end') reason = event.data.reason.kind
  }
  return { text, reason }
}

/**
 * Attach the user's session: create-or-adopt through the framework seams.
 * A live agent on the id is adopted as-is; a persisted session resumes; an
 * unknown id creates a session with the configured workspace. The cwd match
 * follows the shipped session-controller contract — a persisted session from
 * a different workspace is a conflict, not a silent re-creation.
 */
export async function ensureKbAgent(
  ctx: Context,
  config: { sessionId: string; workspaceDir: string },
  selection: { provider: string; model: string },
): Promise<Agent> {
  const agents = ctx.get('agents')
  const sessionId = brandString<SessionId>(config.sessionId)
  const live = ctx.agents.get(sessionId)
  if (live !== undefined) return live
  if (agents === undefined) throw new Error('kb runner: the agents service is not mounted')
  const setup = (agentCtx: Context): void => {
    const selected: ModelSelectionRef = { current: selection, assembled: undefined }
    installModelSelection(agentCtx, selected)
  }
  try {
    using observation = await ctx.sessionQuery.observeSession(sessionId)
    if (observation.header.cwd !== undefined && observation.header.cwd !== config.workspaceDir) {
      throw new Error(
        `kb runner: session ${config.sessionId} persists workspace ${observation.header.cwd} but this run runs in ${config.workspaceDir}`,
      )
    }
    return (await agents.resume({
      resumeSessionId: sessionId,
      agentOptions: selection,
      setup,
    })).agent
  } catch (error: unknown) {
    if (!(error instanceof SessionQueryError && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND')) throw error
  }
  return (await agents.create({
    sessionId,
    meta: { cwd: config.workspaceDir },
    agentOptions: selection,
    setup,
  })).agent
}

/**
 * Mount the runner: register tools + rules, await the full application, then
 * drive one question through the attached session and exit.
 * @param ctx - context carrying the core services and the launcher exit.
 * @param config - validated runner config.
 */
export function apply(ctx: Context, config: Config): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) {
    throw new Error('kb-assistant: the launcher must provide ctx.appExit before the tree mounts')
  }
  const startup = ctx.get(KB_STARTUP_SERVICE) as KbStartupValues | undefined

  // Register the KB store service and tools at mount time (scoped to this
  // plugin's fiber; disposing the tree unregisters them).
  applyKbTools(ctx, config.dataRoot)
  ctx.systemPrompt.section({
    name: KB_RULES_SECTION_NAME,
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    text: KB_ASSISTANT_RULES,
  })

  if (startup === undefined) return // --help or a rejected command: nothing to run

  void run(ctx, config, startup, exit).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`dsh: ${message}\n`)
    exit(1)
  })
}

async function run(
  ctx: Context,
  config: Config,
  startup: KbStartupValues,
  exit: (code: number) => void,
): Promise<void> {
  // Loader siblings mount concurrently. Await the complete application before
  // creating an Agent so its scoped tools and adapters are not half-composed.
  await ctx.get('loader')?.await()
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  if (defaultModel === undefined || sessions === undefined) return
  const selection = defaultModel.currentSelection()

  const agent = await ensureKbAgent(ctx, config, selection)
  await agent.whenIdle()
  const firstSeq = agent.session.seq

  if (config.injectTodaySnapshot) {
    const store = ctx.get(KB_STORE_SERVICE)
    if (store !== undefined) {
      const report = todayReport(store, startup.date)
      agent.inject(createUserMessage({
        content: [{ type: 'text', text: `【当日知识库快照（工具 kb_today 的同源数据，供参考；细节仍可用 kb_search / kb_today 查询）】\n${formatTodayReport(report)}` }],
        source: { kind: 'plugin', plugin: 'kb-assistant' },
      }))
      // Active memories ride the same injection path: small, stable, user-owned
      // context the very next model request must respect (preference A→B takes
      // effect on the next answer without waiting for a kb_memory_list call).
      const memory = new KbMemoryStore(store.database)
      agent.inject(createUserMessage({
        content: [{ type: 'text', text: `【当前生效的个人记忆（回答前必须遵守其中的偏好与更正；来源标注见各条）】\n${memory.formatActiveMemories()}` }],
        source: { kind: 'plugin', plugin: 'kb-assistant' },
      }))
    }
  }

  agent.followup(createUserMessage({
    content: [{ type: 'text', text: startup.question }],
    source: { kind: 'user' },
  }))
  await agent.whenIdle()
  await sessions.flush(agent.session)
  const outcome = summarize(agent.session, firstSeq)
  process.stdout.write(outcome.text + '\n')
  exit(outcome.reason === 'completed' || outcome.reason === undefined ? 0 : 1)
}
