/** Fixture stand-in for qa-service's `src/phenotype.ts`; see `script.ts`. */

import { entered, script } from './script.ts'

/**
 * Return the scripted phenotype result.
 * @param text - the request text the caller supplied.
 * @returns the scripted value.
 */
export async function phenotypeSource(text: string): Promise<unknown> {
  entered('phenotype', text)
  return script.phenotype
}
