/**
 * `@deepseek-ai/dsh-tool-research-report`: the model-facing
 * `taolu_research_report` tool — the terminal structured report of one taolu
 * multi-library research round.
 *
 * The tool is a pure validator: it reads no external source, holds no state,
 * and takes no deployment configuration, because every bound is a protocol
 * constant (see {@link import('./wire.ts').WIRE_BOUNDS}), not a deployment
 * choice. After the model settles the per-library research tools
 * (`taolu_gbd_feasibility`, `taolu_literature_feasibility`, and their
 * siblings), it submits the whole report here once; the validated report is
 * persisted on `tool/result.meta`, which is the contract the client's session
 * card renders from.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `apply`. Client aggregates read shapes from `./types`; this
 * package's own modules and specs import their sibling sources directly.
 * @module @deepseek-ai/dsh-tool-research-report
 */

import type { Context } from '@deepseek-ai/cordis'
import { applyTaoluResearchReportTool } from './tool.ts'

export { TAOLU_RESEARCH_LIBRARIES, TAOLU_RESEARCH_REPORT_META_VERSION, TAOLU_RESEARCH_REPORT_TOOL_NAME } from './constants.ts'
export { TaoluResearchReportError, type TaoluResearchReportErrorCode } from './errors.ts'
export { MAX_REPORT_ENVELOPE_BYTES, WIRE_BOUNDS } from './wire.ts'
export type {
  TaoluResearchLibrary,
  TaoluResearchLibraryFinding,
  TaoluResearchLibraryStatus,
  TaoluResearchReport,
  TaoluResearchReportResult,
} from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-research-report'

/** Services the tool contributes to. */
export const inject = ['tools']

/**
 * Register the `taolu_research_report` tool.
 * @param ctx - context carrying `tools`.
 */
export function apply(ctx: Context): void {
  applyTaoluResearchReportTool(ctx)
}
