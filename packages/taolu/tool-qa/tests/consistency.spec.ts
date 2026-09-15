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
    }
    const expected = cliPackage()
    const outcome = await runAnswer(readFileSync(DOCUMENT, 'utf8'), config, new AbortController().signal)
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
  })

  it('pins its request bound to the service text bound the endpoints apply', async () => {
    const service = await import(pathToFileURL(join(QA_ROOT, 'src', 'triage.ts')).href) as { MAX_TEXT_LENGTH: number }
    expect(CONFIG_CEILINGS.maxTextChars).toBe(service.MAX_TEXT_LENGTH)
  })
})
