/**
 * Pins the phenotype dedup-snapshot manifest against the read-only Feishu
 * snapshots that ship in this repository.
 *
 * Every expectation is recomputed from `assets/taolu/phenotypes/data/*.json` at
 * run time; the committed projections (`assets/taolu/phenotypes/manifest.json`
 * and the client data module) are read back from disk so a stale projection
 * fails here. The generated module is imported directly — the client-face
 * coverage gate counts it only when a spec pulls it in.
 *
 * Facts pinned as constants are measurements of the snapshots, not choices of
 * the generator: the two sheet sizes (in `rows.length`, because the multi
 * sheet's declared `rowCount` disagrees with its actual rows), the grade
 * histogram, the null-header column lists, and one golden fingerprint of the
 * whole manifest.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PHENOTYPE_MANIFEST } from '../packages/client/ui-taolu-research/src/client/phenotype-manifest.generated.ts'
import {
  collectPhenotypeManifest, renderClientManifestModule, renderManifestJson,
} from './gen-phenotype-manifest.ts'

const root = resolve(import.meta.dirname, '..')
const SINGLE_PATH = join(root, 'assets', 'taolu', 'phenotypes', 'data', 'single.json')
const MULTI_PATH = join(root, 'assets', 'taolu', 'phenotypes', 'data', 'multi.json')
const MANIFEST_PATH = join(root, 'assets', 'taolu', 'phenotypes', 'manifest.json')
const CLIENT_MODULE_PATH = join(
  root, 'packages', 'client', 'ui-taolu-research', 'src', 'client', 'phenotype-manifest.generated.ts',
)

/** The snapshot capture both sheets were taken in, measured from the files. */
const CAPTURED_AT_UTC = '2026-09-15T14:06:05.2441664Z'

/** Phenotype rows per sheet: `rows.length` minus the header echo, measured. */
const SINGLE_COUNT = 273
const MULTI_COUNT = 210

/** Disease columns per sheet (meta columns and null-header columns excluded), measured. */
const SINGLE_DISEASES = 502
const MULTI_DISEASES = 267

/** Grade histogram of the single sheet, measured from the snapshot. */
const GRADE_COUNTS = { A: 37, B: 56, C: 63, D: 10, E: 85, empty: 22 } as const

/** Single-sheet rows marked tumor-only (`肿瘤专属表型` = 是), measured. */
const TUMOR_ONLY_COUNT = 13

/** Columns whose header cell is null; such a column never enters the dictionary. */
const SINGLE_NULL_HEADERS = [127, 156, 215, 242, 306, 337, 409, 412, 415, 420, 428, 434, 438, 440, 442, 452, 472, 516]
const MULTI_NULL_HEADERS = [10, 68, 79, 80, 103, 104, 105, 149, 156, 157, 159, 160, 187, 201, 241, 265]

/**
 * SHA-256 of the human-readable manifest text, measured from the committed
 * snapshots. A snapshot edit that does not regenerate the projections fails
 * here even when every structural assertion still holds.
 */
const GOLDEN_MANIFEST_SHA256 = '342ca175ee585bfd54ab4fd8c383828cae9f6f97323e64a856b643f99fa34678'

/** One raw snapshot sheet, as `data/*.json` parses. */
interface RawSheet {
  readonly capturedAtUtc: string
  readonly rowCount: number
  readonly headers: readonly (string | null)[]
  readonly rows: readonly { readonly row: number; readonly cells: Readonly<Record<string, string>> }[]
}

/** Read one raw snapshot sheet from disk. */
function rawSheet(path: string): RawSheet {
  return JSON.parse(readFileSync(path, 'utf8')) as RawSheet
}

describe('the committed phenotype snapshots', () => {
  it('declares a multi rowCount that disagrees with its rows, so counts come from rows.length', () => {
    const single = rawSheet(SINGLE_PATH)
    const multi = rawSheet(MULTI_PATH)

    expect(single.capturedAtUtc).toBe(CAPTURED_AT_UTC)
    expect(multi.capturedAtUtc).toBe(CAPTURED_AT_UTC)
    expect(single.rows).toHaveLength(274)
    expect(multi.rows).toHaveLength(211)
    // The pinned reason the manifest never trusts the declared count.
    expect(multi.rowCount).not.toBe(multi.rows.length)
    // Row 1 of each sheet echoes the header row and is not a phenotype.
    expect(single.rows[0]?.cells['1']).toBe(single.headers[0])
    expect(multi.rows[0]?.cells['1']).toBe(multi.headers[0])
  })
})

describe('collectPhenotypeManifest', () => {
  it('counts phenotypes by the rows the sheets actually carry', () => {
    const manifest = collectPhenotypeManifest(root)

    expect(manifest.meta).toEqual({
      capturedAtUtc: CAPTURED_AT_UTC,
      singleCount: SINGLE_COUNT,
      multiCount: MULTI_COUNT,
    })
    expect(manifest.single).toHaveLength(SINGLE_COUNT)
    expect(manifest.multi).toHaveLength(MULTI_COUNT)
    expect(manifest.diseases.single).toBeDefined()
    expect(Object.keys(manifest.diseases.single)).toHaveLength(SINGLE_DISEASES)
    expect(Object.keys(manifest.diseases.multi)).toHaveLength(MULTI_DISEASES)
  })

  it('pins the named single phenotype field by field', () => {
    const manifest = collectPhenotypeManifest(root)
    const named = manifest.single.find(entry => entry.name.includes('β-羟基丁酰化修饰'))
    if (named === undefined) throw new Error('β-羟基丁酰化修饰（β-hydroxybutyrylation） is missing')

    // The liver-cancer, colorectal-cancer, and Alzheimer columns (30, 65, 132)
    // carry a mark, and so do 197/256/312 — the `0` forbidden marks count as
    // done exactly like a √ or a registration number, value unrecorded.
    expect(named).toEqual({
      name: 'β-羟基丁酰化修饰（β-hydroxybutyrylation）',
      grade: 'A',
      tumorOnly: false,
      doneAt: [30, 65, 132, 197, 256, 312],
    })
  })

  it('pins a named multi phenotype with the multi trade-off: no grade, never tumor-only', () => {
    const manifest = collectPhenotypeManifest(root)
    const named = manifest.multi.find(entry => entry.name.includes('细胞增殖'))
    if (named === undefined) throw new Error('细胞增殖（cell proliferation) is missing')

    expect(named).toEqual({
      name: '细胞增殖（cell proliferation)',
      grade: null,
      tumorOnly: false,
      doneAt: [11, 22, 44, 47, 58, 60, 61, 71, 81],
    })
    // The multi snapshot carries no grade or tumor-only column at all, so the
    // whole sheet takes the null/false pair rather than inventing values.
    for (const entry of manifest.multi) {
      expect(entry.grade).toBeNull()
      expect(entry.tumorOnly).toBe(false)
    }
  })

  it('measures the single sheet into the pinned grade histogram and tumor-only count', () => {
    const manifest = collectPhenotypeManifest(root)
    const histogram: Record<string, number> = {}
    for (const entry of manifest.single) {
      const key = entry.grade ?? 'empty'
      histogram[key] = (histogram[key] ?? 0) + 1
    }

    expect(histogram).toEqual({ ...GRADE_COUNTS })
    expect(manifest.single.filter(entry => entry.tumorOnly)).toHaveLength(TUMOR_ONLY_COUNT)
  })

  it('keeps every null-header column out of both disease dictionaries', () => {
    const manifest = collectPhenotypeManifest(root)
    const single = rawSheet(SINGLE_PATH)
    const multi = rawSheet(MULTI_PATH)

    expect(single.headers.map((header, index) => header === null ? index + 1 : -1).filter(column => column > 0))
      .toEqual(SINGLE_NULL_HEADERS)
    expect(multi.headers.map((header, index) => header === null ? index + 1 : -1).filter(column => column > 0))
      .toEqual(MULTI_NULL_HEADERS)
    for (const column of SINGLE_NULL_HEADERS) {
      expect(Object.hasOwn(manifest.diseases.single, String(column)), `single column ${String(column)}`).toBe(false)
    }
    for (const column of MULTI_NULL_HEADERS) {
      expect(Object.hasOwn(manifest.diseases.multi, String(column)), `multi column ${String(column)}`).toBe(false)
    }
    // No phenotype marks a column the dictionary does not name.
    for (const entry of manifest.single) {
      for (const column of entry.doneAt) expect(Object.hasOwn(manifest.diseases.single, String(column))).toBe(true)
    }
    for (const entry of manifest.multi) {
      for (const column of entry.doneAt) expect(Object.hasOwn(manifest.diseases.multi, String(column))).toBe(true)
    }
  })

  it('keeps disease names verbatim and splits aliases on all three separators', () => {
    const manifest = collectPhenotypeManifest(root)

    // Comma (、) separators, grade prefix kept in the name, tumor heuristic on 癌.
    expect(manifest.diseases.single['30']).toEqual({
      name: 'G-肝癌、肝细胞癌',
      aliases: ['G-肝癌', '肝细胞癌'],
      tumor: true,
    })
    // A non-tumor column the heuristic must not flag.
    expect(manifest.diseases.single['132']).toEqual({
      name: 'A-阿兹海默症(阿尔兹海默症)、阿尔茨海默症、阿尔茨海默病、阿兹海默病、阿尔兹海默病',
      aliases: ['A-阿兹海默症(阿尔兹海默症)', '阿尔茨海默症', '阿尔茨海默病', '阿兹海默病', '阿尔兹海默病'],
      tumor: false,
    })
    // Backslash separator.
    expect(manifest.diseases.single['42']).toEqual({
      name: 'J-急性髓系白血病、急性髓系白血病干细胞\\急性髓细胞样白血病、急性髓细胞性白血病',
      aliases: ['J-急性髓系白血病', '急性髓系白血病干细胞', '急性髓细胞样白血病', '急性髓细胞性白血病'],
      tumor: true,
    })
    // Slash separator, and the single-sheet/multi-sheet column namespaces are
    // independent: column 10 is a disease in one sheet and a null header in
    // the other.
    expect(manifest.diseases.single['292']).toEqual({
      name: 'S-声带/声带瘢痕/声带损伤',
      aliases: ['S-声带', '声带瘢痕', '声带损伤'],
      tumor: false,
    })
    expect(manifest.diseases.multi['2']).toEqual({
      name: 'B-瘢痕疙瘩',
      aliases: ['B-瘢痕疙瘩'],
      tumor: false,
    })
  })
})

describe('the committed projections of the phenotype manifest', () => {
  it('serves the browser data plane the same manifest as the snapshots', () => {
    expect(PHENOTYPE_MANIFEST).toEqual(collectPhenotypeManifest(root))
  })

  it('commits a manifest.json that parses back to the recomputed manifest', () => {
    const committed: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))

    expect(committed).toEqual(collectPhenotypeManifest(root))
  })

  it('re-reads and re-serializes both projections twice into identical bytes', () => {
    const first = renderManifestJson(collectPhenotypeManifest(root))
    const second = renderManifestJson(collectPhenotypeManifest(root))
    const moduleFirst = renderClientManifestModule(collectPhenotypeManifest(root))
    const moduleSecond = renderClientManifestModule(collectPhenotypeManifest(root))

    expect(second).toBe(first)
    expect(moduleSecond).toBe(moduleFirst)
    expect(readFileSync(MANIFEST_PATH, 'utf8')).toBe(first)
    expect(readFileSync(CLIENT_MODULE_PATH, 'utf8')).toBe(moduleFirst)
  })

  it('pins the whole manifest to one golden fingerprint', () => {
    const text = renderManifestJson(collectPhenotypeManifest(root))

    expect(createHash('sha256').update(text).digest('hex')).toBe(GOLDEN_MANIFEST_SHA256)
  })
})
