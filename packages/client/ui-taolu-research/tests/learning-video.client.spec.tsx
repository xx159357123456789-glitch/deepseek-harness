// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { Context } from '@deepseek-ai/cordis'
import { LearningVideo, learningVideoTabTitle, type LearningVideoProps } from '../src/client/LearningVideo.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

function seat(): LearningVideoProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  locale.register('taoluResearch', { zh, en })
  return locale.bind('taoluResearch') as LearningVideoProps['t']
}

function base(overrides: Partial<LearningVideoProps> = {}): LearningVideoProps {
  return { lessonTitle: 'DSH 入门', t: seat(), ...overrides } as LearningVideoProps
}

/** A framework-shaped tab info whose params carry the given video payload. */
function tabInfoWith(params: unknown): () => unknown {
  return () => ({ tab: { navigation: { params } } })
}

describe('the tab definition title reader', () => {
  it('never throws on the registry page address and returns the fixed video copy', () => {
    expect(learningVideoTabTitle('sidebar://taolu-learning-video', seat())).toBe(zh['learning.video.title'])
    expect(learningVideoTabTitle('sidebar://taolu-learning-video?anything', seat())).toBe(zh['learning.video.title'])
  })
})

describe('LearningVideo through the flat useTabInfo reader', () => {
  it('reads the embed URL from the injected tab info and renders the iframe', () => {
    render(<LearningVideo {...base({ useTabInfo: tabInfoWith({ embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1', title: '侧栏标题' }) } as Partial<LearningVideoProps>)} />)
    const frame = document.querySelector('iframe')
    expect(frame?.getAttribute('src')).toBe('https://player.bilibili.com/player.html?bvid=BV1')
    expect(frame?.getAttribute('title')).toBe('侧栏标题')
  })

  it('stays null-safe when tab info or navigation params are absent', () => {
    render(<LearningVideo {...base({ useTabInfo: () => ({}) } as Partial<LearningVideoProps>)} />)
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getAllByText(zh['learning.video.pending']).length).toBeGreaterThan(0)
    render(<LearningVideo {...base({ useTabInfo: tabInfoWith(null) } as Partial<LearningVideoProps>)} />)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('refuses a non-allowlist URL that arrives through tab info', () => {
    render(<LearningVideo {...base({ useTabInfo: tabInfoWith({ embedUrl: 'https://evil.example/x' }) } as Partial<LearningVideoProps>)} />)
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getAllByText(zh['learning.video.refused']).length).toBeGreaterThan(0)
  })
})

describe('LearningVideo', () => {
  it('renders the iframe only for an https player.bilibili.com embed URL', () => {
    render(<LearningVideo {...base({ embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1' })} />)
    const frame = document.querySelector('iframe')
    expect(frame).toBeTruthy()
    expect(frame?.getAttribute('src')).toContain('player.bilibili.com')
    expect(frame?.getAttribute('sandbox')).toBeTruthy()
  })

  it('refuses plain www.bilibili.com video pages and http', () => {
    render(<LearningVideo {...base({ embedUrl: 'https://www.bilibili.com/video/BV1' })} />)
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getAllByText(zh['learning.video.refused']).length).toBeGreaterThan(0)
    render(<LearningVideo {...base({ embedUrl: 'http://player.bilibili.com/player.html' })} />)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('shows the pending state while no URL is resolved yet', () => {
    render(<LearningVideo {...base()} />)
    expect(screen.getAllByText(zh['learning.video.pending']).length).toBeGreaterThan(0)
    expect(document.querySelector('iframe')).toBeNull()
  })
})