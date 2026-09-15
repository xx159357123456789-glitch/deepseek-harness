/**
 * The qa-service boundary: what activation checks, what the loader refuses, and
 * what each call does with a service whose return is outside its contract.
 *
 * Every case drives the fixture checkout through the real loader, so the
 * assertions cover the dynamic import, the export lookup, the precondition
 * checks, and the return validation together.
 */

import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaoluQaError } from '../src/errors.ts'
import { inspectServiceRoot, loadService } from '../src/service.ts'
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
