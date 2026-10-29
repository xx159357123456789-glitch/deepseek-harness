/**
 * Generate the MIMIC page's ICD picker manifest from the deployment's ICD code
 * list, so the browser's structured criteria builder never bundles the raw
 * knowledge file.
 *
 * The source is the deployment's own `icd_codes.json` — the same file the
 * `taolu_mimic_cohort_feasibility` tool hashes into its provenance — read from
 * the path named on the command line or by `TAOLU_MIMIC_ICD_CODES_PATH`. The
 * repository deliberately holds no copy: the tool reads its knowledge base in
 * place, and a second committed copy would drift from the file the run
 * actually hashed. The generated module is a presentation distillation; the
 * source file stays the authority.
 *
 * Source format, measured from the deployment file: an array of
 * `{ disease_name, icd_codes: [{ code, description?, descriptionEn? }] }`,
 * where `code` is a string for dotted and ICD-10 forms but a bare integer for
 * the no-dot ICD-9 form. Codes mix ICD-9 (purely numeric-with-dots, e.g.
 * `162.9`, or bare integers like `1514`) and ICD-10 (letter-led, e.g.
 * `C34.90`); the list carries no system marker, so the distiller applies the
 * letter heuristic — a code containing a letter is ICD-10, otherwise ICD-9 —
 * which is also how the tool's contract expects `system` to map to
 * `icd_version` 9/10. Entries with no usable code are skipped rather than
 * guessed.
 *
 * One run writes one artifact: the client package's generated data module.
 * Zero dependencies: `node:fs` alone reads the source.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

/** Repository-relative path of the client data module. */
const CLIENT_MODULE_FILE = 'packages/client/ui-taolu-research/src/client/mimic-icd-manifest.generated.ts'

/** One ICD code entry as the source JSON carries it. */
interface RawCode {
  readonly code?: unknown
  readonly description?: unknown
  readonly descriptionEn?: unknown
}
/** One disease entry as the source JSON carries it. */
interface RawDisease {
  readonly disease_name?: unknown
  readonly icd_codes?: unknown
}

/** One distilled code: the tool contract's `system` plus a display label. */
export interface MimicIcdCode {
  /** The code exactly as the source carries it, dot notation kept. */
  readonly code: string
  /** `icd10` when the code carries a letter, `icd9` otherwise. */
  readonly system: 'icd9' | 'icd10'
  /** The Chinese description, falling back to the English one, then the code. */
  readonly label: string
  /** The version word the tool contract carries for provenance. */
  readonly version: 'ICD-9' | 'ICD-10'
}

/** One disease of the picker: its display name and its distilled codes. */
export interface MimicIcdEntry {
  /** The disease name verbatim from the source. */
  readonly name: string
  /** The disease's codes, in source order. */
  readonly codes: readonly MimicIcdCode[]
}

/** The whole picker manifest. */
export interface MimicIcdManifest {
  /** Provenance of the generation run. */
  readonly meta: {
    /** Base name of the source file read. */
    readonly sourceFile: string
    /** ISO-8601 generation time. */
    readonly generatedAtUtc: string
    /** Diseases carried. */
    readonly diseaseCount: number
    /** Code entries carried across all diseases. */
    readonly codeEntryCount: number
  }
  /** The diseases, sorted by name so two runs of one source agree. */
  readonly entries: readonly MimicIcdEntry[]
}

/**
 * Infer the code system the tool contract expects for one code: a letter makes
 * it ICD-10, an all digit-and-dot code is ICD-9.
 * @param code - the code as the source carries it.
 * @returns the system word.
 */
export function inferCodeSystem(code: string): 'icd9' | 'icd10' {
  return /[A-Za-z]/u.test(code) ? 'icd10' : 'icd9'
}

/**
 * Distill one raw code entry, or skip it.
 *
 * The source mixes string codes (`"162.9"`, `"C34.90"`) with bare integer
 * codes (`1514` — the no-dot ICD-9 form MIMIC-IV itself stores). An integer
 * stringifies losslessly, so it is accepted as-is; anything else without a
 * usable code is skipped.
 * @param raw - the source code entry.
 * @returns the distilled code, or `undefined` for an entry without a usable code.
 */
function distillCode(raw: RawCode): MimicIcdCode | undefined {
  const code = typeof raw.code === 'string'
    ? raw.code.trim()
    : typeof raw.code === 'number' && Number.isSafeInteger(raw.code)
      ? String(raw.code)
      : ''
  if (code === '') return undefined
  const system = inferCodeSystem(code)
  const zh = typeof raw.description === 'string' ? raw.description.trim() : ''
  const en = typeof raw.descriptionEn === 'string' ? raw.descriptionEn.trim() : ''
  return { code, system, label: zh !== '' ? zh : en !== '' ? en : code, version: system === 'icd10' ? 'ICD-10' : 'ICD-9' }
}

/**
 * Distill the parsed source array into the picker manifest.
 * @param diseases - the parsed source array.
 * @param sourceFile - the source file's base name, for provenance.
 * @param generatedAt - the generation time.
 * @returns the manifest, diseases sorted by name.
 * @throws when the source is not an array of disease entries.
 */
export function distillIcdManifest(diseases: readonly RawDisease[], sourceFile: string, generatedAt: Date): MimicIcdManifest {
  const entries: MimicIcdEntry[] = []
  let codeEntryCount = 0
  for (const disease of diseases) {
    if (typeof disease.disease_name !== 'string' || disease.disease_name.trim() === '') continue
    if (!Array.isArray(disease.icd_codes)) continue
    const codes = disease.icd_codes
      .map(raw => distillCode(raw === null || typeof raw !== 'object' ? {} : raw as RawCode))
      .filter((code): code is MimicIcdCode => code !== undefined)
    if (codes.length === 0) continue
    codeEntryCount += codes.length
    entries.push({ name: disease.disease_name.trim(), codes })
  }
  entries.sort((left, right) => left.name.localeCompare(right.name, 'zh'))
  return {
    meta: { sourceFile, generatedAtUtc: generatedAt.toISOString(), diseaseCount: entries.length, codeEntryCount },
    entries,
  }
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

/** Render one code entry as a single-line TypeScript object literal. */
function codeLiteral(code: MimicIcdCode): string {
  return `{ code: ${quote(code.code)}, system: '${code.system}', label: ${quote(code.label)}, version: '${code.version}' }`
}

/**
 * Render the client data module the MIMIC workspace imports.
 * @param manifest - the distilled manifest.
 * @returns the generated TypeScript source, ending in one newline.
 */
export function renderClientManifestModule(manifest: MimicIcdManifest): string {
  const lines = [
    '/**',
    ' * Generated MIMIC ICD picker manifest — do not edit by hand; run',
    ' * `pnpm exec tsx scripts/gen-mimic-icd-manifest.ts` to regenerate.',
    ' *',
    ' * The presentation distillation of the deployment\'s ICD code list (the',
    ' * same file the MIMIC tool hashes into its provenance). The list mixes',
    ' * ICD-9 and ICD-10 codes without a system marker, so `system` is the',
    ' * letter heuristic: a code with a letter is ICD-10, an all digit-and-dot',
    ' * code is ICD-9. Data only — the module carries no client imports, so',
    ' * the page costs one import and no request.',
    ' *',
    ' * @module @deepseek-ai/dsh-client-ui-taolu-research/client/mimic-icd-manifest.generated',
    ' */',
    '',
    '/** One distilled ICD code of the picker. */',
    'export interface MimicIcdCode {',
    '  /** The code exactly as the source carries it, dot notation kept. */',
    '  readonly code: string',
    "  /** `icd10` when the code carries a letter, `icd9` otherwise. */",
    "  readonly system: 'icd9' | 'icd10'",
    '  /** The Chinese description, falling back to the English one, then the code. */',
    '  readonly label: string',
    '  /** The version word carried for provenance. */',
    "  readonly version: 'ICD-9' | 'ICD-10'",
    '}',
    '',
    '/** One disease of the picker. */',
    'export interface MimicIcdEntry {',
    '  /** The disease name verbatim from the source. */',
    '  readonly name: string',
    '  /** The disease\'s codes, in source order. */',
    '  readonly codes: readonly MimicIcdCode[]',
    '}',
    '',
    '/** The whole picker manifest. */',
    'export interface MimicIcdManifest {',
    '  /** Provenance of the generation run. */',
    '  readonly meta: {',
    '    /** Base name of the source file read. */',
    '    readonly sourceFile: string',
    '    /** ISO-8601 generation time. */',
    '    readonly generatedAtUtc: string',
    '    /** Diseases carried. */',
    '    readonly diseaseCount: number',
    '    /** Code entries carried across all diseases. */',
    '    readonly codeEntryCount: number',
    '  }',
    '  /** The diseases, sorted by name. */',
    '  readonly entries: readonly MimicIcdEntry[]',
    '}',
    '',
    '/** Every disease of the deployment ICD list, distilled for the picker. */',
    'export const MIMIC_ICD_MANIFEST: MimicIcdManifest = {',
    `  meta: { sourceFile: ${quote(manifest.meta.sourceFile)}, generatedAtUtc: ${quote(manifest.meta.generatedAtUtc)}, diseaseCount: ${String(manifest.meta.diseaseCount)}, codeEntryCount: ${String(manifest.meta.codeEntryCount)} },`,
    '  entries: [',
    ...manifest.entries.map(entry => `    { name: ${quote(entry.name)}, codes: [${entry.codes.map(codeLiteral).join(', ')}] },`),
    '  ],',
    '}',
    '',
  ]
  return lines.join('\n')
}

/**
 * CLI entry: distill the deployment ICD list into the client data module.
 * @returns nothing; the artifact is written to disk.
 */
export function main(): void {
  const sourcePath = process.argv[2] ?? process.env.TAOLU_MIMIC_ICD_CODES_PATH
  if (sourcePath === undefined || sourcePath.trim() === '') {
    console.error('gen-mimic-icd-manifest: pass the icd_codes.json path as argv or TAOLU_MIMIC_ICD_CODES_PATH.')
    process.exitCode = 1
    return
  }
  const raw: unknown = JSON.parse(readFileSync(sourcePath, 'utf8'))
  if (!Array.isArray(raw)) {
    console.error(`gen-mimic-icd-manifest: ${sourcePath} is not an array of disease entries.`)
    process.exitCode = 1
    return
  }
  const manifest = distillIcdManifest(raw as readonly RawDisease[], basename(sourcePath), new Date())
  const destination = join(resolve(import.meta.dirname, '..'), ...CLIENT_MODULE_FILE.split('/'))
  writeFileSync(destination, renderClientManifestModule(manifest))
  console.log(`gen-mimic-icd-manifest: wrote ${CLIENT_MODULE_FILE} (${String(manifest.meta.diseaseCount)} diseases, ${String(manifest.meta.codeEntryCount)} codes).`)
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) main()
