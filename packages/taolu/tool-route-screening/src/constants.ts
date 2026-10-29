/**
 * The constants that name this capability's protocol identity. They live alone
 * so the result types can be derived from the wire constants without importing
 * the package root, and so a deployment and a reader name the same tool and
 * envelope version from one home.
 * @module @deepseek-ai/dsh-tool-route-screening/constants
 */

/** Tool name this capability registers. */
export const TAOLU_ROUTE_SCREENING_TOOL_NAME = 'taolu_route_screening'

/**
 * Version of the tool-result envelope and the output schema's `metaVersion`
 * constant. A reader refuses a payload whose version differs, so a shape
 * change cannot be mistaken for current data.
 */
export const TAOLU_ROUTE_SCREENING_META_VERSION = 1
