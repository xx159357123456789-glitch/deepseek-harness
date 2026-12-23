import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'


/** Monotonic requirement version, starting at one. */
export type InputRevision = number
/** Identity of a requirement request, retained for released Session events. */
export type RunId = Branded<'SchemeTaskRunId'>
/** Identity of a released route candidate, not a template. */
export type RouteId = Branded<'SchemeTaskRouteId'>
/** Released route candidate; new work uses a manifest template instead. */
export interface SchemeRouteCandidate { routeId: RouteId; title: string; summary: string }
/** Released matching-run states. */
export type SchemeTaskRunStatus = 'active' | 'settled' | 'cancelled' | 'superseded'
/** Released matching-run record. */
export interface SchemeTaskRun { runId: RunId; revision: InputRevision; status: SchemeTaskRunStatus; startedAt: number; endedAt?: number | undefined; callId?: string | undefined }
/** Released requirement event. */
export interface SchemeTaskStartedData { inputRevision: InputRevision; runId: RunId; requirement: string }
/** Released cancellation event. */
export interface SchemeTaskCancelledData { runId: RunId; inputRevision: InputRevision; reason: 'superseded' | 'manual' }
/** Released route-selection event. */
export interface SchemeTaskSelectedData { inputRevision: InputRevision; runId: RunId; routeId: RouteId }
/** Released route-result metadata. */
export interface SchemeTaskRoutesMeta { kind: 'taolu-scheme-task-routes'; metaVersion: 1; tool: 'taolu_scheme_task_routes'; runId: RunId; inputRevision: InputRevision; routes: readonly SchemeRouteCandidate[] }

/** One template and its known human-filled slots, proposed by AI or chosen by a person. */
export interface SchemeDraft {
  /** Manifest id, validated by the Host before the draft is recorded. */
  templateId: string
  /** Human slot keys and values; unknown keys are refused. */
  values: Record<string, string>
  /** Whether this draft came from the AI tool or the human template picker. */
  source: 'ai' | 'human'
  /** Requirement-grounded recommendation, empty for a direct human choice. */
  rationale: string
}
/** Whole-value draft update, appended after manifest and slot validation. */
export interface SchemeDraftedData { draft: SchemeDraft }
/** Fold state; released matching fields remain readable but are not new work items. */
export interface SchemeTaskState {
  revision: InputRevision
  requirement: string
  currentRun: SchemeTaskRun | null
  candidates: SchemeRouteCandidate[]
  selectedRunId: RunId | null
  selectedRouteId: RouteId | null
  draft: SchemeDraft | null
}
/** Client-readable scheme draft plus its latest requirement. */
export interface SchemeTaskProjection { revision: InputRevision; requirement: string; draft: SchemeDraft | null }
/** Live Session a Host operation addresses. */
export interface SchemeTaskSessionRef { sessionId: SessionId }
/** Start one AI template-recommendation request. */
export interface SchemeTaskStartRequest extends SchemeTaskSessionRef { requirement: string; expectedRevision: InputRevision }
/** Created requirement and run. */
export interface SchemeTaskStartValue { revision: InputRevision; runId: RunId }
/** Human template and slot update; all values are whole-value replacements. */
export interface SchemeTaskSelectRequest extends SchemeTaskSessionRef { templateId: string; values: Record<string, string> }
/** Accepted draft update. */
export interface SchemeTaskSelectValue { draft: SchemeDraft }
/** AI template recommendation, validated against the configured manifest. */
export interface SchemeTaskProposeRequest extends SchemeTaskSessionRef { templateId: string; values: Record<string, string>; rationale: string }
/** Stop a running request without undoing recorded work. */
export interface SchemeTaskCancelRequest extends SchemeTaskSessionRef { runId: RunId; expectedRevision: InputRevision }
/** Closed request. */
export interface SchemeTaskCancelValue { revision: InputRevision; runId: RunId }
/** Template catalog the Host owns; callers never supply template files. */
export interface SchemeTemplateEntry {
  /** Manifest identity, file name, and human slot names used by draft validation. */
  id: string
  fileName: string
  curlyVars: readonly string[]
  userMarkers: readonly string[]
}
/** Host-loaded manifest subset used to validate drafts. */
export type SchemeTemplateCatalog = readonly SchemeTemplateEntry[]
