/**
 * The scan's behavior against fixture data roots: the two evidence levels
 * stay separable, every unusable source fails with its own mutually exclusive
 * state, and every bound refuses or cuts in a bounded way. These are the
 * acceptance behaviors of the task card's W1, W3, and W4, pinned against the
 * same workbook shapes the real assets carry.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { buildNetworkPharmacologyResult } from '../src/result.ts'
import { runNetworkPharmacologyScan } from '../src/sources.ts'
import { runNetworkPharmacologyFeasibility } from '../src/tool.ts'
import { FIXTURE_HERB, testConfig, writeDataRoot, type FixtureDataRoot } from './fixtures/data-root.ts'
import { buildWorkbookBytes } from './fixtures/xlsx-writer.ts'

const roots: FixtureDataRoot[] = []

/** One fixture data root registered for cleanup; its temp directory path. */
async function dataRoot(options?: Parameters<typeof writeDataRoot>[0]): Promise<string> {
  const fixture = await writeDataRoot(options)
  roots.push(fixture)
  return fixture.root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(fixture => fixture.cleanup()))
})

/** The canonical result one fixture data root yields for a query. */
function runResult(query: string, root: string, overrides?: Parameters<typeof testConfig>[1]) {
  const config = testConfig(root, overrides)
  return buildNetworkPharmacologyResult(runNetworkPharmacologyScan(query, config, new AbortController().signal), config)
}

describe('two-level evidence separation', () => {
  it('keeps a target-column source and a column-less source structurally distinct for one name', async () => {
    const root = await dataRoot({ batmanTargets: true })
    const result = runResult(FIXTURE_HERB, root)
    expect(result.nameLevel.sources.map(hit => hit.source)).toEqual(['TCMSP', 'HERB', 'SymMap', 'BATMAN-TCM'])
    expect(result.nameLevel.sources.find(hit => hit.source === 'BATMAN-TCM'))
      .toMatchObject({ matched: true, hasIngredientColumn: true, hasTargetColumn: true })

    // The target level carries only the source whose measured header has a
    // target column; the name lists stay name-level facts alone.
    expect(result.targetLevel.sources.map(hit => hit.source)).toEqual(['BATMAN-TCM'])
    expect(result.targetLevel.sources[0]).toMatchObject({ targetCount: 3, sampleTargets: ['AKT1', 'TP53', 'STAT3'] })
    expect(result.targetLevel.ctd).toMatchObject({ matched: false, targetCount: 0 })
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('never promotes a name-level hit without a target column into target evidence', async () => {
    const root = await dataRoot({ batmanTargets: false })
    const result = runResult(FIXTURE_HERB, root)
    expect(result.nameLevel.sources.every(hit => hit.matched)).toBe(true)
    expect(result.nameLevel.sources.every(hit => !hit.hasTargetColumn)).toBe(true)
    expect(result.targetLevel.sources).toEqual([])
    // Each matched column-less source states its own column fact; no line
    // degrades the fact into "no targets".
    for (const source of ['TCMSP', 'HERB', 'SymMap', 'BATMAN-TCM']) {
      expect(result.limitations.some(line => line.includes(`「${source}」`) && line.includes('列') && line.includes('无法提供靶点证据')))
        .toBe(true)
    }
    expect(result.limitations.some(line => line.includes('无靶点') && !line.includes('列'))).toBe(false)
  })

  it('reports the CTD cache hit with its distinct targets for a compound name', async () => {
    const root = await dataRoot()
    expect(runResult('花生四烯酸', root).targetLevel.ctd).toMatchObject({ matched: true, targetCount: 3, sampleTargets: ['AKT1', 'ALB', 'APOB'] })
    expect(runResult('artemisinin', root).targetLevel.ctd).toMatchObject({ matched: true, targetCount: 1, sampleTargets: ['NR1I2'] })
    expect(runResult(FIXTURE_HERB, root).targetLevel.ctd).toMatchObject({ matched: false })
  })

  it('records every consulted file with its content fingerprint', async () => {
    const root = await dataRoot({ batmanTargets: true })
    const result = runResult(FIXTURE_HERB, root)
    expect(result.sourceFiles.map(file => file.path)).toEqual([
      '网药药物名称-TCMSP-20240618.xlsx',
      '网药药物名称-HERB-20260217.xlsx',
      '网药药物名称-SymMap-20260217.xlsx',
      '网药药物名称-BATMAN2.0-20260217.xlsx',
      'cache/compound_cache.json',
    ])
    expect(result.sourceFiles.every(file => /^[0-9a-f]{64}$/u.test(file.sha256))).toBe(true)
    expect(result.sourceFiles.every(file => file.modifiedAt.endsWith('Z'))).toBe(true)
    expect(result.retrievedAt.endsWith('Z')).toBe(true)
  })
})

describe('source failure states', () => {
  it('fails with SOURCE_MISSING when the configured directory is absent', async () => {
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig('Z:/definitely-absent'), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING', source: 'dataRoot' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('directory is not available')
  })

  it('fails with SOURCE_MISSING naming the source when one workbook is absent', async () => {
    const root = await dataRoot({ omit: ['HERB'] })
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(root), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING', source: 'HERB' })
    if (outcome.kind === 'failure') {
      expect(outcome.message).toContain('no workbook named for HERB')
      expect(outcome.message).not.toBe('the configured network-pharmacology directory is not available')
    }
  })

  it('fails with PARSE_ERROR for a file that is not a workbook container', async () => {
    const root = await dataRoot({ corrupt: { source: 'TCMSP', bytes: Buffer.from('this is not a zip container, not even close') } })
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(root), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'PARSE_ERROR', source: 'TCMSP' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('not a workbook container')
  })

  it('fails with PARSE_ERROR when the cache is not the contracted structure', async () => {
    const object = await dataRoot({ cacheText: '{"not":"an array"}' })
    const objectOutcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(object), new AbortController().signal)
    expect(objectOutcome).toMatchObject({ kind: 'failure', code: 'PARSE_ERROR', source: 'CTD' })
    const entry = await dataRoot({ cacheText: '[{"chemical_name":"x","targets":"not-an-array"}]' })
    const entryOutcome = await runNetworkPharmacologyFeasibility('x', testConfig(entry), new AbortController().signal)
    expect(entryOutcome).toMatchObject({ kind: 'failure', code: 'PARSE_ERROR', source: 'CTD' })
    const json = await dataRoot({ cacheText: 'not json at all' })
    const jsonOutcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(json), new AbortController().signal)
    expect(jsonOutcome).toMatchObject({ kind: 'failure', code: 'PARSE_ERROR', source: 'CTD' })
  })

  it('fails with READ_ERROR for a workbook over the byte bound, naming no file content', async () => {
    const root = await dataRoot()
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(root, { maxFileBytes: 64 }), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'READ_ERROR' })
    if (outcome.kind === 'failure') {
      expect(outcome.message).toContain('over the configured 64-byte bound')
      expect(outcome.message).not.toContain('imp-1')
    }
  })

  it('keeps the three source states mutually exclusive and never an empty result shape', async () => {
    const missing = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(await dataRoot({ omit: ['SymMap'] })), new AbortController().signal)
    const unreadableRoot = await dataRoot()
    const unreadable = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(unreadableRoot, { maxFileBytes: 32 }), new AbortController().signal)
    const unparseable = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(await dataRoot({ cacheText: 'not json at all' })), new AbortController().signal)
    expect(missing).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING' })
    expect(unreadable).toMatchObject({ kind: 'failure', code: 'READ_ERROR' })
    expect(unparseable).toMatchObject({ kind: 'failure', code: 'PARSE_ERROR' })
    const codes = [missing, unreadable, unparseable].map(outcome => outcome.kind === 'failure' ? outcome.code : outcome.kind)
    expect(new Set(codes).size).toBe(3)
  })
})

describe('bounded refusals', () => {
  it('rejects an over-long or blank query and accepts the exact character boundary', async () => {
    const root = await dataRoot()
    const long = await runNetworkPharmacologyFeasibility('白'.repeat(201), testConfig(root), new AbortController().signal)
    expect(long).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    const blank = await runNetworkPharmacologyFeasibility('   ', testConfig(root), new AbortController().signal)
    expect(blank).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    const nonString = await runNetworkPharmacologyFeasibility(42, testConfig(root), new AbortController().signal)
    expect(nonString).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    const boundary = await runNetworkPharmacologyFeasibility('白'.repeat(200), testConfig(root), new AbortController().signal)
    expect(boundary).toMatchObject({ kind: 'settled' })
    if (boundary.kind === 'settled') {
      expect(boundary.result.nameLevel.sources.every(hit => !hit.matched)).toBe(true)
    }
  })

  it('cuts a bounded read at maxRows and states the cut', async () => {
    const root = await dataRoot({ batmanTargets: true, repeatMatch: { source: 'BATMAN-TCM', times: 6 } })
    const config = testConfig(root, { maxRows: 3 })
    const evidence = runNetworkPharmacologyScan(FIXTURE_HERB, config, new AbortController().signal)
    const batman = evidence.sources.find(scan => scan.source === 'BATMAN-TCM')
    expect(batman?.matchedRowCount).toBeGreaterThan(0)
    expect(evidence.truncatedSources.rows).toContain('BATMAN-TCM')
    const result = buildNetworkPharmacologyResult(evidence, config)
    expect(result.limitations.some(line => line.includes('maxRows=3') && line.includes('BATMAN-TCM'))).toBe(true)
  })

  it('retains at most maxMatches matched rows and states the cap', async () => {
    const root = await dataRoot({ batmanTargets: true, repeatMatch: { source: 'BATMAN-TCM', times: 6 } })
    const config = testConfig(root, { maxMatches: 2 })
    const evidence = runNetworkPharmacologyScan(FIXTURE_HERB, config, new AbortController().signal)
    const batman = evidence.sources.find(scan => scan.source === 'BATMAN-TCM')
    expect(batman?.matchedRows).toHaveLength(2)
    expect(batman?.matchesTruncated).toBe(true)
    const result = buildNetworkPharmacologyResult(evidence, config)
    expect(result.limitations.some(line => line.includes('maxMatches=2') && line.includes('BATMAN-TCM'))).toBe(true)
  })

  it('cuts an oversized target token and a multibyte cell at the protocol bounds without failing', async () => {
    const oversized = buildWorkbookBytes({
      name: 'Sheet1',
      rows: [
        ['Pinyin.Name', 'Chinese.Name', 'Ingredients', 'Targets'],
        ['Baizhi', FIXTURE_HERB, 'imp-1', 'G'.repeat(500)],
        ['Bound', '边界', 'x'.repeat(4095) + '\u{1F600}', 'TP53'],
      ],
    })
    const root = await dataRoot({ corrupt: { source: 'BATMAN-TCM', bytes: oversized } })
    const config = testConfig(root)
    const evidence = runNetworkPharmacologyScan(FIXTURE_HERB, config, new AbortController().signal)
    const batman = evidence.sources.find(scan => scan.source === 'BATMAN-TCM')
    expect(batman?.hasTargetColumn).toBe(true)
    expect(batman?.targetValues[0]).toBe('G'.repeat(500))
    const result = buildNetworkPharmacologyResult(evidence, config)
    expect(result.targetLevel.sources[0]?.sampleTargets[0]).toBe('G'.repeat(360))
    // The wide multibyte cell is cut at the matching bound and the scan still settles.
    const wide = runNetworkPharmacologyScan('边界', config, new AbortController().signal)
    expect(wide.sources.find(scan => scan.source === 'BATMAN-TCM')?.matchedRowCount).toBe(1)
  })

  it('reads stored-entry and inline-cell workbooks the same way', async () => {
    const stored = await dataRoot({ compression: 'store' })
    const inline = await dataRoot({ mode: 'inline' })
    for (const root of [stored, inline]) {
      const result = runResult(FIXTURE_HERB, root)
      expect(result.nameLevel.sources.find(hit => hit.source === 'BATMAN-TCM')).toMatchObject({ matched: true })
    }
  })

  it('carries an aborted caller signal out as cancellation', async () => {
    const root = await dataRoot()
    await expect(runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(root), AbortSignal.abort('cancelled')))
      .rejects.toMatchObject({ name: 'AbortError' })
  })

  it('matches through separator tokens and never by substring', async () => {
    const root = await dataRoot({ batmanTargets: true })
    const partial = runResult('白', root)
    expect(partial.nameLevel.sources.every(hit => !hit.matched)).toBe(true)
  })

  it('ignores worksheet columns beyond the protocol column bound', async () => {
    const wide = buildWorkbookBytes({
      name: 'Wide',
      rows: [
        ['n', ...Array.from({ length: 70 }, (_, index) => `c${String(index)}`)],
        [FIXTURE_HERB, ...Array.from({ length: 70 }, () => 'x')],
      ],
    })
    const root = await dataRoot({ corrupt: { source: 'TCMSP', bytes: wide } })
    const result = runResult(FIXTURE_HERB, root)
    expect(result.nameLevel.sources.find(hit => hit.source === 'TCMSP')).toMatchObject({ matched: true })
  })
})
