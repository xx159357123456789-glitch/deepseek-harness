/**
 * The constants that name this capability's protocol identity, and the
 * product-level library roster the report closes over.
 *
 * They live alone so the durable-record types can be derived from the wire
 * schemas without importing the package root, and so a deployment and a reader
 * name the same tool and envelope version from one home.
 * @module @deepseek-ai/dsh-tool-research-report/constants
 */

/** Tool name this capability registers. */
export const TAOLU_RESEARCH_REPORT_TOOL_NAME = 'taolu_research_report'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data. Independent of
 * `SESSION_FORMAT_VERSION`: the durable `tool/result` events are unchanged.
 */
export const TAOLU_RESEARCH_REPORT_META_VERSION = 1

/**
 * The closed roster of taolu research libraries, in reporting order. The
 * roster is a product constant, not a configuration: it names every library a
 * research round can report. A deployment that cannot reach a library still
 * reports it as `未执行`, and the driver skill maps `bibliometrics` to the
 * literature tool by product convention rather than by a shared package.
 */
export const TAOLU_RESEARCH_LIBRARIES = [
  'gbd',
  'bibliometrics',
  'geo',
  'nhanes',
  'mr',
  'mimic',
  'faers',
  'tcga',
] as const
