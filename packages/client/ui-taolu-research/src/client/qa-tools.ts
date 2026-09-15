/**
 * The wire Tool names this package's scheme-answer surfaces own.
 *
 * One home for the four names: the projection reader uses them to recognise a
 * record it can present, and the transcript rows register against them. They are
 * restated here rather than imported from the adapter, because a client bundle
 * may not carry a Host package's runtime value. `tests/qa-copy.client.spec.ts`
 * pins them against the adapter's own published names.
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
 * Every tool name this package presents, in registration order. A record whose
 * tool is not one of these is one this build has no reading for.
 */
export const QA_TOOL_NAMES = [
  QA_ANSWER_TOOL_NAME,
  QA_TRIAGE_TOOL_NAME,
  QA_PHENOTYPE_SOURCE_TOOL_NAME,
  QA_KNOWLEDGE_TOOL_NAME,
] as const

/** One of the tool names this package presents. */
export type QaToolName = (typeof QA_TOOL_NAMES)[number]

/**
 * Whether one durable record is a reading this build presents.
 * @param record - the projection's `latest.record`, absent while a call is in flight.
 * @returns whether the record's tool is one this package presents.
 */
export function isQaRecord(record: unknown): record is { readonly tool: QaToolName } {
  if (typeof record !== 'object' || record === null) return false
  const tool: unknown = (record as { tool?: unknown }).tool
  return typeof tool === 'string' && (QA_TOOL_NAMES as readonly string[]).includes(tool)
}
