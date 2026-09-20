/**
 * The session's research history: every aggregate card the assembled Chat
 * snapshot holds, newest first.
 *
 * This is the transcript's own derived value, not a second store: the same
 * Definition that publishes the cards in the flow publishes these nodes, so a
 * card and its history row can never disagree.
 */
import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { RESEARCH_CARD_KIND, type ResearchCardChatData } from './research-card.ts'

/** One settled research card the history lists. */
export interface ResearchHistoryEntry {
  /** The Conversation Context key the transcript renders this card under. */
  readonly key: string
  readonly turn: number
  /** Durable anchor sequence; the order key, because it needs no clock read. */
  readonly anchorSeq: number
  readonly card: ResearchCardChatData
}

/**
 * List the research cards in one Chat snapshot, newest first.
 *
 * Cards sharing an anchor sequence keep a stable order by key, so the list does
 * not reshuffle between renders of the same window.
 * @param nodes - every Chat node the target currently holds.
 * @returns the entries, newest first.
 */
export function researchHistory(nodes: readonly ChatConversationViewNode[]): readonly ResearchHistoryEntry[] {
  const entries: ResearchHistoryEntry[] = []
  for (const node of nodes) {
    if (node.kind !== RESEARCH_CARD_KIND) continue
    const card = node.data as ResearchCardChatData
    entries.push({ key: node.key, turn: card.turn, anchorSeq: node.anchorSeq, card })
  }
  return entries.sort((left, right) => right.anchorSeq - left.anchorSeq
    || left.key.localeCompare(right.key))
}
