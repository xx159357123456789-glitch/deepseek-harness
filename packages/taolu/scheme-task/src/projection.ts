import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { RunId, SchemeTaskState } from './types.ts'
import { TAOLU_SCHEME_TASK_PROJECTION_KEY } from './constants.ts'
import { schemeTaskProjectionSchema, schemeTaskStateSchema } from './wire.ts'

const EMPTY_STATE: SchemeTaskState = { revision: 0, requirement: '', currentRun: null, candidates: [], selectedRunId: null, selectedRouteId: null, draft: null }

/** Restore the current draft and released requirement events without treating old routes as templates. */
export const taoluSchemeTaskProjectionDefinition = {
  key: TAOLU_SCHEME_TASK_PROJECTION_KEY,
  stateVersion: 3,
  stateSchema: schemeTaskStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => {
    if (event.type === 'taolu/scheme-task/drafted') return { ...state, draft: event.data.draft }
    if (event.type === 'taolu/scheme-task/cancelled' && state.currentRun?.runId === event.data.runId) return { ...state, currentRun: { ...state.currentRun, status: event.data.reason === 'superseded' ? 'superseded' : 'cancelled', endedAt: event.time } }
    if (event.type !== 'taolu/scheme-task/started') return state
    const data: unknown = event.data
    if (typeof data !== 'object' || data === null) return state
    const input = data as Record<string, unknown>
    if (input['inputRevision'] !== state.revision + 1 || typeof input['runId'] !== 'string' || typeof input['requirement'] !== 'string') return state
    return { ...state, revision: input['inputRevision'], requirement: input['requirement'], currentRun: { runId: input['runId'] as RunId, revision: input['inputRevision'], status: 'active', startedAt: event.time } }
  },
  wire: { viewSchema: schemeTaskProjectionSchema, view: state => ({ revision: state.revision, requirement: state.requirement, draft: state.draft }) },
} satisfies ProjectionDefinition<'taoluSchemeTask', SchemeTaskState>
