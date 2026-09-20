/**
 * The in-place reader: the source's discovery (:284-290) and row counting
 * (:299-301), with the stable source codes. The tree fixtures are synthetic
 * workbooks written per spec; no real TCGA data exists in this repository.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TaoluTcgaError } from '../src/errors.ts'
import { clinicalRowCount, fileStamp, readClinicalDirectory } from '../src/reader.ts'
import { corruptWorkbook, disposeTrees, writeClinicalTree, writeEmptyRoot, writeWorkbooklessTree, type ClinicalTree } from './fixtures/tree.ts'

let tree: ClinicalTree | undefined

afterEach(async () => {
  tree = undefined
  await disposeTrees()
})

describe('directory discovery (source :284-290)', () => {
  it('lists the first subdirectory and only its .xlsx files, skipping non-directory and non-workbook entries', async () => {
    tree = await writeClinicalTree([
      { name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive']] },
      { name: 'TCGA-LUAD_clinical.xlsx', rows: [['p2', 'lung', 'dead']] },
    ])
    // A root-level file and a subdirectory-level non-workbook: the discovery
    // skips non-directory entries and the filter keeps .xlsx only.
    await writeFile(join(tree.dataDir, 'manifest.json'), '{}', 'utf8')
    await writeFile(join(tree.dataDir, tree.subdir, 'notes.txt'), 'not a workbook', 'utf8')
    const discovered = readClinicalDirectory(tree.dataDir)
    expect(discovered.name).toBe(tree.subdir)
    expect(discovered.files).toEqual(['TCGA-BRCA_clinical.xlsx', 'TCGA-LUAD_clinical.xlsx'])
  })

  it('throws SOURCE_MISSING when the declared root does not exist', () => {
    expect(() => readClinicalDirectory(join(tree?.dataDir ?? '', 'absent-root'))).toThrowError(TaoluTcgaError)
    try {
      readClinicalDirectory(join(tree?.dataDir ?? '', 'absent-root'))
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_MISSING')
      expect((error as TaoluTcgaError).message).toContain('does not exist')
    }
  })

  it('throws SOURCE_MISSING when the root holds no subdirectory', async () => {
    tree = await writeEmptyRoot()
    try {
      readClinicalDirectory(tree.dataDir)
      expect.unreachable('expected SOURCE_MISSING')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_MISSING')
      expect((error as TaoluTcgaError).message).toContain('holds no clinical subdirectory')
    }
  })

  it('reports a root whose subdirectory entry is not a directory as SOURCE_MISSING', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    // Replace the subdirectory with a plain file: the entry no longer reads
    // as a directory, so the discovery reports the absence.
    const { rm } = await import('node:fs/promises')
    await rm(join(tree.dataDir, tree.subdir), { recursive: true })
    await writeFile(join(tree.dataDir, tree.subdir), 'now a file', 'utf8')
    try {
      readClinicalDirectory(tree.dataDir)
      expect.unreachable('expected SOURCE_MISSING')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_MISSING')
      expect((error as TaoluTcgaError).message).toContain('holds no clinical subdirectory')
    }
  })

  it('throws SOURCE_INVALID when the subdirectory holds no usable .xlsx workbook', async () => {
    tree = await writeWorkbooklessTree()
    try {
      readClinicalDirectory(tree.dataDir)
      expect.unreachable('expected SOURCE_INVALID')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_INVALID')
      expect((error as TaoluTcgaError).message).toContain('holds no usable')
    }
  })
})

describe('clinical row counting (source :299-301)', () => {
  it('counts data rows minus the header row', async () => {
    tree = await writeClinicalTree([{
      name: 'TCGA-BRCA_clinical.xlsx',
      rows: [['p1', 'breast', 'alive'], ['p2', 'breast', 'dead'], ['p3', 'breast', 'alive']],
    }])
    const count = await clinicalRowCount(join(tree.dataDir, tree.subdir, 'TCGA-BRCA_clinical.xlsx'))
    expect(count).toBe(3)
  })

  it('floors at zero for a header-only workbook', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_empty.xlsx', rows: [] }])
    const count = await clinicalRowCount(join(tree.dataDir, tree.subdir, 'TCGA-BRCA_empty.xlsx'))
    expect(count).toBe(0)
  })

  it('throws SOURCE_INVALID for bytes that are not a workbook', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    await corruptWorkbook(tree, 'TCGA-BRCA_clinical.xlsx')
    try {
      await clinicalRowCount(join(tree.dataDir, tree.subdir, 'TCGA-BRCA_clinical.xlsx'))
      expect.unreachable('expected SOURCE_INVALID')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_INVALID')
      expect((error as TaoluTcgaError).message).toContain('cannot be read')
    }
  })
})

describe('the source stamp (source :110-122, :303)', () => {
  it('names the file relative to the declared root with forward slashes and a second-precision stamp', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    const stamp = fileStamp(tree.dataDir, join(tree.dataDir, tree.subdir, 'TCGA-BRCA_clinical.xlsx'))
    expect(stamp.locator).toBe(`${tree.subdir}/TCGA-BRCA_clinical.xlsx`)
    expect(stamp.versionAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u)
  })

  it('throws SOURCE_INVALID when the matched file is not available', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    const missing = join(tree.dataDir, tree.subdir, 'TCGA-BRCA_vanished.xlsx')
    try {
      fileStamp(tree.dataDir, missing)
      expect.unreachable('expected SOURCE_INVALID')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_INVALID')
      expect((error as TaoluTcgaError).message).toContain('is not available')
    }
  })
})
