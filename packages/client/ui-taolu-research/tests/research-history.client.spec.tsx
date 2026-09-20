// @vitest-environment jsdom
/**
 * The right column's research history: the settled cards of this session, newest
 * first, and the snapshot a row reopens.
 *
 * The history is the same derived value the transcript renders — the Chat
 * target's own nodes — so these cases feed the component one Chat snapshot and
 * assert what a reader gets from it. Nothing here re-derives a card: the
 * fixtures carry the payloads the card Definition publishes.
 */
import { Context } from '@deepseek-ai/cordis'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { ReactNode } from 'react'
import {
  ResearchHistoryView, withResearchHistory,
  type ResearchHistoryViewProps, type TaoluPaneBodyProps,
} from '../src/client/ResearchHistoryView.tsx'
import { zh, type TaoluResearchT } from '../src/client/locales.ts'
import { RESEARCH_CARD_KIND, type ResearchCardChatData } from '../src/client/research-card.ts'
import { researchHistory } from '../src/client/research-history.ts'

afterEach(cleanup)

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): TaoluResearchT {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as TaoluResearchT
}

const zhSeat = seat(zh)

/**
 * One card payload as the transcript Node carries it.
 * @param topic - the researched topic.
 * @param turn - the Turn the card belongs to.
 * @param conclusion - the report's conclusion text.
 * @returns the payload.
 */
function card(topic: string, turn: number, conclusion: string): ResearchCardChatData {
  return {
    turn,
    topic,
    conclusion,
    limitations: ['only one dataset was read'],
    rows: [{ library: 'gbd', status: 'completed', claim: '完成', deviates: false, evidenceCount: 3 }],
  }
}

/**
 * One Chat node carrying a research card.
 * @param key - the Context key the assembler minted.
 * @param anchorSeq - durable anchor sequence.
 * @param data - the card payload.
 * @returns the node.
 */
function cardNode(key: string, anchorSeq: number, data: ResearchCardChatData): ChatConversationViewNode {
  return {
    key,
    kind: RESEARCH_CARD_KIND,
    id: String(data.turn),
    target: 'chat',
    anchorSeq,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data,
  }
}

/** One unrelated node the history must ignore. */
const OTHER_NODE: ChatConversationViewNode = {
  key: 'other1',
  kind: 'assistant',
  id: '1',
  target: 'chat',
  anchorSeq: 99,
  location: { kind: 'unresolved' },
  visibility: 'visible',
  data: { text: 'unrelated' },
}

const OLDER = cardNode('card1', 4, card('乳腺癌 全库调研', 1, '先做的那一次'))
const NEWER = cardNode('card2', 30, card('肺癌 全库调研', 2, '后做的那一次'))

/**
 * The `useChat` seat over one fixed node list.
 * @param nodes - the nodes the Chat target holds.
 * @returns the selector hook the props share declares.
 */
function chatHook(nodes: readonly ChatConversationViewNode[]): ResearchHistoryViewProps['useChat'] {
  const snapshot = {
    nodes: {
      get: (key: string) => nodes.find(node => node.key === key),
      values: () => nodes,
      source: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }),
      processSource: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }),
    },
  }
  return ((selector: (value: unknown) => unknown) => selector(snapshot)) as unknown as ResearchHistoryViewProps['useChat']
}

/**
 * The pane props a body and the history both read.
 * @param nodes - the nodes the Chat target holds.
 * @returns the composed props both components accept.
 */
function paneProps(nodes: readonly ChatConversationViewNode[]): TaoluPaneBodyProps {
  return { useChat: chatHook(nodes), t: zhSeat } as unknown as TaoluPaneBodyProps
}

/** Every rendered history row as its Turn, in render order. */
function renderedTurns(): readonly (string | null)[] {
  return [...document.querySelectorAll('[data-history-turn]')].map(row => row.getAttribute('data-history-turn'))
}

describe('researchHistory deriving the session list', () => {
  it('lists every card newest first and ignores every other node', () => {
    const entries = researchHistory([
      cardNode('card1', 4, card('乳腺癌 全库调研', 1, 'first')),
      OTHER_NODE,
      cardNode('card2', 30, card('肺癌 全库调研', 2, 'second')),
    ])

    expect(entries.map(entry => [entry.key, entry.turn, entry.anchorSeq])).toEqual([
      ['card2', 2, 30],
      ['card1', 1, 4],
    ])
    expect(entries[0]?.card.conclusion).toBe('second')
  })

  it('orders cards that share an anchor deterministically by key', () => {
    const entries = researchHistory([
      cardNode('b1', 7, card('乙主题', 1, 'b')),
      cardNode('a1', 7, card('甲主题', 1, 'a')),
    ])

    expect(entries.map(entry => entry.key)).toEqual(['a1', 'b1'])
  })

  it('lists nothing for a session without a research card', () => {
    expect(researchHistory([OTHER_NODE])).toEqual([])
    expect(researchHistory([])).toEqual([])
  })
})

describe('the history strip as a reader sees it', () => {
  it('lists the session cards newest first', () => {
    render(<ResearchHistoryView {...paneProps([OLDER, NEWER])} />)

    expect(screen.getByText(zh['history.title']!)).toBeTruthy()
    expect(renderedTurns()).toEqual(['2', '1'])
    expect(screen.getByText('肺癌 全库调研')).toBeTruthy()
    expect(screen.getByText('乳腺癌 全库调研')).toBeTruthy()
  })

  it('reopens the snapshot of the card a row names', () => {
    render(<ResearchHistoryView {...paneProps([OLDER, NEWER])} />)

    fireEvent.click(document.querySelector('[data-history-turn="1"]') as HTMLElement)

    expect(screen.getByText(zh['history.dialogTitle']!)).toBeTruthy()
    expect(screen.getByText('先做的那一次')).toBeTruthy()
    expect(screen.queryByText('后做的那一次')).toBeNull()
  })

  it('closes the reopened snapshot through the dialog own control', () => {
    render(<ResearchHistoryView {...paneProps([OLDER, NEWER])} />)

    fireEvent.click(document.querySelector('[data-history-turn="1"]') as HTMLElement)
    fireEvent.click(screen.getByLabelText(zh['history.dialogClose']!))

    expect(screen.queryByText('先做的那一次')).toBeNull()
    expect(renderedTurns()).toEqual(['2', '1'])
  })

  it('states that this session has no research card yet', () => {
    render(<ResearchHistoryView {...paneProps([OTHER_NODE])} />)

    expect(screen.getByText(zh['history.empty']!)).toBeTruthy()
    expect(renderedTurns()).toEqual([])
  })
})

describe('the wrapped page body', () => {
  /** A stand-in page body: it renders through the pane props the seat hands it. */
  function Page({ t }: TaoluPaneBodyProps): ReactNode {
    return <p>{t('page.aria')}</p>
  }

  it('renders the page first and the history last, so the column bottom carries it', () => {
    const Wrapped = withResearchHistory(Page)
    render(<Wrapped {...paneProps([OLDER])} />)

    const root = document.querySelector('[data-research-page]') as HTMLElement
    const children = [...root.children]

    expect(children).toHaveLength(2)
    expect(children[0]?.textContent).toBe(zh['page.aria'])
    expect(children[1]?.hasAttribute('data-research-history')).toBe(true)
    expect(renderedTurns()).toEqual(['1'])
  })
})
