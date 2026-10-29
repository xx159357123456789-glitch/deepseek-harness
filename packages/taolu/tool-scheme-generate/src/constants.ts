/**
 * The constants that name this capability's protocol identity and its pending
 * policy text.
 *
 * They live alone so the durable-record types can be derived from the wire
 * schemas without importing the package root, and so a deployment, a reader,
 * and the self-check report name the same tool, envelope version, and
 * placeholder from one home.
 * @module @deepseek-ai/dsh-tool-scheme-generate/constants
 */

/** Tool name this capability registers. */
export const TAOLU_SCHEME_TOOL_NAME = 'taolu_scheme_generate'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data.
 */
export const TAOLU_SCHEME_META_VERSION = 1

/**
 * The canonical pending placeholder. A slot left without a value — or given
 * this exact text by the caller — is filled with it, listed in the self-check
 * report, and marks the draft 「含待定项」; the engine never invents a value
 * to make the zero-residue gate pass.
 */
export const PENDING_PLACEHOLDER = '待定——需人工补充'
