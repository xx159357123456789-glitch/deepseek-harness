/**
 * The scheme-answer page's view state: what one `taoluQa` projection read plus
 * the Session's liveness means for the panel.
 *
 * Pure functions over values the panel already has, and the only module that
 * decides what a projected run shows. Everything presented is a field of the
 * durable record the Host folded: this module derives no answer, no routing
 * decision, and no citation from prose, and it adds no field the record does not
 * carry. The projection exposes one record kind per qa tool, so each reading is
 * presented by its own kind rather than forced into a common one.
 *
 * A record's revision belongs to the `qa_knowledge` audit reading alone. The
 * answer, triage, and phenotype readings carry none, and this module says so
 * rather than inventing one.
 */

import type {
  TaoluQaAnswerItem,
  TaoluQaAnswerRecord,
  TaoluQaItemOutcome,
  TaoluQaKnowledgeRecord,
  TaoluQaPhenotypeRecord,
  TaoluQaProjection,
  TaoluQaRecord,
  TaoluQaTriageRecord,
} from '@deepseek-ai/dsh-tool-qa/types'
import { isQaRecord } from './qa-tools.ts'
import type { TaoluResearchKey } from './locales.ts'

/** One retained classification of a classification-only run. */
export type TaoluQaTriageItem = TaoluQaTriageRecord['items'][number]

/** The run's presented state, as the projection and the Session's liveness decide it. */
export type QaRunStatus = 'idle' | 'running' | 'interrupted' | 'completed' | 'failed' | 'cancelled'

/**
 * One settled reading, presented by its own kind.
 *
 * `answer` carries the counts and the per-question items, `triage` carries the
 * classifications of a classification-only run, `phenotype` carries the resolved
 * PMIDs, and `audit` carries the `qa_knowledge` entries with their revision.
 */
export type QaReading =
  | {
    readonly kind: 'answer'
    readonly record: TaoluQaAnswerRecord
    readonly stats: TaoluQaAnswerRecord['stats']
    readonly items: readonly TaoluQaAnswerItem[]
    readonly itemsTruncated: boolean
    readonly fieldsTruncated: boolean
  }
  | {
    readonly kind: 'triage'
    readonly record: TaoluQaTriageRecord
    readonly items: readonly TaoluQaTriageItem[]
    readonly itemsTruncated: boolean
    readonly fieldsTruncated: boolean
  }
  | {
    readonly kind: 'phenotype'
    readonly record: TaoluQaPhenotypeRecord
    readonly phenotype: string | null
    readonly pmids: readonly string[]
    readonly fieldsTruncated: boolean
  }
  | {
    readonly kind: 'audit'
    readonly record: TaoluQaKnowledgeRecord
    readonly revision: string
    readonly entryCount: number
    readonly entriesTruncated: boolean
    readonly fieldsTruncated: boolean
  }

/** The page's state: no call, a call in flight, a failure this build reads, or one reading. */
export type QaView =
  | { readonly kind: 'empty'; readonly status: 'idle' }
  | { readonly kind: 'running'; readonly status: 'running' | 'interrupted' }
  | {
    readonly kind: 'failed'
    readonly status: 'failed' | 'cancelled'
    readonly code: string
    readonly message: string
  }
  | {
    readonly kind: 'settled'
    readonly status: 'completed'
    readonly tool: string
    readonly reading: QaReading
    readonly conclusion: string
    readonly limitations: readonly string[]
  }

/** Localized label key for every settlement qa-service reports for one item. */
export const OUTCOME_LABEL_KEYS = {
  answered: 'qa.outcome.answered',
  routed: 'qa.outcome.routed',
} as const satisfies Record<TaoluQaItemOutcome, TaoluResearchKey>

/** Every type one run's histogram may report, in the order the types are named. */
export const QA_TYPES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const

/** One type's count in the overview's histogram. */
export type QaTypeCount = { readonly type: (typeof QA_TYPES)[number]; readonly count: number }

/**
 * One type's count, for the overview's histogram.
 * @param byType - the histogram the reading carries, holding only the types that occurred.
 * @returns every type with its count, zero for one that did not occur.
 */
export function byTypeCounts(byType: Partial<Record<(typeof QA_TYPES)[number], number>>): readonly QaTypeCount[] {
  return QA_TYPES.map(type => ({ type, count: byType[type] ?? 0 }))
}

/**
 * The settled reading of one projected run, or `undefined` while nothing settled
 * or while the record's tool is one this build does not present.
 * @param projection - the `taoluQa` projection value, or `undefined` while the capability is absent.
 * @returns the reading to present, or `undefined`.
 */
export function qaReadingOf(projection: TaoluQaProjection | undefined): TaoluQaRecord | undefined {
  const record: unknown = projection?.latest?.record
  return isQaRecord(record) ? record as TaoluQaRecord : undefined
}

/**
 * The page's state for one projection read.
 *
 * A run that settled with a reading shows that reading; a run awaiting its result
 * shows the phase, which the Session's liveness decides between `running` and
 * `interrupted`; a shape this build does not read shows its stable code rather
 * than an empty panel. Only the latest call is presented. The projection's
 * `pending` count is not read: it counts every unsettled call with no record of
 * their order, so it cannot say whether another call is earlier or later than the
 * one shown, and this page states nothing it cannot establish.
 * @param projection - the `taoluQa` projection value, or `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the page's state.
 */
export function qaViewOf(projection: TaoluQaProjection | undefined, sessionRunning: boolean): QaView {
  const run = projection?.latest ?? null
  if (run === null) return { kind: 'empty', status: 'idle' }
  const reading = qaReadingOf(projection)
  if (run.status === 'running') {
    return {
      kind: 'running',
      status: sessionRunning ? 'running' : 'interrupted',
    }
  }
  if (run.error !== undefined) {
    return {
      kind: 'failed',
      status: run.status === 'cancelled' ? 'cancelled' : 'failed',
      code: run.error.code,
      message: run.error.message,
    }
  }
  if (reading === undefined) {
    return {
      kind: 'failed',
      status: 'failed',
      code: 'RESULT_UNREADABLE',
      message: 'the tool result carries no readable qa projection metadata',
    }
  }
  return {
    kind: 'settled',
    status: 'completed',
    tool: run.tool,
    reading: readingOf(reading),
    conclusion: reading.conclusion,
    limitations: reading.limitations,
  }
}

/**
 * The presented form of one settled record, chosen by the discriminant the
 * record carries; {@link isQaRecord} has already refused one this build presents
 * no reading for.
 * @param record - the durable record the projection folded.
 * @returns the reading its own kind presents.
 */
function readingOf(record: TaoluQaRecord): QaReading {
  switch (record.tool) {
    case 'qa_answer':
      return {
        kind: 'answer',
        record,
        stats: record.stats,
        items: record.items,
        itemsTruncated: record.itemsTruncated,
        fieldsTruncated: record.fieldsTruncated,
      }
    case 'qa_triage':
      return {
        kind: 'triage',
        record,
        items: record.items,
        itemsTruncated: record.itemsTruncated,
        fieldsTruncated: record.fieldsTruncated,
      }
    case 'qa_phenotype_source':
      return {
        kind: 'phenotype',
        record,
        phenotype: record.phenotype,
        pmids: record.pmids,
        fieldsTruncated: record.fieldsTruncated,
      }
    case 'qa_knowledge':
      return {
        kind: 'audit',
        record,
        revision: record.revision,
        entryCount: record.entries.length,
        entriesTruncated: record.entriesTruncated,
        fieldsTruncated: record.fieldsTruncated,
      }
  }
}
