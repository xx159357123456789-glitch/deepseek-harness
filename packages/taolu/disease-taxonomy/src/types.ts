/**
 * The disease-taxonomy vocabulary: the relation sets a canonical disease entry
 * carries and the match-level scale the lookup functions return.
 *
 * This module holds only types, so a consumer can name the vocabulary without
 * pulling the taxonomy data table or the lookup implementation.
 * @module @deepseek-ai/dsh-taolu-disease-taxonomy/types
 */

/** The alias, related, and excluded term sets one canonical disease entry carries. */
export interface DiseaseRelations {
  /** Names that denote this same disease, including its common abbreviations. */
  readonly aliases: readonly string[]
  /** Distinct diseases a reader may confuse with this one. */
  readonly related_but_different: readonly string[]
  /** Diseases this entry must never be conflated with. */
  readonly excludes: readonly string[]
}

/**
 * How well a disease text matches a target disease's synonyms.
 *
 * The scale is ordered, so a stronger match is never a lower value. A consumer
 * that only needs "does this text mention the target" compares against
 * `MATCH_NONE`.
 */
export type MatchLevel = 0 | 1 | 2 | 3
