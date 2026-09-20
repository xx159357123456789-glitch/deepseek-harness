/**
 * Injection config for the taolu topic-recommendation library.
 *
 * The snapshot path is supplied by the calling composition — the future
 * gateway card — and never hardcoded: each deployment names its own exported
 * snapshot file, so the package ships no default path.
 *
 * @module
 */

/** Construction input the recommendation library reads once it is wired up. */
export interface TopicRecommendationConfig {
  /**
   * Filesystem path of the exported catalog snapshot this deployment serves
   * from, in `dsh-taolu/catalog-snapshot@1` format. Injected by the caller;
   * the package declares no default.
   */
  readonly catalogSnapshotPath: string
}
