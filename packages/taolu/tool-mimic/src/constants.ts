/**
 * The constants that name this capability's protocol identity and its one
 * business threshold.
 *
 * They live alone so the result types and the tool output schema can derive
 * from them without importing the package root, and so a deployment, a reader,
 * and the Skill documentation name the same tool from one home.
 * @module @deepseek-ai/dsh-tool-mimic/constants
 */

/** Tool name this capability registers. */
export const TAOLU_MIMIC_TOOL_NAME = 'taolu_mimic_cohort_feasibility'

/**
 * Version of the tool-result envelope and the output schema's `metaVersion`
 * constant. A reader refuses a payload whose version differs, so a shape
 * change cannot be mistaken for current data.
 */
export const TAOLU_MIMIC_META_VERSION = 1

/**
 * The presales feasibility threshold, exactly as presented to users: a cohort
 * is feasible only when its observed final count is strictly greater than this
 * value. Ported unchanged from the taolu owner module
 * `mimic-cohort-feasibility.ts`.
 */
export const MIMIC_COHORT_COUNT_THRESHOLD = 1000 as const

/** Maximum criteria one cohort definition may carry (the taolu contract bound). */
export const MAX_CRITERIA_COUNT = 32

/** Maximum ICD codes one coded criterion may carry (the taolu contract bound). */
export const MAX_CODES_PER_CRITERION = 128

/** Maximum distinct source fields one availability probe may address. */
export const MAX_AVAILABILITY_FIELDS = 16

/** Characters in a source snapshot field (id, locator, version, file name). */
export const SOURCE_FIELD_MAX_CHARS = 2000

/** Characters in one conclusion or limitation line of the result text. */
export const RESULT_LINE_MAX_CHARS = 2000
