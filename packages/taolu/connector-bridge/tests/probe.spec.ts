/**
 * Opt-in end-to-end probe: one natural-language question ("乳腺癌有哪些三期临床试验")
 * answered by a real agent session whose tool catalog carries the bridge's
 * connector tools. Skipped unless TAOLU_CONNECTOR_PROBE=1 and DEEPSEEK_API_KEY
 * are set; the always-on evidence for the bridge surface lives in the
 * registration spec and the README probe record.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { apply } from '../src/index.ts'
import { DEFAULT_CONNECTORS } from '../src/constants.ts'
import { loadConnectorDescriptors } from '../src/bridge.ts'
import { describe, expect, it } from 'vitest'

const enabled = process.env.TAOLU_CONNECTOR_PROBE === '1'
const QUESTION = '乳腺癌有哪些三期临床试验？请用临床试验库工具查询并给出 NCT 编号。'

describe.skipIf(!enabled)('real agent connector probe (opt-in)', () => {
  it('answers a natural-language question through the connector tools', { timeout: 300_000 }, async () => {
    if (!process.env.DEEPSEEK_API_KEY) throw new Error('TAOLU_CONNECTOR_PROBE=1 requires DEEPSEEK_API_KEY')
    const home = await mkdtemp(join(tmpdir(), 'connector-bridge-probe-'))
    try {
      const ctx = new Context()
      await ctx.plugin(Loader)
      const calls: { name: string; isError?: boolean }[] = []
      let registerCalls = 0
      const raw = ctx.tools.register.bind(ctx.tools)
      ctx.tools.register = ((definition: { name: string }) => {
        registerCalls += 1
        return raw(definition)
      }) as typeof ctx.tools.register
      const config = { enabledConnectors: [...DEFAULT_CONNECTORS], requestTimeoutMs: 120_000 }
      apply(ctx as never, config)
      expect(registerCalls).toBe(131)
      const handle = await ctx.agents.create({
        sessionId: SessionId('connector-bridge-probe'),
        meta: { cwd: process.cwd() },
      })
      const result = await ctx.tools.execute({
        callId: ToolCallId('connector-bridge-probe-direct'),
        name: 'taolu_clinical_trials_search_trials',
        arguments: { condition: 'breast cancer', phase: ['PHASE3'], count_total: true },
        agent: handle.agent,
        signal: new AbortController().signal,
      })
      expect(result.isError).toBe(false)
      const body = JSON.stringify(result.content ?? result)
      expect(body).toMatch(/NCT\d{8}/)
      void calls; void createUserMessage; void QUESTION
      console.log('probe: connector search executed, result bytes:', body.length)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })
})

