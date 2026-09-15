/**
 * The product rules of the GEO sample-structure capability, and the constants
 * that name its protocol identity.
 *
 * The control indicators, the grouping-key window, and the metadata-row
 * prefixes migrate the deterministic kernel of the archived GEOAI
 * implementation (`geo_sample_mapper.py`); they are the archived parser's
 * fixed lists, so a deployment cannot move them. Every deployment-varying
 * bound is a validated `Config` field in `./config.ts`.
 * @module @deepseek-ai/dsh-tool-geo/constants
 */

/** Tool name this capability registers and the projection folds. */
export const TAOLU_GEO_TOOL_NAME = 'taolu_geo_feasibility'

/**
 * Version of the tool-result `meta` payload and the projection wire value. A
 * reader refuses a payload whose version differs, so a shape change cannot be
 * mistaken for current data. Independent of `SESSION_FORMAT_VERSION`: the
 * durable `tool/result` events are unchanged.
 */
export const TAOLU_GEO_META_VERSION = 1

/**
 * The only outbound origins any request of this capability may address. Every
 * URL is checked against one of these exact prefixes in the same operation
 * that issues the request, so a constructed URL can never reach another host
 * — the archived `pipeline.py` opened GEO-record URLs without any scheme or
 * host check, which this capability does not carry over.
 */
export const ALLOWED_OUTBOUND_PREFIXES: readonly string[] = [
  'https://ftp.ncbi.nlm.nih.gov/',
  'https://www.ncbi.nlm.nih.gov/',
]

/** Series accession identifier a request must carry before anything is sent. */
export const GSE_ID_PATTERN = /^GSE\d+$/u

/** Platform accession identifier a `gplId` request field must carry. */
export const GPL_ID_PATTERN = /^GPL\d+$/u

/**
 * The series-matrix row that ends the metadata section. The reader stops
 * downloading and inflating at this row, so the expression table behind it is
 * never transferred.
 */
export const SERIES_MATRIX_TABLE_BEGIN = '!series_matrix_table_begin'

/**
 * Substrings whose presence in a lower-cased group label reads as a control
 * group. This is the archived kernel's indicator list verbatim, including its
 * substring semantics: a label merely containing one of these words is
 * classified as `control`.
 */
export const CONTROL_INDICATORS: readonly string[] = [
  'normal',
  'healthy',
  'control',
  'adjacent',
  'non-tumor',
  'paracancerous',
  '正常',
  '健康',
  '对照',
  '癌旁',
  '癌周',
  'normal tissue',
  'healthy individual',
  'healthy child',
  'pooled control',
]

/** Shortest characteristics-value cardinality the grouping heuristic accepts. */
export const MIN_GROUPING_VALUES = 2

/** Longest characteristics-value cardinality the grouping heuristic accepts. */
export const MAX_GROUPING_VALUES = 20

/**
 * Cardinality the grouping-key sort scores against: among keys containing a
 * control indicator, the one whose distinct-value count is closest to this
 * anchor wins, and earlier characteristics rows win ties.
 */
export const GROUPING_CARDINALITY_ANCHOR = 3

/**
 * The limitation every result carries, whatever it measured: what a sample
 * structure states, what the keyword-derived roles do not, and the fact a
 * `notFound` never becomes a claim that the dataset does not exist.
 */
export const STANDING_LIMITATION
  = '样本结构只说明该 GSE 在所查询的 series matrix 元数据中的分组构成：notFound 只表示所查询地址没有可读的 matrix 文件，不代表数据集不存在；control/disease 角色是关键词启发式判定，不构成临床分组结论。'

/** Limitation of a mapped result whose groups contain no control-labeled group. */
export const NO_CONTROL_LIMITATION
  = '未检测到任何对照组分组（分组标签未命中 control 指示词），该数据集是否存在真实对照组须人工核对原数据。'

/** Limitation of a mapped result whose grouping key could not be determined. */
export const NO_GROUPING_LIMITATION = '未能在 characteristics 字段中确定分组字段，样本未给出分组构成。'

/** Maximum number of entries the in-process mapping cache retains. */
export const MAX_CACHE_ENTRIES = 16
