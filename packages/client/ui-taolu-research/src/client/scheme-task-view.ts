import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'

/** A command was accepted, or the Host or transport refused it. */
export type SchemeTaskCommandOutcome =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'refused'; readonly detail: string }

/** Normalize a generated Remote result without treating acceptance as generation.
 * @param response - Generated Remote result.
 * @returns The command outcome, not document-generation completion.
 */
export function schemeTaskOutcomeOf(response: RemoteResult<unknown>): SchemeTaskCommandOutcome {
  return response.ok ? { kind: 'accepted' } : { kind: 'refused', detail: response.error.message }
}
