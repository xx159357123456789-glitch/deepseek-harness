/**
 * The scheme-design page's generation link: the read side of the `taoluScheme`
 * Session projection, the view one projection read maps to, and the request
 * one click of 生成方案 composes.
 *
 * The projection types come type-only from
 * `@deepseek-ai/dsh-tool-scheme-generate` — the engine owns the wire contract
 * and this page reads it. (SCHEME-GEN-001 E4 收口：本地镜像块已按横幅约定退役。)
 *
 * The composed request is a fixed-Chinese contract with the session skill, the
 * same string under either dictionary (the geo/cohort/phenotype precedent):
 * the model is asked to draft the AI materials from the session's research
 * context and to call `taolu_scheme_generate` — the page itself calls no tool
 * (DEC-008).
 */

import type {
  TaoluSchemeGateReport,
  TaoluSchemePresentedRun,
  TaoluSchemePresentedStatus,
  TaoluSchemeProjection,
  TaoluSchemeReport,
  TaoluSchemeResult,
  TaoluSchemeRun,
  TaoluSchemeRunInput,
  TaoluSchemeSlotApplication,
  TaoluSchemeStatus,
} from '@deepseek-ai/dsh-tool-scheme-generate'

import type { TaoluResearchKey, TaoluResearchT } from './locales.ts'

export type {
  TaoluSchemeGateReport,
  TaoluSchemePresentedRun,
  TaoluSchemePresentedStatus,
  TaoluSchemeProjection,
  TaoluSchemeReport,
  TaoluSchemeResult,
  TaoluSchemeRun,
  TaoluSchemeRunInput,
  TaoluSchemeSlotApplication,
  TaoluSchemeStatus,
}

/** The wire tool name the request names and the projection folds（字面与引擎常量一致）。 */
export const TAOLU_SCHEME_TOOL_NAME = 'taolu_scheme_generate'

/** The page's generation state: no call, a call in flight, a failure, or one settled draft. */
export type SchemeGenerationView =
  | { readonly kind: 'empty' }
  | {
    readonly kind: 'running'
    readonly status: 'running' | 'interrupted'
    readonly run: TaoluSchemePresentedRun
  }
  | {
    readonly kind: 'failed'
    readonly status: 'failed' | 'cancelled'
    readonly code: string
    readonly message: string
    readonly run: TaoluSchemePresentedRun
  }
  | {
    readonly kind: 'completed'
    readonly status: 'generated' | 'generated_with_pending'
    readonly run: TaoluSchemePresentedRun
    readonly result: TaoluSchemeResult
  }

/** Localized label key for each presented run state. */
export const SCHEME_STATE_KEYS = {
  running: 'scheme.result.state.running',
  interrupted: 'scheme.result.state.interrupted',
  generated: 'scheme.result.state.generated',
  generated_with_pending: 'scheme.result.state.generatedWithPending',
  failed: 'scheme.result.state.failed',
  cancelled: 'scheme.result.state.cancelled',
} as const satisfies Record<TaoluSchemePresentedStatus, TaoluResearchKey>

/**
 * Whether the self-check's zero-residue gate passed.
 * @param result - one settled generation's result.
 * @returns the gate's verdict; a report the wire admits but whose gates carry
 * no `zero_residue` row reads as not-free rather than claiming either answer.
 */
export function schemeZeroResidueFree(result: TaoluSchemeResult): boolean {
  return result.report.gates.find(gate => gate.id === 'zero_residue')?.ok ?? false
}

/**
 * The page's generation state for one projection read.
 *
 * Only the latest call is presented. The projection's `pending` count is not
 * read: it counts every unsettled call with no record of their order, so it
 * cannot say whether another call is earlier or later than the one shown. A
 * draft carrying the 待定 placeholder settles as `generated_with_pending` — a
 * successful generation, never folded into failure.
 * @param projection - the `taoluScheme` projection value, or `undefined` while the capability is absent.
 * @param sessionRunning - whether the Session that owns the run is running.
 * @returns the state the status block presents.
 */
export function schemeGenerationViewOf(
  projection: TaoluSchemeProjection | undefined,
  sessionRunning: boolean,
): SchemeGenerationView {
  const run = projection?.latest ?? null
  if (run === null) return { kind: 'empty' }
  if (run.status === 'running') {
    return { kind: 'running', status: sessionRunning ? 'running' : 'interrupted', run }
  }
  if (run.error !== undefined) {
    return {
      kind: 'failed',
      status: run.status === 'cancelled' ? 'cancelled' : 'failed',
      code: run.error.code,
      message: run.error.message,
      run,
    }
  }
  if ((run.status === 'generated' || run.status === 'generated_with_pending') && run.result !== undefined) {
    return { kind: 'completed', status: run.status, run, result: run.result }
  }
  return {
    kind: 'failed',
    status: 'failed',
    code: 'RESULT_UNREADABLE',
    message: 'the tool result carries no readable scheme projection metadata',
    run,
  }
}

/** One human-filled variable of the composed request: the marker name and its value as typed. */
export interface SchemeRequestValue {
  readonly marker: string
  readonly value: string
}

/** What one click of 生成方案 composes into the session message. */
export interface SchemeRequestInput {
  /** The picked template's manifest id. */
  readonly templateId: string
  /** The picked template's display title. */
  readonly title: string
  /** Every editable marker with its value as typed, in manifest order; empty values are listed, not dropped. */
  readonly values: readonly SchemeRequestValue[]
  /** The template's AI-pass markers, as the manifest names them. */
  readonly aiMarkers: readonly string[]
}

/**
 * Compose the one session message a click of 生成方案 submits.
 *
 * The message names the tool and the parameter mapping (template id →
 * `templateId`, human values → `values`, the model's drafted materials →
 * `aiMaterials`), lists every human value verbatim — including the ones left
 * empty — and names the AI slots the model drafts from the session's research
 * context. The boundary line is part of the contract: price, delivery, and
 * publication texts come from the template's own words alone, and a material
 * the context cannot ground is left empty for the engine's 待定 placeholder
 * rather than fabricated.
 * @param input - the picked template and the filled values.
 * @param t - the workspace's translate thunk.
 * @returns the request text the composer submits.
 */
export function composeSchemeRequest(input: SchemeRequestInput, t: TaoluResearchT): string {
  const parts = [
    t('scheme.request.template', { id: input.templateId, title: input.title }),
    input.values.length === 0
      ? t('scheme.request.valuesNone')
      : t('scheme.request.values', {
        lines: input.values.map(entry => t('scheme.request.value', { marker: entry.marker, value: entry.value })).join('\n'),
      }),
    input.aiMarkers.length === 0
      ? t('scheme.request.aiNone')
      : t('scheme.request.ai', { n: String(input.aiMarkers.length), names: input.aiMarkers.join(', ') }),
    t('scheme.request.guard'),
  ]
  return t('scheme.request', { parts: parts.join('\n\n') })
}
