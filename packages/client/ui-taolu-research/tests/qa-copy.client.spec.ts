/**
 * The pixel contract for the scheme-answer workspace's own copy, the request it
 * composes, and the bound that request is held to.
 *
 * These strings are what the panel says a call will and will not establish, and
 * the bound is what decides whether a request can reach the adapter at all; a
 * silent rewording or a drifting number would change what a reader takes away,
 * so they are pinned here rather than only exercised through a rendered fixture.
 */
import { describe, expect, it } from 'vitest'
import { CONFIG_CEILINGS } from '@deepseek-ai/dsh-tool-qa/src/config.ts'
import { QA_ANSWER_TOOL_NAME, TAOLU_QA_TOOL_NAMES } from '@deepseek-ai/dsh-tool-qa/src/constants.ts'
import { QA_FILE_ACCEPT, QA_REQUEST_LIMIT } from '../src/client/QaWorkspace.tsx'
import { QA_TOOL_NAMES } from '../src/client/qa-tools.ts'
import { en, zh } from '../src/client/locales.ts'

describe('taolu scheme-answer copy', () => {
  it('names the module and its one input region', () => {
    expect(zh['module.qa']).toBe('方案答疑')
    expect(zh['qa.title']).toBe('方案答疑')
    expect(zh['qa.upload.title']).toBe('方案文件')
    expect(zh['qa.material']).toBe('方案正文（可只上传文件）')
    expect(zh['qa.start']).toBe('开始方案答疑')
    expect(en['module.qa']).toBe('Scheme answers')
  })

  it('accepts the file types the Host reader parses, and states that set', () => {
    expect(QA_FILE_ACCEPT).toBe('.docx,.txt,.md')
    // The zone says what may be dropped; a silent widening would promise a
    // reading the Host refuses.
    expect(zh['qa.upload.hint']).toContain('.docx')
    expect(zh['qa.upload.hint']).toContain('.txt')
    expect(zh['qa.upload.hint']).toContain('.md')
    expect(en['qa.upload.hint']).toContain('.docx')
    expect(zh['qa.upload.refused']).toContain('.docx')
    expect(en['qa.upload.refused']).toContain('.docx')
  })

  it('names the upload states a staged file shows', () => {
    expect(zh['qa.file.uploading']).toBe('上传中')
    expect(zh['qa.file.ready']).toBe('已就绪')
    expect(zh['qa.file.error']).toBe('上传失败')
    expect(zh['qa.file.remove']).toContain('{name}')
    expect(zh['qa.upload.pending']).toContain('上传')
    expect(en['qa.file.ready']).toBe('Ready')
  })

  it('names the answer tool by its exact wire token, in the copy and in the registry table', () => {
    // The model is asked for the adapter's real tool name. A near miss such as
    // `taolu_qa_answer` is a different tool that does not exist, so this is an
    // exact comparison rather than a containment test.
    expect(QA_TOOL_NAMES).toEqual(TAOLU_QA_TOOL_NAMES)
    expect(QA_ANSWER_TOOL_NAME).toBe('qa_answer')
    expect(zh['qa.request']).toContain('qa_answer')
    expect(en['qa.request']).toContain('qa_answer')
    for (const copy of [zh['qa.request'], en['qa.request']]) expect(copy).not.toContain('taolu_qa_answer')
  })

  it('asks for the questions to be extracted, and names the staged files\' saved paths', () => {
    // The panel no longer carries a customer-question field: the material is the
    // only input, so the request must ask for the extraction rather than for an
    // answer to text the user typed.
    expect(zh['qa.request']).toContain('提取')
    expect(en['qa.request']).toContain('extracting')
    // The model only reaches the files by the paths the attachment handle states;
    // the request has to point at them and at the parameter that takes them.
    expect(zh['qa.request.files']).toContain('{names}')
    expect(zh['qa.request.files']).toContain('files')
    expect(en['qa.request.files']).toContain('{names}')
    expect(en['qa.request.files']).toContain('files')
  })

  it('composes the request from a labelled part per input, so either input alone is a whole request', () => {
    expect(zh['qa.request']).toContain('{parts}')
    expect(zh['qa.request.scheme']).toContain('{text}')
    expect(zh['qa.request.files']).toContain('{names}')
    // No input is baked into the wrapper, so an omitted one leaves no empty label.
    expect(zh['qa.request']).not.toContain('{text}')
    expect(zh['qa.request']).not.toContain('{names}')
  })

  it('names the input the panel states a draft is not kept across', () => {
    expect(zh['qa.draftLifetime']).toContain('仅保留在当前面板')
    expect(en['qa.draftLifetime']).toContain('this panel only')
    expect(zh['qa.needInput']).toBe('请上传方案文件，或粘贴方案正文。')
    expect(en['qa.needInput']).toBe('Upload scheme files, or paste the scheme text.')
    // Files ride the composer as attachments, so the panel says so rather than
    // leaving the reader to wonder where their bytes went.
    expect(zh['qa.files.note']).toContain('附件')
    expect(en['qa.files.note']).toContain('attachments')
  })

  it('titles the sections in the order the panel presents them', () => {
    expect(zh['qa.section.overview']).toBe('分诊概览')
    expect(zh['qa.section.items']).toBe('答疑条目 · {n}')
    expect(zh['qa.section.phenotype']).toBe('表型基因来源')
    expect(zh['qa.section.conclusion']).toBe('结论')
    expect(zh['qa.section.limitations']).toBe('限制')
    expect(zh['qa.section.artifacts']).toBe('产出物')
    expect(zh['qa.empty.title']).toBe('尚无方案答疑记录')
  })

  it('names both item settlements and the route an unstated one carries', () => {
    expect(zh['qa.outcome.answered']).toBe('已答')
    expect(zh['qa.outcome.routed']).toBe('转办')
    expect(zh['qa.unstated']).toBe('未说明')
    expect(en['qa.unstated']).toBe('unstated')
  })

  it('states the two source lists the record carries', () => {
    expect(zh['qa.boundaries']).toBe('边界')
    expect(zh['qa.advisories']).toBe('使用前请确认')
    expect(en['qa.boundaries']).toBe('Boundaries')
    expect(en['qa.advisories']).toBe('Confirm before use')
  })

  it('states the default page as a default, never as this run\'s scope', () => {
    expect(zh['navigator.defaultPage']).toBe('默认工作页：{module}')
    expect(en['navigator.defaultPage']).toBe('Default page: {module}')
    expect(zh['navigator.defaultPage']).not.toContain('本轮')
  })
})

describe('the bound the composed request is held to', () => {
  it('copies the adapter ceiling exactly, and claims no more than a copy', () => {
    // The adapter refuses a call above its own ceiling, so a panel bound above it
    // would compose requests that can only fail. A deployment configured below
    // this number still rejects at the Host: the panel cannot read that bound.
    expect(QA_REQUEST_LIMIT).toBe(CONFIG_CEILINGS.maxTextChars)
  })
})
