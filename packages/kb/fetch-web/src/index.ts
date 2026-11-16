/**
 * `@deepseek-ai/dsh-kb-fetch-web`: bounded web page acquisition with
 * readability-based main-text extraction (handover M2-C). Extraction failures
 * name their stage; the snapshot text is exactly the extracted main text, so
 * interpretation evidence stays locatable. Registers nothing on any Cordis
 * seam.
 * @module @deepseek-ai/dsh-kb-fetch-web
 */

export { DEFAULT_WEB_FETCH_CONFIG, fetchWebPage, type KbWebExtractResult, type KbWebFetchConfig, type KbWebFetcher } from './fetch-web.ts'
