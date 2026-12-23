/**
 * Defensive and edge behavior of the GBD capability: source inspection, the
 * workbook reader's completeness check, array and state bounds, and the
 * presentation paths that a real registry call reaches only on a rejected or
 * malformed outcome.
 *
 * These cases assert the observable contract — a stable code, a rendered line,
 * a bounded state — not a line number.
 */

import { provenance } from './fixtures/provenance.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME, type TaoluGbdResult } from '../src/types.ts'
import { taoluGbdProjectionDefinition, taoluGbdStatusOf, readInputDiseaseOrTopic } from '../src/projection.ts'
import { TaoluGbdError } from '../src/errors.ts'
import { inspectSource } from '../src/workbook.ts'
import { gbdStatusFromFailure } from '../src/result.ts'
import { presentTaoluGbdCall, presentTaoluGbdResult, renderResult } from '../src/tool.ts'
import { WIRE_BOUNDS } from '../src/wire.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A directory owned by this spec, for paths that must not exist or are not files. */
async function ownedRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-defensive-'))
  roots.push(root)
  return root
}

/** One settled no-match envelope. */
function envelope(overrides: Partial<TaoluGbdResult> = {}): TaoluGbdResult {
  return {
    status: 'no_match',
    metaVersion: TAOLU_GBD_META_VERSION,
    tool: TAOLU_GBD_TOOL_NAME,
    provenance,
    conclusion: 'nothing matched',
    limitations: ['configured workbook only'],
    readingScope: 'none',
    ...overrides,
  }
}

describe('source inspection', () => {
  it('reports a missing path, a directory, and an over-bound file with their own messages', async () => {
    const root = await ownedRoot()
    const policy = {
      dataPath: join(root, 'missing.xlsx'),
      maxWorkbookBytes: 8 * 1024,
      maxWorkbookRows: 4,
      maxRowColumns: 4,
      maxCellChars: 20,
    }
    expect(() => inspectSource(policy)).toThrow(/does not exist/u)
    expect(() => inspectSource({ ...policy, dataPath: root })).toThrow(/is not a file/u)
    const path = join(root, 'GBD.xlsx')
    await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['x']] }]))
    expect(() => inspectSource({ ...policy, dataPath: path, maxWorkbookBytes: 1 })).toThrow(/over the configured 1-byte bound/u)
    expect(inspectSource({ ...policy, dataPath: path })).toMatchObject({ byteSize: expect.any(Number) })
  })
})

describe('projection bounds and presentation', () => {
  it('presents an already-settled status unchanged and a null run as null', () => {
    const failed = { callId: 'c', input: { diseaseOrTopic: 'x' }, status: 'failed' as const, startedAt: 1, readingScope: 'none' as const }
    expect(taoluGbdStatusOf(failed, false)).toBe('failed')
    expect(taoluGbdStatusOf(null, false)).toBeNull()
  })

  it('bounds the pending set at the protocol limit', () => {
    let state = taoluGbdProjectionDefinition.init()
    for (let index = 0; index <= WIRE_BOUNDS.pendingCallIds; index++) {
      state = taoluGbdProjectionDefinition.apply(state, {
        type: 'tool/call',
        seq: index,
        time: index,
        data: { turn: 1, step: 1, callId: `c${String(index)}`, name: TAOLU_GBD_TOOL_NAME, arguments: '{}' },
      } as never)
    }
    expect(state.pendingCallIds).toHaveLength(WIRE_BOUNDS.pendingCallIds)
    expect(state.pendingCallIds.at(-1)).toBe(`c${String(WIRE_BOUNDS.pendingCallIds)}`)
  })

  it('ignores an unrelated event and a result for a call it never tracked', () => {
    const initial = taoluGbdProjectionDefinition.init()
    const afterOther = taoluGbdProjectionDefinition.apply(initial, { type: 'turn/start', seq: 0, time: 0, data: { turn: 1 } } as never)
    expect(afterOther).toBe(initial)
    const afterUntracked = taoluGbdProjectionDefinition.apply(initial, {
      type: 'tool/result',
      seq: 1,
      time: 1,
      data: { turn: 1, step: 1, message: { content: [{ toolCallId: 'never-seen' }] } },
    } as never)
    expect(afterUntracked).toBe(initial)
  })

  it('reads no request field from a non-object argument payload', () => {
    expect(readInputDiseaseOrTopic('[]')).toBe('')
    expect(readInputDiseaseOrTopic('"text"')).toBe('')
  })

  it('renders a pending call title and a failed result without a card', () => {
    expect(presentTaoluGbdCall({ diseaseOrTopic: 'Tuberculosis' })).toMatchObject({ title: 'Tuberculosis', kind: 'search' })
    expect(presentTaoluGbdResult({ diseaseOrTopic: 'Tuberculosis' }, { content: [], isError: true })).toBeUndefined()
    expect(presentTaoluGbdResult({ diseaseOrTopic: 'Tuberculosis' }, { content: [], isError: false })).toBeUndefined()
    // The persisted payload, as a client reads it: a conclusion names the card.
    expect(presentTaoluGbdResult({ diseaseOrTopic: 'Tuberculosis' }, {
      content: [],
      isError: false,
      meta: {
        tool: TAOLU_GBD_TOOL_NAME,
        metaVersion: TAOLU_GBD_META_VERSION,
        status: 'completed',
        readingScope: 'titles-abstracts',
        conclusion: 'done',
        limitations: [],
      },
    })).toMatchObject({ title: 'done' })
    // A payload that states no conclusion is presented by its status alone.
    expect(presentTaoluGbdResult({ diseaseOrTopic: 'Tuberculosis' }, {
      content: [],
      isError: false,
      meta: {
        tool: TAOLU_GBD_TOOL_NAME,
        metaVersion: TAOLU_GBD_META_VERSION,
        status: 'no_match',
        readingScope: 'none',
      },
    })).toMatchObject({ title: `GBD feasibility: ${'no_match'}` })
  })

  it('renders a conclusion with no query or match list and lists its limits', () => {
    expect(renderResult(envelope())).toBe('nothing matched\n\nLimitations:\n- configured workbook only')
  })

  it('names every cancellation code and leaves an unknown one as a failure', () => {
    expect(gbdStatusFromFailure({ name: 'TaoluGbdError', code: 'CANCELLED' }).status).toBe('cancelled')
    expect(gbdStatusFromFailure({ name: 'AbortError', code: 'ABORTED' }).status).toBe('cancelled')
    expect(gbdStatusFromFailure({ name: 'AbortError', code: 'ABORTED_BEFORE_DISPATCH' }).status).toBe('cancelled')
    expect(gbdStatusFromFailure({ name: 'X', code: 'UNKNOWN_CODE' })).toEqual({ status: 'failed', code: 'UNKNOWN_CODE' })
  })

  it('keeps a stable error code on a thrown capability failure', () => {
    const error = new TaoluGbdError('SOURCE_MISSING', 'gone')
    expect(error.code).toBe('SOURCE_MISSING')
    expect(error.name).toBe('TaoluGbdError')
    expect(error.message).toBe('gone')
  })
})
