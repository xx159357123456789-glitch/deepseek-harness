/**
 * Generate the phenotype dedup manifest from the read-only Feishu snapshots in
 * `assets/taolu/phenotypes/data/`, so the browser's screening workbench never
 * bundles the two-megabyte raw sheets.
 *
 * Snapshot format, measured from the committed files: row 1 of `rows` echoes
 * the header row and is not a phenotype; a row's `cells` are keyed by the
 * string form of the 1-based column number; the single sheet carries meta
 * columns 2-4 (修正状态 / 推荐等级 / 肿瘤专属表型) before the disease columns
 * start at column 5, while the multi sheet starts disease columns at column 2;
 * a column whose header cell is null names no disease and never enters the
 * dictionary. A disease cell that is non-empty — √, √√, a registration number,
 * an `&`-joined list, or the forbidden mark 0 — means the phenotype is already
 * done (or forbidden) in that direction; the manifest records the column
 * numbers only, never the marks themselves. Counts come from `rows.length`:
 * the multi sheet's declared `rowCount` (213) disagrees with its actual rows
 * (211), so the declared count is never trusted.
 *
 * The multi sheet carries no grade or tumor-only column, so every multi entry
 * is pinned to `grade: null` / `tumorOnly: false`: the snapshot simply does
 * not carry that pre-screen metadata, and inventing it would misstate the
 * source.
 *
 * Disease column numbers are an independent namespace per sheet — column 10
 * is a real disease in the single sheet and a null header in the multi sheet —
 * so the dictionary ships as two maps, `diseases.single` and `diseases.multi`,
 * each keyed by the string form of the column number.
 *
 * A disease's `tumor` flag is a keyword heuristic over the header text
 * (癌/瘤/白血病/淋巴瘤/肉瘤/黑色素瘤), nothing more: it exists so the
 * workbench can decide whether a direction is a tumor direction without
 * hand-maintaining a list, and it can misjudge a disease whose name carries
 * none of the keywords (or carries one incidentally). The Feishu sheet stays
 * the authority.
 *
 * One run writes both projections of the same read:
 * `assets/taolu/phenotypes/manifest.json` for human review, and the client
 * package's generated data module for the browser half. Zero dependencies:
 * `node:fs` alone reads the snapshots.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** Repository-relative path of the single-phenotype snapshot. */
const SINGLE_FILE = 'assets/taolu/phenotypes/data/single.json'
/** Repository-relative path of the multi-phenotype snapshot. */
const MULTI_FILE = 'assets/taolu/phenotypes/data/multi.json'
/** Repository-relative path of the human-readable manifest. */
const MANIFEST_FILE = 'assets/taolu/phenotypes/manifest.json'
/** Repository-relative path of the client data module. */
const CLIENT_MODULE_FILE = 'packages/client/ui-taolu-research/src/client/phenotype-manifest.generated.ts'

/** Header keywords that mark a disease column as a tumor direction. */
const TUMOR_KEYWORDS = ['癌', '瘤', '白血病', '淋巴瘤', '肉瘤', '黑色素瘤']

/** Alias separators the sheets mix: 、, /, and \. */
const ALIAS_SEPARATOR = /[、/\\]/

/** One snapshot sheet, as `data/*.json` parses. */
interface RawSheet {
  readonly capturedAtUtc: string
  readonly headers: readonly (string | null)[]
  readonly rows: readonly RawRow[]
}

/** One snapshot row: the row number and the sparse non-empty cells by column. */
interface RawRow {
  readonly row: number
  readonly cells: Readonly<Record<string, string>>
}

/** One disease direction of one sheet. */
export interface PhenotypeDisease {
  /** The header text verbatim, grade letter prefix included where present. */
  readonly name: string
  /** The name split on the three alias separators, trimmed, non-empty. */
  readonly aliases: readonly string[]
  /** Whether the header names a tumor direction, by the keyword heuristic. */
  readonly tumor: boolean
}

/** One recommendable phenotype row of one sheet. */
export interface PhenotypeEntry {
  /** The phenotype name, edge whitespace trimmed. */
  readonly name: string
  /** The single sheet's recommendation grade; always `null` on the multi sheet. */
  readonly grade: 'A' | 'B' | 'C' | 'D' | 'E' | null
  /** Whether the row is marked tumor-only; always `false` on the multi sheet. */
  readonly tumorOnly: boolean
  /** Disease columns (this sheet's namespace) already done or forbidden, ascending. */
  readonly doneAt: readonly number[]
}

/** The whole manifest the two projections carry. */
export interface PhenotypeManifest {
  /** Capture time and the per-sheet phenotype counts. */
  readonly meta: {
    /** The snapshot capture both sheets were taken in. */
    readonly capturedAtUtc: string
    /** Single-sheet phenotype rows. */
    readonly singleCount: number
    /** Multi-sheet phenotype rows. */
    readonly multiCount: number
  }
  /** Disease dictionaries, one per sheet, keyed by the string column number. */
  readonly diseases: {
    readonly single: Readonly<Record<string, PhenotypeDisease>>
    readonly multi: Readonly<Record<string, PhenotypeDisease>>
  }
  /** The single sheet's phenotype rows, in sheet order. */
  readonly single: readonly PhenotypeEntry[]
  /** The multi sheet's phenotype rows, in sheet order. */
  readonly multi: readonly PhenotypeEntry[]
}

/** Absolute path of one repository-relative `/`-separated path. */
function absolute(root: string, path: string): string {
  return join(root, ...path.split('/'))
}

/** Read one snapshot sheet from disk. */
function readSheet(root: string, path: string): RawSheet {
  return JSON.parse(readFileSync(absolute(root, path), 'utf8')) as RawSheet
}

/**
 * Read one sheet into its disease dictionary and its phenotype entries.
 * @param sheet - the raw snapshot sheet.
 * @param metaColumns - how many leading columns precede the disease columns.
 * @param withMeta - whether the sheet carries the grade and tumor-only columns.
 * @returns the dictionary keyed by string column number, and the row entries.
 */
function collectSheet(sheet: RawSheet, metaColumns: number, withMeta: boolean): {
  diseases: Record<string, PhenotypeDisease>
  entries: PhenotypeEntry[]
} {
  const diseases: Record<string, PhenotypeDisease> = {}
  const diseaseColumns: number[] = []
  for (const [index, header] of sheet.headers.entries()) {
    const column = index + 1
    if (column <= metaColumns || header === null) continue
    diseaseColumns.push(column)
    diseases[String(column)] = {
      name: header,
      aliases: header.split(ALIAS_SEPARATOR).map(alias => alias.trim()).filter(alias => alias !== ''),
      tumor: TUMOR_KEYWORDS.some(keyword => header.includes(keyword)),
    }
  }
  const entries: PhenotypeEntry[] = []
  for (const row of sheet.rows) {
    // Row 1 echoes the header row; it is not a phenotype.
    if (row.row === 1) continue
    const name = (row.cells['1'] ?? '').trim()
    const grade = withMeta ? (row.cells['3'] ?? '').trim() : ''
    const doneAt = diseaseColumns.filter(column => (row.cells[String(column)] ?? '').trim() !== '')
    entries.push({
      name,
      grade: withMeta && grade !== '' ? grade as PhenotypeEntry['grade'] : null,
      tumorOnly: withMeta && (row.cells['4'] ?? '').trim() !== '',
      doneAt,
    })
  }
  return { diseases, entries }
}

/**
 * Read both snapshots into the manifest. Each call re-reads from disk; nothing
 * is cached between calls, so two calls are a real freshness check.
 * @param root - repository root to scan.
 * @returns the collected manifest.
 */
export function collectPhenotypeManifest(root: string): PhenotypeManifest {
  const single = collectSheet(readSheet(root, SINGLE_FILE), 4, true)
  const multi = collectSheet(readSheet(root, MULTI_FILE), 1, false)
  return {
    meta: {
      capturedAtUtc: readSheet(root, SINGLE_FILE).capturedAtUtc,
      singleCount: single.entries.length,
      multiCount: multi.entries.length,
    },
    diseases: { single: single.diseases, multi: multi.diseases },
    single: single.entries,
    multi: multi.entries,
  }
}

/**
 * Render the human-readable manifest.
 * @param manifest - the collected manifest.
 * @returns the `manifest.json` text, ending in one newline.
 */
export function renderManifestJson(manifest: PhenotypeManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

/** Render one value as a single-quoted TypeScript string literal. */
function quote(value: string): string {
  return `'${value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029')}'`
}

/** Render one disease entry as a single-line TypeScript object literal. */
function diseaseLiteral(disease: PhenotypeDisease): string {
  return `{ name: ${quote(disease.name)}, aliases: [${disease.aliases.map(quote).join(', ')}], tumor: ${String(disease.tumor)} }`
}

/** Render one phenotype entry as a single-line TypeScript object literal. */
function entryLiteral(entry: PhenotypeEntry): string {
  const grade = entry.grade === null ? 'null' : quote(entry.grade)
  return `{ name: ${quote(entry.name)}, grade: ${grade}, tumorOnly: ${String(entry.tumorOnly)}, doneAt: [${entry.doneAt.join(', ')}] }`
}

/** Render one disease dictionary, one line per column, keys ascending numerically. */
function diseaseDictionaryLiteral(diseases: Readonly<Record<string, PhenotypeDisease>>, indent: string): string[] {
  return Object.entries(diseases)
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([column, disease]) => `${indent}${quote(column)}: ${diseaseLiteral(disease)},`)
}

/**
 * Render the client data module the screening workbench imports.
 * @param manifest - the collected manifest.
 * @returns the generated TypeScript source, ending in one newline.
 */
export function renderClientManifestModule(manifest: PhenotypeManifest): string {
  const lines = [
    '/**',
    ' * Generated phenotype dedup manifest — do not edit by hand; run',
    ' * `pnpm exec tsx scripts/gen-phenotype-manifest.ts` to regenerate.',
    ' *',
    ' * The screening-relevant read of the Feishu dedup snapshots in',
    ' * `assets/taolu/phenotypes/data/`: the per-sheet disease dictionaries, and',
    ' * each phenotype\'s grade, tumor-only mark, and the disease columns already',
    ' * done or forbidden (marks themselves are never carried: a √, a',
    ' * registration number, and the forbidden 0 all read as done). The multi',
    ' * sheet\'s snapshot carries no grade or tumor-only column, so its entries',
    ' * are pinned to `grade: null` / `tumorOnly: false` rather than inventing',
    ' * pre-screen metadata the source does not hold. A disease\'s `tumor` flag',
    ' * is a keyword heuristic over the header text (癌/瘤/白血病/淋巴瘤/肉瘤/',
    ' * 黑色素瘤), not a curated list; the Feishu sheet stays the authority.',
    ' * Data only — the module carries no client imports, so the page costs one',
    ' * import and no request.',
    ' *',
    ' * @module @deepseek-ai/dsh-client-ui-taolu-research/client/phenotype-manifest.generated',
    ' */',
    '',
    '/** One disease direction of one sheet. */',
    'export interface PhenotypeDisease {',
    '  /** The header text verbatim, grade letter prefix included where present. */',
    '  readonly name: string',
    '  /** The name split on the three alias separators (、, /, \\), trimmed, non-empty. */',
    '  readonly aliases: readonly string[]',
    '  /** Whether the header names a tumor direction, by the keyword heuristic. */',
    '  readonly tumor: boolean',
    '}',
    '',
    '/** One recommendable phenotype row of one sheet. */',
    'export interface PhenotypeEntry {',
    '  /** The phenotype name, edge whitespace trimmed. */',
    '  readonly name: string',
    '  /** The single sheet\'s recommendation grade; always `null` on the multi sheet. */',
    "  readonly grade: 'A' | 'B' | 'C' | 'D' | 'E' | null",
    '  /** Whether the row is marked tumor-only; always `false` on the multi sheet. */',
    '  readonly tumorOnly: boolean',
    '  /** Disease columns (this sheet\'s namespace) already done or forbidden, ascending. */',
    '  readonly doneAt: readonly number[]',
    '}',
    '',
    '/** The whole screening manifest. */',
    'export interface PhenotypeManifest {',
    '  /** Capture time and the per-sheet phenotype counts. */',
    '  readonly meta: {',
    '    /** The snapshot capture both sheets were taken in. */',
    '    readonly capturedAtUtc: string',
    '    /** Single-sheet phenotype rows. */',
    '    readonly singleCount: number',
    '    /** Multi-sheet phenotype rows. */',
    '    readonly multiCount: number',
    '  }',
    '  /** Disease dictionaries, one per sheet, keyed by the string column number. */',
    '  readonly diseases: {',
    '    readonly single: Readonly<Record<string, PhenotypeDisease>>',
    '    readonly multi: Readonly<Record<string, PhenotypeDisease>>',
    '  }',
    '  /** The single sheet\'s phenotype rows, in sheet order. */',
    '  readonly single: readonly PhenotypeEntry[]',
    '  /** The multi sheet\'s phenotype rows, in sheet order. */',
    '  readonly multi: readonly PhenotypeEntry[]',
    '}',
    '',
    '/** Every recommendable phenotype of the dedup snapshot, per sheet. */',
    'export const PHENOTYPE_MANIFEST: PhenotypeManifest = {',
    `  meta: { capturedAtUtc: ${quote(manifest.meta.capturedAtUtc)}, singleCount: ${String(manifest.meta.singleCount)}, multiCount: ${String(manifest.meta.multiCount)} },`,
    '  diseases: {',
    '    single: {',
    ...diseaseDictionaryLiteral(manifest.diseases.single, '      '),
    '    },',
    '    multi: {',
    ...diseaseDictionaryLiteral(manifest.diseases.multi, '      '),
    '    },',
    '  },',
    '  single: [',
    ...manifest.single.map(entry => `    ${entryLiteral(entry)},`),
    '  ],',
    '  multi: [',
    ...manifest.multi.map(entry => `    ${entryLiteral(entry)},`),
    '  ],',
    '}',
    '',
  ]
  return lines.join('\n')
}

/**
 * CLI entry: rewrite both projections of the manifest.
 * @returns nothing; the two artifacts are written to disk.
 */
export function main(): void {
  const root = resolve(import.meta.dirname, '..')
  const manifest = collectPhenotypeManifest(root)
  for (const [path, content] of [
    [MANIFEST_FILE, renderManifestJson(manifest)],
    [CLIENT_MODULE_FILE, renderClientManifestModule(manifest)],
  ] as const) {
    const destination = absolute(root, path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, content)
    console.log(`gen-phenotype-manifest: wrote ${path} (${String(manifest.meta.singleCount)} single, ${String(manifest.meta.multiCount)} multi).`)
  }
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) main()
