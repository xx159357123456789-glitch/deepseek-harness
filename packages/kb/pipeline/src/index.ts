/**
 * `@deepseek-ai/dsh-kb-pipeline`: the ingest pipeline and the same-day query
 * entry for the AI knowledge assistant. Subtitle-first acquisition with audio
 * fallback, immutable snapshots, briefing interpretation behind the R05
 * injection defense, run idempotency (a repeated URL reuses its succeeded
 * run), and honest failure/rejection records. Registers nothing on any Cordis
 * seam; the CLI entry (src/cli.ts) is the local M2 driver.
 * @module @deepseek-ai/dsh-kb-pipeline
 */

export { ingestUrl, segmentsToSnapshot, type KbIngestRequest, type KbIngestResult, type KbPipelineConfig, type KbPipelineFetchers } from './ingest.ts'
export { formatTodayAnswer, queryToday, searchToday, type KbTodayAnswer } from './query.ts'
