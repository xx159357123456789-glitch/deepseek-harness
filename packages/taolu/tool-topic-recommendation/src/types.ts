/**
 * The type side of the topic recommendation tool's configuration.
 *
 * @module
 */

/** Validated deployment configuration of the topic recommendation tool. */
export interface TaoluTopicConfig {
  /**
   * Filesystem path of the exported catalog snapshot this deployment serves
   * from, in `dsh-taolu/catalog-snapshot@1` format. Injected by the
   * composition; the package declares no default, and the file is verified
   * against its sibling manifest's SHA-256 at activation.
   */
  readonly catalogSnapshotPath: string
}
