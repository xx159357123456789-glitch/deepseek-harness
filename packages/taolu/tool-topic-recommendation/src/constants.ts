/**
 * The constants that name this capability's protocol identity.
 *
 * They live alone so the wire schemas and the durable-record readers can
 * derive from them without importing the package root, and so a deployment
 * and a reader name the same tool and envelope version from one home.
 * @module @deepseek-ai/dsh-tool-topic-recommendation/constants
 */

/** Tool name this capability registers. */
export const TAOLU_TOPIC_TOOL_NAME = 'taolu_topic_recommendation'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data.
 */
export const TAOLU_TOPIC_META_VERSION = 1
