// @vitest-environment jsdom
/**
 * The aggregate research card: what one Turn's own tool events and the report
 * envelope add up to.
 *
 * The cases pin the three decisions the card exists for. First, a per-library
 * row is what this Turn actually called and settled, never what the report
 * claims: the fixtures run three libraries and file a report whose claims
 * disagree about one of them. Second, an unreadable envelope renders no card at
 * all, so the generic Tool card keeps a payload this build cannot read. Third,
 * the fold is a function of State and one event, so an older page prepended
 * under a settled tail reaches the same card as a complete replace.
 */
import { Context } from '@deepseek-ai/cordis'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { SessionLiveEventEntry } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ChatConversationViewNode, ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import {
  ConversationNodeAssembler,
  type ConversationNodeDefinition, type ConversationViewDefinition,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import {
  ResearchCardNodeView, type ResearchCardNodeViewProps,
} from '../src/client/ResearchCardNodeView.tsx'
import { en, zh, type TaoluResearchT } from '../src/client/locales.ts'
import {
  RESEARCH_CARD_KIND, RESEARCH_LIBRARY_TOOLS, RESEARCH_REPORT_META_VERSION, RESEARCH_REPORT_TOOL_NAME,
  TAOLU_RESEARCH_LIBRARIES, researchCardDefinition, researchReportOf,
  type ResearchCardChatData,
} from '../src/client/research-card.ts'

afterEach(cleanup)

/** Marks a report call that settled with no durable payload at all. */
const NO_ENVELOPE = Symbol('no envelope')

/** The minimal Chat snapshot this spec's target builder publishes. */
interface ChatSnapshot {
  readonly nodes: ReadonlyMap<string, ChatConversationViewNode>
}

class TestEventDefinitions {
  entries(): readonly ConversationNodeDefinition[] { return [researchCardDefinition] }
  fallbackEntry(): undefined { return undefined }
}

class TestViewDefinitions {
  entries(): readonly ConversationViewDefinition[] { return [chatViewDefinition] }
}

const chatViewDefinition: ConversationViewDefinition<ChatConversationViewNode, ChatSnapshot> = {
  target: 'chat',
  create: () => {
    let nodes = new Map<string, ChatConversationViewNode>()
    const snapshot = (): ChatSnapshot => ({ nodes })
    return {
      empty: snapshot(),
      replace: ({ nodes: values }) => {
        nodes = new Map(values.map(node => [node.key, node]))
        return snapshot()
      },
      apply: ({ upserts }) => {
        nodes = new Map(nodes)
        for (const node of upserts) nodes.set(node.key, node)
        return snapshot()
      },
    }
  },
}

/**
 * One durable entry as the session window hands it to the assembler.
 * @param seq - logical sequence.
 * @param type - event type.
 * @param data - event payload.
 * @param surfaceOp - surface operation; a `tool/result` only counts when appended.
 * @returns the window entry.
 */
function at(seq: number, type: string, data: unknown, surfaceOp?: 'append'): SessionLiveEventEntry {
  return {
    type: 'event',
    event: { seq, time: seq * 100, type, data, ...surfaceOp === undefined ? {} : { surfaceOp } } as SessionEvent,
  }
}

/**
 * Build one assembler over a window.
 * @param entries - durable entries in ascending sequence.
 * @param hasMore - whether older history exists below the window.
 * @returns the activated assembler.
 */
function assembler(entries: readonly SessionLiveEventEntry[], hasMore = false): ConversationNodeAssembler {
  const value = new ConversationNodeAssembler(new TestEventDefinitions(), new TestViewDefinitions())
  value.replaceWindow(entries, hasMore)
  value.activateTarget('chat')
  return value
}

/**
 * Every research card node in one assembled window.
 * @param value - the assembler to read.
 * @returns the card nodes it published.
 */
function cardNodes(value: ConversationNodeAssembler): readonly ChatConversationViewNode[] {
  const snapshot = value.snapshot('chat') as ChatSnapshot
  return [...snapshot.nodes.values()].filter(node => node.kind === RESEARCH_CARD_KIND)
}

/**
 * The first research card's payload in one assembled window.
 * @param value - the assembler to read.
 * @returns the payload, or undefined when no card was published.
 */
function cardData(value: ConversationNodeAssembler): ResearchCardChatData | undefined {
  return cardNodes(value)[0]?.data as ResearchCardChatData | undefined
}

/**
 * One tool call in the turn under test.
 * @param seq - logical sequence.
 * @param callId - call identity pairing it with its result.
 * @param name - wire tool name.
 * @param turn - owning turn.
 * @returns the window entry.
 */
function callEvent(seq: number, callId: string, name: string, turn = 1): SessionLiveEventEntry {
  return at(seq, 'tool/call', { turn, step: 1, callId, name, arguments: '{}' })
}

/**
 * One settled tool result in the turn under test.
 * @param seq - logical sequence.
 * @param callId - the call this settles.
 * @param settled - outcome and optional durable payload.
 * @param turn - owning turn.
 * @returns the window entry.
 */
function resultEvent(
  seq: number,
  callId: string,
  settled: { isError: boolean; meta?: unknown },
  turn = 1,
): SessionLiveEventEntry {
  return at(seq, 'tool/result', {
    turn,
    step: 1,
    message: {
      source: { callId },
      content: [{ type: 'tool-result', toolCallId: callId, content: [], isError: settled.isError }],
    },
    ...settled.meta === undefined ? {} : { meta: settled.meta },
  }, 'append')
}

/**
 * The report envelope the fixtures file, as the durable payload carries it.
 * @param overrides - fields this case replaces.
 * @returns the payload a report call settles with.
 */
function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tool: RESEARCH_REPORT_TOOL_NAME,
    metaVersion: RESEARCH_REPORT_META_VERSION,
    topic: '乳腺癌 全库调研',
    libraries: [
      { library: 'gbd', status: '完成', evidenceCount: 12, summary: 'GBD 分类表收录该疾病' },
      { library: 'geo', status: '部分完成', evidenceCount: 3, summary: '只读到一个数据集' },
      { library: 'mr', status: '部分完成', evidenceCount: 0, summary: '工具变量不足' },
      { library: 'tcga', status: '未执行', evidenceCount: 0, summary: '本部署没有该库', reason: '本部署未接入' },
    ],
    conclusion: '三库取到读数，一库不可用。',
    limitations: ['GEO 只读到一个数据集'],
    ...overrides,
  }
}

/**
 * One complete Turn: three real library calls, one of them failed, plus the report.
 * @param meta - the report payload the report call settles with; `NO_ENVELOPE`
 * files a result that carries none at all.
 * @returns the durable window.
 */
function completeEvents(meta: unknown = envelope()): SessionLiveEventEntry[] {
  return [
    at(1, 'turn/start', { turn: 1 }),
    at(2, 'step/start', { turn: 1, step: 1 }),
    callEvent(3, 'call-gbd', RESEARCH_LIBRARY_TOOLS.gbd),
    resultEvent(4, 'call-gbd', { isError: false }),
    callEvent(5, 'call-geo', RESEARCH_LIBRARY_TOOLS.geo),
    resultEvent(6, 'call-geo', { isError: false }),
    callEvent(7, 'call-mr', RESEARCH_LIBRARY_TOOLS.mr),
    resultEvent(8, 'call-mr', { isError: true }),
    callEvent(9, 'call-report', RESEARCH_REPORT_TOOL_NAME),
    resultEvent(10, 'call-report', {
      isError: false,
      ...meta === NO_ENVELOPE ? {} : { meta },
    }),
    at(11, 'step/end', { turn: 1, step: 1 }),
    at(12, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
}

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): TaoluResearchT {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as TaoluResearchT
}

const zhSeat = seat(zh)
const enSeat = seat(en)

/** Every rendered library row as its library and event-derived status. */
function renderedRows(): readonly (readonly [string | null, string | null])[] {
  return [...document.querySelectorAll('[data-library]')]
    .map(row => [row.getAttribute('data-library'), row.getAttribute('data-status')] as const)
}

/**
 * Render the card for one payload.
 * @param data - the payload a Node carries.
 * @param t - the translate seat to render under.
 */
function renderCard(data: ResearchCardChatData, t: TaoluResearchT = zhSeat): void {
  const node: ChatNode<'taolu-research-card'> = {
    key: 'taolu-research-card1',
    kind: RESEARCH_CARD_KIND,
    id: '1',
    target: 'chat',
    anchorSeq: 1,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data,
  }
  render(<ResearchCardNodeView {...({ node, t } as unknown as ResearchCardNodeViewProps)} />)
}

describe('the literals this reader mirrors from the Host', () => {
  it('names the report tool and the envelope version the Host persists', () => {
    expect(RESEARCH_REPORT_TOOL_NAME).toBe('taolu_research_report')
    expect(RESEARCH_REPORT_META_VERSION).toBe(1)
  })

  it('maps every closed-roster library to the wire tool a session calls', () => {
    expect(TAOLU_RESEARCH_LIBRARIES)
      .toEqual(['gbd', 'bibliometrics', 'geo', 'nhanes', 'mr', 'mimic', 'faers', 'tcga'])
    expect(Object.keys(RESEARCH_LIBRARY_TOOLS)).toEqual([...TAOLU_RESEARCH_LIBRARIES])
    expect(RESEARCH_LIBRARY_TOOLS).toEqual({
      gbd: 'taolu_gbd_feasibility',
      bibliometrics: 'taolu_literature_feasibility',
      geo: 'taolu_geo_feasibility',
      nhanes: 'taolu_nhanes_dictionary_lookup',
      mr: 'taolu_mr_catalog_search',
      mimic: 'taolu_mimic_cohort_feasibility',
      faers: 'taolu_faers_signal_precheck',
      tcga: 'taolu_tcga_availability',
    })
  })
})

describe('researchReportOf reading a durable payload', () => {
  it('reads the envelope the Host persists', () => {
    const report = researchReportOf(envelope())

    expect(report?.topic).toBe('乳腺癌 全库调研')
    expect(report?.conclusion).toBe('三库取到读数，一库不可用。')
    expect(report?.limitations).toEqual(['GEO 只读到一个数据集'])
    expect(report?.libraries).toEqual([
      { library: 'gbd', status: '完成', evidenceCount: 12, summary: 'GBD 分类表收录该疾病' },
      { library: 'geo', status: '部分完成', evidenceCount: 3, summary: '只读到一个数据集' },
      { library: 'mr', status: '部分完成', evidenceCount: 0, summary: '工具变量不足' },
      {
        library: 'tcga', status: '未执行', evidenceCount: 0, summary: '本部署没有该库', reason: '本部署未接入',
      },
    ])
  })

  it('refuses a payload this build cannot read', () => {
    const payloads: readonly (readonly [string, unknown])[] = [
      ['no payload at all', undefined],
      ['a payload that is not an object', 'taolu_research_report'],
      ['a null payload', null],
      ['an array payload', []],
      ['another tool', envelope({ tool: 'taolu_gbd_feasibility' })],
      ['an envelope version this reader does not know', envelope({ metaVersion: RESEARCH_REPORT_META_VERSION + 1 })],
      ['a version that is not a number', envelope({ metaVersion: '1' })],
      ['a topic that is not text', envelope({ topic: 7 })],
      ['an empty topic', envelope({ topic: '' })],
      ['a conclusion that is not text', envelope({ conclusion: 7 })],
      ['limitations that are not a list', envelope({ limitations: 'none' })],
      ['a limitation that is not text', envelope({ limitations: [7] })],
      ['libraries that are not a list', envelope({ libraries: {} })],
      ['no library at all', envelope({ libraries: [] })],
      ['a library that is not an object', envelope({ libraries: [7] })],
      ['a library outside the closed roster', envelope({
        libraries: [{ library: 'ukb', status: '完成', evidenceCount: 0, summary: 'x' }],
      })],
      ['a status this build does not know', envelope({
        libraries: [{ library: 'gbd', status: 'ok', evidenceCount: 0, summary: 'x' }],
      })],
      ['an evidence count that is not a number', envelope({
        libraries: [{ library: 'gbd', status: '完成', evidenceCount: '12', summary: 'x' }],
      })],
      ['a fractional evidence count', envelope({
        libraries: [{ library: 'gbd', status: '完成', evidenceCount: 1.5, summary: 'x' }],
      })],
      ['a negative evidence count', envelope({
        libraries: [{ library: 'gbd', status: '完成', evidenceCount: -1, summary: 'x' }],
      })],
      ['a summary that is not text', envelope({
        libraries: [{ library: 'gbd', status: '完成', evidenceCount: 0, summary: 7 }],
      })],
      ['a failed library with no reason', envelope({
        libraries: [{ library: 'gbd', status: '失败', evidenceCount: 0, summary: 'x' }],
      })],
      ['an unexecuted library with no reason', envelope({
        libraries: [{ library: 'gbd', status: '未执行', evidenceCount: 0, summary: 'x' }],
      })],
      ['a reason that is not text', envelope({
        libraries: [{ library: 'gbd', status: '未执行', evidenceCount: 0, summary: 'x', reason: 7 }],
      })],
      ['the same library twice', envelope({
        libraries: [
          { library: 'gbd', status: '完成', evidenceCount: 1, summary: 'x' },
          { library: 'gbd', status: '失败', evidenceCount: 0, summary: 'y', reason: 'r' },
        ],
      })],
    ]

    for (const [label, payload] of payloads) {
      expect(researchReportOf(payload), label).toBeUndefined()
    }
  })
})

describe('the aggregate card folded from one Turn', () => {
  it('shows each library as this Turn settled it and marks the report that disagrees', () => {
    const data = cardData(assembler(completeEvents()))

    expect(data?.turn).toBe(1)
    expect(data?.topic).toBe('乳腺癌 全库调研')
    expect(data?.conclusion).toBe('三库取到读数，一库不可用。')
    expect(data?.limitations).toEqual(['GEO 只读到一个数据集'])
    expect(data?.rows.map(row => [row.library, row.status, row.claim, row.deviates])).toEqual([
      ['gbd', 'completed', '完成', false],
      // A settled call the report downgrades to 部分完成 is not a disagreement:
      // a run that returned a reading can still be partial.
      ['geo', 'completed', '部分完成', false],
      // The third call failed; the report claiming 部分完成 for it is one.
      ['mr', 'failed', '部分完成', true],
      // No call and a report that says so agree.
      ['tcga', 'not_executed', '未执行', false],
    ])
    expect(data?.rows[0]?.evidenceCount).toBe(12)
    expect(data?.rows[2]?.summary).toBe('工具变量不足')
    expect(data?.rows[3]?.reason).toBe('本部署未接入')
  })

  it('marks a library this Turn called and the report does not list', () => {
    const meta = envelope({
      libraries: [{ library: 'gbd', status: '完成', evidenceCount: 12, summary: 'GBD 分类表收录该疾病' }],
    })
    const data = cardData(assembler(completeEvents(meta)))

    expect(data?.rows.map(row => [row.library, row.status, row.claim, row.deviates])).toEqual([
      ['gbd', 'completed', '完成', false],
      ['geo', 'completed', undefined, true],
      ['mr', 'failed', undefined, true],
    ])
  })

  it('renders no card for a payload it cannot read, leaving the generic Tool card', () => {
    const unreadable: readonly (readonly [string, unknown])[] = [
      ['a result with no envelope', NO_ENVELOPE],
      ['an envelope naming another tool', envelope({ tool: 'taolu_gbd_feasibility' })],
      ['an envelope version this build does not know', envelope({ metaVersion: 2 })],
      ['an envelope with a malformed library entry', envelope({ libraries: [{ library: 'gbd' }] })],
    ]

    for (const [label, meta] of unreadable) {
      expect(cardNodes(assembler(completeEvents(meta))), label).toEqual([])
    }
  })

  it('keeps one card per Turn and anchors each on its own start', () => {
    const secondTurn = [
      at(21, 'turn/start', { turn: 2 }),
      at(22, 'step/start', { turn: 2, step: 1 }),
      callEvent(23, 'call-gbd-2', RESEARCH_LIBRARY_TOOLS.gbd, 2),
      resultEvent(24, 'call-gbd-2', { isError: false }, 2),
      callEvent(25, 'call-report-2', RESEARCH_REPORT_TOOL_NAME, 2),
      resultEvent(26, 'call-report-2', {
        isError: false,
        meta: envelope({ topic: '肺癌 全库调研' }),
      }, 2),
      at(27, 'step/end', { turn: 2, step: 1 }),
      at(28, 'turn/end', { turn: 2, reason: { kind: 'completed' } }),
    ]
    const nodes = cardNodes(assembler([...completeEvents(), ...secondTurn]))

    expect(nodes).toHaveLength(2)
    expect(nodes.map(node => node.id)).toEqual(['1', '2'])
    expect(nodes.map(node => node.anchorSeq)).toEqual([1, 21])
    expect((nodes[1]?.data as ResearchCardChatData).topic).toBe('肺癌 全库调研')
  })

  it('replays an older page prepended under a settled tail to the same card', () => {
    const events = completeEvents()
    const value = assembler(events.slice(9), true)
    expect(cardData(value)).toBeUndefined()

    value.prepend(events.slice(0, 9), false)
    value.flush()

    expect(cardData(value)).toEqual(cardData(assembler(events)))
  })

  it('shows a library whose call has not settled as running', () => {
    const data = cardData(assembler([
      at(1, 'turn/start', { turn: 1 }),
      at(2, 'step/start', { turn: 1, step: 1 }),
      callEvent(3, 'call-geo', RESEARCH_LIBRARY_TOOLS.geo),
      callEvent(4, 'call-report', RESEARCH_REPORT_TOOL_NAME),
      resultEvent(5, 'call-report', {
        isError: false,
        meta: envelope({
          libraries: [{ library: 'geo', status: '完成', evidenceCount: 1, summary: '读到一个数据集' }],
        }),
      }),
    ]))

    expect(data?.rows.map(row => [row.library, row.status, row.deviates])).toEqual([
      ['geo', 'running', false],
    ])
  })

  it('ignores the calls and results of tools that are not research runs', () => {
    const reportOnly = envelope({
      libraries: [{
        library: 'tcga', status: '未执行', evidenceCount: 0, summary: '本部署没有该库', reason: '本部署未接入',
      }],
    })
    const data = cardData(assembler([
      at(1, 'turn/start', { turn: 1 }),
      at(2, 'step/start', { turn: 1, step: 1 }),
      callEvent(3, 'call-read', 'read'),
      resultEvent(4, 'call-read', { isError: false }),
      // A result whose call this Turn never logged is not evidence about a library.
      resultEvent(5, 'call-foreign', { isError: false }),
      callEvent(6, 'call-report', RESEARCH_REPORT_TOOL_NAME),
      resultEvent(7, 'call-report', { isError: false, meta: reportOnly }),
    ]))

    expect(data?.rows.map(row => [row.library, row.status, row.claim])).toEqual([
      ['tcga', 'not_executed', '未执行'],
    ])
  })

  it('keeps one row for a library this Turn called twice, showing the later settlement', () => {
    const data = cardData(assembler([
      at(1, 'turn/start', { turn: 1 }),
      at(2, 'step/start', { turn: 1, step: 1 }),
      callEvent(3, 'call-geo-1', RESEARCH_LIBRARY_TOOLS.geo),
      resultEvent(4, 'call-geo-1', { isError: false }),
      callEvent(5, 'call-geo-2', RESEARCH_LIBRARY_TOOLS.geo),
      resultEvent(6, 'call-geo-2', { isError: true }),
      callEvent(7, 'call-report', RESEARCH_REPORT_TOOL_NAME),
      resultEvent(8, 'call-report', {
        isError: false,
        meta: envelope({
          libraries: [{ library: 'geo', status: '失败', evidenceCount: 0, summary: '第二次没有读到', reason: '上游超时' }],
        }),
      }),
    ]))

    expect(data?.rows.map(row => [row.library, row.status, row.deviates])).toEqual([
      ['geo', 'failed', false],
    ])
  })

  it('files no card for a report call that failed', () => {
    const data = cardData(assembler([
      at(1, 'turn/start', { turn: 1 }),
      at(2, 'step/start', { turn: 1, step: 1 }),
      callEvent(3, 'call-report', RESEARCH_REPORT_TOOL_NAME),
      resultEvent(4, 'call-report', { isError: true, meta: envelope() }),
    ]))

    expect(data).toBeUndefined()
  })

  it('publishes no node before the Turn has a start to anchor on', () => {
    type CardContext = Parameters<NonNullable<typeof researchCardDefinition.buildViewNode>>[0]
    const context: CardContext = {
      key: 'taolu-research-card1',
      kind: RESEARCH_CARD_KIND,
      id: '1',
      matches: [],
      start: undefined,
      state: undefined,
      current: new Map(),
    }

    expect(researchCardDefinition.buildViewNode?.(context)).toBeNull()
  })

  it('refuses a start that is not the Turn boundary it folds from', () => {
    const events = completeEvents()
    const startMatch = { event: events[0]!.event, role: 'start', location: { kind: 'unresolved' } } as const
    const context: Parameters<typeof researchCardDefinition.start>[0] = {
      key: 'taolu-research-card1',
      kind: RESEARCH_CARD_KIND,
      id: '1',
      matches: [startMatch],
      start: startMatch,
      state: undefined,
      current: new Map(),
    }
    const reader: Parameters<typeof researchCardDefinition.start>[2] = { previous: () => undefined }
    const notAStart = { event: events[2]!.event, role: 'start', location: { kind: 'unresolved' } } as const

    expect(() => researchCardDefinition.start(context, notAStart, reader))
      .toThrow('taolu-research-card start requires turn/start')
  })

  it('leaves the fold alone for an update it does not read', () => {
    const events = completeEvents()
    const startMatch = { event: events[0]!.event, role: 'start', location: { kind: 'unresolved' } } as const
    const state = { turn: 1, calls: new Map(), outcomes: new Map(), called: [] }
    const context: Parameters<typeof researchCardDefinition.update>[0] = {
      key: 'taolu-research-card1',
      kind: RESEARCH_CARD_KIND,
      id: '1',
      matches: [startMatch],
      start: startMatch,
      state,
      current: new Map(),
    }

    expect(researchCardDefinition.update(context, {
      event: events[1]!.event,
      role: 'update',
      location: { kind: 'unresolved' },
    })).toBe(state)
  })
})

describe('the card as a reader sees it', () => {
  const data = cardData(assembler(completeEvents())) as ResearchCardChatData

  it('states the topic, every library row, the conclusion, and the limits', () => {
    renderCard(data)

    expect(screen.getByText(/乳腺癌 全库调研/)).toBeTruthy()
    expect(renderedRows()).toEqual([
      ['gbd', 'completed'],
      ['geo', 'completed'],
      ['mr', 'failed'],
      ['tcga', 'not_executed'],
    ])
    expect(screen.getByText(/三库取到读数，一库不可用。/)).toBeTruthy()
    expect(screen.getByText('GEO 只读到一个数据集')).toBeTruthy()
    expect(screen.getByText(/12 条证据/)).toBeTruthy()
    expect(screen.getByText('工具变量不足')).toBeTruthy()
    expect(screen.getByText(/本部署未接入/)).toBeTruthy()
  })

  it('marks the deviating row in words and states every report claim', () => {
    renderCard(data)

    const deviating = document.querySelector('[data-library="mr"]')
    const agreeing = document.querySelector('[data-library="geo"]')

    expect(deviating?.getAttribute('data-deviation')).toBe('true')
    expect(agreeing?.getAttribute('data-deviation')).toBeNull()
    expect(deviating?.textContent).toContain(zh['card.report.claim']!.replace('{claim}', '部分完成'))
    expect(agreeing?.textContent).toContain(zh['card.report.claim']!.replace('{claim}', '部分完成'))
  })

  it('names a library the report omitted rather than a claim it never made', () => {
    const meta = envelope({
      libraries: [{ library: 'gbd', status: '完成', evidenceCount: 12, summary: 'GBD 分类表收录该疾病' }],
    })
    renderCard(cardData(assembler(completeEvents(meta))) as ResearchCardChatData)

    const unlisted = document.querySelector('[data-library="geo"]')
    expect(unlisted?.getAttribute('data-deviation')).toBe('true')
    expect(unlisted?.textContent).toContain(zh['card.deviation.unlisted'])
  })

  it('states that a record declaring no limits declares none', () => {
    const data = { ...(cardData(assembler(completeEvents())) as ResearchCardChatData), limitations: [] }
    renderCard(data)

    expect(screen.getByText(zh['noLimitations']!)).toBeTruthy()
  })

  it('renders its own copy under the English dictionary', () => {
    renderCard(data, enSeat)

    expect(screen.getByText(en['card.title']!)).toBeTruthy()
    expect(document.querySelector('[data-library="mr"]')?.textContent).toContain(en['card.status.failed']!)
    expect(document.querySelector('[data-library="tcga"]')?.textContent).toContain(en['card.status.notExecuted']!)
  })
})
