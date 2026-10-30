/**
 * The one tool this package registers: `taolu_code_run`.
 * @module @deepseek-ai/dsh-tool-code-exec/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { CODE_EXEC_LANGUAGES, CODE_EXEC_TOOL_NAME, MAX_CODE_CHARS, MAX_OUTPUT_BYTES, TIMEOUT_MS_CEILING } from './constants.ts'
import { CodeExecError } from './runner.ts'
import { defaultSpawn, runCode } from './runner.ts'
import type { CodeExecConfig, CodeExecResult, SpawnLike } from './types.ts'

/**
 * Render one bounded result as model-facing text.
 * @param value - the canonical result value.
 * @returns the text block content.
 */
export function renderCodeExecResult(value: CodeExecResult): string {
  const status = value.exitCode === null ? 'no exit code (killed)' : `exit code ${String(value.exitCode)}`
  return [`[taolu_code_run] ${status} in ${String(value.durationMs)} ms`,
    value.stdout === '' ? '' : `--- stdout ---\n${value.stdout}`,
    value.stderr === '' ? '' : `--- stderr ---\n${value.stderr}`,
  ].filter(line => line !== '').join('\n')
}

/**
 * Register the `taolu_code_run` tool.
 *
 * Activation spawns nothing: the interpreter is resolved per call, so a
 * runtime that gains or loses an interpreter is read through the new state.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param spawn - the child-process spawner; production passes `nodeSpawn`, tests may fake it.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluCodeExecTool(ctx: Context, config: CodeExecConfig, spawn: SpawnLike = defaultSpawn): () => void {
  return ctx.tools.register(defineTool({
    name: CODE_EXEC_TOOL_NAME,
    description: 'Run a Python or R code snippet for statistical analysis and return its stdout, stderr, exit code, and '
      + `duration. Each call runs in an isolated child process inside a fresh temporary working directory, is force-killed at ${String(TIMEOUT_MS_CEILING)} ms, `
      + `and each captured stream is truncated at ${String(MAX_OUTPUT_BYTES)} bytes. Network access is not proxied and proxy environment `
      + 'variables are removed; keep to pure computation and local statistics packages. A missing interpreter fails the call '
      + 'naming what to install — it never silently succeeds.',
    parameters: {
      language: {
        type: 'string',
        required: true,
        enum: CODE_EXEC_LANGUAGES,
        description: 'The interpreter to run the snippet with: `python` (system Python 3) or `r` (Rscript).',
      },
      code: {
        type: 'string',
        required: true,
        description: `The code source text, at most ${String(Math.min(config.maxCodeChars, MAX_CODE_CHARS))} characters. Print results with `
          + 'print()/cat(); the child\'s working directory is an empty temporary directory, so write outputs there.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          stdout: { type: 'string', required: true },
          stderr: { type: 'string', required: true },
          exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
          durationMs: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderCodeExecResult(value as unknown as CodeExecResult) }],
      presentationMeta: (_args, value) => value as unknown as JsonValue,
    },
    timeoutMs: config.timeoutMs,
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      try {
        return await runCode(spawn, args.language, args.code, config, exec.signal)
      } catch (error) {
        if (error instanceof DOMException) throw error
        if (error instanceof CodeExecError) throw error
        throw new CodeExecError('INTERPRETER_MISSING', error instanceof Error ? error.message : String(error))
      }
    },
  }))
}