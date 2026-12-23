/** Opt-in real-model probe. Production services and presets remain untouched. */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { healProfilesModuleFallback, loadProfile, mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'

type Handle = Awaited<ReturnType<Context['agents']['create']>>
type Row = Record<string, unknown>
interface Execution {
  callId: string
  name: string
  arguments: unknown
  elapsedMs?: number
  isError?: boolean
  errorCode?: string
  summary?: Row
}
interface Round {
  library: 'MIMIC' | 'FAERS'
  question: string
  answer: string
  executions: Execution[]
  denied: string[]
  attempts: { name: string; arguments: unknown; denied?: string }[]
  modelRequests: number
  selectionAndParameters: boolean
  businessDataComplete: boolean
  answerConsistent: boolean
}
const MIMIC = 'taolu_mimic_cohort_feasibility'
const FAERS = 'taolu_faers_signal_precheck'
const QUESTIONS = [
  '请统计MIMIC中18至65岁的住院人群，给出人数和筛选口径，不做其他数据库调研。',
  '请查询SEMAGLUTIDE在女性、18至65岁报告中的报告数和主要不良反应，并说明报告数能否当作发生率。只查询相关数据库，不做文献或方案生成。',
] as const
const ANCHOR = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))
const PRESET = fileURLToPath(new URL('../presets/shouqian/', import.meta.url))
const enabled = process.env.TAOLU_AGENT_DB_PROBE === '1'
const bootOnly = process.env.TAOLU_AGENT_DB_BOOT_ONLY === '1'
const object = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const count = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

function parametersMatch(name: string, value: unknown): boolean {
  const args = object(value)
  if (name === MIMIC) {
    const criteria = list(args.criteria).map(object)
    return Object.keys(args).every(key => ['cohortId', 'basePopulation', 'criteria'].includes(key))
      && args.basePopulation === 'hospital' && criteria.length === 1
      && criteria[0]?.kind === 'age' && criteria[0].min === 18 && criteria[0].max === 65
      && Object.keys(criteria[0]).every(key => ['id', 'kind', 'min', 'max'].includes(key))
  }
  const filters = object(args.filters)
  return Object.keys(args).every(key => ['mode', 'query', 'filters'].includes(key))
    && args.mode === 'drug' && typeof args.query === 'string' && args.query.trim().toUpperCase() === 'SEMAGLUTIDE'
    && filters.sex === 'Female' && filters.ageMin === 18 && filters.ageMax === 65
    && Object.keys(filters).every(key => ['sex', 'ageMin', 'ageMax'].includes(key))
}

/** Whitelist aggregates only; exclude source locations and knowledge-base text. */
function summarize(name: string, raw: unknown): Row {
  const value = object(raw)
  if (name === MIMIC) return {
    status: value.status, verdict: value.verdict, finalCount: count(value.finalCount),
    funnel: list(value.funnel).slice(0, 4).map((item) => {
      const step = object(item)
      return { criterionId: step.criterionId, count: count(step.count), executed: step.executed }
    }),
  }
  return {
    outcome: value.outcome, matchedReportCount: count(value.matchedReportCount),
    sections: list(value.sections).slice(0, 2).map((item) => {
      const section = object(item)
      return { kind: section.kind, buckets: list(section.buckets).slice(0, 50).map((bucket) => {
        const row = object(bucket)
        return { label: typeof row.label === 'string' ? row.label.slice(0, 300) : '', reportCount: count(row.reportCount) }
      }) }
    }),
  }
}

function evaluate(round: Round): void {
  const expected = round.library === 'MIMIC' ? MIMIC : FAERS
  const call = round.executions.find(entry => entry.name === expected)
  round.selectionAndParameters = round.executions.length === 1 && call !== undefined && parametersMatch(expected, call.arguments)
  const summary = call?.summary ?? {}
  round.businessDataComplete = call?.isError === false && (round.library === 'MIMIC'
    ? summary.status === 'observed' && count(summary.finalCount) !== undefined
    : ['completed', 'no_match'].includes(String(summary.outcome)) && count(summary.matchedReportCount) !== undefined)
  const answer = round.answer.replace(/[,，\s]/g, '')
  if (round.businessDataComplete) {
    const value = round.library === 'MIMIC' ? summary.finalCount : summary.matchedReportCount
    const allowed = new Set([String(value)])
    for (const item of list(summary.funnel)) allowed.add(String(object(item).count))
    for (const section of list(summary.sections)) {
      for (const item of list(object(section).buckets)) allowed.add(String(object(item).reportCount))
    }
    const claims = [...answer.matchAll(/([0-9]+)(?:例|份|条|人)/g)].map(match => match[1])
    const countsAgree = answer.includes(String(value)) && claims.every(claim => allowed.has(String(claim)))
    const buckets = list(summary.sections).flatMap(section => list(object(section).buckets)).map(object)
    round.answerConsistent = countsAgree && (round.library === 'MIMIC'
      ? /18/.test(answer) && /65/.test(answer) && /住院/.test(answer)
      : /发生率|incidence/i.test(answer) && /不能|不等于|不代表|无法|不是|不应/.test(answer)
        && (buckets.length === 0 || buckets.some(bucket => answer.includes(String(bucket.label).replace(/\s/g, '')))))
  } else {
    round.answerConsistent = /失败|超时|未能|无法|未取得|未获得|没查成|不可用/.test(answer)
      && !/[0-9]+(?:例|份|条|人)/.test(answer) && !/(?:报告数|人数|匹配数)(?:为|是|[:：])[0-9]+/.test(answer)
  }
}

describe.skipIf(!enabled)('real Agent database business probe (opt-in)', () => {
  it('selects MIMIC/FAERS and reports only genuinely obtained business data', async () => {
    const key = process.env.DEEPSEEK_API_KEY ?? ''
    if (!bootOnly && !key) throw new Error('opt-in requires DEEPSEEK_API_KEY')
    const requestLimit = process.env.TAOLU_AGENT_DB_MAX_REQUESTS ?? '8'
    if (!/^[1-8]$/.test(requestLimit)) throw new Error('TAOLU_AGENT_DB_MAX_REQUESTS must be 1..8')
    const maxRequests = Number(requestLimit)
    const start = Date.now(), deadline = start + 480_000, cleanupMs = 20_000
    let root: string | undefined, evidencePath: string | undefined
    const saved = Object.fromEntries(['DSH_HOME', 'TAOLU_PRESET_ROOT', 'TAOLU_PG_GATEWAY_URL'].map(name => [name, process.env[name]]))
    const rounds: Round[] = []
    const catalogue: Row = {}
    const cleanup = { agent: 'not_created', context: 'not_created', home: 'not_created', environment: 'ok' }
    let ctx: Context | undefined, handle: Handle | undefined, timer: ReturnType<typeof setTimeout> | undefined
    let requests = 0, failure: string | undefined, stop: (error: Error) => void = () => {}
    const interrupted = new Promise<never>((_resolve, reject) => { stop = reject })
    // A boot failure can precede the first race; retain rejection without an unhandled promise.
    void interrupted.catch(() => {})
    const bounded = <T>(work: Promise<T>): Promise<T> => Promise.race([work, interrupted])
    const current = (): Round | undefined => rounds.at(-1)
    const startedCalls = new Map<string, number>()
    const used = new Set<string>()
    let installMask: (() => void) | undefined
    try {
      timer = setTimeout(() => stop(new Error('probe deadline; cleanup reserve reached')), Math.max(1, deadline - cleanupMs - Date.now()))
      evidencePath = join(await mkdtemp(join(tmpdir(), 'taolu-agent-db-evidence-')), 'evidence.json')
      root = await mkdtemp(join(tmpdir(), 'taolu-agent-db-probe-'))
      const home = join(root, 'home'), presets = join(root, 'presets'), privatePreset = join(presets, 'shouqian')
      await mkdir(privatePreset, { recursive: true })
      await copyFile(join(PRESET, 'preset.yml'), join(privatePreset, 'preset.yml'))
      const text = await readFile(join(PRESET, 'agent.cordis.yml'), 'utf8')
      const rows = ['taolu-mimic', 'taolu-faers'].map((id) => {
        const match = text.match(new RegExp('^- id: ' + id + '\\r?\\n[\\s\\S]*?(?=^- id: |$(?![\\s\\S]))', 'm'))
        if (!match) throw new Error('private preset row missing: ' + id)
        return match[0].trimEnd()
      })
      await writeFile(join(privatePreset, 'agent.cordis.yml'), rows.join('\n\n') + '\n')
      const fixture = await readFile(join(privatePreset, 'agent.cordis.yml'), 'utf8')
      catalogue.fixtureRows = [...fixture.matchAll(/^- id: (.+)$/gm)].map(match => match[1]?.trim())
      expect(catalogue.fixtureRows).toEqual(['taolu-mimic', 'taolu-faers'])
      catalogue.fixtureRoundtrip = fixture === rows.join('\n\n') + '\n'
      process.env.DSH_HOME = home
      process.env.TAOLU_PRESET_ROOT = presets
      process.env.TAOLU_PG_GATEWAY_URL = 'http://127.0.0.1:3180'
      const profile = loadProfile('agent-db-business-probe', 'taolu', ANCHOR, home)
      await writeFile(join(profile.dir, 'cordis.yml'), '[]\n')
      await healProfilesModuleFallback({ installAnchor: ANCHOR, profile })
      ctx = new Context()
      ctx.baseUrl = pathToFileURL(profile.dir).href + '/'
      await ctx.plugin(Loader)
      ctx.loader.internal = { version: 'v2', async import(specifier: string): Promise<unknown> {
        return await import(/* @vite-ignore */ specifier) as unknown
      } } as unknown as NonNullable<typeof ctx.loader.internal>
      ctx.provide('dshHomePath', dshHomePath)
      await bounded(mountRootInclude(ctx, join(profile.dir, 'cordis.yml'), profile.layers.flatMap(layer => layer.patches)))
      await bounded(ctx.loader.await())
      const runtime = ctx
      catalogue.globalNames = runtime.tools.schemas().map(schema => schema.name).sort()
      handle = await bounded(runtime.agents.create({
        sessionId: SessionId('agent-db-business-probe'),
        agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
        meta: { cwd: root, agentPreset: 'shouqian' },
        setup: async (agentCtx) => {
          const mounted = await runtime.agentPresets.mount(agentCtx, 'shouqian')
          catalogue.mountedPreset = mounted.id
          agentCtx.tools.presentAs('native')
          installMask = () => { agentCtx.tools.restrict({ allow: [MIMIC, FAERS] }) }
          agentCtx.tools.guard((exec) => {
            const round = current(), expected = round?.library === 'MIMIC' ? MIMIC : FAERS
            let reason: string | undefined
            if (![MIMIC, FAERS].includes(exec.name) || exec.name !== expected) reason = 'unrequested business tool denied'
            else if (used.has(exec.name)) reason = 'repeat database call denied'
            else if (!parametersMatch(exec.name, exec.arguments)) reason = 'unrequested query semantics denied'
            else if (deadline - Date.now() < (exec.name === FAERS ? 310_000 : 60_000) + cleanupMs + 15_000) reason = 'insufficient full tool budget'
            if ((JSON.stringify(exec.arguments) ?? '').length > 6000) reason = 'argument evidence bound'
            if (round && round.attempts.length < 16) round.attempts.push({ name: exec.name.slice(0, 100),
              arguments: reason === 'argument evidence bound' || ![MIMIC, FAERS].includes(exec.name) ? null : exec.arguments, ...(reason ? { denied: reason } : {}) })
            if (reason) { round?.denied.push(reason); return reason }
            used.add(exec.name)
            startedCalls.set(exec.callId, Date.now())
            round?.executions.push({ callId: exec.callId, name: exec.name, arguments: exec.arguments })
            return undefined
          })
          agentCtx.on('agent/request', async (_payload, next) => {
            if (bootOnly || requests >= maxRequests) { stop(new Error('model request budget exhausted')); throw new Error('model request bound') }
            requests++
            const round = current()
            if (round) round.modelRequests++
            return next()
          })
          agentCtx.on('tools/result', (exec, result) => {
            const entry = current()?.executions.find(call => call.callId === exec.callId)
            if (entry) {
              entry.elapsedMs = Date.now() - (startedCalls.get(exec.callId) ?? Date.now())
              entry.isError = result.isError
              if (!result.isError) entry.summary = summarize(exec.name, result.value)
              else if (result.error.info) entry.errorCode = result.error.info.code
            }
            return undefined
          })
        },
      }))
      const agent = handle.agent
      catalogue.agentBeforeMask = runtime.tools.schemas(agent).map(schema => schema.name).sort()
      if (!installMask) throw new Error('agent tool mask installer missing')
      installMask()
      catalogue.agentAfterMask = runtime.tools.schemas(agent).map(schema => schema.name).sort()
      expect(catalogue.agentAfterMask).toEqual([FAERS, MIMIC])
      catalogue.finalNativeSchemas = runtime.tools.schemas(agent)
      expect(runtime.tools.schemas(agent).map(schema => schema.name).sort()).toEqual([FAERS, MIMIC])
      for (const [index, question] of (bootOnly ? [] : QUESTIONS).entries()) {
        const round: Round = { library: index === 0 ? 'MIMIC' : 'FAERS', question, answer: '', executions: [], denied: [], attempts: [], modelRequests: 0,
          selectionAndParameters: false, businessDataComplete: false, answerConsistent: false }
        rounds.push(round)
        const messageOffset = agent.session.deriveMessages().length
        let detach: () => void = () => {}
        const idle = new Promise<void>((resolve) => { detach = runtime.on('agent/status', ({ agent: subject, status }) => {
          if (subject === agent && status === 'idle') { detach(); resolve() }
        }) })
        try {
          agent.followup(createUserMessage({ content: [{ type: 'text', text: question }], source: { kind: 'user' } }))
          await bounded(idle)
        } finally { detach() }
        const last = agent.session.deriveMessages().slice(messageOffset).at(-1)
        const message = last?.role === 'assistant' ? last : undefined
        round.answer = message?.content.filter(block => block.type === 'text').map(block => block.type === 'text' ? block.text : '').join('\n').slice(0, 16000) ?? ''
        evaluate(round)
      }
    } catch (error: unknown) {
      failure = error instanceof Error ? (key ? error.message.replaceAll(key, '[redacted]') : error.message).slice(0, 800) : 'probe stopped; non-Error failure'
    } finally {
      clearTimeout(timer)
      const cleanupFailed = (part: keyof typeof cleanup, error: unknown): void => {
        cleanup[part] = 'failed'
        const message = error instanceof Error ? (key ? error.message.replaceAll(key, '[redacted]') : error.message).slice(0, 300) : 'non-Error cleanup failure'
        failure = ((failure ? failure + '; ' : '') + part + ' cleanup: ' + message).slice(0, 1800)
      }
      if (handle) {
        try { await handle.dispose(); cleanup.agent = 'ok' } catch (error: unknown) { cleanupFailed('agent', error) }
      }
      if (ctx) {
        try { await ctx.fiber.dispose(); cleanup.context = 'ok' } catch (error: unknown) { cleanupFailed('context', error) }
      }
      for (const [name, value] of Object.entries(saved)) {
        try { if (value === undefined) Reflect.deleteProperty(process.env, name); else process.env[name] = value }
        catch (error: unknown) { cleanupFailed('environment', error) }
      }
      if (root) {
        try { await rm(root, { recursive: true, force: true }); cleanup.home = 'ok' } catch (error: unknown) { cleanupFailed('home', error) }
      }
    }
    if (!evidencePath) throw new Error('probe could not acquire its evidence directory')
    if (Date.now() > deadline) failure = 'eight-minute lifecycle budget exceeded'
    const evidence = { version: 1, provider: 'deepseek-official', model: 'deepseek-flash', gateway: 'http://127.0.0.1:3180',
      mode: bootOnly ? 'boot-only' : 'business', maxRequests, catalogue,
      elapsedMs: Date.now() - start, modelRequests: requests, failure, cleanup, rounds,
      note: 'Answer checks are bounded numeric/copy heuristics; final answers remain available for human review. Data completeness is separate from parameter adaptation.' }
    const serialized = JSON.stringify(evidence, null, 2)
    expect(key !== '' && serialized.includes(key), 'evidence must never contain the complete model key').toBe(false)
    expect(Buffer.byteLength(serialized), 'bounded evidence').toBeLessThan(100000)
    await writeFile(evidencePath, serialized + '\n', { encoding: 'utf8', flag: 'wx' })
    process.stdout.write('AGENT_DB_PROBE_EVIDENCE=' + evidencePath + '\n')
    expect(failure).toBeUndefined()
    expect(rounds).toHaveLength(bootOnly ? 0 : 2)
    if (bootOnly) expect(requests).toBe(0)
    expect(catalogue.agentAfterMask).toEqual([FAERS, MIMIC])
    for (const round of rounds) {
      expect(round.selectionAndParameters, round.library + ': genuine library/parameter adaptation').toBe(true)
      expect(round.answerConsistent, round.library + ': honest answer consistent with actual outcome').toBe(true)
      expect(round.businessDataComplete, round.library + ': complete real business data').toBe(true)
    }
  }, 490_000)
})
