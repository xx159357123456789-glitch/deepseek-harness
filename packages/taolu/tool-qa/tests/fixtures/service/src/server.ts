/** Fixture stand-in for qa-service's `src/server.ts`; see `script.ts`. */

/**
 * Return a revision string for the knowledge file, mirroring the endpoint's own hash.
 * @param file - the knowledge file the caller read.
 * @returns the scripted revision.
 */
export function revisionOf(file: string | URL): string {
  return `fixture-${String(file).slice(-8)}`
}
