/**
 * The golden fixture: the archived kernel's real output for GSE31210 (246
 * samples, 2 groups), used as the input source of the migrated parser.
 *
 * `GSE31210_golden_mapping.json` is a verbatim copy of the archived
 * `GSE31210_sample_mapping.json`. The matrix lines the parser consumes are
 * reconstructed from it: each `!Sample_characteristics_ch1` row is one
 * fixture key rendered as `key: value` per sample, in fixture key order,
 * which is the exact information the parser reads. No characteristics key in
 * this fixture contains a colon, so the reconstruction round-trips losslessly
 * — a mismatch would fail the golden comparison, not silently pass it.
 */

import { readFileSync } from 'node:fs'

/** One sample record as the archived output stores it. */
interface GoldenSample {
  group: string
  role: string
  characteristics: Record<string, string>
  title: string
  source_name: string
}

/** The archived output document. */
export interface GoldenMapping {
  gse_id: string
  total_samples: number
  grouping_key: string
  groups: Record<string, { count: number; role: string }>
  samples: Record<string, GoldenSample>
}

/**
 * Load the golden fixture document.
 * @returns the parsed archived output.
 */
export function loadGolden(): GoldenMapping {
  return JSON.parse(readFileSync(new URL('./GSE31210_golden_mapping.json', import.meta.url), 'utf8')) as GoldenMapping
}

/**
 * Reconstruct the series-matrix metadata lines the archived output was parsed
 * from: accession, title, and source rows, then one characteristics row per
 * fixture key, then the table marker that ends the metadata section.
 * @returns the metadata lines, in matrix order.
 */
export function goldenMatrixLines(): string[] {
  const golden = loadGolden()
  const gsmIds = Object.keys(golden.samples)
  const first = golden.samples[gsmIds[0] as string]
  if (first === undefined) throw new Error('the golden fixture carries no samples')
  const lines: string[] = [
    `!Series_geo_accession\t"${golden.gse_id}"`,
    `!Sample_geo_accession\t${gsmIds.map(id => `"${id}"`).join('\t')}`,
    `!Sample_title\t${gsmIds.map(id => `"${golden.samples[id]?.title ?? ''}"`).join('\t')}`,
    `!Sample_source_name_ch1\t${gsmIds.map(id => `"${golden.samples[id]?.source_name ?? ''}"`).join('\t')}`,
  ]
  for (const key of Object.keys(first.characteristics)) {
    lines.push(`!Sample_characteristics_ch1\t${
      gsmIds.map(id => `"${key}: ${golden.samples[id]?.characteristics[key] ?? ''}"`).join('\t')
    }`)
  }
  lines.push('!series_matrix_table_begin')
  return lines
}
