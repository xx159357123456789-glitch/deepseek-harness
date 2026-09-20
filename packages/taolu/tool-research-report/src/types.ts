/**
 * The research-report vocabulary: the closed library roster, the per-library
 * finding, the submitted report, and the durable envelope a client card
 * renders from.
 *
 * This module holds only types, so a client aggregate can import it without
 * pulling the tool registration or the Cordis context merges of the package
 * root. Package tests and Host-internal modules import the sibling modules
 * directly.
 * @module @deepseek-ai/dsh-tool-research-report/types
 */

export type {
  TaoluResearchLibrary,
  TaoluResearchLibraryFinding,
  TaoluResearchLibraryStatus,
  TaoluResearchReport,
  TaoluResearchReportResult,
} from './wire.ts'
