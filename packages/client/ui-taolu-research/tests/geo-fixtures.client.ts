/**
 * Fixtures for the GEO data suites: the durable records the `taoluGeo` and
 * `taoluGeoDatasets` projections carry.
 *
 * A record fixture is the whole durable value the Host folded, so a rendering
 * assertion is about the panel, not about a partial object a test invented.
 * Every builder takes the fields its case is about and leaves the rest at values
 * the Host's own wire schema accepts.
 */
import type {
  TaoluGeoMappedResult, TaoluGeoPresentedRun, TaoluGeoProjection, TaoluGeoUnavailableResult,
} from '@deepseek-ai/dsh-tool-geo/types'
import type {
  TaoluGeoDatasetMatch, TaoluGeoDatasetPresentedRun, TaoluGeoDatasetProjection, TaoluGeoDatasetResult,
} from '@deepseek-ai/dsh-tool-geo-datasets/types'

/** One mapped sample structure, as a settled result envelope. */
export function geoMappedResult(overrides: Partial<TaoluGeoMappedResult> = {}): TaoluGeoMappedResult {
  return {
    metaVersion: 1,
    tool: 'taolu_geo_feasibility',
    gseId: 'GSE12345',
    gplId: 'GPL24676',
    sourceUrl: 'https://ftp.ncbi.nlm.nih.gov/geo/series/GSE12nn/GSE12345/matrix/GSE12345_series_matrix.txt.gz',
    retrievedAt: '2026-09-16T00:00:00.000Z',
    conclusion: '该矩阵的样本分为对照与肿瘤两组，各 4 个样本。',
    limitations: ['样本结构只说明该 GSE 在所查询的 series matrix 元数据中的分组构成。'],
    outcome: 'mapped',
    totalSamples: 8,
    groupingKey: 'characteristics_ch1.4_tissue',
    groups: {
      Normal: { count: 4, role: 'control' },
      Tumor: { count: 4, role: 'disease' },
    },
    samples: {
      GSM1: { group: 'Normal', role: 'control', title: 'Normal sample 1', sourceName: 'adjacent tissue' },
    },
    ...overrides,
  }
}

/** One projected run: a settled mapped call unless the case overrides it. */
export function geoRun(overrides: Partial<TaoluGeoPresentedRun> = {}): TaoluGeoPresentedRun {
  return {
    callId: 'call-1',
    input: { gseId: 'GSE12345' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    outcome: 'mapped',
    result: geoMappedResult(),
    ...overrides,
  }
}

/** One settled run that measured nothing, as a settled result envelope. */
export function geoUnavailableResult(overrides: Partial<TaoluGeoUnavailableResult> = {}): TaoluGeoUnavailableResult {
  return {
    metaVersion: 1,
    tool: 'taolu_geo_feasibility',
    gseId: 'GSE12345',
    gplId: '',
    sourceUrl: 'https://ftp.ncbi.nlm.nih.gov/geo/series/GSE12nn/GSE12345/matrix/GSE12345_series_matrix.txt.gz',
    retrievedAt: '2026-09-16T00:00:00.000Z',
    conclusion: '所查询地址没有可读的 matrix 文件，本次未取得样本结构。',
    limitations: ['样本结构只说明该 GSE 在所查询的 series matrix 元数据中的分组构成。'],
    outcome: 'notFound',
    detail: 'HTTP 404 for the queried matrix address',
    ...overrides,
  }
}

/** One `taoluGeo` projection value over a latest run. */
export function geoProjection(latest: TaoluGeoPresentedRun | null, pending = 0): TaoluGeoProjection {
  return {
    tool: 'taolu_geo_feasibility',
    metaVersion: 1,
    latest,
    pending,
    settled: latest === null ? 0 : 1,
  }
}

/** One dataset row of a search result, as the tool's own wire schema accepts it. */
export function geoDatasetMatch(overrides: Partial<TaoluGeoDatasetMatch> = {}): TaoluGeoDatasetMatch {
  return {
    gse: 'GSE12345',
    disease: '非小细胞肺癌',
    species: ['人'],
    tissue: '肺',
    tumorType: '肿瘤',
    seqTech: 'Illumina HiSeq 2500',
    seqType: ['转录组'],
    hasClinical: true,
    hasPrognosis: false,
    groups: '对照组：4例；肺癌组：6例',
    groupsTruncated: false,
    geoLink: 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE12345',
    geo2rLink: 'https://www.ncbi.nlm.nih.gov/geo/geo2r/?acc=GSE12345',
    pubmedLink: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
    score: 3,
    matchLevel: 1,
    matchedTerms: ['非小细胞肺癌'],
    ...overrides,
  }
}

/** One settled dataset search envelope: a matching search unless the case overrides it. */
export function geoDatasetResult(overrides: Partial<TaoluGeoDatasetResult> = {}): TaoluGeoDatasetResult {
  return {
    status: 'matches',
    metaVersion: 1,
    tool: 'taolu_geo_dataset_search',
    conclusion: '在索引中命中 1 个数据集。',
    datasets: [geoDatasetMatch()],
    totalMatched: 1,
    matchTruncated: false,
    sourceTruncated: false,
    recordsTruncated: 0,
    terms: [{ term: '非小细胞肺癌', matched: 1 }],
    provenance: {
      path: '/srv/taolu/geo-library.jsonl',
      bytes: 132590397,
      mtimeMs: 1758000000000,
      sha256: 'a'.repeat(64),
      recordsRead: 146258,
    },
    ...overrides,
  }
}

/** One projected dataset search: a settled matching call unless the case overrides it. */
export function geoDatasetRun(
  overrides: Partial<TaoluGeoDatasetPresentedRun> = {},
): TaoluGeoDatasetPresentedRun {
  return {
    callId: 'call-dataset-1',
    input: { diseaseTerms: ['非小细胞肺癌'], filters: { species: '人' } },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    result: geoDatasetResult(),
    ...overrides,
  }
}

/** One `taoluGeoDatasets` projection value over a latest run. */
export function geoDatasetProjection(
  latest: TaoluGeoDatasetPresentedRun | null,
  pending = 0,
): TaoluGeoDatasetProjection {
  return {
    tool: 'taolu_geo_dataset_search',
    metaVersion: 1,
    latest,
    pending,
    settled: latest === null ? 0 : 1,
  }
}
