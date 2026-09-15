/**
 * The entry surface's one interaction fact: whether the user has been through
 * the entry step in this application lifetime.
 *
 * It answers exactly one question — "has this application lifetime chosen an
 * entry yet" — and is an authority over nothing else. Deliberately not keyed by
 * Session: a Session-keyed fact would re-raise the gate whenever another
 * conversation became current, which would put the history this product keeps
 * out of reach. What a session can do stays the session's agent preset, which
 * its composition owns, so this store never decides capability, never follows
 * the current Session, and says nothing about which conversation is on screen.
 * Opening a conversation from history after the entry step is therefore ordinary
 * navigation: that session carries its own preset and the product does not
 * re-gate it.
 *
 * A reload rebuilds the plugin and therefore this store, so the entry step is
 * owed again on every cold start. That is the intent, and it is why the fact is
 * deliberately not persisted.
 */

import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** The entry surface's store state. */
export interface EntryChoiceState {
  /** Whether this application lifetime has completed the entry step. */
  chosen: boolean
}

/** Declared write set: completing the entry step, and returning to it. */
type EntryChoiceActions = {
  choose: (state: EntryChoiceState) => void
  reset: (state: EntryChoiceState) => void
}

/**
 * Declare the entry-step store. The state is deliberately not persisted: a
 * reload owes the entry step again.
 * @returns the store handle, declared at the surface's own registration.
 */
export function createEntryChoiceStore(): EngineStoreHandle<EntryChoiceState, EntryChoiceActions> {
  return defineStore({
    init: (): EntryChoiceState => ({ chosen: false }),
    actions: {
      choose: (state) => { state.chosen = true },
      reset: (state) => { state.chosen = false },
    },
  })
}
