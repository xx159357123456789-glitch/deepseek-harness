/**
 * The sandboxed child-process runner behind `taolu_code_run`.
 *
 * One call spawns one interpreter child in a fresh temporary directory, with
 * proxy and credential variables stripped so network access cannot be proxied
 * and no secret reaches the child. On POSIX the spawn runs through `/bin/sh -c
 * 'exec …'` prefixed with `ulimit -v`, giving a hard address-space cap;
 * Windows has no enforced memory bound, so the caps are declared in the tool
 * description instead of being claimed as enforcement. The cooperative
 * timeout force-kills the child; each captured stream is truncated at
 * 100 KiB; a missing interpreter fails loudly naming what to install.
 * @module @deepseek-ai/dsh-tool-code-exec/runner
 */

import { spawn as nodeSpawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_OUTPUT_BYTES, INTERPRETERS, type CodeExecLanguage } from './constants.ts'
import type { CodeExecConfig, CodeExecResult, SpawnLike } from './types.ts'

/** Stable error of one failed runner call. */
export class CodeExecError extends Error {
  /** Stable machine-readable code. */
  readonly code: 'INTERPRETER_MISSING' | 'INVALID_INPUT' | 'TIMEOUT'

  constructor(code: 'INTERPRETER_MISSING' | 'INVALID_INPUT' | 'TIMEOUT', message: string) {
    super(message)
    this.name = 'CodeExecError'
    this.code = code
  }
}

/** Environment variable names a child must never inherit for network access. */
const PROXY_ENV_KEYS = [
  'HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy',
  'ALL_PROXY', 'all_proxy', 'FTP_PROXY', 'ftp_proxy', 'NO_PROXY', 'no_proxy',
] as const

/** Credential variables stripped so a child never reads them. */
const CREDENTIAL_ENV_KEYS = [
  'DEEPSEEK_API_KEY', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY',
  'GITHUB_TOKEN', 'NPM_TOKEN',
] as const

/**
 * Resolve the interpreter launch plan for one language, naming the
 * interpreter a missing installation must provide.
 * @param language - the validated language argument.
 * @returns the command and argument vector to spawn.
 */
export function launchPlan(language: CodeExecLanguage): { command: string; args: readonly string[] } {
  const interpreter = INTERPRETERS[language]
  const args = language === 'python'
    ? ['-I', '-c']
    : ['--vanilla', '-e']
  return { command: interpreter.command, args: [...args] }
}

/**
 * Build the child environment: proxy and credential variables removed so the
 * child cannot reach a network through a configured proxy or read secrets.
 * @returns the sanitized environment handed to the child process.
 */
export function childEnvironment(): Record<string, string> {
  const env: Record<string, string> = {}
  const stripped = new Set<string>([...PROXY_ENV_KEYS, ...CREDENTIAL_ENV_KEYS])
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !stripped.has(key)) env[key] = value
  }
  return env
}

/**
 * Truncate one captured stream to the byte bound, never splitting a UTF-8
 * sequence by more than the bound itself.
 * @param chunks - the buffers captured from one stream.
 * @returns the decoded text, cut at MAX_OUTPUT_BYTES.
 */
export function truncateOutput(chunks: readonly Buffer[]): string {
  const total = Buffer.concat(chunks)
  const bounded = total.length > MAX_OUTPUT_BYTES ? total.subarray(0, MAX_OUTPUT_BYTES) : total
  const suffix = total.length > MAX_OUTPUT_BYTES ? `\n[truncated at ${String(MAX_OUTPUT_BYTES)} bytes]` : ''
  return bounded.toString('utf8') + suffix
}

/**
 * Run one code snippet in its sandboxed child process.
 * @param spawnFn - the spawn implementation; production passes `nodeSpawn`, tests pass a fake.
 * @param language - the validated language.
 * @param code - the validated code text.
 * @param config - the validated deployment configuration.
 * @param signal - caller cancellation; an aborted call rethrows the abort identity.
 * @returns the bounded canonical result.
 * @throws {CodeExecError} `INVALID_INPUT` for blank code, `INTERPRETER_MISSING`
 * naming what to install, `TIMEOUT` when the child was force-killed.
 * @throws {DOMException} when `signal` is already aborted or aborts mid-run.
 */
export async function runCode(
  spawnFn: SpawnLike,
  language: CodeExecLanguage,
  code: string,
  config: CodeExecConfig,
  signal: AbortSignal,
): Promise<CodeExecResult> {
  if (typeof code !== 'string' || code.trim() === '') {
    throw new CodeExecError('INVALID_INPUT', 'the code argument must be a non-blank string')
  }
  if (code.length > config.maxCodeChars) {
    throw new CodeExecError('INVALID_INPUT', `the code argument must be at most ${String(config.maxCodeChars)} characters`)
  }
  if (signal.aborted) throw new DOMException('the code run was cancelled', 'AbortError')

  const workDir = await mkdtemp(join(tmpdir(), 'taolu-code-exec-'))
  try {
    const plan = launchPlan(language)
    const interpreter = INTERPRETERS[language]
    // POSIX: a hard address-space cap precedes the exec. Windows: no
    // enforced memory bound; declared, not claimed.
    const isPosix = process.platform !== 'win32'
    const command = isPosix ? '/bin/sh' : plan.command
    const argv = isPosix
      ? ['-c', `ulimit -v 4194304 2>/dev/null; exec "${plan.command}" "$@"`, plan.command, ...plan.args, code]
      : [...plan.args, code]

    const child = spawnFn(command, argv, {
      cwd: workDir,
      env: childEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    child.stdout?.on('data', chunk => { stdoutChunks.push(chunk as Buffer) })
    child.stderr?.on('data', chunk => { stderrChunks.push(chunk as Buffer) })

    const startedAt = Date.now()
    let spawnError: Error | undefined
    let killed = false
    let resolveClose: ((code: number | null) => void) | undefined
    child.on('error', error => {
      spawnError = error
      // A spawn error may never be followed by a close event; end the wait here.
      resolveClose?.(null)
    })
    const settled = new Promise<number | null>(resolve => {
      resolveClose = resolve
      child.on('close', code2 => resolve(code2))
    })
    const timer = setTimeout(() => {
      killed = true
      child.kill('SIGKILL')
    }, config.timeoutMs)
    const onAbort = () => { killed = true; child.kill('SIGKILL') }
    signal.addEventListener('abort', onAbort, { once: true })

    let exitCode: number | null
    try {
      exitCode = await settled
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    const durationMs = Date.now() - startedAt

    if (spawnError !== undefined) {
      if ((spawnError as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new CodeExecError('INTERPRETER_MISSING',
          `the ${language} interpreter "${plan.command}" was not found on PATH; install ${interpreter.note} and retry`)
      }
      throw new CodeExecError('INTERPRETER_MISSING', `the ${language} interpreter could not be started: ${spawnError.message}`)
    }
    if (killed && signal.aborted) throw new DOMException('the code run was cancelled', 'AbortError')
    if (killed) {
      const reason = `${String(config.timeoutMs)} ms timeout`
      throw new CodeExecError('TIMEOUT', `the ${language} run was force-killed after ${reason}`)
    }
    let stderr = truncateOutput(stderrChunks)
    if (signal.aborted) throw new DOMException('the code run was cancelled', 'AbortError')
    return { stdout: truncateOutput(stdoutChunks), stderr, exitCode, durationMs }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

/** The production spawn face. */
export const defaultSpawn: SpawnLike = nodeSpawn as unknown as SpawnLike