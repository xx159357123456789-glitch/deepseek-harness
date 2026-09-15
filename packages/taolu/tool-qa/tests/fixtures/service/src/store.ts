/** Fixture stand-in for qa-service's `src/store.ts`; see `script.ts`. */

import { script } from './script.ts'

/** The knowledge file this fixture reading names. */
export const DEFAULT_KB_FILE = new URL('../knowledge/review-table.json', import.meta.url)

/**
 * Return the scripted `{ revision, entries }` reading.
 * @param file - the knowledge file the caller read.
 * @returns the scripted entries.
 */
export function listPublicEntries(file: string | URL): unknown {
  void file
  return script.knowledge
}
