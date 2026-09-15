/** Fixture stand-in for qa-service's `src/answer.ts`; see `script.ts`. */

import { entered, script } from './script.ts'

/**
 * Return the scripted answer package.
 * @param text - the request text the caller supplied.
 * @returns the scripted value.
 */
export async function answerPackage(text: string): Promise<unknown> {
  entered('answer', text)
  if (script.gate !== undefined) await script.gate
  return script.answer
}
