/**
 * The qa-service boundary: what activation checks, what the loader refuses, and
 * what each call does with a service whose return is outside its contract.
 *
 * Every case drives the fixture checkout through the real loader, so the
 * assertions cover the dynamic import, the export lookup, the precondition
 * checks, and the return validation together.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaoluQaError } from '../src/errors.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { assembleAnswerRequest, inspectServiceRoot, loadService } from '../src/service.ts'
import type { TaoluQaConfig } from '../src/types.ts'
import {
  answerItem,
  answerPackage,
  knowledgeEntry,
  loadScript,
  phenotypeResult,
  SERVICE_ROOT,
  triageResult,
  writeCheckout,
  type FixtureScript,
} from './fixtures/service.ts'

const roots: string[] = []
let fixture: FixtureScript

/** A shipped-bounds configuration; the file bound is the ceiling unless a case says otherwise. */
function configFor(overrides: Partial<TaoluQaConfig> = {}): TaoluQaConfig {
  return {
    qaServiceRoot: SERVICE_ROOT,
    maxTextChars: CONFIG_CEILINGS.maxTextChars,
    maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
    maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
    maxPmids: CONFIG_CEILINGS.maxPmids,
    maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
    maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    ...overrides,
  }
}

/**
 * One saved scheme file under a tracked temp root, with the bytes a case wants.
 * @param name - the file name the request will name it by.
 * @param content - the bytes to write.
 * @returns the file's path.
 */
async function schemeFile(name: string, content: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-qa-file-'))
  roots.push(root)
  const path = join(root, name)
  await writeFile(path, content, 'utf8')
  return path
}

beforeEach(async () => {
  fixture = await loadScript()
  fixture.reset()
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One temp checkout, tracked for teardown. */
async function checkout(overrides: Record<string, string> = {}): Promise<string> {
  const root = await writeCheckout(overrides)
  roots.push(root)
  return root
}

describe('service root inspection', () => {
  it('accepts the fixture checkout and names the first missing module', () => {
    expect(() => inspectServiceRoot(SERVICE_ROOT)).not.toThrow()
    const missing = join(SERVICE_ROOT, 'absent')
    expect(() => inspectServiceRoot(missing)).toThrow(TaoluQaError)
    expect(() => inspectServiceRoot(missing)).toThrow(/src\/answer\.ts is not a readable file/u)
  })

  it('names a module the checkout does not carry', () => {
    expect(() => inspectServiceRoot(join(SERVICE_ROOT, 'tests'))).toThrow(/src\/answer\.ts/u)
  })
})

describe('service loading', () => {
  it('loads all four surfaces and passes the request text through unchanged', async () => {
    fixture.script.answer = answerPackage()
    fixture.script.triage = triageResult()
    const service = await loadService(SERVICE_ROOT)
    const request = '  第一行\n第二行  '
    expect((await service.answerPackage(request)).stats.total).toBe(1)
    await service.triage(request)
    expect(fixture.calls).toEqual([request, request])
  })

  it('reads the knowledge revision and its entries as the endpoint does', async () => {
    fixture.script.knowledge = [knowledgeEntry()]
    const service = await loadService(SERVICE_ROOT)
    const reading = service.readKnowledge()
    expect(reading.entries).toHaveLength(1)
    expect(reading.revision).toMatch(/^fixture-/u)
  })

  it('reports a module that does not export the name it must', async () => {
    const root = await checkout({ 'triage.ts': 'export const notTriage = 1\n' })
    await expect(loadService(root)).rejects.toMatchObject({
      code: 'SERVICE_UNLOADABLE',
      message: expect.stringContaining('does not export triage'),
    })
  })

  it('reports an export that is not callable', async () => {
    const root = await checkout({ 'triage.ts': 'export const triage = 1\n' })
    await expect(loadService(root)).rejects.toMatchObject({
      code: 'SERVICE_UNLOADABLE',
      message: expect.stringContaining('is not callable'),
    })
  })

  it('reports a module whose own import fails', async () => {
    const root = await checkout({
      'answer.ts': 'import "./absent.ts"\nexport async function answerPackage(): Promise<unknown> { return undefined }\n',
    })
    await expect(loadService(root)).rejects.toMatchObject({
      code: 'SERVICE_UNLOADABLE',
      message: expect.stringContaining('could not be imported'),
    })
  })
})

describe('service calls', () => {
  it('requires the Feishu credentials the phenotype path reads, without calling the service', async () => {
    vi.stubEnv('FEISHU_APP_ID', '')
    vi.stubEnv('FEISHU_APP_SECRET', '')
    const service = await loadService(SERVICE_ROOT)
    await expect(service.phenotypeSource('铁死亡的基因来源有哪些')).rejects.toMatchObject({
      code: 'FEISHU_CREDENTIALS_MISSING',
      message: expect.stringContaining('FEISHU_APP_ID, FEISHU_APP_SECRET'),
    })
    expect(fixture.calls).toEqual([])
  })

  it('names only the credential the environment is missing', async () => {
    vi.stubEnv('FEISHU_APP_ID', 'app-id')
    vi.stubEnv('FEISHU_APP_SECRET', '')
    const service = await loadService(SERVICE_ROOT)
    await expect(service.phenotypeSource('x')).rejects.toMatchObject({
      message: expect.stringContaining('does not set FEISHU_APP_SECRET'),
    })
  })

  it('reports a credential variable the environment does not define at all', async () => {
    vi.stubEnv('FEISHU_APP_ID', undefined)
    vi.stubEnv('FEISHU_APP_SECRET', undefined)
    const service = await loadService(SERVICE_ROOT)
    await expect(service.phenotypeSource('x')).rejects.toMatchObject({ code: 'FEISHU_CREDENTIALS_MISSING' })
  })

  it('performs the phenotype lookup once both credentials are present', async () => {
    vi.stubEnv('FEISHU_APP_ID', 'app-id')
    vi.stubEnv('FEISHU_APP_SECRET', 'app-secret')
    fixture.script.phenotype = phenotypeResult()
    const service = await loadService(SERVICE_ROOT)
    expect(await service.phenotypeSource('铁死亡')).toMatchObject({ outcome: 'answered', pmids: ['12345678'] })
  })

  it('reports a service that raises with its own message', async () => {
    fixture.script.failWith = { module: 'answer', message: '知识库文件必须是 JSON 数组' }
    const service = await loadService(SERVICE_ROOT)
    await expect(service.answerPackage('x')).rejects.toMatchObject({
      code: 'SERVICE_FAILED',
      message: expect.stringContaining('知识库文件必须是 JSON 数组'),
    })
  })

  it('reports a service that raises a value that is not an error', async () => {
    const root = await checkout({
      'answer.ts': 'export async function answerPackage(): Promise<unknown> { throw "plain refusal" }\n',
    })
    const service = await loadService(root)
    await expect(service.answerPackage('x')).rejects.toMatchObject({
      code: 'SERVICE_FAILED',
      message: expect.stringContaining('plain refusal'),
    })
  })

  it('rejects a return outside the service contract, naming the field', async () => {
    fixture.script.answer = answerPackage([answerItem({ type: 'Z' })])
    const service = await loadService(SERVICE_ROOT)
    await expect(service.answerPackage('x')).rejects.toMatchObject({
      code: 'SERVICE_RESULT_INVALID',
      message: expect.stringContaining('items.0.type'),
    })
  })

  it('names the root when the return is not an object at all', async () => {
    fixture.script.answer = null
    const service = await loadService(SERVICE_ROOT)
    await expect(service.answerPackage('x')).rejects.toMatchObject({
      code: 'SERVICE_RESULT_INVALID',
      message: expect.stringContaining('<root>'),
    })
  })

  it('rejects a knowledge reading that is not the endpoint projection', async () => {
    fixture.script.knowledge = [{ id: 'only-an-id' }]
    const service = await loadService(SERVICE_ROOT)
    expect(() => service.readKnowledge()).toThrow(/returned a value outside its published contract/u)
  })
})

describe('answer request assembly', () => {
  it('reads a docx through the service reader, keeping its comments as question material', async () => {
    const path = await schemeFile('方案.docx', [
      '方案标题行',
      '样本量多少？',
      '#comment author=客户 context=样本量多少？',
      '这个方案做不了吧',
      '#extra label=word/footer1.xml',
      '页脚声明',
      '',
    ].join('\n'))
    const service = await loadService(SERVICE_ROOT)

    const merged = await assembleAnswerRequest({ files: [path] }, service, configFor())

    expect(merged).toContain('方案材料 1，文件 方案.docx：')
    expect(merged).toContain('样本量多少？')
    // The comment the customer wrote in the document is material the extraction
    // can read: its author, the paragraph it hangs on, and its own text.
    expect(merged).toContain('docx 批注（作者 客户）')
    expect(merged).toContain('所评论的正文段落为「样本量多少？」')
    expect(merged).toContain('这个方案做不了吧')
    expect(merged).toContain('文档附加文本（word/footer1.xml）')
    expect(merged).toContain('页脚声明')
  })

  it('reads txt and md files verbatim', async () => {
    const txt = await schemeFile('清单.txt', '第一行\n第二行\n')
    const md = await schemeFile('方案.md', '# 标题\n')
    const service = await loadService(SERVICE_ROOT)

    const merged = await assembleAnswerRequest({ files: [txt, md] }, service, configFor())

    // One blank line parts each file's header from its own text, so the reader
    // can tell a file boundary from a paragraph break inside one file.
    expect(merged).toContain('方案材料 1，文件 清单.txt：\n\n第一行\n第二行\n')
    expect(merged).toContain('方案材料 2，文件 方案.md：\n\n# 标题\n')
  })

  it('merges every file in order and appends the pasted text last', async () => {
    const first = await schemeFile('a.txt', 'A')
    const second = await schemeFile('b.md', 'B')
    const service = await loadService(SERVICE_ROOT)

    const merged = await assembleAnswerRequest({ files: [first, second], text: '补充一句' }, service, configFor())

    expect(merged.indexOf('方案材料 1')).toBeLessThan(merged.indexOf('方案材料 2'))
    expect(merged.indexOf('方案材料 2')).toBeLessThan(merged.indexOf('补充一句'))
  })

  it('passes pasted text through unchanged when no file is given', async () => {
    const service = await loadService(SERVICE_ROOT)
    expect(await assembleAnswerRequest({ text: '  一只问题  ' }, service, configFor()))
      .toBe('  一只问题  ')
  })

  it('refuses a file type the reader cannot parse, naming the extension', async () => {
    const path = await schemeFile('方案.pdf', 'not a scheme')
    const service = await loadService(SERVICE_ROOT)

    await expect(assembleAnswerRequest({ files: [path] }, service, configFor())).rejects.toMatchObject({
      code: 'FILE_TYPE_UNSUPPORTED',
      message: expect.stringContaining('.pdf'),
    })
  })

  it('refuses a file with no extension at all', async () => {
    const path = await schemeFile('方案', 'text without a name')
    const service = await loadService(SERVICE_ROOT)

    await expect(assembleAnswerRequest({ files: [path] }, service, configFor())).rejects.toMatchObject({
      code: 'FILE_TYPE_UNSUPPORTED',
      message: expect.stringContaining('no extension'),
    })
  })

  it('refuses a file the Host cannot reach', async () => {
    const service = await loadService(SERVICE_ROOT)
    const absent = join(SERVICE_ROOT, 'not-a-file.txt')

    await expect(assembleAnswerRequest({ files: [absent] }, service, configFor())).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
    })
  })

  it('refuses a file above the configured byte bound before reading it', async () => {
    const path = await schemeFile('big.txt', 'x'.repeat(64))
    const service = await loadService(SERVICE_ROOT)

    await expect(assembleAnswerRequest({ files: [path] }, service, configFor({ maxAnswerFileBytes: 8 })))
      .rejects.toMatchObject({
        code: 'FILE_TOO_LARGE',
        message: expect.stringContaining('8-byte bound'),
      })
  })

  it('reports a docx the service reader cannot parse as unreadable, not as a service failure', async () => {
    const path = await schemeFile('broken.docx', 'not a zip')
    const service = await loadService(SERVICE_ROOT)
    vi.spyOn(service, 'readDocx').mockRejectedValue(new Error('不是有效的 zip/docx 文件'))

    await expect(assembleAnswerRequest({ files: [path] }, service, configFor())).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
      message: expect.stringContaining('could not be read as docx'),
    })
  })

  it('keeps a service contract violation as its own code rather than blaming the file', async () => {
    const path = await schemeFile('方案.docx', 'anything')
    const service = await loadService(SERVICE_ROOT)
    vi.spyOn(service, 'readDocx')
      .mockRejectedValue(new TaoluQaError('SERVICE_RESULT_INVALID', 'readDocx returned an outside value'))

    await expect(assembleAnswerRequest({ files: [path] }, service, configFor())).rejects.toMatchObject({
      code: 'SERVICE_RESULT_INVALID',
    })
  })
})
