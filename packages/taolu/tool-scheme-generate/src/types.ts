/**
 * The deployment-facing types of the scheme generator.
 *
 * This module holds types only. The result, report, and slot shapes are
 * derived from the wire schemas in `./wire`; the configuration type is the one
 * shape a deployment authors directly. The projection types below name the
 * run record a client reads.
 * @module @deepseek-ai/dsh-tool-scheme-generate/types
 */

import type { TaoluSchemeResult } from './wire.ts'

export type {
  TaoluSchemeGateReport,
  TaoluSchemeReport,
  TaoluSchemeResult,
  TaoluSchemeSlotApplication,
  TemplateManifestEntry,
} from './wire.ts'

/**
 * Validated deployment configuration. Every field is required: a deployment
 * states its own asset paths and bound rather than inheriting defaults.
 */
export interface TaoluSchemeConfig {
  /** Directory holding the template docx files at their manifest relative paths, read in place. */
  templatesDir: string
  /** Path of the template manifest (id, relative path, SHA-256, slot inventory per template). */
  manifestPath: string
  /** Directory the generated draft docx files are written to. */
  outputDir: string
  /** Upper bound on characters one injected value may carry. */
  maxValueChars: number
}

/**
 * Status of one run as the durable record and the projection store it.
 *
 * `generated_with_pending` is a successful generation whose draft carries the
 * pending placeholder in at least one slot; neither it nor `generated` folds
 * into `failed`.
 */
export type TaoluSchemeStatus = 'generated' | 'generated_with_pending' | 'failed' | 'cancelled' | 'running'

/**
 * The status a reader presents for a run. `interrupted` is a reading of
 * `running` for a Session that is no longer running, so it belongs to the
 * presentation type rather than to the durable record.
 */
export type TaoluSchemePresentedStatus = TaoluSchemeStatus | 'interrupted'

/** A settled status; `running` exists only while a call awaits its result. */
export type TaoluSchemeSettledStatus = Exclude<TaoluSchemeStatus, 'running'>

/** The request one run carries, as the durable `tool/call` arguments state it. */
export interface TaoluSchemeRunInput {
  /** The template id as supplied. */
  templateId: string
}

/** One scheme-generation call as the durable record stores it. */
export interface TaoluSchemeRun {
  /** Run identity: the durable `tool/call` callId. */
  callId: string
  /** The call input, as parsed from the durable `tool/call` arguments. */
  input: TaoluSchemeRunInput
  /** Durable status; `running` until a result lands, never `interrupted`. */
  status: TaoluSchemeStatus
  /** Session time of the durable call event, ms since epoch. */
  startedAt: number
  /** Session time of the settling result event, ms since epoch. */
  completedAt?: number | undefined
  /** The settled result, absent while `running` or after a thrown failure. */
  result?: TaoluSchemeResult | undefined
  /** The durable error identity of a thrown failure. */
  error?: { name?: string | undefined; code: string; message: string } | undefined
}

/**
 * The client value of one projected run: its durable record plus the presented
 * status, which differs from `status` only for a pending call in a Session
 * that is no longer running.
 */
export interface TaoluSchemePresentedRun extends Omit<TaoluSchemeRun, 'status'> {
  status: TaoluSchemePresentedStatus
}

/** The wire value one client reads for the `taoluScheme` projection key. */
export interface TaoluSchemeProjection {
  /** Tool name this value folds; always {@link import('./constants.ts').TAOLU_SCHEME_TOOL_NAME}. */
  tool: string
  /** Envelope version of `latest`'s payload. */
  metaVersion: number
  /** Latest call's input and settlement, or `null` before any call. */
  latest: TaoluSchemePresentedRun | null
  /** Calls that carry no result while this Session runs; presented as `interrupted` otherwise. */
  pending: number
  /** Settled calls the fold has observed, including superseded ones. */
  settled: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    taoluScheme: TaoluSchemeProjectionState
  }

  interface SessionProjectionMap {
    taoluScheme: TaoluSchemeProjection
  }
}

/**
 * Fold state of the `taoluScheme` unit: the latest run plus the callIds still
 * awaiting a result. Plain JSON per the unit contract, because the registry
 * persists it as a checkpoint row.
 */
export interface TaoluSchemeProjectionState {
  /** Latest folded call and its settlement, or `null` before any call. */
  latest: TaoluSchemeRun | null
  /** CallIds of calls whose result has not landed, oldest first. */
  pendingCallIds: string[]
  /** Settled calls observed so far. */
  settled: number
}
