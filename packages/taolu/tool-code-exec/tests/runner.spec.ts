/**
 * The sandboxed runner against a fake spawn: launch plans, input validation,
 * timeout force-kill and truncation, the sanitized environment, interpreter
 * absence, and cancellation. No real Python or R runs in this suite.
 */

import { describe, expect, it, vi } from 'vitest'
import { MAX_OUTPUT_BYTES } from '../src/constants.ts'
import { childEnvironment, launchPlan, runCode, truncateOutput } from '../src/runner.ts'
import type { ChildProcessLike, SpawnLike } from '../src/types.ts'

const CONFIG = { timeoutMs: 5_000, maxCodeChars: 10_000 }

/** What a test script receives to drive and inspect one fake child. */
interface FakeChild extends ChildProcessLike {
  /** Push one captured stream chunk. */
  push(chunk: Buffer, stream: 'stdout' | 'stderr'): void
  /** Settle the close event with this exit code. */
  close(code: number | null): void
  /** Deliver a spawn error. */
  fail(error: Error): void
  /** Signals kill() received. */
  killedSignals: string[]
}

/** Build one fake spawn recording every invocation; script callbacks fire deferred. */
function fakeSpawn(script?: (child: FakeChild, call: { command: string; args: readonly string[]; options: { cwd: string; env: Record<string, string> } }) => void):
  SpawnLike & { calls: { command: string; args: readonly string[]; options: { cwd: string; env: Record<string, string> } }[]; children: FakeChild[] } {
  const calls: { command: string; args: readonly string[]; options: { cwd: string; env: Record<string, string> } }[] = []
  const children: FakeChild[] = []
  const spawn = ((command: string, args: readonly string[], options: { cwd: string; env: Record<string, string> }): ChildProcessLike => {
    const call = { command, args, options }
    calls.push(call)
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const stdoutListeners: ((chunk: Buffer) => void)[] = []
    const stderrListeners: ((chunk: Buffer) => void)[] = []
    const killedSignals: string[] = []
    const child: FakeChild = {
      stdout: { on: (_event, listener) => { stdoutListeners.push(listener) } },
      stderr: { on: (_event, listener) => { stderrListeners.push(listener) } },
      on: (event, listener) => {
        const list = listeners.get(event) ?? []
        list.push(listener as (...args: unknown[]) => void)
        listeners.set(event, list)
        return child
      },
      kill: () => {
        killedSignals.push('SIGKILL')
        setTimeout(() => { for (const listener of listeners.get('close') ?? []) listener(null) })
        return true
      },
      killedSignals,
      push(chunk, stream) {
        for (const listener of stream === 'stdout' ? stdoutListeners : stderrListeners) listener(chunk)
      },
      close(code) {
        setTimeout(() => { for (const listener of listeners.get('close') ?? []) listener(code) })
      },
      fail(error) {
        setTimeout(() => { for (const listener of listeners.get('error') ?? []) listener(error) })
      },
    }
    children.push(child)
    script?.(child, call)
    return child
  }) as SpawnLike & typeof spawn
  ;(spawn as unknown as { calls: typeof calls }).calls = calls
  ;(spawn as unknown as { children: typeof children }).children = children
  return spawn as SpawnLike & { calls: typeof calls; children: typeof children }
}

describe('launchPlan', () => {
  it('maps python to python -I -c and r to Rscript --vanilla -e', () => {
    expect(launchPlan('python')).toEqual({ command: 'python', args: ['-I', '-c'] })
    expect(launchPlan('r')).toEqual({ command: 'Rscript', args: ['--vanilla', '-e'] })
  })
})

describe('childEnvironment', () => {
  it('strips proxy and credential variables so network access cannot be proxied', () => {
    vi.stubEnv('HTTP_PROXY', 'http://proxy:8080')
    vi.stubEnv('https_proxy', 'http://proxy:8080')
    vi.stubEnv('DEEPSEEK_API_KEY', 'sk-secret')
    const env = childEnvironment()
    expect(env['HTTP_PROXY']).toBeUndefined()
    expect(env['https_proxy']).toBeUndefined()
    expect(env['DEEPSEEK_API_KEY']).toBeUndefined()
    expect(env['PATH']).toBeDefined()
    vi.unstubAllEnvs()
  })
})

describe('truncateOutput', () => {
  it('passes short output through untouched', () => {
    expect(truncateOutput([Buffer.from('hello')])).toBe('hello')
  })

  it('cuts at the byte bound and appends a truncation note', () => {
    const big = Buffer.alloc(MAX_OUTPUT_BYTES + 50, 120)
    const text = truncateOutput([big])
    expect(text).toContain(`[truncated at ${String(MAX_OUTPUT_BYTES)} bytes]`)
    expect(text.startsWith('x')).toBe(true)
  })
})

describe('runCode', () => {
  it('spawns once in a fresh temporary working directory with the sanitized environment', async () => {
    const spawn = fakeSpawn(child => child.close(0))
    const result = await runCode(spawn, 'python', 'print(1)', CONFIG, new AbortController().signal)
    expect(result).toEqual({ stdout: '', stderr: '', exitCode: 0, durationMs: expect.any(Number) })
    expect(spawn.calls).toHaveLength(1)
    const call = spawn.calls[0]!
    expect(call.command).toBe(process.platform === 'win32' ? 'python' : '/bin/sh')
    expect(call.args[call.args.length - 1]).toBe('print(1)')
    expect(call.options.cwd).toContain('taolu-code-exec-')
    expect(call.options.env['HTTP_PROXY']).toBeUndefined()
  })

  it('passes the code as the last interpreter argument, POSIX runs through ulimit + exec', async () => {
    const spawn = fakeSpawn(child => child.close(0))
    await runCode(spawn, 'r', 'cat(1)', CONFIG, new AbortController().signal)
    const args = spawn.calls[0]!.args
    if (process.platform === 'win32') {
      expect(args).toEqual(['--vanilla', '-e', 'cat(1)'])
    } else {
      expect(args[0]).toBe('-c')
      expect(args[1]).toContain('ulimit -v')
      expect(args[1]).toContain('exec')
      expect(args[args.length - 1]).toBe('cat(1)')
    }
  })

  it('fails blank and over-long code before any spawn', async () => {
    const spawn = fakeSpawn(child => child.close(0))
    await expect(runCode(spawn, 'python', '   ', CONFIG, new AbortController().signal)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(runCode(spawn, 'python', 'x'.repeat(CONFIG.maxCodeChars + 1), CONFIG, new AbortController().signal)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(spawn.calls).toHaveLength(0)
  })

  it('fails loudly naming the missing interpreter instead of succeeding silently', async () => {
    const spawn = fakeSpawn(child => child.fail(Object.assign(new Error('spawn Rscript ENOENT'), { code: 'ENOENT' })))
    await expect(runCode(spawn, 'r', 'cat(1)', CONFIG, new AbortController().signal))
      .rejects.toMatchObject({ code: 'INTERPRETER_MISSING', message: expect.stringContaining('Rscript') })
  })

  it('force-kills a hung child at the timeout and reports TIMEOUT', async () => {
    const spawn = fakeSpawn(() => { /* never closes */ })
    await expect(runCode(spawn, 'python', 'while True: pass', { ...CONFIG, timeoutMs: 50 }, new AbortController().signal))
      .rejects.toMatchObject({ code: 'TIMEOUT', message: expect.stringContaining('50 ms timeout') })
    expect(spawn.children[0]!.killedSignals).toContain('SIGKILL')
  })

  it('captures stdout and stderr from the child streams', async () => {
    const spawn = fakeSpawn(child => {
      setTimeout(() => {
        child.push(Buffer.from('out-line'), 'stdout')
        child.push(Buffer.from('err-line'), 'stderr')
        child.close(0)
      })
    })
    const result = await runCode(spawn, 'r', 'cat(1)', CONFIG, new AbortController().signal)
    expect(result.stdout).toBe('out-line')
    expect(result.stderr).toBe('err-line')
    expect(result.exitCode).toBe(0)
  })

  it('propagates caller cancellation as the abort identity', async () => {
    const controller = new AbortController()
    controller.abort()
    const spawn = fakeSpawn(() => { /* never reached */ })
    await expect(runCode(spawn, 'python', 'print(1)', CONFIG, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(spawn.calls).toHaveLength(0)
  })

  it('aborts a running child mid-run and rethrows the abort identity', async () => {
    const controller = new AbortController()
    const spawn = fakeSpawn(() => { /* never closes */ })
    const pending = runCode(spawn, 'python', 'print(1)', CONFIG, controller.signal)
    setTimeout(() => controller.abort())
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(spawn.children[0]!.killedSignals).toContain('SIGKILL')
  })
})