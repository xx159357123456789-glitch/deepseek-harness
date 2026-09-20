/**
 * The product-matching port of the yunying pre-sales decision tree: a pure
 * TypeScript library over compiled-in data — no Cordis context, no tool
 * registration, no service, no runtime file read, and no language model.
 *
 * The products catalogue and fund rules compile into the package
 * (`./products-data.ts`, `./fund-rules-data.ts`) from
 * `D:\claude\yunying\config\products.yaml` (business version `2026-07-31`)
 * and `D:\claude\yunying\config\fund_rules.yaml`; upstream YAML edits require
 * recompiling these modules. `matchProducts`, `relevantProductIds`/
 * `productRelevanceReason`, and `fundPath` port `core/product_matcher.py` and
 * `core/product_relevance.py`; the oracle test (`tests/oracle.spec.ts`) pins
 * field-by-field equivalence against the Python implementation.
 *
 * @module
 */

export type {
  ClientProfile,
  FundCategory,
  ProductDefinition,
  ProductId,
  ProductMatch,
} from './types.ts'
export { PRODUCTS } from './products-data.ts'
export { FUND_CATEGORIES, FUND_PATHS, FUND_PATH_FALLBACK } from './fund-rules-data.ts'
export { DEFAULT_EVALUATION_PRODUCTS, PRODUCT_IDS, matchProducts } from './matcher.ts'
export { DISPLAY_ORDER, productRelevanceReason, relevantProductIds } from './relevance.ts'
export { fundPath } from './fund-path.ts'
