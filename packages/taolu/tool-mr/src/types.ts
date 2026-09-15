/**
 * The deployment-facing types of the MR catalog search.
 *
 * This module holds types only. The result, match, and source-stamp shapes are
 * derived from the wire schemas in `./wire`; the configuration type is the one
 * shape a deployment authors directly.
 * @module @deepseek-ai/dsh-tool-mr/types
 */

/** The three catalog sources this capability reads. */
export type CatalogSourceId = 'ukb' | 'ebi' | 'finngen'

/** One configured catalog file and the source identity it carries. */
export interface CatalogFileRef {
  /** Stable source id used in every result row. */
  source: CatalogSourceId
  /** File name inside the configured catalog directory. */
  file: string
}

/**
 * Validated deployment configuration. Every field is required: a deployment
 * states its own catalog directory and bounds rather than inheriting defaults.
 */
export interface TaoluMrConfig {
  /** Directory holding the three catalog workbooks, read in place. */
  catalogDir: string
  /** Upper bound on one catalog file's size in bytes. */
  maxFileBytes: number
  /** Upper bound on data rows examined from one catalog's first worksheet. */
  maxRows: number
  /** Upper bound on characters one query may carry. */
  maxQueryChars: number
  /** Upper bound on matches one call reports. */
  maxMatches: number
}
