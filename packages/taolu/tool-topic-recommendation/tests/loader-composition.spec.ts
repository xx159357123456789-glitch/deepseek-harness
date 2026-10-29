/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it over the
 * repository's real manifest-pinned catalog snapshot, and the composed tree
 * carries the tool. Calls then run through the composed registry — one
 * recommendation, one typed input failure, one over-bound input failure — and
 * disposal removes the contribution. A row whose snapshot path is missing or
 * unreadable fails activation instead of degrading silently.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as TaoluTopic from '../src/index.ts'
import { TAOLU_TOPIC_TOOL_NAME } from '../src/constants.ts'
import { resultSchema, type TaoluTopicResult } from '../src/wire.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** The repository's real, manifest-pinned catalog snapshot. */
const SNAPSHOT_PATH = fileURLToPath(new URL('../../../../assets/topic/catalog-snapshot.json', import.meta.url))

/** The ticket scenario: 肺癌, budget 4.5 万元, direction hint 单细胞. */
const LUNG_ARGS = {
  department: '呼吸科',
  disease: '肺癌',
  intent: 'unspecified',
  direction_hint: '单细胞',
  target_if: null,
  budget_w: 4.5,
  has_own_data: null,
  data_quality_flags: [],
  customer_message: '预算大概四万五，希望做单细胞',
  mvp_only: false,
  mvp_route_type: '',
  study_drugs: [],
  comparison_drugs: [],
  target_event: '',
  target_soc: '',
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param configRows - the YAML lines of the plugin row's `config` block; an
 * empty array mounts the row with no configuration at all.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(configRows: string[]): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-topic-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-topic-recommendation'",
    ...configRows,
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-session', SessionStore],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-topic-recommendation', TaoluTopic],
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

/** The composed context with the real snapshot configured. */
function loadRealComposition(): Promise<Context> {
  // Single-quoted YAML keeps backslashes literal, so a Windows path passes through as-is.
  return loadComposition(['  config:', `    catalogSnapshotPath: '${SNAPSHOT_PATH}'`])
}

describe('real Loader composition', () => {
  it('mounts the plugin row over the real snapshot and activates the tool', async () => {
    const loaded = await loadRealComposition()
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(TAOLU_TOPIC_TOOL_NAME)).toBeDefined()
  })

  it('answers the 肺癌 / 4.5 万 / 单细胞 call through the composed registry', async () => {
    const loaded = await loadRealComposition()
    const executed = await loaded.tools.execute({
      callId: ToolCallId('topic-call-1'),
      name: TAOLU_TOPIC_TOOL_NAME,
      arguments: LUNG_ARGS,
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)
    // The registry validated the value against the declared schema, so the
    // meta is the very envelope the wire schema accepts.
    const result = executed.meta as unknown as TaoluTopicResult
    expect(resultSchema.safeParse(result).success).toBe(true)
    expect(result.tool).toBe(TAOLU_TOPIC_TOOL_NAME)
    expect(result.catalog_source).toBe('feishu')
    expect(result.cards.length).toBeLessThanOrEqual(3)
    if (result.mode === 'routine_recommendation') {
      expect(result.cards.length).toBeGreaterThan(0)
    } else {
      expect(result.cards).toEqual([])
      expect(result.guidance).not.toBe('')
    }
    const text = executed.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    expect(text).toContain('不构成发文、录用或数据一定适配的承诺')
  })

  it('rejects mistyped arguments through the composed registry schema', async () => {
    const loaded = await loadRealComposition()
    const executed = await loaded.tools.execute({
      callId: ToolCallId('topic-call-2'),
      name: TAOLU_TOPIC_TOOL_NAME,
      arguments: { ...LUNG_ARGS, budget_w: '4.5' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(executed.meta).toBeUndefined()
  })

  it('rejects an over-bound disease through the composed registry with the stable code', async () => {
    const loaded = await loadRealComposition()
    const executed = await loaded.tools.execute({
      callId: ToolCallId('topic-call-3'),
      name: TAOLU_TOPIC_TOOL_NAME,
      arguments: { ...LUNG_ARGS, disease: '肺'.repeat(300) },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'TaoluTopicError', code: 'INVALID_INPUT' })
    expect(executed.meta).toBeUndefined()
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluTopic).toBe(false)
    expect(typeof TaoluTopic.apply).toBe('function')
    expect(TaoluTopic.name).toBe('taolu-topic-recommendation')
  })

  it('fails activation when the snapshot path is unconfigured, blank, or unreadable', async () => {
    await expect(loadComposition([])).rejects.toThrow(/catalogSnapshotPath/)
    const blankRow = ['  config:', '    catalogSnapshotPath: \'\'']
    await expect(loadComposition(blankRow)).rejects.toThrow(/catalogSnapshotPath/)
    await expect(loadComposition(['  config:', `    catalogSnapshotPath: '${join(tmpdir(), 'dsh-tool-topic-missing.json')}'`]))
      .rejects.toThrow(/catalog snapshot/)
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadRealComposition()
    expect(loaded.tools.get(TAOLU_TOPIC_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_TOPIC_TOOL_NAME)).toBeUndefined()
  })
})
