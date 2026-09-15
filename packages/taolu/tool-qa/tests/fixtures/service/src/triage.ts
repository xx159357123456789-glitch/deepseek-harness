/** Fixture stand-in for qa-service's `src/triage.ts`; see `script.ts`. */

import { entered, script } from './script.ts'

/**
 * Return the scripted triage result.
 * @param text - the request text the caller supplied.
 * @returns the scripted value.
 */
export async function triage(text: string): Promise<unknown> {
  entered('triage', text)
  return script.triage
}
