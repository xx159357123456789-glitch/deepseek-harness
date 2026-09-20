/**
 * End-to-end integration over a real TCP socket: the deployed plugin entry
 * (`apply`), the read-only source session, and the protocol client, wired
 * against a local scripted PostgreSQL server. No database participates —
 * the socket is real, the responses are scripted.
 */

import { createHmac, pbkdf2Sync } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type AddressInfo, type Server, type Socket as TcpSocket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { apply, TAOLU_MIMIC_TOOL_NAME, type TaoluMimicConfig } from '../src/index.ts'
import { buildDefinition } from './helpers.ts'
import { attachScriptedTcp, auth, dataRow, errorPayload, frame, ready, rowDescription } from './pg-testkit.ts'

const roots: string[] = []
const servers: Server[] = []
const envKeys = ['MIMIC_PG_HOST', 'MIMIC_PG_PORT', 'MIMIC_PG_USER', 'MIMIC_PG_PASSWORD', 'MIMIC_PG_DATABASE'] as const
const savedEnv = new Map<string, string | undefined>()

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => {
    // The worker's TypeScript library may predate closeAllConnections on net.Server.
    const closable = server as unknown as { closeAllConnections?: () => void }
    closable.closeAllConnections?.()
    server.close(() => {
      resolve()
    })
  })))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  for (const key of envKeys) {
    const saved = savedEnv.get(key)
    // An empty variable reads as absent to the configuration reader.
    process.env[key] = saved ?? ''
  }
  savedEnv.clear()
})

/** One scripted server conversation over a real TCP connection. */
type PgScript = (message: { type: string; payload: Buffer }, api: { send: (buffers: Buffer[]) => void }) => void

/**
 * Starts a local scripted PostgreSQL server.
 * @param script - the per-message handler.
 * @returns the bound port.
 */
async function startScriptedPgServer(script: PgScript): Promise<number> {
  const server = createServer((tcp: TcpSocket) => {
    attachScriptedTcp(tcp, script)
  })
  servers.push(server)
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve()
    })
  })
  return (server.address() as AddressInfo).port
}

/**
 * The presales conversation: the auth phase the caller supplies, then — per
 * Sync batch — the transaction acknowledgements, per-probe present rows, and
 * the four-step count result. Every batch's statement text is recorded.
 */
function makeConversation(authPhase: PgScript): { script: PgScript; batches: string[] } {
  const batches: string[] = []
  let currentText = ''
  const script: PgScript = (message, api) => {
    if (batches.length === 0 && (message.type === 'startup' || message.type === 'p')) {
      authPhase(message, api)
      return
    }
    if (message.type === 'P') {
      const raw = message.payload.toString('utf8')
      const text = raw.slice(raw.indexOf('\0') + 1)
      const statement = text.slice(0, text.indexOf('\0'))
      batches.push(statement)
      currentText = statement
      return
    }
    if (message.type !== 'S') return
    if (currentText.startsWith('WITH')) {
      api.send([
        rowDescription(['step_index', 'cohort_count']),
        dataRow(['0', '2400000']),
        dataRow(['1', '180000']),
        dataRow(['2', '150000']),
        dataRow(['3', '120000']),
        frame('C', Buffer.from('SELECT 4\0', 'utf8')),
        ready(),
      ])
      return
    }
    if (currentText.includes('information_schema') || currentText.includes('to_regclass')) {
      api.send([rowDescription(['present']), dataRow(['1']), frame('C', Buffer.from('SELECT 1\0', 'utf8')), ready()])
      return
    }
    api.send([frame('C', Buffer.from('SET\0', 'utf8')), ready()])
  }
  return { script, batches }
}

/** The cleartext-auth phase. */
const cleartext: PgScript = (message, { send }) => {
  if (message.type === 'startup') send([auth(0), ready()])
}

/** The SCRAM-SHA-256 auth phase, computing the server signature the client checks. */
const scram: PgScript = (() => {
  let clientFirstBare = ''
  let serverFirst = ''
  return (message, { send }) => {
    if (message.type !== 'p') {
      const mechanisms = Buffer.alloc(4)
      mechanisms.writeUInt32BE(1)
      send([auth(10, Buffer.concat([mechanisms, Buffer.from('SCRAM-SHA-256\0', 'utf8')]))])
      return
    }
    // The SASLInitialResponse carries `mechanism\0 + int32 length + client-first`;
    // the SASLResponse carries the bare client-final bytes. The gs2 header
    // discriminates the two without scanning for a terminator.
    const text = message.payload.toString('utf8')
    if (text.startsWith('SCRAM-SHA-256\0')) {
      const clientFirst = text.slice('SCRAM-SHA-256\0'.length + 4)
      clientFirstBare = clientFirst.slice(3)
      const clientNonce = clientFirstBare.split('r=')[1]
      serverFirst = `r=${clientNonce}%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`
      send([auth(11, Buffer.from(serverFirst, 'utf8'))])
      return
    }
    const withoutProof = text.split(',p=')[0]
    const salted = pbkdf2Sync(Buffer.from('secret', 'utf8'), Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64'), 4096, 32, 'sha256')
    const serverKey = createHmac('sha256', salted).update('Server Key').digest()
    const signature = createHmac('sha256', serverKey).update(`${clientFirstBare},${serverFirst},${withoutProof}`).digest()
    send([auth(12, Buffer.from(`v=${signature.toString('base64')}`, 'utf8')), auth(0), ready()])
  }
})()

/** @returns the deployment configuration pointing at the fixture knowledge base. */
async function fixtureConfig(overrides?: Partial<TaoluMimicConfig>): Promise<TaoluMimicConfig> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mimic-e2e-'))
  roots.push(root)
  const icdPath = join(root, 'icd_codes.json')
  await writeFile(icdPath, JSON.stringify([
    { disease_name: '脓毒症 (Sepsis)', icd_codes: [{ code: 'A41.9' }, { code: '995.91' }] },
  ]))
  const templateDir = join(root, 'sql')
  await mkdir(templateDir)
  await writeFile(join(templateDir, 'first_icu.sql'), '-- 首次 ICU\nSELECT 1;\n')
  return {
    connectionEnvPrefix: 'MIMIC_PG',
    sourceId: 'mimic-fixture',
    sourceLocator: 'mimic://fixture',
    sourceVersion: 'MIMIC-IV 3.0',
    icdCodesPath: icdPath,
    sqlTemplateDir: templateDir,
    sslMode: 'disable',
    connectTimeoutMs: 2_000,
    statementTimeoutMs: 1_000,
    maxConcurrentCalls: 1,
    maxIcdCodesBytes: 65_536,
    maxIcdDiseaseNames: 16,
    maxSqlTemplateFiles: 8,
    maxSqlTemplateBytes: 65_536,
    ...overrides,
  }
}

interface RegisteredTool {
  name: string
  execute: (args: unknown, exec: { signal: AbortSignal }) => Promise<unknown>
  output: { render: (args: unknown, value: unknown) => Array<{ type: string; text: string }> }
  presentCall: (args: unknown) => { title: string }
  isConcurrencySafe: (args: unknown) => boolean
}

/** Mounts the real plugin entry over a stub `tools` registry and projection registry. */
function applyToStub(config: TaoluMimicConfig): RegisteredTool {
  let captured: RegisteredTool | undefined
  const ctx = {
    tools: {
      register(definition: unknown): () => void {
        captured = definition as RegisteredTool
        return () => {}
      },
    },
    // The entry registers its projection on the same activation; this suite
    // drives one call through the tool, so the registry only has to exist.
    sessionProjections: { register: () => () => {} },
  }
  apply(ctx as unknown as Context, config)
  if (captured === undefined) throw new Error('the tool never registered')
  return captured
}

function setEnv(port: number): void {
  for (const key of envKeys) {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key])
  }
  process.env.MIMIC_PG_HOST = '127.0.0.1'
  process.env.MIMIC_PG_PORT = String(port)
  process.env.MIMIC_PG_USER = 'mimic_ro'
  process.env.MIMIC_PG_PASSWORD = 'secret'
  process.env.MIMIC_PG_DATABASE = 'mimiciv'
}

const CALL_ARGS = {
  cohortId: 'cohort-001',
  basePopulation: 'hospital',
  criteria: buildDefinition().criteria,
}

describe('integration over a real TCP socket', () => {
  it('runs one observed feasibility through apply, the source session, and the protocol client', async () => {
    const { script, batches } = makeConversation(cleartext)
    setEnv(await startScriptedPgServer(script))
    const tool = applyToStub(await fixtureConfig())

    expect(tool.name).toBe(TAOLU_MIMIC_TOOL_NAME)
    expect(tool.isConcurrencySafe(CALL_ARGS)).toBe(true)
    const result = await tool.execute(CALL_ARGS, { signal: new AbortController().signal }) as {
      status: string
      finalCount: number
      funnel: Array<{ executed: boolean }>
    }

    expect(result.status).toBe('observed')
    expect(result.finalCount).toBe(120_000)
    expect(result.funnel.every(step => step.executed)).toBe(true)
    // BEGIN, set_config, six probes, and the count statement — in that order.
    expect(batches).toHaveLength(9)
    expect(batches[0]).toContain('BEGIN TRANSACTION READ ONLY')
    expect(batches[1]).toContain('set_config')
    expect(batches.at(-1)).toContain('COUNT(DISTINCT subject_id)')
    const rendered = tool.output.render(CALL_ARGS, result)
    expect(rendered[0]?.text).toContain('漏斗步骤')
    expect(tool.presentCall(CALL_ARGS).title).toBe('cohort-001')
  })

  it('runs the SCRAM conversation end to end over TCP, verifying the server signature', async () => {
    const { script } = makeConversation(scram)
    setEnv(await startScriptedPgServer(script))
    const tool = applyToStub(await fixtureConfig())
    const result = await tool.execute(CALL_ARGS, { signal: new AbortController().signal }) as { finalCount: number }
    expect(result.finalCount).toBe(120_000)
  })

  it('degrades explicitly when a probe reports a missing table', async () => {
    const batches: string[] = []
    let currentText = ''
    const script: PgScript = (message, api) => {
      if (message.type === 'startup') {
        api.send([auth(0), ready()])
        return
      }
      if (message.type === 'P') {
        const raw = message.payload.toString('utf8')
        const text = raw.slice(raw.indexOf('\0') + 1)
        currentText = text.slice(0, text.indexOf('\0'))
        batches.push(currentText)
        return
      }
      if (message.type !== 'S') return
      if (currentText.startsWith('BEGIN') || currentText.includes('set_config')) {
        api.send([frame('C', Buffer.from('SET\0', 'utf8')), ready()])
        return
      }
      if (currentText.includes('to_regclass')) {
        api.send([rowDescription(['present']), dataRow(['0']), frame('C', Buffer.from('SELECT 1\0', 'utf8')), ready()])
        return
      }
      if (currentText.includes('information_schema')) {
        api.send([rowDescription(['present']), dataRow(['1']), frame('C', Buffer.from('SELECT 1\0', 'utf8')), ready()])
        return
      }
      api.send([errorPayload('25P02', 'should never run'), ready()])
    }
    setEnv(await startScriptedPgServer(script))
    const tool = applyToStub(await fixtureConfig())
    const result = await tool.execute(CALL_ARGS, { signal: new AbortController().signal }) as { status: string; conclusion: string }
    expect(result.status).toBe('incomplete_source')
    expect(result.conclusion).toContain('mimiciv_hosp.admissions')
    expect(result.conclusion).toContain('未执行漏斗计数')
    expect(batches.some(batch => batch.startsWith('WITH'))).toBe(false)
  })

  it('fails with SOURCE_UNAVAILABLE when the source cannot be reached', async () => {
    const port = await startScriptedPgServer(() => {})
    const server = servers.at(-1)
    await new Promise<void>((resolve) => {
      server?.close(() => {
        resolve()
      })
    })
    setEnv(port)
    const tool = applyToStub(await fixtureConfig())
    await expect(tool.execute(CALL_ARGS, { signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })

  it('fails with SOURCE_UNAVAILABLE when the handshake outlives the connect timeout', async () => {
    setEnv(await startScriptedPgServer(() => {}))
    const tool = applyToStub(await fixtureConfig({ connectTimeoutMs: 100 }))
    await expect(tool.execute(CALL_ARGS, { signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' })
  })
})
