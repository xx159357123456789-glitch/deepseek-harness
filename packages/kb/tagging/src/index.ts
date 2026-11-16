/**
 * `@deepseek-ai/dsh-kb-tagging`: lightweight relevance tagging at ingest time
 * (M3 task D). Rules run first against the user's AI-application direction:
 * course subjects (math, history, school lessons) tag low, AI-direction
 * material tags high, and only unconfident inputs fall back to one model
 * call. Every tag carries a one-sentence reason and lands in the
 * `relevance_tags` ledger.
 * @module @deepseek-ai/dsh-kb-tagging
 */

export {
  classifyByModel,
  classifyByRules,
  getRelevanceTag,
  listRelevanceTags,
  saveRelevanceTag,
  tagFromVerdict,
  type KbClassifyInput,
  type KbRelevance,
  type KbRelevanceBasis,
  type KbRelevanceTag,
  type KbRuleVerdict,
} from './tagging.ts'
