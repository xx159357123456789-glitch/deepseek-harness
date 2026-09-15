/**
 * The pixel contract for the sidebar's status vocabulary.
 *
 * The workbench states these three states in its own words; the sidebar rows
 * and the conversation header's capsule both show the running state, so a
 * rename here is a visible contract change and has to be re-pinned
 * deliberately rather than by editing a fixture.
 */
import { describe, expect, it } from 'vitest'
import { en, zh } from '../src/client/locales.ts'

describe('session status copy', () => {
  it('states the three row states in the contract words', () => {
    expect(zh['status.running']).toBe('调研中')
    expect(zh['status.newReply']).toBe('有新回复')
    expect(zh['status.completed']).toBe('已完成')
    expect(en['status.running']).toBe('Investigating')
    expect(en['status.newReply']).toBe('New reply')
    expect(en['status.completed']).toBe('Completed')
  })

  it('groups the session history under the contract section titles', () => {
    expect(zh['group.time.today']).toBe('今天')
    expect(zh['group.time.recent']).toBe('近 7 天')
    expect(en['group.time.today']).toBe('Today')
    expect(en['group.time.recent']).toBe('Last 7 days')
  })

  it('invites a search over past conversations and guides an empty history', () => {
    expect(zh['search.placeholder']).toBe('搜索历史对话…')
    expect(en['search.placeholder']).toBe('Search past conversations…')
    expect(zh['empty.guide']).toContain('新建会话')
    expect(en['empty.guide']).toContain('New session')
  })
})
