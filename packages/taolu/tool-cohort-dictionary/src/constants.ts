/**
 * The constants that name this capability's protocol identity: the tool name,
 * the envelope version, and the two dictionary file names a `dataDir` must
 * hold. They live alone so the durable-record types can be derived from the
 * wire schemas without importing the package root, and so a deployment and a
 * reader name the same tool, envelope, and sources from one home.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/constants
 */

/** Tool name this capability registers and the projection folds. */
export const TAOLU_COHORT_TOOL_NAME = 'taolu_cohort_variable_search'

/**
 * Version of the tool-result `meta` payload, the projection wire value, and
 * the output schema's `metaVersion` constant. A reader refuses a payload whose
 * version differs, so a shape change cannot be mistaken for current data.
 * Independent of `SESSION_FORMAT_VERSION`: the durable `tool/result` events are
 * unchanged.
 */
export const TAOLU_COHORT_META_VERSION = 1

/** The CHARLS variable dictionary inside the configured `dataDir`; GBK text. */
export const CHARLS_DICTIONARY_FILE = 'CHARLS.csv'

/** The CLHLS variable dictionary inside the configured `dataDir`; XLSX workbook. */
export const CLHLS_DICTIONARY_FILE = 'CLHLS.xlsx'
