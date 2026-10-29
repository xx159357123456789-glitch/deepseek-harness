/**
 * The scheme-design page's pure generation derivations: the request one click
 * of 生成方案 composes, and the view one `taoluScheme` projection read maps to.
 *
 * The composed request is a fixed-Chinese contract with the session skill —
 * the same text under either dictionary, like the geo/cohort/phenotype
 * requests — so the cases pin its structure through the shipped dictionary's
 * own placeholders, and pin that the two dictionaries compose the identical
 * string. The view mapping follows the package's standing discipline: a
 * durable `running` run of a halted Session presents as `interrupted`, and a
 * settled run whose result this build cannot read presents as a failure with
 * a stable code rather than as an empty card.
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import {
  composeSchemeRequest, schemeGenerationViewOf, schemeZeroResidueFree,
  type TaoluSchemePresentedRun, type TaoluSchemeProjection, type TaoluSchemeResult,
} from '../src/client/scheme-view.ts'
import { en, zh, type TaoluResearchT } from '../src/client/locales.ts'

/**
 * The real locale runtime bound to this package's namespace, so the composed
 * request carries the shipped dictionary verbatim.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): TaoluResearchT {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch')
}

const enSeat = seat(en)
const zhSeat = seat(zh)

/** One settled run's result fixture, in the engine's wire shape; overridden per case. */
function schemeResult(over: Partial<TaoluSchemeResult> = {}): TaoluSchemeResult {
  return {
    status: 'generated',
    metaVersion: 1,
    tool: 'taolu_scheme_generate',
    generatedAt: '2026-10-14T08:00:00Z',
    templateId: '单细胞/肿瘤/2+单细胞方案',
    templateFile: '2+单细胞方案.docx',
    templateSha256: '0'.repeat(64),
    outputPath: 'D:\\taolu-out\\2+单细胞方案-草稿.docx',
    outputBytes: 12345,
    filledSlots: 3,
    pendingSlots: [],
    hasPending: false,
    report: {
      gates: [
        { id: 'structure', ok: true, detail: '结构完整' },
        { id: 'zero_residue', ok: true, detail: '正文零残留' },
        { id: 'slot_closure', ok: true, detail: '槽名封闭' },
        { id: 'count_alignment', ok: true, detail: '计数一致' },
      ],
      slots: [],
      pendingSlots: [],
      commentsResidue: [],
      paragraphsOriginal: 10,
      paragraphsOutput: 10,
    },
    conclusion: '草稿已生成',
    limitations: [],
    ...over,
  }
}

/** One run fixture, settled as generated with the result unless overridden. */
function schemeRun(over: Partial<TaoluSchemePresentedRun> = {}): TaoluSchemePresentedRun {
  return {
    callId: 'call-1',
    input: { templateId: '单细胞/肿瘤/2+单细胞方案' },
    status: 'generated',
    startedAt: 1000,
    completedAt: 2000,
    result: schemeResult(),
    ...over,
  }
}

/** The `taoluScheme` projection value wrapping one latest run. */
function schemeProjection(latest: TaoluSchemePresentedRun | null): TaoluSchemeProjection {
  return {
    tool: 'taolu_scheme_generate',
    metaVersion: 1,
    latest,
    pending: 0,
    settled: latest === null ? 0 : 1,
  }
}

describe('composeSchemeRequest', () => {
  it('names the tool, the template, every human value verbatim, and the AI slots', () => {
    const request = composeSchemeRequest({
      templateId: '单细胞/肿瘤/2+单细胞方案',
      title: '单细胞方案',
      values: [
        { marker: '疾病', value: '乳腺癌' },
        { marker: '表型', value: '' },
      ],
      aiMarkers: ['[英文名]', '[证据链接]'],
    }, enSeat)

    expect(request).toContain('taolu_scheme_generate')
    expect(request).toContain(
      en['scheme.request.template']
        .replace('{id}', '单细胞/肿瘤/2+单细胞方案')
        .replace('{title}', '单细胞方案'),
    )
    // Every editable marker is listed as typed — the empty 表值 stays empty,
    // so the model passes values verbatim instead of inventing a fill.
    expect(request).toContain('- 疾病：乳腺癌')
    expect(request).toContain('- 表型：')
    expect(request).toContain('[英文名]')
    expect(request).toContain('[证据链接]')
    // The boundary line: prices, delivery, and publication promises come from
    // the template's own text alone, and what the context cannot ground is
    // left to the engine's 待定 placeholder rather than fabricated.
    expect(request).toContain('模板原文')
    expect(request).toContain('待定')
  })

  it('composes the identical request under both dictionaries: the skill contract is fixed Chinese', () => {
    const input = {
      templateId: '单细胞/肿瘤/2+单细胞方案',
      title: '单细胞方案',
      values: [{ marker: '疾病', value: '乳腺癌' }],
      aiMarkers: ['[英文名]'],
    }
    expect(composeSchemeRequest(input, zhSeat)).toBe(composeSchemeRequest(input, enSeat))
  })

  it('states the empty groups explicitly instead of omitting them', () => {
    const request = composeSchemeRequest({
      templateId: 'syn/3+空白方案',
      title: '空白方案',
      values: [],
      aiMarkers: [],
    }, enSeat)

    expect(request).toContain(en['scheme.request.valuesNone'])
    expect(request).toContain(en['scheme.request.aiNone'])
    expect(request).not.toContain('{lines}')
    expect(request).not.toContain('{names}')
  })
})

describe('schemeGenerationViewOf', () => {
  it('reads no projection and a null latest alike as the honest empty state', () => {
    expect(schemeGenerationViewOf(undefined, false)).toEqual({ kind: 'empty' })
    expect(schemeGenerationViewOf(schemeProjection(null), true)).toEqual({ kind: 'empty' })
  })

  it('presents an in-flight run by the Session\'s liveness: running, else interrupted', () => {
    const running = schemeRun({ status: 'running', result: undefined, completedAt: undefined })
    expect(schemeGenerationViewOf(schemeProjection(running), true))
      .toEqual({ kind: 'running', status: 'running', run: running })
    expect(schemeGenerationViewOf(schemeProjection(running), false))
      .toEqual({ kind: 'running', status: 'interrupted', run: running })
  })

  it('presents a failed run with its durable code and message, and a cancelled one as cancelled', () => {
    const failed = schemeRun({
      status: 'failed',
      result: undefined,
      error: { code: 'TEMPLATE_DIGEST_MISMATCH', message: 'the archived file does not match the manifest' },
    })
    expect(schemeGenerationViewOf(schemeProjection(failed), false)).toEqual({
      kind: 'failed',
      status: 'failed',
      code: 'TEMPLATE_DIGEST_MISMATCH',
      message: 'the archived file does not match the manifest',
      run: failed,
    })

    const cancelled = schemeRun({
      status: 'cancelled',
      result: undefined,
      error: { code: 'CANCELLED', message: 'the caller aborted the call' },
    })
    expect(schemeGenerationViewOf(schemeProjection(cancelled), false)).toEqual({
      kind: 'failed',
      status: 'cancelled',
      code: 'CANCELLED',
      message: 'the caller aborted the call',
      run: cancelled,
    })
  })

  it('reads a settled run without a readable result as a failure with a stable code', () => {
    const bare = schemeRun({ result: undefined })
    const view = schemeGenerationViewOf(schemeProjection(bare), false)
    expect(view).toEqual({
      kind: 'failed',
      status: 'failed',
      code: 'RESULT_UNREADABLE',
      message: 'the tool result carries no readable scheme projection metadata',
      run: bare,
    })
  })

  it('presents a generated run with its result, and a pending one with its own status', () => {
    const generated = schemeRun()
    expect(schemeGenerationViewOf(schemeProjection(generated), false))
      .toEqual({ kind: 'completed', status: 'generated', run: generated, result: generated.result })

    const pending = schemeRun({
      status: 'generated_with_pending',
      result: schemeResult({
        status: 'generated_with_pending',
        filledSlots: 2,
        pendingSlots: ['[英文名]'],
        hasPending: true,
      }),
    })
    expect(schemeGenerationViewOf(schemeProjection(pending), false))
      .toEqual({ kind: 'completed', status: 'generated_with_pending', run: pending, result: pending.result })
  })
})

describe('schemeZeroResidueFree', () => {
  it('reads the zero_residue gate: ok, failed, and a report missing the gate alike', () => {
    expect(schemeZeroResidueFree(schemeResult())).toBe(true)
    expect(schemeZeroResidueFree(schemeResult({
      report: {
        ...schemeResult().report,
        gates: [
          { id: 'structure', ok: true, detail: '结构完整' },
          { id: 'zero_residue', ok: false, detail: '残留 1 处' },
          { id: 'slot_closure', ok: true, detail: '槽名封闭' },
          { id: 'count_alignment', ok: true, detail: '计数一致' },
        ],
      },
    }))).toBe(false)
    // A report the wire admits but whose gates carry no zero_residue row reads
    // as not-free rather than claiming residue or its absence.
    expect(schemeZeroResidueFree(schemeResult({
      report: {
        ...schemeResult().report,
        gates: [
          { id: 'structure', ok: true, detail: 'a' },
          { id: 'structure', ok: true, detail: 'b' },
          { id: 'slot_closure', ok: true, detail: 'c' },
          { id: 'count_alignment', ok: true, detail: 'd' },
        ],
      },
    }))).toBe(false)
  })
})
