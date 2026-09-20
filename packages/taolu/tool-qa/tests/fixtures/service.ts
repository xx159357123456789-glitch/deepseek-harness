/**
 * Fixture service helper: the checked-in fixture checkout, a temp checkout a
 * case can break intentionally, and the valid service values each spec starts
 * from.
 *
 * The script accessor is a dynamic import of a computed URL rather than a
 * static import, because the adapter reaches the fixture through a `file:` URL
 * as well. One URL, one module instance: a spec's assignment reaches the module
 * the adapter calls.
 */

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The checked-in fixture qa-service checkout. */
export const SERVICE_ROOT = join(dirname(fileURLToPath(import.meta.url)), 'service')

/** The `src` modules `inspectServiceRoot` requires a checkout to hold. */
export const SERVICE_MODULE_FILES = ['answer.ts', 'docx.ts', 'triage.ts', 'phenotype.ts', 'server.ts', 'store.ts'] as const

/** The fixture script module's own surface, as `script.ts` declares it. */
export interface FixtureScript {
  script: {
    answer?: unknown
    triage?: unknown
    phenotype?: unknown
    knowledge?: unknown
    failWith?: { module: string; message: string }
    gate?: Promise<void>
  }
  calls: string[]
  reset: () => void
}

/**
 * Load the fixture script module the adapter's own dynamic import reaches.
 * @returns the shared script module instance.
 */
export async function loadScript(): Promise<FixtureScript> {
  return await import(pathToFileURL(join(SERVICE_ROOT, 'src', 'script.ts')).href) as FixtureScript
}

/**
 * Write a qa-service checkout into a temp directory, replacing only the modules
 * a case needs to break.
 *
 * The fixture script module is copied too, because the copied modules import it;
 * a temp checkout's script is its own instance, which is enough for every case
 * that fails before a call is made.
 * @param overrides - module file name to replacement source.
 * @returns the checkout's absolute directory.
 */
export async function writeCheckout(overrides: Record<string, string> = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-qa-service-'))
  await mkdir(join(root, 'src'))
  for (const name of [...SERVICE_MODULE_FILES, 'script.ts']) {
    const source = overrides[name] ?? await readFile(join(SERVICE_ROOT, 'src', name), 'utf8')
    await writeFile(join(root, 'src', name), source)
  }
  return root
}

/** One valid service answer item, before a case changes it. */
export function answerItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'q-1',
    rawQuestion: '暴露变量的界定',
    sourceQuote: '暴露变量的界定',
    background: '方案上下文',
    type: 'A',
    outcome: 'answered',
    ...overrides,
  }
}

/** One valid `answerPackage` return. */
export function answerPackage(items: readonly unknown[] = [answerItem()]): Record<string, unknown> {
  const answered = items.filter(item => (item as { outcome: string }).outcome === 'answered').length
  return {
    engine: 'local',
    items,
    stats: { total: items.length, answered, routed: items.length - answered, byType: { A: items.length } },
  }
}

/** One valid `triage` return. */
export function triageResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    engine: 'local',
    modelAvailable: false,
    reasoning: '未配置 OPENAI_API_KEY，使用本地规则兜底分类',
    items: [{
      id: 'q-1',
      rawQuestion: '什么是 WGCNA',
      background: '本地规则兜底分类：未调用模型，未结合方案上下文',
      type: 'F',
      nextAction: '知识解释',
      checklist: [],
      confidence: 0.4,
    }],
    ...overrides,
  }
}

/** One valid `phenotypeSource` return. */
export function phenotypeResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    outcome: 'answered',
    phenotype: '铁死亡',
    pmids: ['12345678'],
    detail: { total: 1, resolved: 1, ambiguous: 0, notFound: 0 },
    ...overrides,
  }
}

/** One valid approved knowledge entry. */
export function knowledgeEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'kb-hist-ckd-01',
    track: '生信',
    questionType: '变量界定',
    rawQuestion: 'RRT 暴露变量如何确定？',
    background: 'CKD 方案',
    terms: ['rrt', '暴露变量'],
    minScore: 2,
    approvedAnswer: '以是否接受肾脏替代治疗作为二分类暴露。',
    applicability: 'MIMIC-IV 回顾性研究',
    boundaries: ['不得照搬到其他方案'],
    sourceRefs: [{ doc: '20260128-慢性肾病.docx', quote: '以是否接受 RRT 为暴露' }],
    reviewer: 'zz',
    reviewedAt: '2026-02-20T00:00:00.000Z',
    revision: 1,
    ...overrides,
  }
}
