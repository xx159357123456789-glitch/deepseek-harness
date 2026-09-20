/**
 * The result envelope: the two statements are separate required values whose
 * absence fails construction (V2), both statuses carry the file-count
 * qualifier, the failure-to-status mapping is total, and the model-facing
 * text carries the statements verbatim and separately.
 */

import { describe, expect, it } from 'vitest'
import {
  AUTHORIZATION_STATEMENT,
  FILE_COUNT_QUALIFIER,
  PRIVACY_CLASSIFICATION_STATEMENT,
} from '../src/constants.ts'
import { TaoluTcgaError } from '../src/errors.ts'
import {
  buildTaoluTcgaResult,
  renderTaoluTcgaResult,
  tcgaConclusion,
  tcgaMetaFromResult,
  tcgaMetaFromValue,
  tcgaResultMeta,
  tcgaStatusFromFailure,
  tcgaStatusFromMatchCount,
  tcgaStatusFromOutcome,
  type TaoluTcgaDeclarations,
} from '../src/result.ts'
import type { TaoluTcgaRecord, TaoluTcgaSource } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'

/** The two statements, as the tool always supplies them. */
const DECLARATIONS: TaoluTcgaDeclarations = {
  authorization: AUTHORIZATION_STATEMENT,
  privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
}

/** One matched record with the fixed four-key data, for envelope assembly. */
function matchedRecord(fileName: string, rowCount: number, matchCode: string): TaoluTcgaRecord {
  return {
    id: `tcga-${fileName}`,
    title: fileName,
    data: {
      '临床数据文件': fileName,
      '工作表': 'Sheet 1',
      '临床记录行数': String(rowCount),
      '主题匹配代码': matchCode,
    },
  }
}

/** One source line for the same file. */
function matchedSource(fileName: string, rowCount: number): TaoluTcgaSource {
  return { source: 'taolu.local.tcga', locator: `TCGA-clinical/${fileName}`, versionAt: '2026-01-01T00:00:00Z', observedMatchCount: rowCount }
}

describe('result construction (V2)', () => {
  it('assembles a matched envelope carrying both statements as separate fields', () => {
    const result = buildTaoluTcgaResult({
      topic: '乳腺癌',
      queryTerms: ['乳腺癌', 'Breast cancer', 'breast neoplasms'],
      status: 'matched',
      matchCount: 2,
      records: [matchedRecord('TCGA-BRCA_clinical.xlsx', 4, 'BRCA')],
      sources: [matchedSource('TCGA-BRCA_clinical.xlsx', 4), matchedSource('队列-乳腺癌临床.xlsx', 2)],
    }, DECLARATIONS)
    expect(result.metaVersion).toBe(1)
    expect(result.tool).toBe('taolu_tcga_availability')
    expect(result.authorization).toBe(AUTHORIZATION_STATEMENT)
    expect(result.privacyClassification).toBe(PRIVACY_CLASSIFICATION_STATEMENT)
    expect(result.status).toBe('matched')
    expect(result.conclusion).toContain('命中 2 个临床数据文件')
    expect(result.conclusion).toContain(FILE_COUNT_QUALIFIER)
    // The envelope the projection persists validates as-is.
    expect(resultSchema.safeParse(tcgaMetaFromValue(result)).success).toBe(true)
  })

  it('derives both statuses from the matched-file count and keeps them distinct', () => {
    expect(tcgaStatusFromMatchCount(0)).toBe('no_match')
    expect(tcgaStatusFromMatchCount(1)).toBe('matched')
    expect(tcgaStatusFromMatchCount(14)).toBe('matched')
    expect(tcgaStatusFromOutcome('matched')).toBe('matched')
    expect(tcgaStatusFromOutcome('no_match')).toBe('no_match')
  })

  it('fails construction when either statement is missing or blank', () => {
    const facts = {
      topic: '乳腺癌',
      queryTerms: ['乳腺癌'],
      status: 'matched' as const,
      matchCount: 1,
      records: [matchedRecord('TCGA-BRCA_clinical.xlsx', 4, 'BRCA')],
      sources: [matchedSource('TCGA-BRCA_clinical.xlsx', 4)],
    }
    expect(() => buildTaoluTcgaResult(facts, { authorization: '', privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT }))
      .toThrowError(TaoluTcgaError)
    expect(() => buildTaoluTcgaResult(facts, { authorization: AUTHORIZATION_STATEMENT, privacyClassification: '   ' }))
      .toThrowError(TaoluTcgaError)
    try {
      buildTaoluTcgaResult(facts, { authorization: AUTHORIZATION_STATEMENT, privacyClassification: '' })
      expect.unreachable('expected a construction failure')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('INVALID_INPUT')
      expect((error as TaoluTcgaError).message).toContain('privacyClassification')
    }
  })

  it('states what a no_match means without folding any failure into it', () => {
    const conclusion = tcgaConclusion({
      topic: '肺癌',
      queryTerms: ['肺癌'],
      status: 'no_match',
      matchCount: 0,
      records: [],
      sources: [],
    })
    expect(conclusion).toContain('未按当前主题词命中')
    expect(conclusion).toContain(FILE_COUNT_QUALIFIER)
    expect(conclusion).toContain('不代表 TCGA 中不存在相关数据')
  })
})

describe('the failure-to-status mapping', () => {
  it('maps every source and input code to failed, and abort codes to cancelled', () => {
    for (const code of ['SOURCE_MISSING', 'SOURCE_INVALID', 'INVALID_INPUT']) {
      expect(tcgaStatusFromFailure({ name: 'TaoluTcgaError', code })).toEqual({ status: 'failed', code })
    }
    for (const code of ['CANCELLED', 'ABORTED', 'ABORTED_BEFORE_DISPATCH']) {
      expect(tcgaStatusFromFailure({ name: 'ToolRuntime', code }).status).toBe('cancelled')
    }
    expect(tcgaStatusFromFailure(undefined)).toEqual({ status: 'failed', code: 'TOOL_FAILED' })
    expect(tcgaStatusFromFailure({ name: 'Foreign', code: 'SOMETHING_ELSE' }).status).toBe('failed')
  })
})

describe('the durable meta narrowing', () => {
  it('round-trips the envelope and rejects foreign or failed results', () => {
    const result = buildTaoluTcgaResult({
      topic: '乳腺癌',
      queryTerms: ['乳腺癌'],
      status: 'matched',
      matchCount: 1,
      records: [matchedRecord('TCGA-BRCA_clinical.xlsx', 4, 'BRCA')],
      sources: [matchedSource('TCGA-BRCA_clinical.xlsx', 4)],
    }, DECLARATIONS)
    const meta = tcgaMetaFromValue(result)
    expect(tcgaResultMeta(meta)).toEqual(result)
    expect(tcgaResultMeta({ tool: 'taolu_tcga_availability' })).toBeUndefined()
    expect(tcgaResultMeta('not an object')).toBeUndefined()
    // A record data object with a fifth key is not this package's record: the
    // closed schema refuses it instead of tolerating a patient-level field.
    const smuggled = { ...meta, records: [{ ...meta.records[0], data: { ...meta.records[0]!.data, '年龄': '52' } }] }
    expect(tcgaResultMeta(smuggled)).toBeUndefined()
    expect(tcgaMetaFromResult({ content: [], isError: true, meta })).toBeUndefined()
    expect(tcgaMetaFromResult({ content: [], isError: false, meta })).toEqual(result)
  })
})

describe('the model-facing text', () => {
  it('renders the conclusion, the per-file lines, and both statements verbatim and separately', () => {
    const result = buildTaoluTcgaResult({
      topic: '乳腺癌',
      queryTerms: ['乳腺癌', 'Breast cancer', 'breast neoplasms'],
      status: 'matched',
      matchCount: 2,
      records: [
        matchedRecord('TCGA-BRCA_clinical.xlsx', 4, 'BRCA'),
        matchedRecord('队列-乳腺癌临床.xlsx', 2, '文件名主题匹配'),
      ],
      sources: [matchedSource('TCGA-BRCA_clinical.xlsx', 4), matchedSource('队列-乳腺癌临床.xlsx', 2)],
    }, DECLARATIONS)
    const text = renderTaoluTcgaResult(result)
    expect(text).toContain(FILE_COUNT_QUALIFIER)
    expect(text).toContain('- TCGA-BRCA_clinical.xlsx：工作表 Sheet 1，临床记录行数 4，主题匹配代码 BRCA')
    expect(text).toContain('- 队列-乳腺癌临床.xlsx：工作表 Sheet 1，临床记录行数 2，主题匹配代码 文件名主题匹配')
    expect(text).toContain(AUTHORIZATION_STATEMENT)
    expect(text).toContain(PRIVACY_CLASSIFICATION_STATEMENT)
    // The statements never merge into one causal sentence.
    expect(text).not.toContain('因未授权')
  })
})
