/**
 * The aggregate research card: one Turn's own research runs read together with
 * the report envelope that Turn filed.
 *
 * Two sources, deliberately kept apart. The per-library rows are what this Turn
 * actually called and settled — a `tool/call` and its `tool/result` — so a
 * report cannot claim a library a session never ran; the envelope supplies the
 * topic, the conclusion, the stated limits, and each library's evidence count
 * and report claim. A claim the events contradict is marked, never corrected
 * away in the report's favour.
 *
 * Everything here is a pure function of State and one event, so replaying a
 * window in ascending `seq` reaches the same card whether it arrived by replace,
 * live append, or an older page prepended under a settled tail.
 *
 * The envelope reader mirrors the producing tool's durable schema rather than
 * importing it: this is the browser half, and a payload written by another build
 * is validated here at the boundary it crosses.
 */
import { isAppendSurfaceEvent } from '@deepseek-ai/dsh-session/surface'
import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type {
  ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-ui-conversation/client'

/** The closed roster of research libraries a report may name, in reporting order. */
export type TaoluResearchLibrary =
  | 'gbd'
  | 'bibliometrics'
  | 'geo'
  | 'nhanes'
  | 'mr'
  | 'mimic'
  | 'faers'
  | 'tcga'

/** The roster as the report's own wire schema fixes it. */
export const TAOLU_RESEARCH_LIBRARIES: readonly TaoluResearchLibrary[] = [
  'gbd',
  'bibliometrics',
  'geo',
  'nhanes',
  'mr',
  'mimic',
  'faers',
  'tcga',
]

/**
 * The research tool each roster library runs through. A library whose tool this
 * deployment does not mount is still reported on — the events simply never
 * mention it — so this table names every library rather than a subset.
 */
export const RESEARCH_LIBRARY_TOOLS = {
  gbd: 'taolu_gbd_feasibility',
  bibliometrics: 'taolu_literature_feasibility',
  geo: 'taolu_geo_feasibility',
  nhanes: 'taolu_nhanes_dictionary_lookup',
  mr: 'taolu_mr_catalog_search',
  mimic: 'taolu_mimic_cohort_feasibility',
  faers: 'taolu_faers_signal_precheck',
  tcga: 'taolu_tcga_availability',
} as const satisfies Record<TaoluResearchLibrary, string>

/** Wire name of the tool that files the report envelope. */
export const RESEARCH_REPORT_TOOL_NAME = 'taolu_research_report'

/** Version of the `tool/result.meta` payload this reader accepts. */
export const RESEARCH_REPORT_META_VERSION = 1

/** The report's own vocabulary for how far one library's research got. */
export type ResearchReportStatus = '完成' | '部分完成' | '失败' | '未执行'

/** What this Turn's own tool events establish about one library. */
export type ResearchLibraryStatus = 'completed' | 'failed' | 'running' | 'not_executed'

/** One library's finding as the durable envelope carries it. */
export interface ResearchReportLibrary {
  readonly library: TaoluResearchLibrary
  readonly status: ResearchReportStatus
  readonly evidenceCount: number
  readonly summary: string
  readonly reason?: string
}

/** One submitted report as the tool persists it on `tool/result.meta`. */
export interface ResearchReportEnvelope {
  readonly topic: string
  readonly libraries: readonly ResearchReportLibrary[]
  readonly conclusion: string
  readonly limitations: readonly string[]
}

/** One library row of the card: what the Turn did, beside what the report said. */
export interface ResearchCardRow {
  readonly library: TaoluResearchLibrary
  /** What this Turn's tool events establish. */
  readonly status: ResearchLibraryStatus
  /** The status the report claims; absent when its report does not list the library. */
  readonly claim?: ResearchReportStatus
  /** Whether the claim and the events disagree. */
  readonly deviates: boolean
  readonly evidenceCount?: number
  readonly summary?: string
  readonly reason?: string
}

/** Final renderer payload for one Turn's aggregate research card. */
export interface ResearchCardChatData {
  readonly turn: number
  readonly topic: string
  readonly conclusion: string
  readonly limitations: readonly string[]
  readonly rows: readonly ResearchCardRow[]
}

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    /** One Turn's library sweep: its own runs and the report it filed. */
    'taolu-research-card': ResearchCardChatData
  }
}

/** This Definition's Chat renderer kind, and the key its nodes carry. */
export const RESEARCH_CARD_KIND = 'taolu-research-card'

/** The claims a settled, still-running, or absent call can coexist with. */
const COMPATIBLE_CLAIMS: Record<ResearchLibraryStatus, readonly ResearchReportStatus[]> = {
  // A run that returned a reading can still be partial; a report downgrading it
  // describes the same execution.
  completed: ['完成', '部分完成'],
  failed: ['失败'],
  running: ['完成', '部分完成'],
  not_executed: ['未执行'],
}

const REPORT_STATUSES: readonly ResearchReportStatus[] = ['完成', '部分完成', '失败', '未执行']

/** The statuses whose entry must state why it carries no complete reading. */
const REASON_REQUIRED_STATUSES: readonly ResearchReportStatus[] = ['失败', '未执行']

/** Folded facts for one Turn, each one derived from its own event. */
interface ResearchCardState {
  readonly turn: number
  /** Tool name each call of this Turn issued, by call identity. */
  readonly calls: ReadonlyMap<string, string>
  /** How each called library settled; a library absent here may still be running. */
  readonly outcomes: ReadonlyMap<TaoluResearchLibrary, 'completed' | 'failed'>
  /** Every library this Turn called, in call order. */
  readonly called: readonly TaoluResearchLibrary[]
  /** The report this Turn filed, absent until one this build can read settles. */
  readonly report?: ResearchReportEnvelope
}

/**
 * The library a wire tool researches.
 * @param name - wire tool name from a `tool/call`.
 * @returns the library, or undefined when the call is not a research run.
 */
function libraryOfTool(name: string): TaoluResearchLibrary | undefined {
  for (const library of TAOLU_RESEARCH_LIBRARIES) {
    if (RESEARCH_LIBRARY_TOOLS[library] === name) return library
  }
  return undefined
}

/** Narrow a parsed JSON value to a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read one roster library from a payload field.
 * @param value - the field's value.
 * @returns the library, or undefined when it is outside the closed roster.
 */
function libraryValue(value: unknown): TaoluResearchLibrary | undefined {
  return TAOLU_RESEARCH_LIBRARIES.find(library => library === value)
}

/**
 * Read one report status from a payload field.
 * @param value - the field's value.
 * @returns the status, or undefined when this build does not know it.
 */
function reportStatusValue(value: unknown): ResearchReportStatus | undefined {
  return REPORT_STATUSES.find(status => status === value)
}

/**
 * Read one library finding from the envelope.
 * @param value - the `libraries` entry.
 * @returns the finding, or undefined when the entry is malformed.
 */
function libraryFindingOf(value: unknown): ResearchReportLibrary | undefined {
  if (!isRecord(value)) return undefined
  const library = libraryValue(value['library'])
  const status = reportStatusValue(value['status'])
  const evidenceCount = value['evidenceCount']
  const summary = value['summary']
  const reason = value['reason']
  if (library === undefined || status === undefined) return undefined
  if (typeof evidenceCount !== 'number' || !Number.isInteger(evidenceCount) || evidenceCount < 0) return undefined
  if (typeof summary !== 'string' || summary.length === 0) return undefined
  if (reason !== undefined && typeof reason !== 'string') return undefined
  if (reason === undefined && REASON_REQUIRED_STATUSES.includes(status)) return undefined
  return {
    library,
    status,
    evidenceCount,
    summary,
    ...reason === undefined ? {} : { reason },
  }
}

/**
 * Read the report envelope one `tool/result.meta` payload carries.
 *
 * A payload from another build, a truncated one, or one whose version this
 * reader does not know is refused, so the caller renders the generic Tool card
 * instead of a card built from data it cannot vouch for.
 * @param meta - the durable `meta` value, of any shape.
 * @returns the envelope, or undefined when this build cannot read it.
 */
export function researchReportOf(meta: unknown): ResearchReportEnvelope | undefined {
  if (!isRecord(meta)) return undefined
  if (meta['tool'] !== RESEARCH_REPORT_TOOL_NAME) return undefined
  if (meta['metaVersion'] !== RESEARCH_REPORT_META_VERSION) return undefined
  const topic = meta['topic']
  const conclusion = meta['conclusion']
  const limitations = meta['limitations']
  const entries = meta['libraries']
  if (typeof topic !== 'string' || topic.length === 0) return undefined
  if (typeof conclusion !== 'string' || conclusion.length === 0) return undefined
  if (!Array.isArray(limitations) || limitations.some(item => typeof item !== 'string')) return undefined
  if (!Array.isArray(entries) || entries.length === 0) return undefined
  const libraries: ResearchReportLibrary[] = []
  for (const entry of entries) {
    const finding = libraryFindingOf(entry)
    if (finding === undefined) return undefined
    if (libraries.some(seen => seen.library === finding.library)) return undefined
    libraries.push(finding)
  }
  return { topic, libraries, conclusion, limitations }
}

/**
 * Project one row per library this Turn ran or the report names.
 *
 * Order is the roster's, so a card reads the same way whatever order the model
 * called the libraries in.
 * @param state - the folded Turn.
 * @param report - the report this Turn filed.
 * @returns the rows, in roster order.
 */
function projectRows(state: ResearchCardState, report: ResearchReportEnvelope): readonly ResearchCardRow[] {
  const findings = new Map(report.libraries.map(finding => [finding.library, finding]))
  const rows: ResearchCardRow[] = []
  for (const library of TAOLU_RESEARCH_LIBRARIES) {
    const finding = findings.get(library)
    const outcome = state.outcomes.get(library)
    if (finding === undefined && outcome === undefined) continue
    const status: ResearchLibraryStatus = outcome ?? (state.called.includes(library) ? 'running' : 'not_executed')
    const claim = finding?.status
    rows.push({
      library,
      status,
      ...claim === undefined ? {} : { claim },
      deviates: claim === undefined || !COMPATIBLE_CLAIMS[status].includes(claim),
      ...finding === undefined ? {} : { evidenceCount: finding.evidenceCount, summary: finding.summary },
      ...finding?.reason === undefined ? {} : { reason: finding.reason },
    })
  }
  return rows
}

/**
 * Project the renderer payload from one folded Turn.
 * @param state - the folded Turn.
 * @param report - the report this Turn filed.
 * @returns the card payload.
 */
function projectCard(state: ResearchCardState, report: ResearchReportEnvelope): ResearchCardChatData {
  return {
    turn: state.turn,
    topic: report.topic,
    conclusion: report.conclusion,
    limitations: report.limitations,
    rows: projectRows(state, report),
  }
}

/**
 * One Turn's aggregate research card, derived from its own tool events and the
 * report envelope it filed.
 *
 * The Turn is the business identity: one card per Turn, so two sweeps in one
 * session are two cards and a replayed window reproduces both.
 */
export const researchCardDefinition: ConversationNodeDefinition<ResearchCardState> = {
  kind: RESEARCH_CARD_KIND,
  target: 'chat',
  match: (event) => {
    if (event.type === 'turn/start') return { id: String(event.data.turn), role: 'start' }
    if (event.type === 'tool/call') return { id: String(event.data.turn), role: 'update' }
    if (event.type === 'tool/result' && isAppendSurfaceEvent(event)) {
      return { id: String(event.data.turn), role: 'update' }
    }
    return null
  },
  start: (_context, match) => {
    if (match.event.type !== 'turn/start') throw new Error('taolu-research-card start requires turn/start')
    return { turn: match.event.data.turn, calls: new Map(), outcomes: new Map(), called: [] }
  },
  update: (context, match) => {
    const state = context.state
    if (match.event.type === 'tool/call') {
      const name = match.event.data.name
      const library = libraryOfTool(name)
      if (library === undefined && name !== RESEARCH_REPORT_TOOL_NAME) return state
      const calls = new Map(state.calls)
      calls.set(String(match.event.data.callId), name)
      return {
        ...state,
        calls,
        called: library === undefined || state.called.includes(library)
          ? state.called
          : [...state.called, library],
      }
    }
    if (match.event.type !== 'tool/result') return state
    const name = state.calls.get(String(match.event.data.message.source.callId))
    if (name === undefined) return state
    const failed = match.event.data.message.content[0].isError === true
    const library = libraryOfTool(name)
    if (library !== undefined) {
      const outcomes = new Map(state.outcomes)
      outcomes.set(library, failed ? 'failed' : 'completed')
      return { ...state, outcomes }
    }
    if (failed) return state
    const report = researchReportOf(match.event.data.meta)
    return report === undefined ? state : { ...state, report }
  },
  buildViewNode: (context): ChatConversationViewNode | null => {
    const state = context.state
    const report = state?.report
    if (context.start === undefined || state === undefined || report === undefined) return null
    return {
      key: context.key,
      kind: RESEARCH_CARD_KIND,
      id: context.id,
      target: 'chat',
      anchorSeq: context.start.event.seq,
      location: context.start.location,
      visibility: 'visible',
      data: projectCard(state, report),
    }
  },
}
