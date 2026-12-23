// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { Context } from '@deepseek-ai/cordis'
import { LessonPreview, type LessonPreviewProps } from '../src/client/LessonPreview.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

/** The lesson payload mirrors the shipped preview asset's shape. */
const PREVIEW_LESSON = {
  goalCard: {
    task: '让 Agent 只读总结一个固定的极简示例项目，然后核对它的结论是否有文件依据。',
    why: '第一次使用时不需要先弄懂所有概念。',
    observableDone: '你发出了任务、看到了总结、并逐条找到了文件证据。',
  },
  steps: [
    { id: 'prepare', title: '第 1 步：准备示例项目', what: '下载三个文件并选中目录。', why: '工作区是 Agent 看得见的范围。', success: '输入框可用且显示工作区路径。' },
    { id: 'run', title: '第 2 步：发出只读总结任务', what: '复制指令发给 Agent。', why: '只读限制任务不改文件。', success: '总结提到三个文件名。' },
    { id: 'verify', title: '第 3 步：核对结论的文件依据', what: '逐条对照核对示例。', why: '找到文件依据是检查 AI 结论的通用方法。', success: '三条结论各有文件位置。' },
  ],
  expectedEvidence: {
    disclaimer: '预期核对示例（非真实 Agent 运行记录）。',
    items: [
      { claim: '三个文件', source: 'README 列出', file: 'README.md' },
      { claim: 'greet 函数', source: 'greet.js 定义', file: 'src/greet.js' },
    ],
  },
  exercise: {
    fixedInput: '同一个 greet-demo 项目。',
    task: '自己发一个只读任务并列出三条可核对事实。',
    checks: ['三条来自总结', '每条有依据', '追问后得到更正'],
  },
  terms: [
    { term: '工作区', plain: '这次任务约定使用的项目目录。实际可访问范围还受部署的权限设置约束。' },
  ],
}

function seat(): LessonPreviewProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  locale.register('taoluResearch', { zh, en })
  return locale.bind('taoluResearch') as LessonPreviewProps['t']
}

function props(overrides: Partial<LessonPreviewProps> = {}): LessonPreviewProps {
  return {
    lesson: PREVIEW_LESSON,
    downloadAsset: vi.fn(),
    t: seat(),
    ...overrides,
  } as LessonPreviewProps
}

describe('LessonPreview', () => {
  it('shows the goal card with task, why, and observable done without markdown pile', () => {
    render(<LessonPreview {...props()} />)
    expect(screen.getByText(PREVIEW_LESSON.goalCard.task)).toBeTruthy()
    expect(screen.getByText(/不需要先弄懂所有概念/)).toBeTruthy()
    expect(screen.getByText(/逐条找到了文件证据/)).toBeTruthy()
    expect(document.querySelector('pre')).toBeNull()
  })

  it('keeps three steps operable: only the active step expands, switch works', () => {
    render(<LessonPreview {...props()} />)
    expect(screen.getByText(PREVIEW_LESSON.steps[0]!.what)).toBeTruthy()
    expect(screen.queryByText(PREVIEW_LESSON.steps[1]!.what)).toBeNull()
    fireEvent.click(screen.getByText(PREVIEW_LESSON.steps[1]!.title))
    expect(screen.getByText(PREVIEW_LESSON.steps[1]!.what)).toBeTruthy()
    expect(screen.queryByText(PREVIEW_LESSON.steps[0]!.what)).toBeNull()
  })

  it("shows each step's why and observable success sign", () => {
    render(<LessonPreview {...props()} />)
    expect(screen.getByText(/工作区是 Agent 看得见的范围/)).toBeTruthy()
    expect(screen.getByText(/输入框可用且显示工作区路径/)).toBeTruthy()
  })

  it('labels the evidence list as a non-real-run example and cites files', () => {
    render(<LessonPreview {...props()} />)
    fireEvent.click(screen.getByText(PREVIEW_LESSON.steps[2]!.title))
    expect(screen.getByText(/非真实 Agent 运行记录/)).toBeTruthy()
    // Evidence citations live in the evidence section; the sample section has
    // its own copy of the file names, so query within each region.
    const evidence = within(screen.getByLabelText(zh['learning.preview.evidence']))
    expect(evidence.getByText('README.md')).toBeTruthy()
    expect(evidence.getByText('src/greet.js')).toBeTruthy()
  })

  it('keeps the independent exercise checks operable as checkboxes', () => {
    render(<LessonPreview {...props()} />)
    fireEvent.click(screen.getByText(PREVIEW_LESSON.steps[2]!.title))
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.length).toBe(PREVIEW_LESSON.exercise.checks.length)
    fireEvent.click(boxes[0]!)
    expect((boxes[0] as HTMLInputElement).checked).toBe(true)
  })

  it('explains terms in plain language on first use', () => {
    render(<LessonPreview {...props()} />)
    expect(screen.getByText(/实际可访问范围还受部署的权限设置约束/)).toBeTruthy()
  })

  it('offers three file downloads in directory order with their real names', async () => {
    const downloadAsset = vi.fn()
    render(<LessonPreview {...props({ downloadAsset })} />)
    // The three paths live in the sample section only.
    const sample = within(screen.getByLabelText(zh['learning.preview.sample']))
    expect(sample.getByText('README.md')).toBeTruthy()
    expect(sample.getByText('src/greet.js')).toBeTruthy()
    expect(sample.getByText('src/main.js')).toBeTruthy()
    const downloads = screen.getAllByRole('button', { name: zh['learning.preview.sample.download'] })
    expect(downloads).toHaveLength(3)
    fireEvent.click(downloads[0]!)
    expect(downloadAsset).toHaveBeenNthCalledWith(1, 'sample-readme')
    fireEvent.click(downloads[1]!)
    expect(downloadAsset).toHaveBeenNthCalledWith(2, 'sample-greet')
    fireEvent.click(downloads[2]!)
    expect(downloadAsset).toHaveBeenNthCalledWith(3, 'sample-main')
  })
})
