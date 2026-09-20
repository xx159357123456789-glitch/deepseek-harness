/**
 * The protocol identities of the qa adapter: the four tool names it registers,
 * the `taoluQa` projection key's envelope version, and the qa-service `src`
 * modules it loads.
 *
 * They live alone so the durable-record types are derived from the wire schemas
 * without importing the package root, and so a deployment, the projection, and
 * a reader name the same tools from one home.
 * @module @deepseek-ai/dsh-tool-qa/constants
 */

/** Tool name for the answer pipeline; the `POST /v1/answer` endpoint's function. */
export const QA_ANSWER_TOOL_NAME = 'qa_answer'

/** Tool name for classification alone; the `POST /v1/triage` endpoint's function. */
export const QA_TRIAGE_TOOL_NAME = 'qa_triage'

/** Tool name for phenotype gene sources; the `POST /v1/phenotype-source` endpoint's function. */
export const QA_PHENOTYPE_SOURCE_TOOL_NAME = 'qa_phenotype_source'

/** Tool name for the approved-entry audit view; the `GET /v1/knowledge` endpoint's projection. */
export const QA_KNOWLEDGE_TOOL_NAME = 'qa_knowledge'

/**
 * Every tool name this package registers, in registration order. The `taoluQa`
 * projection folds exactly this set and nothing else.
 */
export const TAOLU_QA_TOOL_NAMES = [
  QA_ANSWER_TOOL_NAME,
  QA_TRIAGE_TOOL_NAME,
  QA_PHENOTYPE_SOURCE_TOOL_NAME,
  QA_KNOWLEDGE_TOOL_NAME,
] as const

/** One of the tool names this package registers. */
export type TaoluQaToolName = typeof TAOLU_QA_TOOL_NAMES[number]

/**
 * Version of the tool-result `meta` payload and of the `taoluQa` projection
 * value. A reader refuses a payload whose version differs, so a shape change
 * cannot be mistaken for current data. Independent of `SESSION_FORMAT_VERSION`:
 * the durable `tool/call` and `tool/result` events are unchanged.
 */
export const TAOLU_QA_META_VERSION = 1

/**
 * File extensions one `qa_answer` call accepts for its `files` argument,
 * lowercase with the leading dot. A path outside this set is a
 * `FILE_TYPE_UNSUPPORTED` refusal, so a `.pdf` scheme reaches the model as a
 * routable error instead of as a binary blob in a request text.
 */
export const QA_ANSWER_FILE_EXTENSIONS = ['.docx', '.txt', '.md'] as const
