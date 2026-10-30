/**
 * Provenance: every settled record carries the provenance block, and the
 * strict wire schema accepts a record that carries it.
 */

import { describe, expect, it } from 'vitest'
import { FakePostgres, answerQuery, type FakePostgresScript } from './helpers/fake-postgres.ts'
import { runSignalPrecheck } from '../src/tool.ts'
import { faersResultMeta } from '../src/wire.ts'
import { FAERS_SOURCE_ID, FAERS_TOOL_NAME } from '../src/constants.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import type { FaersConfig, FaersSignalPrecheckRecord } from '../src/types.ts'

const PASSWORD = 'provenance-spec-password'

function configFor(): FaersConfig {
  return {
    connectionEnvPrefix: 'FAERS_PG',
    maxRows: 50,
    maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
    requestTimeoutMs: 5_000,
  }
}

function envFor(port: number): Record<string, string | undefined> {
  return {
    FAERS_PG_HOST: '127.0.0.1',
    FAERS_PG_PORT: String(port),
    FAERS_PG_USER: 'faers_reader',
    FAERS_PG_PASSWORD: PASSWORD,
    FAERS_PG_DATABASE: 'faers',
  }
}

describe('record provenance', () => {
  it('carries the provenance block on a settled record, and the wire schema accepts it', async () => {
    const answers: Buffer[] = [
      answerQuery(['report_count'], [['42']]),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
      answerQuery(['label', 'report_count'], []),
    ]
    const script: FakePostgresScript = {
      onMessages: (socket, frames) => {
        if (frames.some(frame => frame.type === 'P')) {
          socket.write(answers.shift() ?? answerQuery(['label', 'report_count'], []))
          return
        }
        socket.write(answerQuery(['label', 'report_count'], []))
      },
    }
    const server = await FakePostgres.listen(script)
    try {
      const outcome = await runSignalPrecheck(
        { mode: 'drug', query: ' aspirin ', filters: undefined },
        configFor(),
        envFor(server.port),
        new AbortController().signal,
      )
      expect(outcome.kind).toBe('settled')
      if (outcome.kind !== 'settled') return
      const record: FaersSignalPrecheckRecord = outcome.record
      expect(record.provenance).toEqual({
        sourceId: FAERS_SOURCE_ID,
        query: 'aspirin',
        queriedAt: record.retrievedAt,
        dataVersion: record.source.version,
        toolName: FAERS_TOOL_NAME,
      })
      expect(faersResultMeta(record)).toBeDefined()
    } finally {
      await server.close()
    }
  })
})
