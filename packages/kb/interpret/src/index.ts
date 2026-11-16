/**
 * `@deepseek-ai/dsh-kb-interpret`: briefing-style interpretation with the R05
 * prompt-injection defense. External content travels only inside per-call data
 * fences; the interpreter's rules are fixed before any content exists; missing
 * API keys produce a structured missing-credential result and never a
 * fabricated interpretation. Model providers mirror the repository's existing
 * profile configuration (cordis.patch.yml apiKeyEnv names).
 * @module @deepseek-ai/dsh-kb-interpret
 */

export { interpretSnapshot, type KbInterpretRequest, type KbInterpretResult } from './interpret.ts'
export {
  buildBriefingRequest,
  fenceSnapshotText,
  INTERPRETER_SYSTEM_RULES,
  makeContentFence,
  PROMPT_TITLE_MAX_LENGTH,
  sanitizePromptTitle,
  type KbContentFence,
} from './defense.ts'
export {
  complete,
  isKnownProvider,
  KB_MODEL_PROVIDERS,
  parseBriefing,
  resolveApiKey,
  type KbBriefing,
  type KbModelConfig,
  type KbModelResult,
  type KbTokenUsage,
} from './model.ts'
