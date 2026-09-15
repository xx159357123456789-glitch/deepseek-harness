/**
 * Stable names and labels of the FAERS signal precheck capability.
 *
 * The tool name and the plugin name are protocol surfaces: a deployment's
 * `cordis.yml` and a model's tool catalog both name them, so neither may move
 * without a migration. The source snapshot labels appear inside every durable
 * record, so they are pinned constants rather than configuration.
 * @module @deepseek-ai/dsh-tool-faers/constants
 */

/** The one model-facing tool this package registers. */
export const FAERS_TOOL_NAME = 'taolu_faers_signal_precheck'

/** Envelope version of the record one settled call persists. */
export const FAERS_META_VERSION = 1

/** Stable Cordis plugin name. */
export const FAERS_PLUGIN_NAME = 'taolu-faers'

/** The `source.id` every record carries: the reading came from FAERS PostgreSQL. */
export const FAERS_SOURCE_ID = 'faers-postgres'

/** The `engine` label every record carries. */
export const FAERS_ENGINE = 'faers-postgres'

/** The closed set of precheck modes, mirroring the upstream `faers/search` route. */
export const FAERS_MODES = ['drug', 'disease', 'reaction'] as const

/** One precheck mode. */
export type FaersMode = (typeof FAERS_MODES)[number]
