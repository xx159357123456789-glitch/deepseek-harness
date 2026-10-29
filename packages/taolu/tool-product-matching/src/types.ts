/**
 * The deployment-facing types of the product-match tool.
 *
 * This module holds types only. The request, profile, match, fund-category,
 * and result shapes are derived from the wire schemas in `./wire`.
 * @module @deepseek-ai/dsh-tool-product-matching/types
 */

export type {
  TaoluProductFundCategory,
  TaoluProductMatch,
  TaoluProductMatchProfile,
  TaoluProductMatchRequest,
  TaoluProductMatchResult,
  TaoluProductMatchStatus,
} from './wire.ts'
