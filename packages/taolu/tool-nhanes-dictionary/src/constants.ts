/**
 * The protocol identity this package shares with the upstream
 * `@deepseek-ai/dsh-nhanes-dictionary`: the tool name the cordis plugin
 * registers and the envelope version every persisted `tool/result.meta`
 * payload and projection wire value carries.
 *
 * The literals repeat the upstream constants rather than importing them, so
 * `src/types.ts` (which a client aggregate reads) stays free of the Host file
 * reader, and the projection spec pins the two homes against each other.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/constants
 */

/** Tool name this package registers and the projection folds; mirrors the upstream constant. */
export const TAOLU_NHANES_TOOL_NAME = 'taolu_nhanes_dictionary_lookup'

/**
 * Version of the tool-result `meta` payload and the projection wire value.
 * Independent of `SESSION_FORMAT_VERSION`: the durable `tool/result` events
 * are unchanged. A reader refuses a payload whose version differs.
 */
export const TAOLU_NHANES_META_VERSION = 1
