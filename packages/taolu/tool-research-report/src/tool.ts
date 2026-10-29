/**
 * The `taolu_research_report` tool: the terminal structured report of one
 * taolu multi-library research round.
 *
 * The tool is a pure validator with no external source. After the model has
 * settled the per-library research tools (`taolu_gbd_feasibility`,
 * `taolu_literature_feasibility`, and their siblings), it submits the whole
 * report here once; the validated report becomes the durable envelope the
 * client's session card renders from.
 * @module @deepseek-ai/dsh-tool-research-report/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  TAOLU_RESEARCH_LIBRARIES,
  TAOLU_RESEARCH_REPORT_META_VERSION,
  TAOLU_RESEARCH_REPORT_TOOL_NAME,
} from './constants.ts'
import { TaoluResearchReportError } from './errors.ts'
import { researchReportMetaFromResult, researchReportMetaFromValue } from './result.ts'
import { WIRE_BOUNDS, reportSchema } from './wire.ts'
import type {
  TaoluResearchLibrary,
  TaoluResearchLibraryFinding,
  TaoluResearchLibraryStatus,
  TaoluResearchReport,
  TaoluResearchReportResult,
} from './wire.ts'

/**
 * One library finding in the canonical shape, where `reason` is either present
 * as a string or absent.
 *
 * The wire schema infers the optional member as `string | undefined`, while the
 * output schema declares the key as optional; under
 * `exactOptionalPropertyTypes` those differ, so the canonical value is built
 * here field by field instead of spread from the parsed report.
 */
interface ReportFindingValue {
  readonly library: TaoluResearchLibrary
  readonly status: TaoluResearchLibraryStatus
  readonly evidenceCount: number
  readonly summary: string
  readonly reason?: string
}

/** The canonical value this tool returns: the output schema's fields. */
interface ReportValue {
  readonly tool: typeof TAOLU_RESEARCH_REPORT_TOOL_NAME
  readonly metaVersion: typeof TAOLU_RESEARCH_REPORT_META_VERSION
  readonly topic: string
  readonly libraries: ReportFindingValue[]
  readonly conclusion: string
  readonly limitations: string[]
}

/**
 * Project one parsed finding into the canonical shape.
 * @param finding - the parsed library finding.
 * @returns the finding with `reason` present exactly when the report stated one.
 */
function toReportFinding(finding: TaoluResearchLibraryFinding): ReportFindingValue {
  const value: { -readonly [K in keyof ReportFindingValue]: ReportFindingValue[K] } = {
    library: finding.library,
    status: finding.status,
    evidenceCount: finding.evidenceCount,
    summary: finding.summary,
  }
  if (finding.reason !== undefined) value.reason = finding.reason
  return value
}

/**
 * Validate the model's report arguments at the tool boundary.
 *
 * The registry's parameter schema cannot express character bounds or
 * cross-field rules, so this parse is the authority those rules answer to.
 * @param args - the model arguments, structurally validated by the registry.
 * @returns the validated report.
 * @throws {TaoluResearchReportError} `INVALID_INPUT` naming every violated rule.
 */
function parseReport(args: unknown): TaoluResearchReport {
  const parsed = reportSchema.safeParse(args)
  if (parsed.success) return parsed.data
  const detail = parsed.error.issues
    .map(issue => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.message}`)
    .join('; ')
  throw new TaoluResearchReportError('INVALID_INPUT', `the research report is outside its schema: ${detail}`)
}

/**
 * Pending-call presentation: a card titled by the report topic.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentResearchReportCall(args: { topic: string }): GenericCallView {
  return { card: 'generic', title: args.topic }
}

/**
 * Completed-call presentation: the minimal generic card titled by the topic.
 *
 * The client renders its structured report card from the persisted envelope,
 * so the Host presenter adds no second rendering of the report; it only
 * reports by absence that a result is unreadable.
 * @param args - the model arguments for the call.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentResearchReportResult(args: { topic: string }, result: ToolResult): GenericCallView | undefined {
  return researchReportMetaFromResult(result) === undefined ? undefined : { card: 'generic', title: args.topic }
}

/** One library finding as the output schema declares it. */
const libraryFindingSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    library: { type: 'string', required: true, enum: [...TAOLU_RESEARCH_LIBRARIES] },
    status: { type: 'string', required: true, enum: ['完成', '部分完成', '失败', '未执行'] },
    evidenceCount: { type: 'integer', required: true },
    summary: { type: 'string', required: true },
    reason: { type: 'string' },
  },
} as const

/**
 * The output schema of one submitted report.
 *
 * The envelope's protocol identity is pinned by `const`, and
 * `additionalProperties: false` rejects any field this capability never
 * produces. The character bounds and cross-field rules live in
 * {@link reportSchema} alone; this schema fixes the field set the registry
 * enforces, and the tool spec drives a full report through it, so a drift
 * between the two fails a test rather than a call.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: TAOLU_RESEARCH_REPORT_TOOL_NAME },
    metaVersion: { type: 'integer', required: true, const: TAOLU_RESEARCH_REPORT_META_VERSION },
    topic: { type: 'string', required: true },
    libraries: { type: 'array', required: true, items: libraryFindingSpec },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/**
 * Register the `taolu_research_report` tool.
 * @param ctx - context whose `tools` registry receives the registration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluResearchReportTool(ctx: Context): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_RESEARCH_REPORT_TOOL_NAME,
    description: 'Submit the terminal structured research report of one multi-library research round. Call it once, after the per-library research tools have settled: report one entry per examined library with its status (完成 | 部分完成 | 失败 | 未执行), the evidence count, and a summary; state a reason for every failed or not-executed library; and give the cross-library conclusion and the limitations. The validated report is persisted as the structured result the client session card renders.',
    parameters: {
      topic: {
        type: 'string',
        required: true,
        description: `The research topic this report covers, 1..${String(WIRE_BOUNDS.topic)} characters.`,
      },
      libraries: {
        type: 'array',
        required: true,
        description: `One entry per examined library, 1..${String(WIRE_BOUNDS.libraries)} entries; each library of the closed roster (${TAOLU_RESEARCH_LIBRARIES.join(', ')}) appears at most once.`,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            library: { type: 'string', required: true, enum: [...TAOLU_RESEARCH_LIBRARIES], description: 'The library this entry reports.' },
            status: { type: 'string', required: true, enum: ['完成', '部分完成', '失败', '未执行'], description: 'How far this round got: 完成 | 部分完成 | 失败 | 未执行.' },
            evidenceCount: { type: 'integer', required: true, description: `Evidence items this library contributed, 0..${String(WIRE_BOUNDS.evidenceCount)}.` },
            summary: { type: 'string', required: true, description: `What this library's research established, 1..${String(WIRE_BOUNDS.summary)} characters. A library that ran carries the fixed verdict line 可行性：…。查重：…。建议：…。证据：… — feasibility with its magnitude, the green/yellow/red duplication screening or 未执行（工具未接入） when the screening tool was absent, the do / do-not / differentiation recommendation, and evidence anchors (GSE accession, PMID, workbook line number, snapshot SHA-256); a failed or not-executed library states its gap plainly instead.` },
            reason: { type: 'string', description: `Why the library failed or was not executed; required for 失败 and 未执行, at most ${String(WIRE_BOUNDS.reason)} characters.` },
          },
        },
      },
      conclusion: {
        type: 'string',
        required: true,
        description: `The cross-library conclusion of the whole research round, 1..${String(WIRE_BOUNDS.conclusion)} characters. When the round produced a Top-3 route recommendation, append it compressed — per route only 名称 + 一句差异化理由 + 价格/周期 — and omit the recommendation entirely when the recommendation tool was absent, stating that gap in limitations instead.`,
      },
      limitations: {
        type: 'array',
        required: true,
        description: `What this round could not establish, 0..${String(WIRE_BOUNDS.limitationItems)} lines of at most ${String(WIRE_BOUNDS.limitationChars)} characters each; pass an empty array when the round left nothing unestablished.`,
        items: { type: 'string' },
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => researchReportMetaFromValue(value) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      const report = parseReport(args)
      return {
        tool: TAOLU_RESEARCH_REPORT_TOOL_NAME,
        metaVersion: TAOLU_RESEARCH_REPORT_META_VERSION,
        topic: report.topic,
        libraries: report.libraries.map(toReportFinding),
        conclusion: report.conclusion,
        limitations: report.limitations,
      } satisfies ReportValue
    },
    presentCall: presentResearchReportCall,
    presentResult: (args, result) => presentResearchReportResult(args as { topic: string }, result),
  }))
}

/**
 * The model-facing text of one submitted report: the conclusion, each
 * library's finding with its stated reason, and the limitations.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluResearchReportResult): string {
  const lines = [
    `调研报告：${value.topic}`,
    `结论：${value.conclusion}`,
    '',
    '分库结论：',
  ]
  for (const finding of value.libraries) {
    lines.push(`- ${finding.library}：${finding.status}，证据 ${String(finding.evidenceCount)} 条——${finding.summary}`)
    if (finding.reason !== undefined) lines.push(`  原因：${finding.reason}`)
  }
  if (value.limitations.length > 0) {
    lines.push('', '限制：')
    for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  }
  return lines.join('\n')
}
