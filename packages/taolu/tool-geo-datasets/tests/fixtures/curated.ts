/**
 * Shared fixtures of the curated-library specs: one raw curated line in the
 * delivery contract's shape, a writer that puts entries on disk as JSONL, and
 * an in-memory curated index for the specs that drive the search without
 * touching the filesystem.
 */

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GeoCuratedIndex } from '../../src/curated.ts'
import { buildTermIndex } from '../../src/match.ts'
import type { GeoDatasetRecord } from '../../src/types.ts'

/** One raw curated-library line with every field defaulted, as the delivery contract writes it. */
export function curatedLine(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gse: 'GSE000',
    diseases: ['非小细胞肺癌'],
    species: '人',
    tissue: '肺组织',
    groups: '肺癌：3例患者，2例对照',
    seqType: '转录组',
    seqTech: '芯片',
    links: {
      geo: 'https://example.test/geo',
      geo2r: 'https://example.test/geo2r',
      pubmed: 'https://example.test/pubmed',
    },
    curated: true,
    verified: true,
    fieldSource: 'index',
    warnings: [],
    ...overrides,
  }
}

/**
 * Write one JSONL curated library.
 * @param dir - the directory to write into.
 * @param entries - the raw lines to serialize, one per line.
 * @param name - the file name to use.
 * @returns the written path.
 */
export async function writeCuratedLibrary(
  dir: string,
  entries: readonly Record<string, unknown>[],
  name = 'curated-library.jsonl',
): Promise<string> {
  const path = join(dir, name)
  const body = entries.length === 0 ? '' : `${entries.map(entry => JSON.stringify(entry)).join('\n')}\n`
  await writeFile(path, body)
  return path
}

/**
 * One loaded curated index over normalized records a spec holds in memory, for
 * the tool specs that drive the search without touching the filesystem.
 * @param records - the normalized records to index.
 * @param overrides - provenance or disclosure fields the spec wants to state.
 * @returns the curated index.
 */
export function curatedIndexOf(
  records: readonly GeoDatasetRecord[],
  overrides: Partial<GeoCuratedIndex> = {},
): GeoCuratedIndex {
  return {
    path: '/fixtures/curated-library.jsonl',
    bytes: 2048,
    mtimeMs: 1,
    sha256: 'b'.repeat(64),
    records,
    termIndex: buildTermIndex(records),
    sourceTruncated: false,
    retainedBytes: 1024,
    skippedLines: 0,
    ...overrides,
  }
}
