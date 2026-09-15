/**
 * The constants that name this capability's protocol identity and its three
 * catalog sources.
 *
 * They live alone so the durable-record types can be derived from the wire
 * schemas without importing the package root, and so a deployment and a reader
 * name the same tool, envelope version, and expected catalog files from one
 * home.
 * @module @deepseek-ai/dsh-tool-mr/constants
 */

import type { CatalogFileRef } from './types.ts'

/** Tool name this capability registers. */
export const TAOLU_MR_TOOL_NAME = 'taolu_mr_catalog_search'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a shape change cannot be mistaken for current data.
 */
export const TAOLU_MR_META_VERSION = 1

/**
 * The three catalog files one configuration reads, in the fixed order every
 * result reports them. The names are this catalog set's identity: a deployment
 * points `catalogDir` at a directory holding exactly these files.
 */
export const CATALOG_FILES: readonly CatalogFileRef[] = [
  { source: 'ukb', file: 'UKB.xlsx' },
  { source: 'ebi', file: 'EBI.xlsx' },
  { source: 'finngen', file: 'Finngen-R12.xlsx' },
]

/**
 * The header columns each catalog's first worksheet must carry, validated on
 * every read. A missing column is a schema drift of the source file and fails
 * the call with `INVALID_CATALOG` instead of silently reading `undefined`.
 * The first two entries are the accession and phenotype columns every source
 * carries; the rest are source-specific.
 */
export const REQUIRED_HEADERS: Readonly<Record<CatalogFileRef['source'], readonly [string, string, ...string[]]>> = {
  ukb: ['Phenotype Code', 'Phenotype Description', 'Sex'],
  ebi: ['accessionId', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
  finngen: ['phenocode', 'phenotype'],
}
