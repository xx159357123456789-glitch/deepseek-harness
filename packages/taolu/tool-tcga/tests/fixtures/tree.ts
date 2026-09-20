/**
 * Synthetic TCGA clinical data trees for this package's specs.
 *
 * Every workbook is synthetic: a header row plus plain text rows, written by
 * the package's own XLSX writer. No real TCGA data exists anywhere in this
 * repository or its fixtures, and these trees live in per-spec temporary
 * directories that the specs remove.
 *
 * Test-only.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildWorkbook } from './xlsx-writer.ts'

/** One synthetic clinical workbook: its file name and its data rows. */
export interface TreeFile {
  /** The workbook's file name, including the `.xlsx` suffix. */
  name: string
  /**
   * The clinical record rows, without the header row: the reader's count for
   * this file is exactly `rows.length`.
   */
  rows: readonly (readonly string[])[]
}

/** One synthetic tree: the declared root, its first subdirectory, and its files. */
export interface ClinicalTree {
  /** The directory a deployment declares as its TCGA data root. */
  dataDir: string
  /** The first subdirectory the reader discovers. */
  subdir: string
}

const HEADER = ['病例 ID', '癌种', '随访状态'] as const

/** All root directories this module created, removed by {@link disposeTrees}. */
const roots: string[] = []

/**
 * Write one synthetic clinical tree: a declared root whose first subdirectory
 * carries the given workbooks, each a header row plus its record rows.
 * @param files - the workbooks to write, in write order.
 * @param subdir - the subdirectory name; defaults to a stable synthetic name.
 * @returns the tree's declared root and subdirectory name.
 */
export async function writeClinicalTree(files: readonly TreeFile[], subdir = 'TCGA-clinical'): Promise<ClinicalTree> {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-tool-tcga-tree-'))
  roots.push(dataDir)
  await mkdir(join(dataDir, subdir), { recursive: true })
  for (const file of files) {
    const bytes = buildWorkbook([{ name: 'Sheet 1', rows: [[...HEADER], ...file.rows.map(row => [...row])] }])
    await writeFile(join(dataDir, subdir, file.name), bytes)
  }
  return { dataDir, subdir }
}

/**
 * Create an empty declared root: no subdirectory at all.
 * @returns the tree's declared root.
 */
export async function writeEmptyRoot(): Promise<ClinicalTree> {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-tool-tcga-empty-'))
  roots.push(dataDir)
  return { dataDir, subdir: '' }
}

/**
 * Create a declared root whose first subdirectory holds no `.xlsx` file.
 * @returns the tree's declared root and subdirectory name.
 */
export async function writeWorkbooklessTree(): Promise<ClinicalTree> {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-tool-tcga-nofiles-'))
  roots.push(dataDir)
  const subdir = 'TCGA-clinical'
  await mkdir(join(dataDir, subdir), { recursive: true })
  await writeFile(join(dataDir, subdir, 'README.txt'), 'no workbook here')
  return { dataDir, subdir }
}

/** A matched workbook's bytes replaced with garbage, to force a read failure. */
export async function corruptWorkbook(tree: ClinicalTree, fileName: string): Promise<void> {
  await writeFile(join(tree.dataDir, tree.subdir, fileName), Buffer.from('this is not a zip container'))
}

/**
 * Remove every tree this module created.
 * @returns a promise that settles when all roots are gone.
 */
export async function disposeTrees(): Promise<void> {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
}
