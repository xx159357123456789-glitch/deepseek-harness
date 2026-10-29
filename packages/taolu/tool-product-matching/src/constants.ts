/**
 * The constants that name this capability's protocol identity.
 *
 * They live alone so the durable-record types can be derived from the wire
 * schemas without importing the package root, and so a deployment and a reader
 * name the same tool and envelope version from one home.
 * @module @deepseek-ai/dsh-tool-product-matching/constants
 */

/** Tool name this capability registers. */
export const TAOLU_PRODUCT_MATCH_TOOL_NAME = 'taolu_product_match'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data. Independent of
 * `SESSION_FORMAT_VERSION`: the durable `tool/result` events are unchanged.
 */
export const TAOLU_PRODUCT_MATCH_META_VERSION = 1
