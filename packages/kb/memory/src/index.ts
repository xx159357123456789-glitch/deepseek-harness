/**
 * `@deepseek-ai/dsh-kb-memory`: the personal memory layer (M3 task B). Three
 * epistemic sources stay separate fields (user statement / author view / model
 * inference; user statements are never auto-promoted to verified facts),
 * entries carry origin, effective time, and a current/superseded lifecycle on
 * their topic key. A correction takes effect on the next read in the same
 * process and survives restarts — SQLite is the only authority.
 * @module @deepseek-ai/dsh-kb-memory
 */

export {
  KbMemoryStore,
  memoryIdFromSeed,
  type KbMemoryInput,
  type KbMemoryKind,
  type KbMemoryRecord,
  type KbMemorySource,
  type KbMemoryStatus,
} from './memory.ts'
