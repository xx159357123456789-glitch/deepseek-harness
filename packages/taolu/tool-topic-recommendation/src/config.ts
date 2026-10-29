/**
 * Validated configuration of the topic recommendation tool.
 *
 * The snapshot path is injected by the composition — a deployment names its
 * own exported catalog snapshot, so the schema carries no default, and a row
 * without it fails the Loader's config validation. Activation then reads and
 * verifies the file against its sibling manifest's SHA-256, so a deployment
 * that cannot serve the pinned catalog fails at load, never at the first tool
 * call.
 * @module @deepseek-ai/dsh-tool-topic-recommendation/config
 */

import z from '@deepseek-ai/schemastery'
import { readCatalogSnapshot, type CatalogSnapshotData } from '@deepseek-ai/dsh-topic-recommendation'
import { TaoluTopicError } from './errors.ts'
import type { TaoluTopicConfig } from './types.ts'

/** Config schema; the only field is required and carries no default. */
export const Config: z<TaoluTopicConfig> = z.object({
  catalogSnapshotPath: z.string().required().description('Filesystem path of the exported catalog snapshot '
    + '(dsh-taolu/catalog-snapshot@1), verified against its sibling manifest\'s SHA-256 at activation.'),
})

/**
 * Re-check a validated configuration against the one readability rule the
 * schema cannot express.
 * @param config - the schema-validated configuration.
 * @throws {TaoluTopicError} `INVALID_CATALOG_SNAPSHOT` when the path is blank.
 */
export function assertConfigBounds(config: TaoluTopicConfig): void {
  if (config.catalogSnapshotPath.trim() === '') {
    throw new TaoluTopicError('INVALID_CATALOG_SNAPSHOT', 'catalogSnapshotPath must not be blank')
  }
}

/**
 * Read and verify the configured catalog snapshot for activation.
 *
 * The file bytes are hashed and compared against the manifest's
 * `snapshotSha256` before parsing, so the composition always serves exactly
 * the export the manifest pins; a missing file, a stale export, or a tampered
 * copy fails loud here instead of silently serving old data.
 * @param config - the schema-validated, bounds-checked configuration.
 * @returns The parsed, manifest-verified snapshot.
 * @throws {TaoluTopicError} `INVALID_CATALOG_SNAPSHOT` when the file or its
 * manifest cannot be read or verified.
 */
export function loadVerifiedSnapshot(config: TaoluTopicConfig): CatalogSnapshotData {
  try {
    return readCatalogSnapshot(config.catalogSnapshotPath)
  } catch (error: unknown) {
    /* v8 ignore next -- readCatalogSnapshot and the fs reads below it only ever throw Error instances; this fallback is defensive */
    const message = error instanceof Error ? error.message : String(error)
    throw new TaoluTopicError(
      'INVALID_CATALOG_SNAPSHOT',
      `cannot load the catalog snapshot at ${config.catalogSnapshotPath}: ${message}`,
    )
  }
}
