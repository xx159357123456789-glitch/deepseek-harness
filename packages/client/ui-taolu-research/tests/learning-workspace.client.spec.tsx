// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { Context } from '@deepseek-ai/cordis'
import { LearningWorkspace, type LearningWorkspaceProps } from '../src/client/LearningWorkspace.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const CATALOG = {
  chapters: [
    { id: 'ch-16', title: '第16章 研究规范与伦理', summary: '草案', lessons: [
      { id: 'dsh-intro', title: 'DSH 入门', chapterId: 'ch-16', evidence: 'probed', material: true },
      { id: 'ch16-01', title: '导学', chapterId: 'ch-16', evidence: 'todo', material: false },
    ] },
  ],
  lessons: [
    { id: 'dsh-intro', title: 'DSH 入门', chapterId: 'ch-16', evidence: 'probed', material: true },
    { id: 'ch16-01', title: '导学', chapterId: 'ch-16', evidence: 'todo', material: false },
  ],
}
const MATERIAL = {
  lessonId: 'dsh-intro', title: 'DSH 入门', markdown: '# DSH 入门\n正文', todo: [],
  materials: [
    { assetId: 'handout', kind: 'text/markdown', title: '讲义' },
    { assetId: 'skill', kind: 'text/markdown', title: 'Skill 样例（未安装）' },
  ],
}
const LEGACY_MATERIAL = { lessonId: 'dsh-intro', title: 'DSH 入门', markdown: '# DSH 入门\n旧版正文', todo: ['练习待补充'] }
const ASSET = { lessonId: 'dsh-intro', assetId: 'handout', mediaType: 'text/markdown', downloadName: 'dsh-intro.handout.md', content: '# 讲义正文' }
const SKILL_ASSET = { lessonId: 'dsh-intro', assetId: 'skill', mediaType: 'text/markdown', downloadName: 'dsh-intro.skill.md', content: '# Skill 样例（未安装）\n状态说明' }

function seat(): LearningWorkspaceProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  locale.register('taoluResearch', { zh, en })
  return locale.bind('taoluResearch') as LearningWorkspaceProps['t']
}

function props(overrides: Partial<LearningWorkspaceProps> = {}): LearningWorkspaceProps {
  return {
    loadCatalog: vi.fn().mockResolvedValue(CATALOG),
    loadLesson: vi.fn().mockResolvedValue(MATERIAL),
    loadAsset: vi.fn().mockResolvedValue(ASSET),
    loadVideo: vi.fn().mockResolvedValue({ lessonId: 'dsh-intro', embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1' }),
    openVideoTab: vi.fn(),
    t: seat(),
    ...overrides,
  } as LearningWorkspaceProps
}

describe('LearningWorkspace', () => {
  it('lists every chapter of the draft after the in-page catalog load', async () => {
    render(<LearningWorkspace {...props()} />)
    expect(screen.getByText(zh['learning.catalog.loading'])).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText('第16章 研究规范与伦理').length).toBeGreaterThan(0))
    expect(screen.getByText('DSH 入门')).toBeTruthy()
  })

  it('offers retry when the catalog load fails instead of an empty page', async () => {
    const loadCatalog = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(CATALOG)
    render(<LearningWorkspace {...props({ loadCatalog })} />)
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: zh['learning.retry'] }))
    await waitFor(() => expect(screen.getAllByText('第16章 研究规范与伦理').length).toBeGreaterThan(0))
  })

  it('loads the probed lesson material and marks todo lessons as 待补充', async () => {
    const loadLesson = vi.fn().mockResolvedValue(MATERIAL)
    render(<LearningWorkspace {...props({ loadLesson })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    await waitFor(() => expect(screen.getByRole('tab', { name: '讲义' })).toBeTruthy())
    fireEvent.click(screen.getByText('导学'))
    await waitFor(() => expect(screen.getAllByText(/待补充/).length).toBeGreaterThan(0))
    expect(loadLesson).not.toHaveBeenCalledWith('ch16-01')
  })

  it('keeps rendering the legacy single-document body without partitions', async () => {
    const loadLesson = vi.fn().mockResolvedValue(LEGACY_MATERIAL)
    render(<LearningWorkspace {...props({ loadLesson })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    await waitFor(() => expect(screen.getByText(/旧版正文/)).toBeTruthy())
    expect(screen.getByText(zh['learning.material.legacy'])).toBeTruthy()
  })

  it('opens the controlled video tab through the injected opener', async () => {
    const openVideoTab = vi.fn()
    render(<LearningWorkspace {...props({ openVideoTab })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    await waitFor(() => expect(screen.getByRole('button', { name: zh['learning.video.open'] })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: zh['learning.video.open'] }))
    // The opener fires from the loadVideo resolution's microtask, so the
    // assertion waits for it instead of racing the flush.
    await waitFor(() => expect(openVideoTab).toHaveBeenCalledOnce())
  })

  it('discards a stale lesson response when the user selects a newer lesson first', async () => {
    const twoMaterial = {
      chapters: [{ id: 'ch-16', title: '第16章', summary: '草案', lessons: [] }],
      lessons: [
        { id: 'a', title: '课A', chapterId: 'ch-16', evidence: 'probed', material: true },
        { id: 'b', title: '课B', chapterId: 'ch-16', evidence: 'probed', material: true },
      ],
    } as unknown as typeof CATALOG
    let resolveFirst: ((value: typeof MATERIAL) => void) | undefined
    const loadLesson = vi.fn()
      .mockImplementationOnce(() => new Promise<typeof MATERIAL>(resolve => { resolveFirst = resolve }))
      // 课B must render through the legacy body path: dropping materials keeps
      // the markdown body (the partition path would need an asset load).
      .mockResolvedValueOnce({ ...MATERIAL, lessonId: 'b', title: '课B', markdown: '课B正文', materials: undefined })
    render(<LearningWorkspace {...props({ loadCatalog: vi.fn().mockResolvedValue(twoMaterial), loadLesson })} />)
    await waitFor(() => expect(screen.getByText('课A')).toBeTruthy())
    fireEvent.click(screen.getByText('课A'))
    fireEvent.click(screen.getByText('课B'))
    await waitFor(() => expect(screen.getByText('课B正文')).toBeTruthy())
    // The first read settles late; its stale response must not overwrite the
    // newer selection's content.
    resolveFirst?.({ ...MATERIAL, title: '课A', markdown: '课A正文' })
    await waitFor(() => expect(screen.getByText('课B正文')).toBeTruthy())
    expect(screen.queryByText('课A正文')).toBeNull()
  })
})

describe('LearningWorkspace prototype routing', () => {
  it('routes the preview lesson to LessonPreview and keeps partition lessons on the old page', async () => {
    const previewCatalog = {
      chapters: [{ id: 'ch-04', title: '第4章 提示词上下文Memory', summary: '草案', lessons: [] }],
      lessons: [
        { id: 'dsh-readonly-project-preview', title: '只读项目总结：风格预览（候选）', chapterId: 'ch-04', evidence: 'candidate', material: true },
        { id: 'dsh-intro', title: 'DSH 入门', chapterId: 'ch-04', evidence: 'probed', material: true },
      ],
    } as unknown as typeof CATALOG
    const previewMaterial = {
      lessonId: 'dsh-readonly-project-preview', title: '只读项目总结', markdown: '', todo: [],
      materials: [{ assetId: 'sample-project', kind: 'text/markdown', title: '示例项目' }],
      preview: {
        goalCard: { task: '总结任务', why: '为什么', observableDone: '完成标志' },
        steps: [{ id: 's1', title: '第 1 步', what: '做什么', why: '为什么', success: '成功标志' }],
        expectedEvidence: { disclaimer: '预期核对示例（非真实 Agent 运行记录）', items: [] },
        exercise: { fixedInput: '输入', task: '任务', checks: ['核对项'] },
        terms: [{ term: '工作区', plain: '说明' }],
      },
    }
    const loadLesson = vi.fn().mockImplementation((lessonId: string) => Promise.resolve(
      lessonId === 'dsh-readonly-project-preview' ? previewMaterial : MATERIAL,
    ))
    render(<LearningWorkspace {...props({ loadCatalog: vi.fn().mockResolvedValue(previewCatalog), loadLesson })} />)
    await waitFor(() => expect(screen.getByText('只读项目总结：风格预览（候选）')).toBeTruthy())
    fireEvent.click(screen.getByText('只读项目总结：风格预览（候选）'))
    await waitFor(() => expect(screen.getByText('总结任务')).toBeTruthy())
    // The prototype page has no material-partition tabs (its own step tabs
    // are a different tablist).
    expect(screen.queryByRole('tab', { name: '讲义' })).toBeNull()
    // Switching back to the legacy lesson restores the partition tabs.
    fireEvent.click(screen.getByText('DSH 入门'))
    await waitFor(() => expect(screen.getByRole('tab', { name: '讲义' })).toBeTruthy())
  })
})

describe('LearningWorkspace material partitions', () => {
  it('renders partition tabs and loads a partition on click', async () => {
    const loadAsset = vi.fn().mockResolvedValue(ASSET)
    render(<LearningWorkspace {...props({ loadAsset })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    await waitFor(() => expect(screen.getByRole('tab', { name: '讲义' })).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: '讲义' }))
    await waitFor(() => expect(screen.getByText(/讲义正文/)).toBeTruthy())
    expect(loadAsset).toHaveBeenCalledWith('dsh-intro', 'handout')
  })

  it('downloads a partition as a Blob with the Host-derived name', async () => {
    const loadAsset = vi.fn().mockResolvedValue(ASSET)
    const clickSpy = vi.fn()
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    const originalCreate = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'a') {
        const anchor = originalCreate('a') as HTMLAnchorElement
        anchor.click = clickSpy
        return anchor
      }
      return originalCreate(tag)
    }) as typeof document.createElement)
    try {
      render(<LearningWorkspace {...props({ loadAsset })} />)
      await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
      fireEvent.click(screen.getByText('DSH 入门'))
      fireEvent.click(await screen.findByRole('tab', { name: '讲义' }))
      fireEvent.click(await screen.findByRole('button', { name: zh['learning.asset.download'] }))
      await waitFor(() => expect(clickSpy).toHaveBeenCalledOnce())
      const anchor = clickSpy.mock.instances[0] as unknown as HTMLAnchorElement
      expect(anchor.download).toBe('dsh-intro.handout.md')
      expect(revokeSpy).toHaveBeenCalledWith('blob:mock')
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('shows the Skill sample partition and marks it not installed', async () => {
    const loadAsset = vi.fn().mockResolvedValue(SKILL_ASSET)
    render(<LearningWorkspace {...props({ loadAsset })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    fireEvent.click(await screen.findByRole('tab', { name: 'Skill 样例（未安装）' }))
    await waitFor(() => expect(screen.getByText(/未安装/)).toBeTruthy())
  })

  it('offers retry when an asset load fails', async () => {
    const loadAsset = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ASSET)
    render(<LearningWorkspace {...props({ loadAsset })} />)
    await waitFor(() => expect(screen.getByText('DSH 入门')).toBeTruthy())
    fireEvent.click(screen.getByText('DSH 入门'))
    fireEvent.click(await screen.findByRole('tab', { name: '讲义' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: zh['learning.retry'] }))
    await waitFor(() => expect(screen.getByText(/讲义正文/)).toBeTruthy())
  })
})