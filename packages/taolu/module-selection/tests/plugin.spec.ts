/**
 * The plugin's three read surfaces over real registries: the prompt section,
 * the skill visibility contribution, and the `/modules` command lifecycle.
 *
 * The Agent here is a real `Session` with a stub Agent identity: this package
 * reads `agent.session` and nothing else about an agent, so a fixture that
 * carries a real session exercises the same code the loop reaches. The full
 * loop over the real Loader composition is the sibling spec's business.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import CommandRuntime, { CommandId } from '@deepseek-ai/dsh-commands'
import { turnBoundaryProjectionDefinition } from '@deepseek-ai/dsh-agent-loop'
import { Session, SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import SystemPrompt, { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import * as ModuleSelection from '../src/index.ts'
import { TAOLU_MODULE_IDS } from '../src/modules.ts'

/** The three skills the fixtures register: two gated, one outside every module. */
const SKILLS = ['gbd', 'literature', 'nhanes'] as const

/** One hand-built composition of the registries this plugin contributes to. */
interface Harness {
  readonly ctx: Context
  readonly agent: Agent
  readonly session: Session
}

/** Mount the plugin over real registries, with one real Session to key it by. */
async function harness(): Promise<Harness> {
  const ctx = new Context()
  await ctx.plugin(SessionProjectionRegistry, undefined)
  ctx.sessionProjections.register(turnBoundaryProjectionDefinition)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(SkillRegistry, {})
  await ctx.plugin(CommandRuntime)
  for (const skill of SKILLS) {
    ctx.skills.register({ name: skill, description: `${skill} description`, source: 'runtime', content: `${skill} body.` })
  }
  await ctx.plugin(ModuleSelection)
  const session = Session.create(SessionId('module-selection-unit'))
  const agent = { id: SessionId('module-selection-unit'), session } as unknown as Agent
  return { ctx, agent, session }
}

/** The rendered system prompt for one agent, or for an agentless caller. */
async function promptOf(ctx: Context, agent?: Agent): Promise<string> {
  return renderPrompt(await ctx.systemPrompt.assemble(agent === undefined ? {} : { agent }))
}

/** The visible skill names for one caller, in registry order. */
async function visible(ctx: Context, agent?: Agent): Promise<string[]> {
  const skills = await ctx.skills.list(agent === undefined ? {} : { agent })
  return skills.map(skill => skill.name)
}

/** Drive one `/modules` line through the real command runtime. */
async function runModules(ctx: Context, agent: Agent, line: string) {
  return await ctx.commands.execute(agent, line, [], new AbortController().signal)
}

/** Flush a pending selection through the real pre-step waterfall. */
async function preStep(ctx: Context, agent: Agent): Promise<void> {
  await ctx.waterfall(
    'agent/pre-step',
    { agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
  )
}

/** Every `taolu/modules` payload in one session log, in log order. */
function loggedSelections(session: Session): string[][] {
  return session.snapshotEvents()
    .filter((event): event is SessionEvent<'taolu/modules'> => event.type === 'taolu/modules')
    .map(event => [...event.data.modules])
}

describe('the taolu:modules prompt section', () => {
  it('contributes nothing while every module is selected', async () => {
    const { ctx, agent } = await harness()

    expect(await promptOf(ctx, agent)).not.toContain('This session is scoped to the research modules')
  })

  it('states the scope once a selection narrows it, and states it again after /modules all', async () => {
    const { ctx, agent } = await harness()

    await runModules(ctx, agent, '/modules gbd,mr')
    const narrowed = await promptOf(ctx, agent)
    expect(narrowed).toContain('- GBD 数据库 (gbd): knowledge source 部署 GBD 分类工作簿 + PubMed; skills gbd; tools taolu_gbd_feasibility.')
    expect(narrowed).toContain('- 孟德尔随机化 (mr): knowledge source 候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR）; skills mr; tools taolu_mr_catalog_search.')
    expect(narrowed).not.toContain('(literature)')

    await runModules(ctx, agent, '/modules all')
    expect(await promptOf(ctx, agent)).not.toContain('This session is scoped to the research modules')
  })

  it('states the scope a session starts with after a narrowed log is restored', async () => {
    const { ctx, agent, session } = await harness()

    // A resumed session carries the selection in its log, not in this process.
    session.append('taolu/modules', { modules: ['qa'] })

    expect(await promptOf(ctx, agent)).toContain('- 方案答疑 (qa):')
  })

  it('leaves a caller without an agent unconstrained', async () => {
    const { ctx } = await harness()

    expect(await promptOf(ctx)).not.toContain('This session is scoped to the research modules')
  })
})

describe('the skill visibility contribution', () => {
  it('permits every skill while every module is selected', async () => {
    const { ctx, agent } = await harness()

    expect(await visible(ctx, agent)).toEqual(['gbd', 'literature', 'nhanes'])
  })

  it('hides a mapped skill whose module is not selected, and keeps an unmapped one', async () => {
    const { ctx, agent } = await harness()

    await runModules(ctx, agent, '/modules gbd')

    expect(await visible(ctx, agent)).toEqual(['gbd', 'nhanes'])
    expect(await ctx.skills.get('literature', { agent })).toBeUndefined()
    expect((await ctx.skills.get('gbd', { agent }))?.content).toBe('gbd body.')
  })

  it('gates every skill of a multi-skill module from one selection', async () => {
    const { ctx, agent } = await harness()
    ctx.skills.register({ name: 'scheme-qa-workflow', description: 'pipeline', source: 'runtime', content: 'body.' })
    ctx.skills.register({ name: 'intent-triage', description: 'triage', source: 'runtime', content: 'body.' })

    await runModules(ctx, agent, '/modules bibliometrics')

    expect(await visible(ctx, agent)).toEqual(['literature', 'nhanes'])
    expect(await ctx.skills.get('scheme-qa-workflow', { agent })).toBeUndefined()
    expect(await ctx.skills.get('gbd', { agent })).toBeUndefined()
  })

  it('admits a caller with no agent, whatever the selection says', async () => {
    const { ctx, agent } = await harness()

    await runModules(ctx, agent, '/modules gbd')

    expect(await visible(ctx)).toEqual(['gbd', 'literature', 'nhanes'])
    expect((await ctx.skills.get('literature'))?.content).toBe('literature body.')
  })

  it('follows a selection change on the next read rather than caching it', async () => {
    const { ctx, agent } = await harness()

    await runModules(ctx, agent, '/modules gbd')
    expect(await visible(ctx, agent)).toEqual(['gbd', 'nhanes'])

    await runModules(ctx, agent, '/modules all')
    expect(await visible(ctx, agent)).toEqual(['gbd', 'literature', 'nhanes'])
  })

  it('is removed with the plugin fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionProjectionRegistry, undefined)
    ctx.sessionProjections.register(turnBoundaryProjectionDefinition)
    await ctx.plugin(SystemPrompt, {})
    await ctx.plugin(SkillRegistry, {})
    await ctx.plugin(CommandRuntime)
    ctx.skills.register({ name: 'gbd', description: 'gbd', source: 'runtime', content: 'body.' })
    ctx.skills.register({ name: 'literature', description: 'literature', source: 'runtime', content: 'body.' })
    const fiber = await ctx.plugin(ModuleSelection)
    const session = Session.create(SessionId('module-selection-disposed'))
    const agent = { id: SessionId('module-selection-disposed'), session } as unknown as Agent
    await runModules(ctx, agent, '/modules gbd')
    expect(await visible(ctx, agent)).toEqual(['gbd'])

    await fiber.dispose()

    expect(await visible(ctx, agent)).toEqual(['gbd', 'literature'])
    expect(ctx.sessionProjections.snapshot(session).values.taoluModules).toBeUndefined()
    expect(await promptOf(ctx, agent)).not.toContain('This session is scoped to the research modules')
  })
})

describe('the /modules command', () => {
  it('registers one command whose identity and hint the client keys on', async () => {
    const { ctx, agent } = await harness()

    expect(ctx.commands.list(agent)).toEqual([{
      definitionId: '@deepseek-ai/dsh-taolu-module-selection',
      name: 'modules',
      description: 'Choose which research modules this session covers',
      input: { hint: '<all|id,id,…>' },
    }])
  })

  it('commits between turns, where no pre-step will follow', async () => {
    const { ctx, agent, session } = await harness()

    const execution = await runModules(ctx, agent, '/modules gbd')

    expect(execution?.result).toEqual({ kind: 'success', text: 'Scoped this session to gbd.' })
    expect(loggedSelections(session)).toEqual([['gbd']])
    expect(ctx.sessionProjections.snapshot(session).values.taoluModules).toEqual({ modules: ['gbd'], pending: false })
  })

  it('queues inside an open turn and records the selection at the next accepted pre-step', async () => {
    const { ctx, agent, session } = await harness()
    session.append('turn/start', { turn: 1 })

    const execution = await runModules(ctx, agent, '/modules gbd,mr')

    expect(execution?.result).toEqual({
      kind: 'success',
      text: 'Scoping this session to gbd, mr (applies from the next step).',
    })
    expect(loggedSelections(session)).toEqual([])
    // The submitted selection is already what the next assembly is governed by.
    expect(await promptOf(ctx, agent)).toContain('- GBD 数据库 (gbd):')
    expect(await visible(ctx, agent)).toEqual(['gbd', 'nhanes'])

    await preStep(ctx, agent)

    expect(loggedSelections(session)).toEqual([['gbd', 'mr']])
  })

  it('reports the selection it already has as unchanged, and cancels a pending opposite', async () => {
    const { ctx, agent, session } = await harness()

    expect((await runModules(ctx, agent, '/modules gbd'))?.result)
      .toEqual({ kind: 'success', text: 'Scoped this session to gbd.' })
    expect((await runModules(ctx, agent, '/modules gbd'))?.result)
      .toEqual({ kind: 'success', text: 'Already scoped to gbd.' })

    session.append('turn/start', { turn: 1 })
    expect((await runModules(ctx, agent, '/modules mr'))?.result)
      .toEqual({ kind: 'success', text: 'Scoping this session to mr (applies from the next step).' })
    // Back to the logged set while the opposite selection is still pending.
    expect((await runModules(ctx, agent, '/modules gbd'))?.result)
      .toEqual({ kind: 'success', text: 'Already scoped to gbd.' })

    await preStep(ctx, agent)

    expect(loggedSelections(session)).toEqual([['gbd']])
    expect(ctx.sessionProjections.snapshot(session).values.taoluModules).toEqual({ modules: ['gbd'], pending: false })
  })

  it('names every module for `all`', async () => {
    const { ctx, agent, session } = await harness()
    await runModules(ctx, agent, '/modules gbd')

    expect((await runModules(ctx, agent, '/modules all'))?.result)
      .toEqual({ kind: 'success', text: 'Scoped this session to every module.' })
    expect(loggedSelections(session)).toEqual([['gbd'], [...TAOLU_MODULE_IDS]])
  })

  it('refuses an unknown id through the command result, changing nothing', async () => {
    const { ctx, agent, session } = await harness()

    const execution = await runModules(ctx, agent, '/modules nhanes')

    expect(execution?.result.kind).toBe('error')
    expect(execution?.result.kind === 'error' && execution.result.text).toContain('"nhanes" is not a module id')
    expect(loggedSelections(session)).toEqual([])
    expect(ctx.sessionProjections.snapshot(session).values.taoluModules)
      .toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('refuses an empty argument through the command result', async () => {
    const { ctx, agent } = await harness()

    const execution = await runModules(ctx, agent, '/modules')

    expect(execution?.result.kind).toBe('error')
    expect(execution?.result.kind === 'error' && execution.result.text).toContain('No module id was given.')
  })

  it('appends one log-only event that carries no envelope marker', async () => {
    const { ctx, agent, session } = await harness()

    await runModules(ctx, agent, '/modules gbd')

    const event = session.snapshotEvents().find(candidate => candidate.type === 'taolu/modules')
    expect(event?.data).toEqual({ modules: ['gbd'] })
    expect(event?.ignorable).toBeUndefined()
    expect(session.surface.nodes).not.toContain(event?.seq)
  })

  it('leaves a session whose log carries no selection at the full set', async () => {
    const { ctx, session } = await harness()
    session.append('command/run', { commandId: CommandId('cmd-other'), name: 'plan', args: 'on', source: { kind: 'user' } })

    expect(ctx.sessionProjections.snapshot(session).values.taoluModules)
      .toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })
})
