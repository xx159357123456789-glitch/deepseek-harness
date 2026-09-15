/**
 * The script behind the fixture qa-service: the values its modules return, the
 * calls they recorded, and the failure they raise on demand.
 *
 * A spec imports this module by its own URL, which is the same module instance
 * the adapter's dynamic import reaches, so one assignment steers the next call.
 * This file is fixture-only and mirrors no qa-service export.
 */

/** The next value each fixture function returns, and the ways it can stall or fail. */
export const script: {
  answer?: unknown
  triage?: unknown
  phenotype?: unknown
  knowledge?: unknown
  /** When set, the named module raises this message instead of returning. */
  failWith?: { module: string, message: string }
  /** When set, the answer module waits for this promise before returning. */
  gate?: Promise<void>
} = {}

/** Every request text the fixture functions received, in call order. */
export const calls: string[] = []

/** Restore the script to its empty state between cases. */
export function reset(): void {
  delete script.answer
  delete script.triage
  delete script.phenotype
  delete script.knowledge
  delete script.failWith
  delete script.gate
  calls.length = 0
}

/**
 * Record one call and raise the scripted failure when this module is its target.
 * @param module - the fixture module name receiving the call.
 * @param text - the request text the caller supplied.
 */
export function entered(module: string, text: string): void {
  calls.push(text)
  if (script.failWith !== undefined && script.failWith.module === module) {
    throw new Error(script.failWith.message)
  }
}
