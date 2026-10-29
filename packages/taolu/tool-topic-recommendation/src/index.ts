/**
 * `@deepseek-ai/dsh-tool-topic-recommendation`: the model-facing
 * `taolu_topic_recommendation` tool over the deployment's manifest-verified
 * taolu catalog snapshot.
 *
 * The tool wraps the `@deepseek-ai/dsh-topic-recommendation` engine: one
 * bounded request in, one `RecommendationResult`-mirroring envelope out — a
 * Top3 of route cards carrying the catalog's own price, reason, and talking
 * point verbatim, or one of the six honest guidance states naming what is
 * missing. Activation validates the configuration and verifies the snapshot
 * against its manifest's SHA-256, so a deployment that cannot serve the
 * pinned catalog fails at load. The tool reads the catalog from memory on
 * every call and reaches no network.
 *
 * The exports here are the plugin protocol the Loader needs — `name`,
 * `inject`, `Config`, `apply` — beside the constants and schemas a deployment
 * or a reader names. This package's own modules and specs import their
 * sibling sources directly.
 * @module @deepseek-ai/dsh-tool-topic-recommendation
 */

import type { Context } from '@deepseek-ai/cordis'
import { RecommendationEngine, SnapshotCatalogDatabase } from '@deepseek-ai/dsh-topic-recommendation'
import { assertConfigBounds, loadVerifiedSnapshot } from './config.ts'
import { applyTaoluTopicTool } from './tool.ts'
import type { TaoluTopicConfig } from './types.ts'

/** The plugin config schema the Loader validates a row's `config` against. */
export { Config } from './config.ts'
export { TaoluTopicError, type TaoluTopicErrorCode } from './errors.ts'
export { TAOLU_TOPIC_META_VERSION, TAOLU_TOPIC_TOOL_NAME } from './constants.ts'
export type { TaoluTopicConfig } from './types.ts'
export {
  requestSchema,
  resultSchema,
  WIRE_BOUNDS,
  type TaoluTopicRequest,
  type TaoluTopicResult,
} from './wire.ts'

/** Stable Cordis plugin name. */
export const name = 'taolu-topic-recommendation'

/** The service the tool contributes to. */
export const inject = ['tools']

/**
 * Register the topic recommendation tool.
 *
 * The configured snapshot is read and manifest-verified here, so a missing,
 * stale, or tampered export fails at load with its stable code; every tool
 * call then serves the verified in-memory catalog.
 * @param ctx - context carrying `tools`.
 * @param config - validated {@link TaoluTopicConfig}.
 * @throws {TaoluTopicError} `INVALID_CATALOG_SNAPSHOT` when the configured
 * snapshot cannot be read or verified at all.
 */
export function apply(ctx: Context, config: TaoluTopicConfig): void {
  assertConfigBounds(config)
  const snapshot = loadVerifiedSnapshot(config)
  const engine = new RecommendationEngine(new SnapshotCatalogDatabase(snapshot))
  applyTaoluTopicTool(ctx, engine)
}
