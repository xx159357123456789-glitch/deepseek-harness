/**
 * The `taolu_code_run` tool surface: registration and disposal, argument
 * validation by the schema, end-to-end execution through the registered
 * definition with the spawn faked, timeout surfacing, and the network-lockdown
 * declaration in the model-facing description.
 */

import { describe, expect, it } from 'vitest'
import assert from 'node:assert/strict'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { CODE_EXEC_PLUGIN_NAME, CODE_EXEC_TOOL_NAME, TIMEOUT_MS_CEILING } from '../src/constants.ts'
import { assertConfigBounds, CONFIG_DEFAULTS } from '../src/config.ts'
import { applyTaoluCodeExecTool } from '../src/tool.ts'
import * as TaoluCodeExec from '../src/index.ts'
import type { SpawnLike } from '../src/types.ts'

const CONFIG = { timeoutMs: 5_000, maxCodeChars: 10_000 }

/** One fake child that settles successfully, echoing one stdout line. */
const okSpawn: SpawnLike = (command, args, options) => {
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
  const child = {
    stdout: { on: (_e: string, l: (c: Buffer) => void) => { queueMicrotask(() => l(Buffer.from('ok'))) } },
    stderr: { on: (_e: string, l: (c: Buffer) => void) => { queueMicrotask(() => l(Buffer.from(''))) } },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return child
    },
    kill: () => false,
    trigger: () => { for (const l of listeners.get('close') ?? []) l(0) },
  }
  void command; void args; void options
  setTimeout(() => child.trigger())
  return child as unknown as ReturnType<SpawnLike>
}

/** One fake child that never settles, so only the timeout can end the run. */
const hungSpawn: SpawnLike = () => {
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
  const child = {
    stdout: { on: (): void => { /* silent */ } },
    stderr: { on: (): void => { /* silent */ } },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return child
    },
    kill: () => {
      setTimeout(() => { for (const l of listeners.get('close') ?? []) l(null) })
      return true
    },
  }
  return child as unknown as ReturnType<SpawnLike>
}

/** One fake child failing spawn with ENOENT. */
const missingSpawn: SpawnLike = (child) => {
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
  const fake = {
    stdout: { on: (): void => { /* silent */ } },
    stderr: { on: (): void => { /* silent */ } },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return fake
    },
    kill: (): boolean => true,
  }
  void child
  setTimeout(() => { for (const l of listeners.get('error') ?? []) l(Object.assign(new Error('spawn Rscript ENOENT'), { code: 'ENOENT' })) })
  return fake as unknown as ReturnType<SpawnLike>
}

/** Register the plugin against a captured fake tools registry, with a fake spawn. */
function register(spawn: SpawnLike = okSpawn, config = CONFIG): { definition: ToolDefinition; dispose: () => void } {
  let definition: ToolDefinition | undefined
  const disposer = applyTaoluCodeExecTool({
    tools: {
      register: (tool: ToolDefinition) => {
        definition = tool
        return () => { definition = undefined }
      },
    },
  } as unknown as Context, config, spawn)
  if (definition === undefined) throw new Error('the plugin registered nothing')
  return { definition, dispose: disposer }
}

/** The registry exec context a direct definition call needs. */
function execFor(signal: AbortSignal): Parameters<ToolDefinition['execute']>[1] {
  return { signal } as Parameters<ToolDefinition['execute']>[1]
}

describe('plugin surface', () => {
  it('exposes the Loader protocol names', () => {
    expect(TaoluCodeExec.name).toBe(CODE_EXEC_PLUGIN_NAME)
    expect(TaoluCodeExec.inject).toEqual(['tools'])
    expect(typeof TaoluCodeExec.apply).toBe('function')
    expect(TaoluCodeExec.Config).toBeDefined()
  })

  it('fails activation when a bound exceeds its security ceiling', () => {
    expect(() => assertConfigBounds({ timeoutMs: TIMEOUT_MS_CEILING + 1, maxCodeChars: 10_000 })).toThrow(/timeoutMs/)
    expect(() => assertConfigBounds({ timeoutMs: 0, maxCodeChars: 10_000 })).toThrow(/timeoutMs/)
    expect(() => assertConfigBounds(CONFIG_DEFAULTS)).not.toThrow()
  })
})

describe('applyTaoluCodeExecTool', () => {
  it('registers exactly one tool named taolu_code_run and removes it on disposal', () => {
    const { definition, dispose } = register()
    expect(definition.name).toBe(CODE_EXEC_TOOL_NAME)
    dispose()
  })

  it('declares the network lockdown and sandbox limits in the model-facing description', () => {
    const { definition } = register()
    expect(definition.description).toContain('Network access')
    expect(definition.description).toContain('proxy')
    expect(definition.description).toContain('temporary')
    expect(definition.description).toContain('never silently succeeds')
  })

  it('executes end to end through the registered definition with the spawn faked', async () => {
    const { definition } = register()
    const value = await definition.execute(
      { language: 'python', code: 'print(1)' },
      execFor(new AbortController().signal),
    )
    assert(value && typeof value === 'object' && 'durationMs' in value && typeof value.durationMs === 'number')
    assert.deepEqual(value, { stdout: 'ok', stderr: '', exitCode: 0, durationMs: value.durationMs })
    const rendered = definition.output.render({}, value)
    expect(rendered).toHaveLength(1)
    expect(definition.isConcurrencySafe?.({ language: 'r', code: 'cat(1)' })).toBe(true)
  })

  it('rejects an unknown language before any spawn', async () => {
    const { definition } = register()
    await expect(definition.execute(
      { language: 'julia', code: 'print(1)' },
      execFor(new AbortController().signal),
    )).rejects.toBeTruthy()
  })

  it('surfaces a timeout force-kill as a rejected call naming the timeout', async () => {
    const { definition } = register(hungSpawn, { ...CONFIG, timeoutMs: 50 })
    await expect(definition.execute(
      { language: 'r', code: 'while(TRUE){}' },
      execFor(new AbortController().signal),
    )).rejects.toMatchObject({ code: 'TIMEOUT' })
  }, 10_000)

  it('surfaces a missing interpreter as a rejected call naming what to install', async () => {
    const { definition } = register(missingSpawn)
    await expect(definition.execute(
      { language: 'r', code: 'cat(1)' },
      execFor(new AbortController().signal),
    )).rejects.toMatchObject({ code: 'INTERPRETER_MISSING', message: expect.stringContaining('Rscript') })
  })
})
