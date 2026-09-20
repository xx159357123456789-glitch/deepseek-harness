import { describe, expect, it } from 'vitest'
import { TAOLU_GEO_DATASET_META_VERSION, TAOLU_GEO_DATASET_TOOL_NAME } from '../src/constants.ts'
import {
  datasetMatchSchema,
  provenanceSchema,
  resultSchema,
  termReportSchema,
  WIRE_BOUNDS,
} from '../src/wire.ts'

/** One returned dataset with every field at a readable value. */
function dataset(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gse: 'GSE1',
    disease: '非小细胞肺癌',
    species: ['人'],
    tissue: '肺组织',
    tumorType: '肿瘤',
    seqTech: '芯片',
    seqType: ['转录组'],
    hasClinical: true,
    hasPrognosis: false,
    groups: '肺癌：3例患者，2例对照',
    groupsTruncated: false,
    geoLink: 'https://example.test/geo',
    geo2rLink: 'https://example.test/geo2r',
    pubmedLink: 'https://example.test/pubmed',
    score: 540,
    matchLevel: 3,
    matchedTerms: ['非小细胞肺癌'],
    ...overrides,
  }
}

/** One settled result with every field at a readable value. */
function result(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'matches',
    metaVersion: TAOLU_GEO_DATASET_META_VERSION,
    tool: TAOLU_GEO_DATASET_TOOL_NAME,
    conclusion: '结果来自部署整理的 GEO 数据集索引快照。',
    datasets: [dataset()],
    totalMatched: 1,
    matchTruncated: false,
    sourceTruncated: false,
    recordsTruncated: 0,
    terms: [{ term: '非小细胞肺癌', matched: 1 }],
    provenance: {
      path: '/geo/datasets.jsonl',
      bytes: 132_590_397,
      mtimeMs: 1_700_000_000_000,
      sha256: 'a'.repeat(64),
      recordsRead: 146_258,
    },
    ...overrides,
  }
}

describe('resultSchema', () => {
  it('accepts one complete result', () => {
    expect(resultSchema.safeParse(result()).success).toBe(true)
    expect(resultSchema.parse(result()).tool).toBe(TAOLU_GEO_DATASET_TOOL_NAME)
  })

  it('rejects a foreign envelope, an extra field, or a missing field', () => {
    expect(resultSchema.safeParse(result({ metaVersion: 2 })).success).toBe(false)
    expect(resultSchema.safeParse(result({ tool: 'taolu_other' })).success).toBe(false)
    expect(resultSchema.safeParse(result({ extra: 1 })).success).toBe(false)
    const missing: Record<string, unknown> = result()
    delete missing.provenance
    expect(resultSchema.safeParse(missing).success).toBe(false)
  })

  it('accepts the no_match arm', () => {
    const parsed = resultSchema.safeParse(result({ status: 'no_match', datasets: [], totalMatched: 0 }))
    expect(parsed.success).toBe(true)
  })

  it('holds the dataset list to the match bound exactly', () => {
    const atBound = Array.from({ length: WIRE_BOUNDS.matches }, () => dataset())
    expect(resultSchema.safeParse(result({ datasets: atBound, totalMatched: WIRE_BOUNDS.matches })).success).toBe(true)
    expect(resultSchema.safeParse(result({ datasets: [...atBound, dataset()] })).success).toBe(false)
  })

  it('holds the term report list and the term count to their bounds', () => {
    const terms = Array.from({ length: WIRE_BOUNDS.terms }, () => ({ term: '肺癌', matched: 1 }))
    expect(resultSchema.safeParse(result({ terms })).success).toBe(true)
    expect(resultSchema.safeParse(result({ terms: [...terms, { term: '肺癌', matched: 1 }] })).success).toBe(false)
  })
})

describe('bounded text', () => {
  it('accepts a term at exactly its character bound and rejects one character more', () => {
    expect(termReportSchema.safeParse({ term: 'a'.repeat(WIRE_BOUNDS.term.chars), matched: 0 }).success).toBe(true)
    expect(termReportSchema.safeParse({ term: 'a'.repeat(WIRE_BOUNDS.term.chars + 1), matched: 0 }).success).toBe(false)
  })

  it('accepts a term exactly at its character and byte bound together', () => {
    const atByteBound = '疾'.repeat(WIRE_BOUNDS.term.chars)
    expect(atByteBound).toHaveLength(WIRE_BOUNDS.term.chars)
    expect(Buffer.byteLength(atByteBound, 'utf8')).toBe(WIRE_BOUNDS.term.bytes)
    expect(termReportSchema.safeParse({ term: atByteBound, matched: 0 }).success).toBe(true)
  })

  it('rejects a multibyte text that fits its character bound but not its byte bound', () => {
    // An accession is bounded at one byte per character, so 32 Chinese
    // characters fit the character bound and are three times the byte bound.
    const gse = '疾'.repeat(WIRE_BOUNDS.gse.chars)
    expect(gse).toHaveLength(WIRE_BOUNDS.gse.chars)
    expect(Buffer.byteLength(gse, 'utf8')).toBeGreaterThan(WIRE_BOUNDS.gse.bytes)
    expect(datasetMatchSchema.safeParse(dataset({ gse })).success).toBe(false)
    expect(datasetMatchSchema.safeParse(dataset({ gse: 'G'.repeat(WIRE_BOUNDS.gse.chars) })).success).toBe(true)
  })

  it('holds a conclusion, a path, and a digest to their character bounds', () => {
    const conclusion = 'c'.repeat(WIRE_BOUNDS.message.chars)
    expect(resultSchema.safeParse(result({ conclusion })).success).toBe(true)
    expect(resultSchema.safeParse(result({ conclusion: `${conclusion}c` })).success).toBe(false)

    const provenance = result().provenance as Record<string, unknown>
    const path = 'p'.repeat(WIRE_BOUNDS.path.chars)
    expect(provenanceSchema.safeParse({ ...provenance, path }).success).toBe(true)
    expect(provenanceSchema.safeParse({ ...provenance, path: `${path}p` }).success).toBe(false)

    const sha256 = 'a'.repeat(WIRE_BOUNDS.sha256Hex.chars)
    expect(provenanceSchema.safeParse({ ...provenance, sha256 }).success).toBe(true)
    expect(provenanceSchema.safeParse({ ...provenance, sha256: `${sha256}a` }).success).toBe(false)
  })

  it('holds one returned record to its accession and 分组 bounds', () => {
    expect(datasetMatchSchema.safeParse(dataset({ gse: 'G'.repeat(WIRE_BOUNDS.gse.chars) })).success).toBe(true)
    expect(datasetMatchSchema.safeParse(dataset({ gse: 'G'.repeat(WIRE_BOUNDS.gse.chars + 1) })).success).toBe(false)

    const groups = '分'.repeat(WIRE_BOUNDS.groups.chars)
    expect(datasetMatchSchema.safeParse(dataset({ groups })).success).toBe(true)
    expect(datasetMatchSchema.safeParse(dataset({ groups: `${groups}分` })).success).toBe(false)
  })

  it('holds a multibyte accession to its byte bound', () => {
    const gse = '疾'.repeat(WIRE_BOUNDS.gse.chars)
    expect(gse).toHaveLength(WIRE_BOUNDS.gse.chars)
    expect(Buffer.byteLength(gse, 'utf8')).toBeGreaterThan(WIRE_BOUNDS.gse.bytes)
    expect(datasetMatchSchema.safeParse(dataset({ gse })).success).toBe(false)
  })
})
