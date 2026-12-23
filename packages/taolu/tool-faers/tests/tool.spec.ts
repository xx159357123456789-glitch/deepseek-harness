/**
 * The precheck run shape against the fake server: the three distinguishable
 * settlement states, the four audit-accident regressions, the model-facing
 * text, the presentation functions, and the tool registration surface.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  FakePostgres,
  answerQuery,
  type FakePostgresScript,
} from './helpers/fake-postgres.ts'
import { FaersError } from '../src/errors.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from '../src/wire.ts'
import { FAERS_META_VERSION, FAERS_TOOL_NAME } from '../src/constants.ts'
import {
  applyTaoluFaersTool,
  faersMetaFromResult,
  fromThrown,
  presentFaersCall,
  presentFaersResult,
  renderResult,
  runSignalPrecheck,
} from '../src/tool.ts'
import * as TaoluFaers from '../src/index.ts'
import type { FaersConfig, FaersSignalPrecheckRecord } from '../src/types.ts'

const PASSWORD = 'tool-spec-password'

const servers: FakePostgres[] = []

/** Start one tracked fake server. */
async function listen(script: FakePostgresScript): Promise<FakePostgres> {
  const server = await FakePostgres.listen(script)
  servers.push(server)
  return server
}

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(servers.splice(0).map(server => server.close()))
})

/** The deployment configuration under test. */
function configFor(overrides: Partial<FaersConfig> = {}): FaersConfig {
  return {
    connectionEnvPrefix: 'FAERS_PG',
    maxRows: 50,
    maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
    requestTimeoutMs: 5_000,
    ...overrides,
  }
}

/** The environment the run reads credentials from. */
function envFor(port: number): Record<string, string | undefined> {
  return {
    FAERS_PG_HOST: '127.0.0.1',
    FAERS_PG_PORT: String(port),
    FAERS_PG_USER: 'faers_reader',
    FAERS_PG_PASSWORD: PASSWORD,
    FAERS_PG_DATABASE: 'faers',
  }
}

/** Run one precheck against one server. */
async function run(script: FakePostgresScript, config: FaersConfig = configFor()): Promise<{
  outcome: Awaited<ReturnType<typeof runSignalPrecheck>>
  server: FakePostgres
}> {
  const server = await listen(script)
  const outcome = await runSignalPrecheck(
    { mode: 'drug', query: 'aspirin' },
    config,
    envFor(server.port),
    new AbortController().signal,
  )
  return { outcome, server }
}

/** A settled record, failing the case when the run failed. */
function settled(outcome: Awaited<ReturnType<typeof runSignalPrecheck>>): FaersSignalPrecheckRecord {
  if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.code}: ${outcome.message}`)
  return outcome.record
}

describe('runSignalPrecheck settlement states', () => {
  it('settles a drug precheck with rows as completed, carrying the matched count and both facets', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['1234']]),
      answerQuery(['label', 'report_count'], [['Headache', '980'], ['Nausea', '402']]),
      answerQuery(['label', 'report_count'], [['Gastrointestinal disorders', '1100']]),
    ]
    const { outcome, server } = await run({
      onMessages: socket => socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], [])),
    })
    const record = settled(outcome)
    expect(record.tool).toBe(FAERS_TOOL_NAME)
    expect(record.metaVersion).toBe(FAERS_META_VERSION)
    expect(record.mode).toBe('drug')
    expect(record.query).toBe('aspirin')
    expect(record.outcome).toBe('completed')
    expect(record.matchedReportCount).toBe(1234)
    expect(record.sections.map(section => section.kind)).toEqual(['reaction_pt', 'reaction_soc'])
    expect(record.sections[0]?.buckets).toEqual([
      { label: 'Headache', reportCount: 980 },
      { label: 'Nausea', reportCount: 402 },
    ])
    expect(record.source.id).toBe('faers-postgres')
    expect(record.source.locator).toBe(`127.0.0.1:${String(server.port)}/faers`)
    expect(record.source.version).toBe('16.2 (fake)')
    expect(Number.isFinite(Date.parse(record.retrievedAt))).toBe(true)
    expect(record.conclusion).toContain('1234')
    expect(record.conclusion).toContain('报告数不等于发生率')
    expect(record.limitations[0]).toContain('报告数不等于发生率，也不构成因果关系的证据')
  })

  it('settles a healthy query with zero matches as no_match — not as a failure, not as a success lie', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['0']]),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
    ]
    const { outcome } = await run({
      onMessages: socket => socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], [])),
    })
    const record = settled(outcome)
    expect(record.outcome).toBe('no_match')
    expect(record.matchedReportCount).toBe(0)
    expect(record.sections.every(section => section.buckets.length === 0)).toBe(true)
    expect(record.conclusion).toContain('没有匹配')
    expect(record.limitations.some(line => line.includes('零匹配'))).toBe(true)
  })

  it('fails a call whose database cannot be reached, with no record at all', async () => {
    const { outcome } = await run({
      onStartup: socket => socket.destroy(),
    })
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_UNAVAILABLE' })
    if (outcome.kind === 'failure') expect(outcome.message).not.toContain(PASSWORD)
  }, 10_000)

  it('fails a call whose configured credentials are absent, before any socket opens', async () => {
    const server = await listen({})
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      configFor(),
      { FAERS_PG_HOST: '127.0.0.1' },
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'CONFIGURATION' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('FAERS_PG_PORT')
    await server.close()
  })

  it('times a hung source out as TIMEOUT, distinct from both other failure modes', async () => {
    const { outcome } = await run({
      onStartup: () => {
        // Intentionally silent.
      },
    }, configFor({ requestTimeoutMs: 100 }))
    expect(outcome).toMatchObject({ kind: 'failure', code: 'TIMEOUT' })
  }, 10_000)
})

describe('runSignalPrecheck modes and readings', () => {
  it('carries no matched count in the disease mode and lists indications', async () => {
    const server = await listen({
      onMessages: socket => socket.write(answerQuery(['label', 'report_count'], [['Headache', '55'], ['Migraine', '12']])),
    })
    const outcome = await runSignalPrecheck(
      { mode: 'disease', query: '头痛' },
      configFor(),
      envFor(server.port),
      new AbortController().signal,
    )
    const record = settled(outcome)
    expect(record.matchedReportCount).toBeNull()
    expect(record.sections).toEqual([
      { kind: 'indication', buckets: [{ label: 'Headache', reportCount: 55 }, { label: 'Migraine', reportCount: 12 }] },
    ])
    expect(record.conclusion).toContain('适应症')
  })

  it('lists drugs in the reaction mode', async () => {
    const server = await listen({
      onMessages: socket => socket.write(answerQuery(['label', 'report_count'], [['IBUPROFEN', '77']])),
    })
    const outcome = await runSignalPrecheck(
      { mode: 'reaction', query: '恶心' },
      configFor(),
      envFor(server.port),
      new AbortController().signal,
    )
    const record = settled(outcome)
    expect(record.sections).toEqual([
      { kind: 'drug', buckets: [{ label: 'IBUPROFEN', reportCount: 77 }] },
    ])
    expect(record.conclusion).toContain('首选术语')
  })

  it('stays completed with empty facets when the drug matched but no facet has rows', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['5']]),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
    ]
    const { outcome } = await run({
      onMessages: socket => socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], [])),
    })
    const record = settled(outcome)
    expect(record.outcome).toBe('completed')
    expect(record.sections.map(section => section.buckets.length)).toEqual([0, 0])
  })

  it('states the row bound when a facet family comes back at the configured limit', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['5']]),
      answerQuery(['label', 'report_count'], Array.from({ length: 3 }, (_, index) => [`pt${String(index)}`, String(index)])),
      answerQuery(['label', 'report_count'], []),
    ]
    const { outcome } = await run({
      onMessages: socket => socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], [])),
    }, configFor({ maxRows: 3 }))
    const record = settled(outcome)
    expect(record.limitations.some(line => line.includes('最多返回 3 行'))).toBe(true)
  })

  it('fails a count reading that is not one numeric report_count row', async () => {
    for (const script of [
      answerQuery(['count'], [['5']]),
      answerQuery(['report_count'], [['5'], ['6']]),
      answerQuery(['report_count'], [['12x']]),
      answerQuery(['report_count'], [[null]]),
      answerQuery(['report_count'], [['5', '6']]),
    ]) {
      const { outcome } = await run({ onMessages: socket => socket.write(script) })
      expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_RESULT' })
    }
  })

  it('fails a facet reading with unexpected columns, bad labels, or duplicate labels', async () => {
    for (const script of [
      answerQuery(['label'], [['a', '1']]),
      answerQuery(['label', 'report_count'], [['', '1']]),
      answerQuery(['label', 'report_count'], [['a', 'x']]),
      answerQuery(['label', 'report_count'], [['a', '1'], ['A', '2']]),
      answerQuery(['label', 'report_count'], [['a', '-1']]),
      answerQuery(['label', 'report_count'], [['a']]),
    ]) {
      const { outcome } = await run({
        onMessages: socket => socket.write(Buffer.concat([
          answerQuery(['report_count'], [['5']]),
          script,
          answerQuery(['label', 'report_count'], []),
        ])),
      })
      expect(outcome, script.toString()).toMatchObject({ kind: 'failure', code: 'INVALID_RESULT' })
    }
  })

  it('rejects a blank or over-long keyword and an unknown mode before touching the network', async () => {
    const server = await listen({})
    const env = envFor(server.port)
    for (const query of ['', '   ', 'x'.repeat(WIRE_BOUNDS.keyword + 1)]) {
      const outcome = await runSignalPrecheck({ mode: 'drug', query }, configFor(), env, new AbortController().signal)
      expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    }
    const outcome = await runSignalPrecheck(
      { mode: 'table' as 'drug', query: 'aspirin' },
      configFor(),
      env,
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(server.received).toHaveLength(0)
    await server.close()
  })

  it('throws the abort identity for an already-aborted call', async () => {
    const server = await listen({})
    const controller = new AbortController()
    controller.abort()
    await expect(runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      configFor(),
      envFor(server.port),
      controller.signal,
    )).rejects.toMatchObject({ name: 'AbortError' })
    await server.close()
  })
})

describe('fromThrown', () => {
  it('rethrows cancellation, carries stable codes, and wraps everything else', () => {
    const controller = new AbortController()
    controller.abort()
    expect(() => fromThrown(controller.signal.reason)).toThrow()
    expect(fromThrown(new FaersError('TIMEOUT', 'boom'))).toEqual({ kind: 'failure', code: 'TIMEOUT', message: 'boom' })
    expect(fromThrown(new Error('plain'))).toEqual({ kind: 'failure', code: 'SOURCE_UNAVAILABLE', message: 'plain' })
    expect(fromThrown(42)).toEqual({ kind: 'failure', code: 'SOURCE_UNAVAILABLE', message: '42' })
  })
})

describe('renderResult', () => {
  it('renders the conclusion, the source facts, the non-empty facets, and the limitations', () => {
    const record: FaersSignalPrecheckRecord = {
      provenance: {
        sourceId: 'faers-postgres', query: 'aspirin', queriedAt: '2026-09-14T08:00:00.000Z',
        dataVersion: '16.2', toolName: FAERS_TOOL_NAME,
      },
      tool: FAERS_TOOL_NAME,
      metaVersion: FAERS_META_VERSION,
      engine: 'faers-postgres',
      mode: 'drug',
      query: 'aspirin',
      outcome: 'completed',
      matchedReportCount: 1234,
      sections: [
        { kind: 'reaction_pt', buckets: [{ label: 'Headache', reportCount: 980 }] },
        { kind: 'reaction_soc', buckets: [] },
      ],
      source: { id: 'faers-postgres', locator: '127.0.0.1:5432/faers', version: '16.2' },
      retrievedAt: '2026-09-14T08:00:00.000Z',
      conclusion: '已连接 FAERS 数据库。',
      limitations: ['FAERS 为自发报告数据库：报告数不等于发生率，也不构成因果关系的证据。'],
    }
    const text = renderResult(record)
    expect(text).toContain('已连接 FAERS 数据库。')
    expect(text).toContain('来源：127.0.0.1:5432/faers（版本 16.2）')
    expect(text).toContain('检索时间：2026-09-14T08:00:00.000Z')
    expect(text).toContain('匹配报告数：1234')
    expect(text).toContain('不良反应（首选术语 PT）：')
    expect(text).toContain('- Headache：980 份报告')
    expect(text).not.toContain('系统器官分类 SOC：')
    expect(text).toContain('限制：')
    expect(text).toContain('报告数不等于发生率')
    const diseaseRender = renderResult({ ...record, mode: 'disease', matchedReportCount: null })
    expect(diseaseRender).not.toContain('匹配报告数')
  })
})

describe('presentation', () => {
  it('titles the pending card by the keyword, falling back to the tool name', () => {
    expect(presentFaersCall({ query: '布洛芬' })).toMatchObject({ card: 'generic', title: '布洛芬' })
    expect(presentFaersCall({})).toMatchObject({ card: 'generic', title: FAERS_TOOL_NAME })
    expect(presentFaersCall({ query: '   ' })).toMatchObject({ title: FAERS_TOOL_NAME })
  })

  it('narrows a result meta exactly when it is this package\'s completed record', () => {
    const record = {
      tool: FAERS_TOOL_NAME,
      metaVersion: FAERS_META_VERSION,
      conclusion: '结论',
    }
    expect(faersMetaFromResult({ content: [], isError: false, meta: record })).toBe(record)
    for (const meta of [undefined, null, 'text', 7, [], { tool: 'other' }, { tool: FAERS_TOOL_NAME }, { tool: FAERS_TOOL_NAME, metaVersion: 1 }]) {
      // The metas are deliberately outside the JsonValue face; the payload
      // crosses as the raw result the narrowing must reject.
      expect(faersMetaFromResult({ content: [], isError: false, meta } as unknown as ToolResult)).toBeUndefined()
    }
    expect(faersMetaFromResult({ content: [], isError: true, meta: record })).toBeUndefined()
  })

  it('presents the conclusion card for a readable record and nothing otherwise', () => {
    const result = { content: [], isError: false, meta: { tool: FAERS_TOOL_NAME, metaVersion: FAERS_META_VERSION, conclusion: '结论行' } } as unknown as ToolResult
    expect(presentFaersResult(result)).toMatchObject({ card: 'generic', title: '结论行' })
    expect(presentFaersResult({ content: [], isError: true })).toBeUndefined()
    expect(presentFaersResult({ content: [], isError: false })).toBeUndefined()
  })
})

/** The registry exec context a direct definition call needs. */
function execFor(signal: AbortSignal): Parameters<ToolDefinition['execute']>[1] {
  return { signal } as Parameters<ToolDefinition['execute']>[1]
}

describe('applyTaoluFaersTool', () => {
  /** Capture the definition a registration hands to the tools registry. */
  function register(config: FaersConfig = configFor()): { definition: ToolDefinition; dispose: () => void } {
    let definition: ToolDefinition | undefined
    const disposer = applyTaoluFaersTool({
      tools: {
        register: (tool: ToolDefinition) => {
          definition = tool
          return () => {
            definition = undefined
          }
        },
      },
    } as unknown as Context, config)
    if (definition === undefined) throw new Error('the plugin registered nothing')
    return { definition, dispose: disposer }
  }

  it('registers the one tool and removes it on disposal', () => {
    const { definition, dispose } = register()
    expect(definition.name).toBe(FAERS_TOOL_NAME)
    expect(definition.description).toContain('never incidence rates')
    dispose()
  })

  it('executes end to end through the registered definition, using process.env', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['42']]),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
    ]
    const server = await listen({
      onMessages: socket => socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], [])),
    })
    vi.stubEnv('FAERS_PG_HOST', '127.0.0.1')
    vi.stubEnv('FAERS_PG_PORT', String(server.port))
    vi.stubEnv('FAERS_PG_USER', 'faers_reader')
    vi.stubEnv('FAERS_PG_PASSWORD', PASSWORD)
    vi.stubEnv('FAERS_PG_DATABASE', 'faers')
    const { definition } = register()
    const value = await definition.execute({ mode: 'drug', query: ' aspirin ' }, execFor(new AbortController().signal)) as FaersSignalPrecheckRecord
    expect(value.outcome).toBe('completed')
    expect(value.matchedReportCount).toBe(42)
    expect(value.query).toBe('aspirin')
    const rendered = definition.output.render({}, value as unknown as JsonValue)
    expect(rendered).toHaveLength(1)
    expect(definition.output.presentationMeta?.({}, value as unknown as JsonValue)).toBe(value)
    expect(definition.presentCall?.({ mode: 'drug', query: 'aspirin' })).toBeDefined()
    expect(definition.presentResult?.({ mode: 'drug', query: 'aspirin' }, { content: [], isError: false, meta: value } as unknown as ToolResult)).toBeDefined()
    expect(definition.isConcurrencySafe?.({ mode: 'drug', query: 'aspirin' })).toBe(true)
  }, 10_000)

  it('throws the stable error a failed run maps to', async () => {
    vi.stubEnv('FAERS_PG_HOST', '127.0.0.1')
    vi.stubEnv('FAERS_PG_PORT', '1')
    vi.stubEnv('FAERS_PG_USER', 'faers_reader')
    vi.stubEnv('FAERS_PG_PASSWORD', PASSWORD)
    vi.stubEnv('FAERS_PG_DATABASE', 'faers')
    const { definition } = register()
    await expect(definition.execute({ mode: 'drug', query: 'aspirin' }, execFor(new AbortController().signal)))
      .rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  }, 10_000)

  it('propagates a configuration failure the activation check raises', () => {
    expect(() => {
      TaoluFaers.apply(
        { tools: { register: () => (): void => { /* the stub registers nothing durable */ } } } as unknown as Context,
        configFor({ maxRows: 0 }),
      )
    }).toThrow(/maxRows must be a positive integer/)
  })
})
