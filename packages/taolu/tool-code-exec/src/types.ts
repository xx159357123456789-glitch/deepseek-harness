/** Value types of the R/Python code execution capability.
 * @module @deepseek-ai/dsh-tool-code-exec/types
 */
import type { CodeExecLanguage } from './constants.ts'

/** Validated configuration of the sandboxed code runner. */
export interface CodeExecConfig {
  /** Cooperative timeout of one call in ms; the child is force-killed at it. Bounded by TIMEOUT_MS_CEILING. */
  timeoutMs: number
  /** Character bound on the `code` argument. Bounded by MAX_CODE_CHARS. */
  maxCodeChars: number
}

/** The canonical result one settled call returns. */
export interface CodeExecResult {
  /** Combined stdout of the child process, truncated at MAX_OUTPUT_BYTES. */
  stdout: string
  /** Combined stderr of the child process, truncated at MAX_OUTPUT_BYTES; a timeout appends a note. */
  stderr: string
  /** Process exit code; `null` when the child was killed by the timeout or the platform reports none. */
  exitCode: number | null
  /** Wall-clock duration of the run in ms. */
  durationMs: number
}

/** Everything one call needs to spawn a child; injectable for tests. */
export interface SpawnLike {
  (command: string, args: readonly string[], options: {
    cwd: string
    env: Record<string, string>
    stdio: readonly ['ignore', 'pipe', 'pipe']
    windowsHide: boolean
  }): ChildProcessLike
}

/** The subset of `node:child_process` ChildProcess the runner uses. */
export interface ChildProcessLike {
  readonly stdout: WritableLike | null
  readonly stderr: WritableLike | null
  on(event: 'error', listener: (error: Error) => void): void
  on(event: 'close', listener: (code: number | null) => void): void
  kill(signal?: string): boolean
}

/** The subset of a Readable stream the runner consumes. */
export interface WritableLike {
  on(event: 'data', listener: (chunk: Buffer) => void): void
}

/** The language-specific launch plan one call resolves to. */
export interface LaunchPlan {
  readonly command: string
  readonly args: readonly string[]
}

export type { CodeExecLanguage }