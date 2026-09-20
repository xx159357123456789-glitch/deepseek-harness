/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it beside the real
 * session, projection, prompt, tool, agent, command, and skill registries, and
 * a scripted model drives one full turn under the scope a `/modules` command
 * selected.
 *
 * Everything here is the product's own machinery except the model: the command
 * runtime writes the real `command/run`/`command/done` pair, the projection
 * folds the real log, the prompt section reaches the request the model actually
 * receives, and the skill catalog and loader are the shipped ones. The text the
 * model sees is asserted verbatim, because that is the surface this capability
 * exists to change.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import LlmRuntime, { createUserMessage, ToolCallId, type Message } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as ToolSkill from '@deepseek-ai/dsh-tool-skill'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as ModuleSelection from '../src/index.ts'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

/** The skills this composition contributes: two gated, one outside every module. */
const SKILLS = ['gbd', 'literature', 'nhanes'] as const

/** The exact scope row this spec pins on the model-facing section. */
const GBD_ROW = '- GBD 数据库 (gbd): knowledge source 部署 GBD 分类工作簿 + PubMed; '
  + 'skills gbd; tools taolu_gbd_feasibility.'

let roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount the package-owned composition through the vendored Loader.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-module-selection-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-llm'",
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-agent'",
    "- name: '@deepseek-ai/dsh-agent-loop'",
    '  config:',
    '    agents: []',
    "- name: '@deepseek-ai/dsh-commands'",
    "- name: '@deepseek-ai/dsh-skill'",
    "- name: '@deepseek-ai/dsh-tool-skill'",
    "- name: '@deepseek-ai/dsh-taolu-module-selection'",
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-llm', LlmRuntime],
    ['@deepseek-ai/dsh-session', SessionStore],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-agent', AgentRegistry],
    ['@deepseek-ai/dsh-agent-loop', AgentLoop],
    ['@deepseek-ai/dsh-commands', CommandRuntime],
    ['@deepseek-ai/dsh-skill', SkillRegistry],
    ['@deepseek-ai/dsh-tool-skill', ToolSkill],
    ['@deepseek-ai/dsh-taolu-module-selection', ModuleSelection],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

/** Resolve once one agent's next turn settles. */
function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

/** Join the text blocks of one message. */
function textOf(message: Message | undefined): string {
  if (message === undefined) return ''
  return message.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

/** Send one user message and wait for the turn it starts. */
async function turn(ctx: Context, agent: Agent, text: string): Promise<void> {
  const idle = waitForIdle(ctx, agent)
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await idle
}

/** Every published skill catalog's entry names, in publication order. */
function catalogPublications(agent: Agent): string[][] {
  return agent.session.snapshotEvents().flatMap(event => event.type === 'user/message' && event.data.source.kind === 'skill-catalog'
    ? [event.data.source.entries.map(entry => entry.name)]
    : [])
}

describe('real Loader composition', () => {
  it('mounts the row and activates the scope, the projection, and the command', async () => {
    const loaded = await loadComposition()

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    const agent = await loaded.agentLoop.create(SessionId('scope-composed'), { provider: 'mock', model: 'mock' })
    expect(loaded.commands.find(agent, 'modules')?.definitionId).toBe('@deepseek-ai/dsh-taolu-module-selection')
    expect(loaded.sessionProjections.snapshot(agent.session).values.taoluModules).toMatchObject({ pending: false })
  })

  it('scopes the session from /modules, and the next request and catalog follow', async () => {
    const loaded = await loadComposition()
    const adapter = new MockAdapter([textResponse('first answer'), textResponse('second answer')])
    loaded.llm.registerAdapter(['mock'], adapter)
    for (const name of SKILLS) {
      loaded.skills.register({
        name,
        description: `${name} description`,
        source: 'runtime',
        content: `${name} body.`,
      })
    }
    const agent = await loaded.agentLoop.create(SessionId('scope-driven'), { provider: 'mock', model: 'mock' })

    await turn(loaded, agent, 'start')
    expect(catalogPublications(agent)).toEqual([[...SKILLS]])
    expect(textOf(adapter.requests[0]?.messages[0])).not.toContain('This session is scoped to the research modules')

    const execution = await loaded.commands.execute(agent, '/modules gbd', [], new AbortController().signal)
    expect(execution?.result).toEqual({ kind: 'success', text: 'Scoped this session to gbd.' })

    await turn(loaded, agent, 'again')

    // The log carries the scope as one whole-value replace.
    const selections = agent.session.snapshotEvents()
      .filter(event => event.type === 'taolu/modules')
      .map(event => event.type === 'taolu/modules' && [...event.data.modules])
    expect(selections).toEqual([['gbd']])
    expect(loaded.sessionProjections.snapshot(agent.session).values.taoluModules)
      .toEqual({ modules: ['gbd'], pending: false })

    // The next request the model received states the scope, verbatim.
    const system = textOf(adapter.requests[1]?.messages[0])
    expect(adapter.requests[1]?.messages[0]?.role).toBe('system')
    expect(system).toContain(GBD_ROW)
    expect(system).toContain('its skills must not be loaded, and its tools must not be called')

    // The catalog was replaced by one carrying the visible skills alone.
    expect(catalogPublications(agent)).toEqual([[...SKILLS], ['gbd', 'nhanes']])
    const replaced = agent.session.snapshotEvents().findLast(event => event.type === 'user/message' && event.data.source.kind === 'skill-catalog')
    expect(replaced?.type === 'user/message' && replaced.data.source.kind === 'skill-catalog' && replaced.data.source.update).toBe(true)
    // The replacement the model received carries the visible skills alone; the
    // earlier, fuller catalog stays in the history behind it.
    const carried = (adapter.requests[1]?.messages ?? []).map(message => textOf(message))
    const replacement = carried.find(text => text.includes('The available skill catalog changed'))
    expect(replacement).toContain('nhanes description')
    expect(replacement).not.toContain('literature description')

    // The loader refuses a filtered skill through the executor, and still loads
    // a visible one and one outside every module.
    const denied = await loaded.tools.execute({
      callId: ToolCallId('scope-denied'),
      name: 'skill',
      arguments: { name: 'literature' },
      agent,
      signal: new AbortController().signal,
    })
    const outside = await loaded.tools.execute({
      callId: ToolCallId('scope-outside'),
      name: 'skill',
      arguments: { name: 'nhanes' },
      agent,
      signal: new AbortController().signal,
    })
    expect(denied.isError).toBe(true)
    expect(denied.error?.message).toContain('skill "literature" is unknown or no longer available')
    expect(outside.isError).toBe(false)
  })

  it('restores the full scope when /modules all is issued again', async () => {
    const loaded = await loadComposition()
    const adapter = new MockAdapter([textResponse('first'), textResponse('second'), textResponse('third')])
    loaded.llm.registerAdapter(['mock'], adapter)
    for (const name of SKILLS) {
      loaded.skills.register({ name, description: `${name} description`, source: 'runtime', content: `${name} body.` })
    }
    const agent = await loaded.agentLoop.create(SessionId('scope-restored'), { provider: 'mock', model: 'mock' })
    await turn(loaded, agent, 'start')
    await loaded.commands.execute(agent, '/modules gbd', [], new AbortController().signal)
    await turn(loaded, agent, 'narrowed')
    await loaded.commands.execute(agent, '/modules all', [], new AbortController().signal)
    await turn(loaded, agent, 'restored')

    expect(textOf(adapter.requests[2]?.messages[0])).not.toContain('This session is scoped to the research modules')
    expect(catalogPublications(agent).at(-1)).toEqual([...SKILLS])
    expect(await loaded.skills.list({ agent })).toHaveLength(SKILLS.length)
  })

  it('removes the projection from the tree it was mounted in', async () => {
    const loaded = await loadComposition()
    const projections = loaded.sessionProjections
    const skills = loaded.skills
    const agent = await loaded.agentLoop.create(SessionId('scope-disposed'), { provider: 'mock', model: 'mock' })
    loaded.skills.register({ name: 'gbd', description: 'gbd', source: 'runtime', content: 'body.' })
    loaded.skills.register({ name: 'literature', description: 'literature', source: 'runtime', content: 'body.' })
    await loaded.commands.execute(agent, '/modules gbd', [], new AbortController().signal)
    expect((await skills.list({ agent })).map(skill => skill.name)).toEqual(['gbd'])

    await loaded.fiber.dispose()
    context = undefined

    // The key is removed rather than left behind; the fiber-level removal of
    // the visibility contribution itself is pinned by the unit spec, which can
    // still read its registry after disposing only this plugin.
    expect(projections.snapshot(agent.session).values.taoluModules).toBeUndefined()
  })
})
