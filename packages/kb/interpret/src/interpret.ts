import { buildBriefingRequest, fenceSnapshotText, INTERPRETER_SYSTEM_RULES, makeContentFence } from './defense.ts'
import { complete, parseBriefing, type KbBriefing, type KbModelConfig, type KbTokenUsage } from './model.ts'

/**
 * D: snapshot → briefing interpretation. Combines the R05 defense (content as
 * fenced data), the fixed briefing request with pipeline-supplied coverage
 * facts, and the model call. Coverage honesty is enforced by construction: the
 * coverage verdict is pipeline input, not model output, and the request tells
 * the model to state partial coverage explicitly.
 */

export interface KbInterpretRequest {
  readonly snapshotText: string
  readonly title: string
  readonly sourceKind: string
  readonly coveragePercent: number | null
  readonly coverageState: 'full' | 'partial' | 'unknown'
  readonly language: string | null
  readonly model: KbModelConfig
  /** Injectable model endpoint fetcher; tests replace the network boundary. */
  readonly fetcher?: (url: string, init?: RequestInit) => Promise<Response>
}

export type KbInterpretResult =
  | { readonly ok: true; readonly briefingMarkdown: string; readonly briefing: KbBriefing; readonly usage: KbTokenUsage }
  | { readonly ok: false; readonly stage: 'missing-key' | 'model-failed'; readonly note: string }

export async function interpretSnapshot(request: KbInterpretRequest): Promise<KbInterpretResult> {
  const fence = makeContentFence()
  const briefingRequest = buildBriefingRequest({
    fencedContent: fenceSnapshotText(request.snapshotText, fence),
    title: request.title,
    sourceKind: request.sourceKind,
    coveragePercent: request.coveragePercent,
    coverageState: request.coverageState,
    language: request.language,
  })
  const result = await complete(request.model, INTERPRETER_SYSTEM_RULES, briefingRequest, request.fetcher ?? fetch)
  if (!result.ok) return result
  return { ok: true, briefingMarkdown: result.value, briefing: parseBriefing(result.value), usage: result.usage }
}

export { buildBriefingRequest, fenceSnapshotText, makeContentFence, INTERPRETER_SYSTEM_RULES } from './defense.ts'
export { complete, isKnownProvider, KB_MODEL_PROVIDERS, parseBriefing, resolveApiKey, type KbBriefing, type KbModelConfig, type KbModelResult, type KbTokenUsage } from './model.ts'
