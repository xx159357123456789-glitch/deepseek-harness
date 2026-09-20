/**
 * The pure presentation projections of one settled result: the model-facing
 * text names the two evidence levels separately and prints the run's own
 * limitations, the cards stay factual, and the persisted metadata survives the
 * structural validator or fails it.
 */

import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { presentCall, presentResult, renderResult, summaryLine } from '../src/presentation.ts'
import { buildNetworkPharmacologyResult, metaFromValue } from '../src/result.ts'
import { runNetworkPharmacologyScan } from '../src/sources.ts'
import type { NetworkPharmacologyMeta, NetworkPharmacologyResult, TaoluNetworkPharmacologyConfig } from '../src/types.ts'
import { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from '../src/constants.ts'
import { validateMeta } from '../src/wire.ts'
import { FIXTURE_HERB, testConfig, writeDataRoot } from './fixtures/data-root.ts'

/** One settled fixture result and its config, built against a fresh data root. */
async function fixtureResult(options?: Parameters<typeof writeDataRoot>[0]): Promise<{
  result: NetworkPharmacologyResult
  config: TaoluNetworkPharmacologyConfig
  cleanup: () => Promise<void>
}> {
  const fixture = await writeDataRoot(options)
  const config = testConfig(fixture.root)
  const result = buildNetworkPharmacologyResult(runNetworkPharmacologyScan(FIXTURE_HERB, config, new AbortController().signal), config)
  return { result, config, cleanup: fixture.cleanup }
}

describe('model-facing text', () => {
  it('names the two levels separately and prints the limitations and fingerprints', async () => {
    const { result, cleanup } = await fixtureResult({ batmanTargets: true })
    try {
      const text = renderResult(result)
      expect(text).toContain(`网络药理学前检索：${FIXTURE_HERB}`)
      expect(text).toContain('药名级命中（仅说明名称出现在来源行中）：')
      expect(text).toContain('靶点级证据（仅来自实测含靶点列的来源与 CTD 索引）：')
      expect(text).toContain('- BATMAN-TCM：3 个靶点：AKT1、TP53、STAT3')
      expect(text).toContain('局限：')
      expect(text).toContain('不构成靶点证据')
      expect(text).toContain(`sha256=${result.sourceFiles[0]?.sha256}`)
      expect(text).toContain(`检索时间：${result.retrievedAt}`)
    } finally {
      await cleanup()
    }
  })

  it('marks the retained-sample suffix when distinct targets exceed the sample', () => {
    const text = renderResult({
      ...emptyResult(),
      targetLevel: {
        sources: [{ source: 'BATMAN-TCM', targetCount: 25, sampleTargets: ['AKT1'] }],
        ctd: { matched: true, targetCount: 25, sampleTargets: ['AKT1'] },
      },
    })
    expect(text).toContain('- BATMAN-TCM：25 个靶点（仅列前 1 个）：AKT1')
    expect(text).toContain('CTD（compound_cache.json 索引）：25 个靶点（仅列前 1 个）：AKT1')
  })
})

describe('client cards', () => {
  it('titles a pending call by its query and tolerates a foreign payload', () => {
    expect(presentCall({ query: FIXTURE_HERB })).toMatchObject({ card: 'generic', title: FIXTURE_HERB, kind: 'search' })
    expect(presentCall('not an object')).toMatchObject({ card: 'generic', title: '' })
  })

  it('titles a completed call with the two levels counted separately', async () => {
    const { result, cleanup } = await fixtureResult()
    try {
      // ToolResult.meta is JsonValue: the meta crosses as its JSON data form.
      const meta: JsonValue = JSON.parse(JSON.stringify(metaFromValue(result)))
      const view = presentResult({}, { content: [], isError: false, meta })
      expect(view?.title).toContain(`「${FIXTURE_HERB}」药名级命中`)
      expect(view?.title).toContain('靶点级：无来源靶点列证据')
      expect(view?.title).toContain('CTD 未命中')
    } finally {
      await cleanup()
    }
  })

  it('leaves a failed or unreadable result untitled', async () => {
    const { result, cleanup } = await fixtureResult()
    try {
      const meta: JsonValue = JSON.parse(JSON.stringify(metaFromValue(result)))
      expect(presentResult({}, { content: [], isError: true, meta })).toBeUndefined()
      expect(presentResult({}, { content: [], isError: false, meta: { foreign: true } })).toBeUndefined()
    } finally {
      await cleanup()
    }
  })

  it('summarizes matched sources and target evidence in one sentence', () => {
    const meta: NetworkPharmacologyMeta = {
      tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
      metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
      query: FIXTURE_HERB,
      nameLevel: {
        sources: [
          { source: 'TCMSP', matched: true, hasIngredientColumn: false, hasTargetColumn: false },
          { source: 'HERB', matched: false, hasIngredientColumn: false, hasTargetColumn: false },
        ],
      },
      targetLevel: {
        sources: [{ source: 'BATMAN-TCM', targetCount: 3, sampleTargets: ['AKT1'] }],
        ctd: { matched: true, targetCount: 12, sampleTargets: ['AKT1'] },
      },
      limitations: ['限制'],
      retrievedAt: '2026-09-14T00:00:00Z',
    }
    expect(summaryLine(meta)).toBe(`「${FIXTURE_HERB}」药名级命中 1/2（TCMSP）；靶点级：来源靶点 BATMAN-TCM 3，CTD 12 个靶点`)
  })
})

describe('metadata validation', () => {
  it('round-trips one envelope through the validator', async () => {
    const { result, cleanup } = await fixtureResult()
    try {
      expect(validateMeta(metaFromValue(result))).toEqual(metaFromValue(result))
    } finally {
      await cleanup()
    }
  })

  it('rejects foreign, over-bound, and limitation-less payloads', async () => {
    const { result, cleanup } = await fixtureResult()
    try {
      const meta = metaFromValue(result)
      expect(validateMeta({ ...meta, tool: 'someone-elses-tool' })).toBeUndefined()
      expect(validateMeta({ ...meta, metaVersion: meta.metaVersion + 1 })).toBeUndefined()
      expect(validateMeta({ ...meta, limitations: [] })).toBeUndefined()
      expect(validateMeta({ ...meta, query: '白'.repeat(201) })).toBeUndefined()
      expect(validateMeta({
        ...meta,
        targetLevel: { ...meta.targetLevel, ctd: { matched: true, targetCount: 1, sampleTargets: Array.from({ length: 21 }, () => 'G') } },
      })).toBeUndefined()
      expect(validateMeta(undefined)).toBeUndefined()
    } finally {
      await cleanup()
    }
  })
})

/** An otherwise-empty result carrying one matched column-less source, for render tests. */
function emptyResult(): NetworkPharmacologyResult {
  return {
    query: '测试',
    metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
    tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
    nameLevel: { sources: [{ source: 'BATMAN-TCM', matched: true, hasIngredientColumn: true, hasTargetColumn: false }] },
    targetLevel: { sources: [], ctd: { matched: false, targetCount: 0, sampleTargets: [] } },
    limitations: ['药名命中只说明该名称出现在对应来源的行中，不构成靶点证据。'],
    sourceFiles: [],
    retrievedAt: '2026-09-14T00:00:00Z',
  }
}
