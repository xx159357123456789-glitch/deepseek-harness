/**
 * `@deepseek-ai/dsh-kb-retrieval`: full-text retrieval over the KB corpus
 * (M3 task A). FTS5 trigram index built per interpreted record; CJK
 * sliding-window query tokenization with LIKE terms for sub-trigram queries;
 * the long-term knowledge page stays empty by contract until the M4 merge.
 * Cross-language recall is a baseline assertion, not an optimization: a
 * Chinese query must reach English-language sources (through their Chinese
 * briefings) and an English term must reach Chinese sources (through the
 * original-language terms kept in text and interpretations).
 * @module @deepseek-ai/dsh-kb-retrieval
 */

export { indexRecord, reindexDate, type KbIndexInput } from './index-store.ts'
export {
  MIN_TRIGRAM_QUERY_LENGTH,
  parseQuery,
  tokenizeDocument,
} from './tokenize.ts'
export { probeFtsAvailability, type FtsAvailability } from './fts-availability.ts'
export {
  formatSearchHits,
  searchKnowledge,
  type KbSearchHit,
  type KbSearchResult,
} from './search.ts'
