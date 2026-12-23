/**
 * E2E-BC-001: the breast-cancer full-library research probe. Boots the shipped
 * taolu composition through the real Loader (the same source-plane mechanism
 * entry-composition.spec.ts proves), mounts the shouqian preset on one session,
 * and runs one real-model round of 全库调研. The verdict evidence lands in
 * .artifacts/batch2/. Skips itself without DEEPSEEK_API_KEY, like every
 * real-API suite in this repository.
 *
 * Architect-run acceptance probe; not part of the unit suite's fast path.
 */
import { mkdtemp, writeFile } from 'node:fs/promises'
import { writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { healProfilesModuleFallback, loadProfile, mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'

/** The session agent type, derived the same way entry-composition.spec.ts derives it. */
type ProbeAgent = NonNullable<Parameters<Context['tools']['execute']>[0]['agent']>

const BIN = 'full-library-probe'
const INSTALL_ANCHOR = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))
const PRESET_ROOT = fileURLToPath(new URL('../presets', import.meta.url))
const EVIDENCE_DIR = fileURLToPath(new URL('../../../../.artifacts/batch2', import.meta.url))

/** Wait until the agent reports idle, as the headless harnesses do. */
function waitForIdle(ctx: Context, agent: ProbeAgent): Promise<void> {
  return new Promise((resolvePromise) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolvePromise()
      }
    })
  })
}

/** Every tool/call|result event pair naming a taolu tool, flattened for review. */
function taoluToolEvents(events: readonly SessionEvent[]): readonly SessionEvent[] {
  return events.filter(event =>
    (event.type === 'tool/call' || event.type === 'tool/result')
    && JSON.stringify(event).includes('taolu_'),
  )
}

/** Parse the research-report envelope out of the event stream. */
function findReportEnvelope(events: readonly SessionEvent[]): { libraries: ReportLibrary[] } | undefined {
  for (const event of events) {
    if (event.type !== 'tool/result') continue
    const text = JSON.stringify(event)
    if (!text.includes('taolu_research_report') || !text.includes('"libraries"')) continue
    const data = event.data as Record<string, unknown>
    const candidates: unknown[] = [data.meta, data.result, data]
    for (const candidate of candidates) {
      const envelope = (candidate as { meta?: { libraries?: unknown } } | undefined)?.meta ?? (candidate as { libraries?: unknown } | undefined)
      if (envelope !== undefined && Array.isArray((envelope as { libraries?: unknown }).libraries)) {
        return envelope as { libraries: ReportLibrary[] }
      }
    }
  }
  return undefined
}

interface ReportLibrary {
  readonly library: string
  readonly status: string
  readonly summary?: string
  readonly reason?: string
}

describe.skipIf(!process.env.DEEPSEEK_API_KEY)('full-library breast-cancer probe (real model, real sources)', () => {
  it('runs one 全库调研 round and lands a verdict-formatted research report', async () => {
    const home = await mkdtemp(join(tmpdir(), 'taolu-full-library-probe-'))
    process.env.DSH_HOME = home
    process.env.TAOLU_PRESET_ROOT = PRESET_ROOT

    const profile = loadProfile(BIN, 'taolu', INSTALL_ANCHOR, home)
    await writeFile(join(profile.dir, 'cordis.yml'), '[]\n')
    await healProfilesModuleFallback({ installAnchor: INSTALL_ANCHOR, profile })

    const ctx = new Context()
    ctx.baseUrl = pathToFileURL(profile.dir).href + '/'
    await ctx.plugin(Loader)
    ctx.loader.internal = {
      version: 'v2',
      async import(specifier: string): Promise<unknown> {
        return await import(/* @vite-ignore */ specifier) as unknown
      },
    } as unknown as NonNullable<typeof ctx.loader.internal>
    ctx.provide('dshHomePath', dshHomePath)
    await mountRootInclude(ctx, join(profile.dir, 'cordis.yml'), profile.layers.flatMap(layer => layer.patches))
    await ctx.loader.await()

    try {
      const handle = await ctx.agents.create({
        sessionId: SessionId('breast-cancer-probe'),
        agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
        meta: { cwd: process.cwd(), agentPreset: 'shouqian' },
        setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'shouqian') },
      })
      const agent = handle.agent

      const idle = waitForIdle(ctx, agent)
      agent.followup(createUserMessage({
        content: [{ type: 'text', text: '全库调研：乳腺癌可以做什么套路，并推荐可做的方向。客户预算 4 万元左右（用于套路推荐出 Top3 卡；有用户提问工具时先按此预算自行继续，不要打断等待）。' }],
        source: { kind: 'user' },
      }))
      await idle

      const events = agent.session.snapshotEvents()
      mkdirSync(EVIDENCE_DIR, { recursive: true })
      writeFileSync(join(EVIDENCE_DIR, 'probe-events.jsonl'), events.map(event => JSON.stringify(event)).join('\n'))
      writeFileSync(join(EVIDENCE_DIR, 'probe-taolu-tools.jsonl'), taoluToolEvents(events).map(event => JSON.stringify(event)).join('\n'))

      // S1: the report was submitted and its envelope is parseable.
      const envelope = findReportEnvelope(events)
      writeFileSync(join(EVIDENCE_DIR, 'probe-report-envelope.json'), JSON.stringify(envelope ?? null, null, 2))
      expect(envelope, 'a taolu_research_report envelope in the session events').toBeDefined()

      // S3: at least one judgment-layer tool was actually called.
      const judgmentCalls = taoluToolEvents(events).filter(event =>
        event.type === 'tool/call'
        && /taolu_(route_screening|topic_recommendation|product_match)/.test(JSON.stringify(event)),
      )
      expect(judgmentCalls.length, 'judgment-layer tool calls in the round').toBeGreaterThan(0)

      // S2 + S4: verdict-line format on settled libraries; honest reasons on the rest.
      const libraries = envelope!.libraries
      expect(libraries.length).toBeGreaterThan(0)
      for (const library of libraries) {
        if (library.status === '完成' || library.status === '部分完成') {
          const summary = library.summary ?? ''
          for (const marker of ['可行性', '查重', '建议', '证据']) {
            expect(summary, `${library.library} verdict line carries ${marker}`).toContain(marker)
          }
        }
        if (library.status === '失败' || library.status === '未执行') {
          expect((library.reason ?? '').trim().length, `${library.library} carries an honest reason`).toBeGreaterThan(0)
        }
      }

      // ── 第二轮：调研 → 方案草稿接力（SCHEME-GEN-001 E5）──
      const schemeIdle = waitForIdle(ctx, agent)
      agent.followup(createUserMessage({
        content: [{
          type: 'text',
          text: '把本轮调研结论落成方案草稿：用模板 id「孟德尔+转录组/8+ 双疾病转录组MR-4」（人填变量：疾病=乳腺癌、表型=乳腺癌预后），AI 物料按本轮调研结论生成，推不出的写「待定——需人工补充」。生成后给我落盘路径和自检报告。',
        }],
        source: { kind: 'user' },
      }))
      await schemeIdle

      const schemeEvents = agent.session.snapshotEvents()
      writeFileSync(join(EVIDENCE_DIR, 'probe-scheme-events.jsonl'), schemeEvents.map(event => JSON.stringify(event)).join('\n'))

      const schemeCalls = schemeEvents.filter(event =>
        event.type === 'tool/call' && JSON.stringify(event).includes('taolu_scheme_generate'),
      )
      expect(schemeCalls.length, 'a taolu_scheme_generate call in the relay turn').toBeGreaterThan(0)

      const draftWritten = schemeEvents.some(event =>
        event.type === 'tool/result'
        && JSON.stringify(event).includes('scheme-drafts')
        && JSON.stringify(event).includes('.docx'),
      )
      expect(draftWritten, 'the draft docx path in the tool result').toBe(true)
    } finally {
      await ctx.fiber.dispose()
    }
  }, 3_600_000)
})
