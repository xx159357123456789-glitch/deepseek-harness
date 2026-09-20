/**
 * Shared fixtures of the Geo dataset search specs: one library record with
 * every field defaulted, and a writer that puts records on disk in the built
 * JSONL form.
 */

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GeoLibraryIndex } from '../../src/library.ts'
import { buildTermIndex } from '../../src/match.ts'
import type { GeoDatasetRecord } from '../../src/types.ts'

/** One library record with every field defaulted to an empty value. */
export function geoRecord(overrides: Partial<GeoDatasetRecord>): GeoDatasetRecord {
  return {
    gse: 'GSE000',
    disease: '',
    diseaseKeywords: [],
    terms: [],
    species: [],
    tissue: '',
    tumorType: '',
    seqTech: '',
    seqType: [],
    hasClinical: false,
    hasPrognosis: false,
    groups: '',
    groupsTruncated: false,
    geoLink: '',
    geo2rLink: '',
    pubmedLink: '',
    ...overrides,
  }
}

/**
 * Write one JSONL index of records.
 * @param dir - the directory to write into.
 * @param records - the records to serialize, one per line.
 * @param name - the file name to use.
 * @returns the written path.
 */
export async function writeLibrary(
  dir: string,
  records: readonly GeoDatasetRecord[],
  name = 'geo-datasets.jsonl',
): Promise<string> {
  const path = join(dir, name)
  const body = records.length === 0 ? '' : `${records.map(record => JSON.stringify(record)).join('\n')}\n`
  await writeFile(path, body)
  return path
}

/**
 * One loaded index over records a spec holds in memory, for the tool specs
 * that drive the search without touching the filesystem.
 * @param records - the records to index.
 * @param overrides - provenance or truncation fields the spec wants to state.
 * @returns the index.
 */
export function indexOf(
  records: readonly GeoDatasetRecord[],
  overrides: Partial<GeoLibraryIndex> = {},
): GeoLibraryIndex {
  return {
    path: '/fixtures/geo-datasets.jsonl',
    bytes: 4096,
    mtimeMs: 1,
    sha256: 'a'.repeat(64),
    records,
    termIndex: buildTermIndex(records),
    sourceTruncated: false,
    retainedBytes: 1024,
    ...overrides,
  }
}
