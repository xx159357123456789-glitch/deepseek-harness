/**
 * The product rules of the TCGA clinical file-level availability capability,
 * and the constants that name its protocol identity.
 *
 * `MAX_RECORDS`, the `'Sheet 1'` literal, and the four fixed record keys are
 * the migrated kernel's own values (`local-feasibility-provider.ts` :71,
 * :306-314), so a deployment cannot move them: they define what "same
 * semantics as the source" means. The two statements are this capability's own
 * additions and travel with every result. Every deployment-varying value —
 * the clinical data root — is a validated `Config` field in `./config.ts`.
 * @module @deepseek-ai/dsh-tool-tcga/constants
 */

/** Tool name this capability registers and the projection folds. */
export const TAOLU_TCGA_TOOL_NAME = 'taolu_tcga_availability'

/**
 * Version of the tool-result `meta` payload and the projection wire value. A
 * reader refuses a payload whose version differs, so a shape change cannot be
 * mistaken for current data. Independent of `SESSION_FORMAT_VERSION`: the
 * durable `tool/result` events are unchanged.
 */
export const TAOLU_TCGA_META_VERSION = 1

/**
 * Upper bound on records one result retains (source :71). It bounds the
 * records array only: `sources` and `matchCount` are never truncated, so the
 * truncation relation stays observable on every over-bound run.
 */
export const MAX_RECORDS = 12

/**
 * The worksheet label every record carries (source :310). It is the source's
 * hardcoded `'Sheet 1'` literal, not a worksheet name the reader observed.
 */
export const HARD_CODED_SHEET_NAME = 'Sheet 1'

/** File name suffix that makes a workbook a clinical file candidate. */
export const CLINICAL_FILE_EXTENSION = '.xlsx'

/** The source label every `sources` entry carries (source :303). */
export const TCGA_SOURCE_LABEL = 'taolu.local.tcga'

/** The topic-match label a record carries when no disease code applied (source :312). */
export const FILENAME_TOPIC_MATCH_LABEL = '文件名主题匹配'

/** Record data key: the clinical file's own name. */
export const CLINICAL_FILE_KEY = '临床数据文件'

/** Record data key: the hardcoded worksheet label. */
export const WORKSHEET_KEY = '工作表'

/** Record data key: the file's clinical row count as a decimal string. */
export const CLINICAL_RECORD_ROWS_KEY = '临床记录行数'

/** Record data key: the disease code that matched, or the topic-match label. */
export const TOPIC_MATCH_CODE_KEY = '主题匹配代码'

/**
 * The four fixed record data keys, in construction order. A record data
 * object carries exactly these keys and no others; the constructor, the wire
 * schema, and the specs each pin the same set.
 */
export const RECORD_DATA_KEYS: readonly string[] = [
  CLINICAL_FILE_KEY,
  WORKSHEET_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  TOPIC_MATCH_CODE_KEY,
] as const

/**
 * The authorization statement every result carries: TCGA clinical data access
 * is user-authorized at patient-row level, and this tool's smallest-slice
 * design still reports file-level metadata only.
 */
export const AUTHORIZATION_STATEMENT
  = 'TCGA 临床数据准入已获用户授权（REQ-W3-001，患者级临床行可准入）；本工具按最小切片设计只报告文件级元数据，不返回患者级行'

/**
 * The privacy-classification statement every result carries: the user
 * confirmed the TCGA privacy classification on 2026-10-14 — restricted
 * patient-level clinical data, so tools and interfaces emit file-level
 * metadata and aggregate counts only, and no patient-level row leaves the
 * interface, a report, or the deployment.
 */
export const PRIVACY_CLASSIFICATION_STATEMENT
  = '受限（患者级临床数据）——去标识化公开临床摘要（条码、出生/死亡天数、生命状态、用药名）；允许入库存储；工具与界面只出文件级元数据与聚合计数，患者级行不出界面、不进报告、不外发。'

/**
 * The qualifier every result text carries: a matched-file count is not a
 * feasible sample size. This is the source's own reporting limit, stated
 * where the count is read.
 */
export const FILE_COUNT_QUALIFIER = '报告的文件数不等于可行样本量'
