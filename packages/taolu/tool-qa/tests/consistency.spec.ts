/**
 * Consistency acceptance: the adapter and qa-service's own CLI must reach the
 * same reading for the same document.
 *
 * The oracle is `node scripts/answer.ts <fixture>` — the endpoint's pipeline
 * driven by the service's own command-line entry — and the subject is
 * `qa_answer` over the same text. A difference in outcome, routing, source
 * entries, or counts means this adapter recomputed something qa-service owns,
 * so this spec is the one that must go red.
 *
 * The check reads a qa-service checkout that lives outside this repository, so
 * it skips with a printed reason when the deployment has none. It forces the
 * local rule path on both sides, which is the path the service's own 46-question
 * evaluation measured.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { runAnswer } from '../src/tool.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import type { TaoluQaConfig } from '../src/types.ts'

/** The qa-service checkout this check compares against. */
const QA_ROOT = resolve(process.env.TAOLU_QA_SERVICE_ROOT ?? 'D:\\fady\\qa-service')

/** The service's own command-line entry, and the document both sides read. */
const CLI_ENTRY = join(QA_ROOT, 'scripts', 'answer.ts')
const DOCUMENT = join(QA_ROOT, 'tests', 'fixtures', 'demo-plan.txt')

/** Whether this deployment carries a qa-service checkout to compare against. */
const available = existsSync(CLI_ENTRY) && existsSync(DOCUMENT)

if (!available) {
  process.stderr.write(
    `[dsh-tool-qa] consistency check skipped: no qa-service checkout at ${QA_ROOT} `
    + `(expected ${CLI_ENTRY} and ${DOCUMENT}); set TAOLU_QA_SERVICE_ROOT to run it.\n`,
  )
}

/** One item of the CLI's answer package, as `scripts/answer.ts` prints it. */
interface CliItem {
  id: string
  rawQuestion: string
  type: string
  outcome: string
  answer?: string
  sourceEntryIds?: string[]
  routeTo?: string
  routeReason?: string
}

/** The CLI's answer package, as `scripts/answer.ts` prints it. */
interface CliPackage {
  engine: string
  items: CliItem[]
  stats: { total: number, answered: number, routed: number, byType: Record<string, number> }
  alreadyAnswered?: unknown[]
}

/** The temp working directory the CLI writes its Markdown report into. */
const workDir = mkdtempSync(join(tmpdir(), 'dsh-tool-qa-consistency-'))

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

/**
 * Run the service's own command-line entry over the shared document.
 * @returns the answer package the CLI printed.
 */
function cliPackage(): CliPackage {
  const stdout = execFileSync(process.execPath, [CLI_ENTRY, DOCUMENT], {
    cwd: workDir,
    encoding: 'utf8',
    timeout: 120_000,
    // The local rule path is the one this adapter publishes; the evaluation the
    // service reports its quality against ran the same way.
    env: { ...process.env, OPENAI_API_KEY: '' },
  })
  return JSON.parse(stdout) as CliPackage
}

describe.skipIf(!available)('qa-service consistency', () => {
  it('reaches the same reading as the service command line for the shipped fixture', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    const config: TaoluQaConfig = {
      qaServiceRoot: QA_ROOT,
      maxTextChars: CONFIG_CEILINGS.maxTextChars,
      maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
      maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
      maxPmids: CONFIG_CEILINGS.maxPmids,
      maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
      maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    }
    const expected = cliPackage()
    const outcome = await runAnswer(
      { text: readFileSync(DOCUMENT, 'utf8') },
      config,
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error(`the adapter failed: ${outcome.code} ${outcome.message}`)
    const actual = outcome.record

    expect(expected.engine).toBe('local')
    expect(actual.engine).toBe('local')
    expect(actual.stats).toEqual(expected.stats)
    expect(actual.items.map(item => item.id)).toEqual(expected.items.map(item => item.id))
    expect(actual.items.map(item => item.rawQuestion)).toEqual(expected.items.map(item => item.rawQuestion))
    expect(actual.items.map(item => item.type)).toEqual(expected.items.map(item => item.type))
    expect(actual.items.map(item => item.outcome)).toEqual(expected.items.map(item => item.outcome))
    expect(actual.items.map(item => item.sourceEntryIds)).toEqual(expected.items.map(item => item.sourceEntryIds ?? []))
    expect(actual.items.map(item => item.routeTo ?? null)).toEqual(expected.items.map(item => item.routeTo ?? null))
    expect(actual.items.map(item => item.routeReason ?? null)).toEqual(expected.items.map(item => item.routeReason ?? null))
    expect(actual.itemsTruncated).toBe(false)
    expect(actual.fieldsTruncated).toBe(false)
  }, 120_000)

  it('pins its request bound to the service text bound the endpoints apply', async () => {
    const service = await import(pathToFileURL(join(QA_ROOT, 'src', 'triage.ts')).href) as { MAX_TEXT_LENGTH: number }
    expect(CONFIG_CEILINGS.maxTextChars).toBe(service.MAX_TEXT_LENGTH)
  })

  it('reads every question the service reads out of a real scheme docx', async () => {
    // A template this repository ships: the docx the panel's picker hands over.
    // The service's own command line reads a docx through its structured intake
    // (comments mapped to questions by author role); this adapter hands the
    // service text and lets it extract. The reading this adapter publishes must
    // therefore never lose a question the service itself finds — it may find
    // more, which is the difference the package README states.
    const docx = resolve(
      import.meta.dirname,
      '..', '..', '..', '..', 'assets', 'scheme', 'templates', '转录组', '肿瘤', '肿瘤 2+方案.docx',
    )
    if (!existsSync(docx)) throw new Error(`the shipped scheme template is absent: ${docx}`)
    vi.stubEnv('OPENAI_API_KEY', '')
    const config: TaoluQaConfig = {
      qaServiceRoot: QA_ROOT,
      maxTextChars: CONFIG_CEILINGS.maxTextChars,
      maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
      maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
      maxPmids: CONFIG_CEILINGS.maxPmids,
      maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
      maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    }
    const expected = JSON.parse(execFileSync(process.execPath, [CLI_ENTRY, docx], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, OPENAI_API_KEY: '' },
    })) as CliPackage
    const outcome = await runAnswer({ files: [docx] }, config, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error(`the adapter failed: ${outcome.code} ${outcome.message}`)

    const asked = outcome.record.items.map(item => item.rawQuestion)
    expect(expected.items.length).toBeGreaterThan(0)
    for (const item of expected.items) expect(asked).toContain(item.rawQuestion)
  }, 120_000)
})
