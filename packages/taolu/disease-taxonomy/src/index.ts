/**
 * `@deepseek-ai/dsh-taolu-disease-taxonomy`: disease name normalization for the
 * tools that match, split, or rewrite disease names.
 *
 * The package holds one taxonomy of disease families plus pure lookups over it.
 * It registers no service, tool, session event, or client projection, performs
 * no network or file access, and depends on no runtime package.
 *
 * {@link buildLookupTables} accepts the family table as an argument, so a
 * deployment can widen the vocabulary without forking the lookup logic; the
 * {@link DISEASE_FAMILIES} export is the table this package ships.
 * @module @deepseek-ai/dsh-taolu-disease-taxonomy
 */

export { DISEASE_FAMILIES, type DiseaseFamilies, type DiseaseFamily } from './families.ts'
export {
  buildLookupTables,
  computeMatchLevel,
  getExpandedSynonyms,
  getSynonyms,
  isSameDisease,
  MATCH_EXACT,
  MATCH_NONE,
  MATCH_PRIMARY,
  MATCH_SECONDARY,
  splitDiseaseNames,
  type DiseaseLookup,
} from './taxonomy.ts'
export type { DiseaseRelations, MatchLevel } from './types.ts'
