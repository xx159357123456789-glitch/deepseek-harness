/**
 * The pixel contract for the conversation column's own copy.
 *
 * The composer placeholder is a shared key: `placeholder.default` is what an
 * ordinary Session's composer shows, so changing it re-dresses every
 * conversation, not only the workbench. It is pinned here deliberately.
 */
import { describe, expect, it } from 'vitest'
import { en, zh } from '../src/client/locales.ts'

describe('conversation column copy', () => {
  it('invites the next question in both dictionaries', () => {
    expect(zh['placeholder.default']).toBe('继续追问或补充研究范围…')
    expect(en['placeholder.default']).toBe('Continue the question or widen the research scope…')
  })

  it('names the workspace crumb root and the running capsule', () => {
    expect(zh['session.workspaceRoot']).toBe('工作区')
    expect(en['session.workspaceRoot']).toBe('Workspace')
    expect(zh['status.running']).toBe('调研中')
    expect(en['status.running']).toBe('Investigating')
  })
})
