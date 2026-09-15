/**
 * The two constants that name this capability's protocol identity.
 *
 * They live alone so the durable-record types can be derived from the wire
 * schemas without importing the package root, and so a deployment and a reader
 * name the same tool and envelope version from one home.
 * @module @deepseek-ai/dsh-tool-gbd/constants
 */

/** Tool name this capability registers and the projection folds. */
export const TAOLU_GBD_TOOL_NAME = 'taolu_gbd_feasibility'

/**
 * Version of the tool-result `meta` payload, the projection wire value, and the
 * output schema's `metaVersion` constant. A reader refuses a payload whose
 * version differs, so a shape change cannot be mistaken for current data.
 * Independent of `SESSION_FORMAT_VERSION`: the durable `tool/result` events are
 * unchanged.
 */
export const TAOLU_GBD_META_VERSION = 1
