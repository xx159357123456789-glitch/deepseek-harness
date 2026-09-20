/**
 * In-place reading of the declared TCGA clinical data root.
 *
 * The declared directory is read on every call and never cached: the source's
 * module-level `rowCache` is deliberately not carried over, because a cached
 * directory listing or row count would answer from the last call's file
 * system instead of the current one. Nothing is copied — the reader stats and
 * parses the workbooks where they are declared, and the absolute root path
 * stays out of every value the caller receives (locators are relative).
 *
 * Every failure carries one of the stable source codes: `SOURCE_MISSING` for
 * a root or subdirectory that does not exist or cannot be read, and
 * `SOURCE_INVALID` for a subdirectory without a usable `.xlsx` file and for a
 * matched file that cannot be read once listed.
 * @module @deepseek-ai/dsh-tool-tcga/reader
 */

import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import readXlsxFile from 'read-excel-file/node'
import type { SheetData } from 'read-excel-file/node'
import { CLINICAL_FILE_EXTENSION } from './constants.ts'
import { TaoluTcgaError } from './errors.ts'

/** One discovered clinical subdirectory and its `.xlsx` files, in list order. */
export interface ClinicalDirectory {
  /** The subdirectory's own name (not a path). */
  name: string
  /** The subdirectory's `.xlsx` file names, in directory order. */
  files: string[]
}

/**
 * Why one filesystem access could not name its subject.
 * @param error - the error the filesystem call threw.
 * @returns the reason text appended to a stable source message.
 */
function sourceFailureReason(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  /* v8 ignore next -- every error readdirSync/statSync reaches this reader with names its
     subject ENOENT; any other code is platform-specific and named by the fallback */
  return code === 'ENOENT' ? 'does not exist' : `cannot be read (${code ?? String(error)})`
}

/**
 * Discover the declared data root's first subdirectory and its clinical
 * workbooks (source :284-290): the first entry `readdirSync` reports as a
 * directory, then that subdirectory's `.xlsx` files in directory order.
 * @param dataDir - the declared clinical data root.
 * @returns the subdirectory name and its `.xlsx` file names.
 * @throws {TaoluTcgaError} `SOURCE_MISSING` when the root cannot be listed or
 * holds no subdirectory, `SOURCE_INVALID` when the subdirectory holds no
 * `.xlsx` file.
 */
export function readClinicalDirectory(dataDir: string): ClinicalDirectory {
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(dataDir, { withFileTypes: true })
  } catch (error: unknown) {
    throw new TaoluTcgaError('SOURCE_MISSING', `the declared TCGA data root ${sourceFailureReason(error)}: ${JSON.stringify(dataDir)}`)
  }
  const clinical = entries.find(entry => entry.isDirectory())
  if (clinical === undefined) {
    throw new TaoluTcgaError('SOURCE_MISSING', 'the declared TCGA data root holds no clinical subdirectory')
  }
  let files: string[]
  try {
    files = readdirSyncEntries(dataDir, clinical.name)
  } catch (error: unknown) {
    /* v8 ignore next 3 -- the entry was reported as a directory by the listing one statement
       earlier; failing this very next readdir needs the directory to vanish between two
       adjacent synchronous calls, which no filesystem state can arrange mid-call */
    throw new TaoluTcgaError('SOURCE_MISSING', `the declared TCGA clinical subdirectory ${sourceFailureReason(error)}: ${clinical.name}`)
  }
  const workbooks = files.filter(name => name.endsWith(CLINICAL_FILE_EXTENSION))
  if (workbooks.length === 0) {
    throw new TaoluTcgaError('SOURCE_INVALID', `the TCGA clinical subdirectory ${clinical.name} holds no usable ${CLINICAL_FILE_EXTENSION} workbook`)
  }
  return { name: clinical.name, files: workbooks }
}

/** List one subdirectory's entry names, in directory order. */
function readdirSyncEntries(dataDir: string, name: string): string[] {
  return readdirSync(join(dataDir, name))
}

/**
 * Count one clinical workbook's records (source :299-301): the first
 * worksheet's rows, read in place, minus the header row, never below zero.
 * The row values are not read — matching is by file name, and this count is
 * the only fact the workbook contributes.
 * @param filePath - the workbook's absolute path, as the directory listing produced it.
 * @returns the clinical record count.
 * @throws {TaoluTcgaError} `SOURCE_INVALID` when the file cannot be read or
 * is not a usable workbook.
 */
export async function clinicalRowCount(filePath: string): Promise<number> {
  const rows = await readClinicalRows(filePath)
  return Math.max(rows.length - 1, 0)
}

/**
 * Read one workbook's first worksheet rows in place.
 *
 * The `sheets: [1]` option keeps every worksheet after the first unparsed,
 * the same first-sheet read the source's `SheetNames[0]` performed; the
 * `sheets` field itself is not in read-excel-file 9.3.10's `Options` type, so
 * the one-option widening is local to this call and every other option stays
 * checked by the structurally-typed variable.
 * @param filePath - the workbook's absolute path.
 * @returns the worksheet's rows.
 * @throws {TaoluTcgaError} `SOURCE_INVALID` when the file cannot be read as a workbook.
 */
async function readClinicalRows(filePath: string): Promise<SheetData> {
  const options: { trim: boolean; sheets: number[] } = { trim: true, sheets: [1] }
  let sheets: { sheet: string; data: SheetData }[]
  try {
    sheets = await readXlsxFile(filePath, options)
  } catch (error: unknown) {
    /* v8 ignore next 2 -- readXlsxFile rejects with an Error for every unreadable container */
    const reason = error instanceof Error ? error.message : String(error)
    throw new TaoluTcgaError('SOURCE_INVALID', `the matched TCGA clinical workbook cannot be read: ${JSON.stringify(filePath)} (${reason})`)
  }
  const first = sheets[0]
  /* v8 ignore next 3 -- readXlsxFile with an explicit sheets list throws SheetNotFoundError
     instead of returning an empty list, so a parsed result always carries the requested sheet */
  if (first === undefined) {
    throw new TaoluTcgaError('SOURCE_INVALID', `the matched TCGA clinical workbook holds no worksheet: ${JSON.stringify(filePath)}`)
  }
  return first.data
}

/**
 * The source line's locator and version stamp for one matched file (source
 * :110-122): the path relative to the declared root with `/` separators, and
 * the file's modification time to second precision.
 * @param dataDir - the declared clinical data root.
 * @param filePath - the matched workbook's absolute path.
 * @returns the locator and the `versionAt` stamp.
 * @throws {TaoluTcgaError} `SOURCE_INVALID` when the file cannot be stated —
 * the source's own availability check at the same point (:115).
 */
export function fileStamp(dataDir: string, filePath: string): { locator: string; versionAt: string } {
  let mtime: Date
  try {
    mtime = statSync(filePath).mtime
  } catch (error: unknown) {
    throw new TaoluTcgaError('SOURCE_INVALID', `the matched TCGA clinical workbook is not available: ${JSON.stringify(filePath)} (${sourceFailureReason(error)})`)
  }
  return {
    locator: relative(dataDir, filePath).replace(/\\/gu, '/'),
    versionAt: mtime.toISOString().replace(/\.\d{3}Z$/u, 'Z'),
  }
}
