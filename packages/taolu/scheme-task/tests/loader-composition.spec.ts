import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as SchemeTaskHost from '../src/host.ts'
import * as SchemeTaskAgent from '../src/agent.ts'
import { TAOLU_SCHEME_DRAFT_TOOL_NAME } from '../src/constants.ts'
import { MockAdapter, toolCallResponse, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

let context: Context | undefined
const roots: string[] = []
afterEach(async () => { await context?.fiber.dispose(); context = undefined; await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

/** Mount the real loader and loop; only the model and template manifest are fixtures. */
async function loadComposition(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-scheme-draft-'))
  roots.push(root)
  const manifestPath = join(root, 'manifest.json')
  await writeFile(manifestPath, JSON.stringify([{ id: '转录组/肿瘤/肿瘤 4+方案', level1: '转录组', level2: '肿瘤', relativePath: '转录组/肿瘤/肿瘤 4+方案.docx', fileName: '肿瘤 4+方案.docx', sha256: 'a'.repeat(64), bytes: 1, curlyVars: ['肿瘤', '表型'], userMarkers: ['[1个]'], aiMarkers: ['[英文名]'] }]))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, ["- name: '@deepseek-ai/dsh-llm'", "- name: '@deepseek-ai/dsh-session'", "- name: '@deepseek-ai/dsh-session-projection'", "- name: '@deepseek-ai/dsh-system-prompt'", "- name: '@deepseek-ai/dsh-tools'", "- name: '@deepseek-ai/dsh-agent'", "- name: '@deepseek-ai/dsh-agent-loop'", '  config:', '    agents: []', "- name: '@deepseek-ai/dsh-taolu-scheme-task/host'", '  config:', `    manifestPath: ${JSON.stringify(manifestPath)}`, "- name: '@deepseek-ai/dsh-taolu-scheme-task/agent'", ''].join('\n'))
  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([['@deepseek-ai/dsh-llm', LlmRuntime], ['@deepseek-ai/dsh-session', SessionStore], ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry], ['@deepseek-ai/dsh-system-prompt', SystemPrompt], ['@deepseek-ai/dsh-tools', ToolRuntime], ['@deepseek-ai/dsh-agent', AgentRegistry], ['@deepseek-ai/dsh-agent-loop', AgentLoop], ['@deepseek-ai/dsh-taolu-scheme-task/host', SchemeTaskHost], ['@deepseek-ai/dsh-taolu-scheme-task/agent', SchemeTaskAgent]])
  context.loader.internal = { version: 'v2', async import(specifier: string) { if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`); return modules.get(specifier) } } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('drives the model tool and returns one shared draft to the projection and human Remote', async () => {
    const loaded = await loadComposition()
    loaded.llm.registerAdapter(['mock'], new MockAdapter([toolCallResponse('call-draft', TAOLU_SCHEME_DRAFT_TOOL_NAME, { templateId: '转录组/肿瘤/肿瘤 4+方案', values: { 肿瘤: '乳腺癌' }, rationale: '符合疾病和组学需求' }), textResponse('done')]))
    const agent = await loaded.agentLoop.create(SessionId('draft'), { provider: 'mock', model: 'mock' })
    const service = loaded.get('taoluSchemeTask' as never) as SchemeTaskHost.TaoluSchemeTaskService
    await service.startMatch({ sessionId: agent.session.id, requirement: '乳腺癌转录组4+', expectedRevision: 0 })
    if (agent.status === 'running') await new Promise<void>(resolve => { const dispose = loaded.on('agent/status', ({ status }) => { if (status === 'idle') { dispose(); resolve() } }) })
    expect(loaded.sessionProjections.snapshot(agent.session).values.taoluSchemeTask).toMatchObject({ revision: 1, requirement: '乳腺癌转录组4+', draft: { templateId: '转录组/肿瘤/肿瘤 4+方案', values: { 肿瘤: '乳腺癌' }, source: 'ai' } })
    await service.selectTemplate({ sessionId: agent.session.id, templateId: '转录组/肿瘤/肿瘤 4+方案', values: { 肿瘤: '肺癌', 表型: '缺氧' } })
    expect(loaded.sessionProjections.snapshot(agent.session).values.taoluSchemeTask).toMatchObject({ draft: { values: { 肿瘤: '肺癌', 表型: '缺氧' }, source: 'human' } })
    await expect(service.selectTemplate({ sessionId: agent.session.id, templateId: '不存在', values: {} })).rejects.toThrow('模板不在')
  })
  it('removes the draft tool on disposal', async () => {
    const loaded = await loadComposition()
    const tools = loaded.tools
    expect(tools.get(TAOLU_SCHEME_DRAFT_TOOL_NAME)).toBeDefined()
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_SCHEME_DRAFT_TOOL_NAME)).toBeUndefined()
  })
})
