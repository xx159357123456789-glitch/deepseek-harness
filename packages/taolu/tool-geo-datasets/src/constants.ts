/**
 * The Geo dataset library's closed vocabularies and bounds.
 *
 * The source workbook is a reviewed export, so every value here is a deployment
 * fact rather than a tunable: the sequencing vocabulary is closed, the required
 * headers name the columns the merge reads, and each bound is the widest value
 * the shipped workbook produces with headroom.
 * @module @deepseek-ai/dsh-tool-geo-datasets/constants
 */

import type { GeoSequencingType } from './types.ts'

/** The closed `测序类型` vocabulary; any other token fails the build. */
export const GEO_SEQUENCING_TYPES: readonly GeoSequencingType[] = ['转录组', '单细胞转录组', '空间转录组']

/** Characters a `测序类型` cell may be split on; the separator the workbook uses. */
export const GEO_SEQUENCING_TYPE_SEPARATORS = /[、,，;；/]+/u

/**
 * The columns the merge reads, in workbook order.
 *
 * The build requires every one of them: a workbook missing a column would
 * otherwise merge `undefined` into every record.
 */
export const GEO_WORKBOOK_HEADERS: readonly string[] = [
  '疾病',
  '肿瘤|非肿瘤',
  '数据集',
  '物种',
  '组织来源',
  '测序技术',
  '测序类型',
  '分组',
  '是否有临床信息',
  '是否有预后信息',
  'geo详情页链接',
  'geo2r链接',
  'pubmed链接',
  '是否是黑名单数据集',
]

/** The `是否是黑名单数据集` value whose rows the build drops before merging. */
export const GEO_BLACKLIST_VALUE = '是'

/** The `是` flag value the clinical and prognosis columns carry. */
export const GEO_FLAG_YES = '是'

/**
 * The clinical-text markers that promote a record's prognosis flag.
 *
 * This is the port of the survival-endpoint list of the source pipeline's
 * `app.py`: a dataset whose `是否有临床信息` text names any endpoint holds
 * prognosis information even where its own prognosis column says `否`.
 */
export const GEO_PROGNOSIS_KEYWORDS: readonly string[] = [
  '生存',
  'OS',
  'DFS',
  'PFS',
  'survival',
  '无病生存',
  '总生存',
  '无进展生存',
  '无复发生存',
  '无事件生存',
  'progression-free',
  'relapse-free',
  'disease-free',
  'CSS',
  'DSS',
  'RFS',
  'EFS',
]

/** The separator joining one record's `分组` texts in sheet order. */
export const GEO_GROUP_SEPARATOR = '；'

/** The character bound a merged `分组` text is truncated to. */
export const GEO_GROUPS_BOUND = 6000

/** A character bound and the UTF-8 byte bound that goes with it. */
export interface GeoBound {
  /** The maximum number of UTF-16 code units the field may hold. */
  chars: number
  /** The maximum number of UTF-8 bytes the field may occupy. */
  bytes: number
}

/** Per-field bounds enforced on every built record. */
export const GEO_FIELD_BOUNDS = {
  gse: { chars: 32, bytes: 32 },
  disease: { chars: 4096, bytes: 8192 },
  diseaseKeywords: { chars: 4096, bytes: 8192 },
  terms: { chars: 4096, bytes: 12288 },
  species: { chars: 128, bytes: 256 },
  tissue: { chars: 2048, bytes: 6144 },
  tumorType: { chars: 64, bytes: 192 },
  seqTech: { chars: 256, bytes: 512 },
  seqType: { chars: 64, bytes: 192 },
  clinical: { chars: 1024, bytes: 3072 },
  prognosis: { chars: 256, bytes: 768 },
  groups: { chars: GEO_GROUPS_BOUND, bytes: 32768 },
  link: { chars: 256, bytes: 1024 },
} as const satisfies Record<string, GeoBound>

/**
 * The bound one text entry of a multi-valued field must satisfy.
 *
 * A record's `diseaseKeywords` and `terms` arrays are bounded by both this
 * per-entry bound and their own {@link GEO_FIELD_BOUNDS} totals.
 */
export const GEO_TERM_BOUND: GeoBound = { chars: 512, bytes: 1536 }

/** Tool name the plugin registers. */
export const TAOLU_GEO_DATASET_TOOL_NAME = 'taolu_geo_dataset_search'

/**
 * Version of the tool-result `meta` payload and the output schema's
 * `metaVersion` constant. A reader refuses a payload whose version differs, so
 * a result change cannot be mistaken for current data.
 */
export const TAOLU_GEO_DATASET_META_VERSION = 1

/** The `物种` values a request may filter by; any other value is an invalid request. */
export const GEO_SPECIES: readonly string[] = ['人', '小鼠', '大鼠']

/** The `肿瘤|非肿瘤` values a request may filter by; any other value is an invalid request. */
export const GEO_TUMOR_TYPES: readonly string[] = ['肿瘤', '非肿瘤']

/**
 * The characters one `疾病` text is split on when the match index is built.
 *
 * The built library stores the `疾病` cell verbatim, so a compound text such as
 * `肺癌（Lung cancer）` is reachable only through its parts. The parentheses are
 * separators here, not grouping, because the index stores terms rather than
 * parsed expressions.
 */
export const GEO_DISEASE_SPLIT = /[、，,／/()（）]/u

/**
 * The relevance weights, ported from GEOAI's dataset ranking.
 *
 * The ported rule scores one dataset against one query term as
 * `level * {@link GEO_SCORE_LEVEL_WEIGHT} + (termsCount - termRank) * {@link GEO_SCORE_RANK_WEIGHT}
 * + max(0, {@link GEO_SCORE_COVERAGE_BASE} - datasetsCovered)`: the taxonomy
 * level dominates, an earlier request term outranks a later one, and a term
 * covering fewer datasets contributes more.
 */
export const GEO_SCORE_LEVEL_WEIGHT = 100

/** The per-position weight of the ported relevance rule; see {@link GEO_SCORE_LEVEL_WEIGHT}. */
export const GEO_SCORE_RANK_WEIGHT = 25

/** The coverage baseline of the ported relevance rule; see {@link GEO_SCORE_LEVEL_WEIGHT}. */
export const GEO_SCORE_COVERAGE_BASE = 200

/**
 * Library-wide hit count above which a query term is skipped instead of scored.
 *
 * A term covering more than this many datasets discriminates nothing, so
 * counting it would let a generic word decide the ranking.
 */
export const GEO_TERM_COVERAGE_LIMIT = 20_000

/**
 * Index entries one process may retain at once.
 *
 * A parsed and indexed library of the shipped size accounts for roughly 200 MB
 * of live strings, so retention is bounded to one index and its lifetime is the
 * configured `cacheTtlMs` rather than the process lifetime.
 */
export const GEO_INDEX_MAX_ENTRIES = 1

/**
 * Accounted UTF-8 bytes of retained index entries one process may hold.
 *
 * This is the second half of {@link GEO_INDEX_MAX_ENTRIES}: an index whose
 * accounted text exceeds it is answered from but not retained, so a drifted,
 * far larger library cannot pin memory past this bound.
 */
export const GEO_INDEX_MAX_RETAINED_BYTES = 512 * 1024 * 1024

/** Pinned model-visible tool description. */
export const GEO_TOOL_DESCRIPTION =
  '调研 GEO 公开数据集：按疾病词条与物种、组织、测序类型、临床信息、预后信息等条件检索部署的 GEO 数据集索引，返回可支撑方案设计的数据集清单。'

/** Pinned boundary conclusion every `matches` result carries. */
export const GEO_MATCH_CONCLUSION =
  '结果来自部署整理的 GEO 数据集索引快照，不是 GEO 全量、也不实时；样本数与分组文本是整理表登记内容，未经 NCBI 核验；核验某个 GSE 的样本结构请调用 taolu_geo_feasibility。'

/** Pinned conclusion a `no_match` result carries. */
export const GEO_NO_MATCH_CONCLUSION =
  '该索引中没有数据集登记了这些疾病词条；这只是这份索引的情况，不代表 GEO 上没有相关数据集。'
