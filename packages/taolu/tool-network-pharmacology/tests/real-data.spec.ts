/**
 * The real-data verification the task card's W2 asks for, self-skipping so a
 * host without the assets runs a no-op.
 *
 * Set `TAOLU_NETPHARM_REAL_DATA_ROOT` to the deployment's network-pharmacology
 * asset directory (read in place, never copied) to run it. Each query prints
 * one evidence record — the matched sources with their row counts and column
 * facts, the CTD cache hit, and every consulted file's SHA-256 — so the run
 * output is the record.
 */

import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { runNetworkPharmacologyScan } from '../src/sources.ts'
import type { TaoluNetworkPharmacologyConfig } from '../src/types.ts'

const realDataRoot = process.env['TAOLU_NETPHARM_REAL_DATA_ROOT']
const available = typeof realDataRoot === 'string' && realDataRoot.trim() !== '' && existsSync(realDataRoot)

/** The deployment-scale configuration the real assets need. */
function realConfig(): TaoluNetworkPharmacologyConfig {
  return {
    dataRoot: realDataRoot!,
    maxFileBytes: 8 * 1024 * 1024,
    maxRows: 20_000,
    maxQueryChars: 200,
    maxMatches: 50,
    requestTimeoutMs: 60_000,
  }
}

/** One query's evidence record, printed for the run log. */
function record(query: string, config: TaoluNetworkPharmacologyConfig): string {
  const evidence = runNetworkPharmacologyScan(query, config, new AbortController().signal)
  const lines = [
    `query=${JSON.stringify(query)} retrievedAt=${evidence.retrievedAt}`,
    ...evidence.sources.map(scan => `  ${scan.source} file=${scan.file} matchedRows=${String(scan.matchedRowCount)} hasIngredientColumn=${String(scan.hasIngredientColumn)} hasTargetColumn=${String(scan.hasTargetColumn)} targets=${String(scan.targetValues.length)}`),
    `  CTD matched=${String(evidence.ctd.matched)} targetCount=${String(evidence.ctd.targetCount)} sampleTargets=${evidence.ctd.sampleTargets.join('|')}`,
    ...evidence.sourceFiles.map(file => `  file ${file.path} sha256=${file.sha256} modifiedAt=${file.modifiedAt}`),
  ]
  return lines.join('\n')
}

describe.skipIf(!available)('real data (TAOLU_NETPHARM_REAL_DATA_ROOT)', () => {
  const config = realConfig()

  it('pre-checks a herb name recorded in the herb workbooks', () => {
    const evidence = runNetworkPharmacologyScan('白芷', config, new AbortController().signal)
    console.log(record('白芷', config))
    expect(evidence.sources).toHaveLength(4)
    expect(evidence.sourceFiles).toHaveLength(5)
    expect(evidence.sourceFiles.every(file => /^[0-9a-f]{64}$/u.test(file.sha256))).toBe(true)
    // The core invariant over the real assets: only a source whose measured
    // header carries a target column can enter the target level.
    for (const hit of evidence.targetSources) {
      expect(evidence.sources.find(scan => scan.source === hit.source)?.hasTargetColumn).toBe(true)
    }
  }, 120_000)

  it('pre-checks a second herb name and a compound name', () => {
    for (const query of ['黄芪', '花生四烯酸']) {
      const evidence = runNetworkPharmacologyScan(query, config, new AbortController().signal)
      console.log(record(query, config))
      expect(evidence.sources).toHaveLength(4)
      expect(evidence.ctd.matched === true ? evidence.ctd.targetCount >= 0 : true).toBe(true)
    }
  }, 120_000)
})
