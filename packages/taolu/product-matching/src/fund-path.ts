/**
 * The fund-application path, ported 1:1 from `fund_path` in
 * `D:\claude\yunying\core\product_matcher.py`, over the compiled rules in
 * `./fund-rules-data.ts`.
 *
 * @module
 */

import type { ClientProfile, FundCategory } from './types.ts'
import { FUND_CATEGORIES, FUND_PATHS, FUND_PATH_FALLBACK } from './fund-rules-data.ts'

/**
 * Returns the fund categories proposed for the profile's role, in path
 * order; a role with no path entry follows the `其他` fallback path. Every
 * path id names a compiled category (invariant asserted by
 * `tests/matcher.spec.ts`), so the lookup is total. Eligibility always defers
 * to the official notice of the year and pre-sales review — each returned
 * category's `conditions` must be echoed for manual confirmation.
 *
 * @param profile - The client profile whose `role` selects the path.
 * @returns The proposed fund categories, each carrying its id, name, level, fit text, verbatim conditions, and suggested roles.
 */
export function fundPath(profile: ClientProfile): readonly FundCategory[] {
  return (FUND_PATHS[profile.role] ?? FUND_PATH_FALLBACK).map(categoryId => FUND_CATEGORIES[categoryId])
}
