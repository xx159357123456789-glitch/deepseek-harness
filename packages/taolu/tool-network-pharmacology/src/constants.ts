/**
 * The two constants that name this capability's protocol identity.
 *
 * They live alone so the result and metadata types can be derived without
 * importing the package root, and so a deployment and a reader name the same
 * tool and envelope version from one home.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/constants
 */

/** Tool name this capability registers. */
export const TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME = 'taolu_network_pharmacology_feasibility'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data. Independent of
 * `SESSION_FORMAT_VERSION`: the durable `tool/result` events are unchanged.
 */
export const TAOLU_NETWORK_PHARMACOLOGY_META_VERSION = 1
