/**
 * `@deepseek-ai/dsh-topic-recommendation`: the taolu topic-recommendation
 * kernel over an exported catalog snapshot.
 *
 * A pure library: no Cordis context, no tool registration, no service, no
 * network request, and no language model. Feed it a manifest-verified
 * `dsh-taolu/catalog-snapshot@1` file via {@link readCatalogSnapshot}, wrap
 * the result in a {@link SnapshotCatalogDatabase}, and ask the
 * {@link RecommendationEngine} for a Top3 recommendation — the same output
 * the upstream Python `RecommendationEngine` produces, field for field.
 *
 * @module @deepseek-ai/dsh-topic-recommendation
 */

export type {
  CatalogRouteRow,
  DepartmentDiseaseRow,
  DiseaseEvidenceRow,
} from './types.ts'

export type {
  CatalogRoute,
  DepartmentDisease,
  DiseaseEvidence,
  MvpRouteType,
  RecommendationCard,
  RecommendationIntent,
  RecommendationMode,
  RecommendationRequest,
  RecommendationResult,
} from './types.ts'

// The runtime vocabularies live in the engine module (types.ts is types-only);
// re-exported here so consumer import paths are unchanged.
export {
  _AI_TAG_TERMS,
  _ROUTE_TAG_TERMS,
  QUALITY_FLAG_LABELS,
  quality_flag_label,
  ROUTE_FAMILY_LABELS,
} from './engine.ts'

export type { TopicRecommendationConfig } from './config.ts'

export {
  CATALOG_SNAPSHOT_FORMAT,
  parseCatalogSnapshot,
  parseManifest,
  readCatalogSnapshot,
  type CatalogSnapshotCounts,
  type CatalogSnapshotData,
  type CatalogSnapshotManifest,
  type CatalogSnapshotSource,
  type ReadCatalogSnapshotOptions,
} from './loader.ts'

export { SnapshotCatalogDatabase, type CatalogSummary, type ListRoutesOptions } from './catalog.ts'

export { RecommendationEngine, type RecommendInput } from './engine.ts'
