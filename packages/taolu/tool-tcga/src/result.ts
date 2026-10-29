/**
 * The result envelope this package persists on `tool/result.meta`, its
 * construction rule, and the status mappings both the tool and the projection
 * read.
 *
 * Construction is where the two statements are enforced: the authorization
 * and privacy-classification statements are separate required fields, and the
 * constructor refuses a result that would carry either without the other —
 * the authorization statement grants patient-row access while this tool
 * reports file-level metadata only, and the classification statement records
 * the user-confirmed restricted classification; merging them into one "not
 * returned because not authorized" sentence is exactly what they must not
 * say.
 *
 * `meta` is the only channel a client reads for structured file facts: the
 * tool result text is model-facing prose. The envelope is the settled result
 * value itself, so the union the model reads and the union a client folds are
 * one value.
 * @module @deepseek-ai/dsh-tool-tcga/result
 */

import type { z } from 'zod'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import {
  AUTHORIZATION_STATEMENT,
  CLINICAL_FILE_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  FILE_COUNT_QUALIFIER,
  PRIVACY_CLASSIFICATION_STATEMENT,
  TAOLU_TCGA_META_VERSION,
  TAOLU_TCGA_TOOL_NAME,
  TOPIC_MATCH_CODE_KEY,
  WORKSHEET_KEY,
} from './constants.ts'
import { TaoluTcgaError, type TaoluTcgaErrorCode } from './errors.ts'
import type { TaoluTcgaRecord, TaoluTcgaResult, TaoluTcgaSettledStatus, TaoluTcgaSource, TaoluTcgaStatus } from './types.ts'
import { resultMetaSchema } from './wire.ts'

/**
 * The two statements one result must carry. The tool passes the package
 * constants; the constructor accepts them as values so the absence rule is
 * reachable and pinned by a test rather than being an unobservable invariant.
 */
export interface TaoluTcgaDeclarations {
  /** The authorization statement. */
  authorization: string
  /** The privacy-classification statement. */
  privacyClassification: string
}

/** Everything one settled run contributes to its envelope, minus the statements. */
export interface TaoluTcgaResultFacts {
  /** The queried topic, trimmed. */
  topic: string
  /** The deduplicated query terms. */
  queryTerms: string[]
  /** The settled status derived from the matched-file count. */
  status: TaoluTcgaStatus
  /** Number of matched clinical files. */
  matchCount: number
  /** The retained records, at most `MAX_RECORDS`. */
  records: TaoluTcgaRecord[]
  /** One source line per matched file. */
  sources: TaoluTcgaSource[]
}

/**
 * The status of a matched run: `matched` when at least one clinical file
 * matched, `no_match` otherwise. This is the only success vocabulary a run
 * has; every failure throws instead of settling here.
 * @param matchCount - the number of matched clinical files.
 * @returns the settled status.
 */
export function tcgaStatusFromMatchCount(matchCount: number): TaoluTcgaStatus {
  return matchCount > 0 ? 'matched' : 'no_match'
}

/**
 * The conclusion of one settled run: what the file-name match found, and what
 * a file count does not mean. Both statuses carry the file-count qualifier,
 * so a reader can never take the reported count for a feasible sample size.
 * @param facts - the settled run's facts.
 * @returns the conclusion text.
 */
export function tcgaConclusion(facts: TaoluTcgaResultFacts): string {
  if (facts.status === 'matched') {
    return `本地 TCGA 临床数据清单已按当前主题词命中 ${String(facts.matchCount)} 个临床数据文件；${FILE_COUNT_QUALIFIER}，样本规模须逐文件核对临床记录行数后判断。`
  }
  return `本地 TCGA 临床数据清单未按当前主题词命中临床数据文件（${FILE_COUNT_QUALIFIER}）；这只反映当前声明目录内的文件名匹配结果，不代表 TCGA 中不存在相关数据。`
}

/**
 * Assemble one settled result envelope. The two statements are required as
 * separate values and carried as separate fields; a result built without one
 * of them is not a valid result, so construction fails instead of shipping a
 * partially declared record.
 * @param facts - the settled run's facts.
 * @param declarations - the two statements the result must carry.
 * @returns the canonical result value.
 * @throws {TaoluTcgaError} `INVALID_INPUT` when either statement is missing or
 * blank.
 */
export function buildTaoluTcgaResult(facts: TaoluTcgaResultFacts, declarations: TaoluTcgaDeclarations): TaoluTcgaResult {
  const missing: string[] = []
  if (declarations.authorization.trim() === '') missing.push('authorization')
  if (declarations.privacyClassification.trim() === '') missing.push('privacyClassification')
  if (missing.length > 0) {
    throw new TaoluTcgaError('INVALID_INPUT', `a TCGA availability result requires both statements, missing: ${missing.join(', ')}`)
  }
  return {
    metaVersion: TAOLU_TCGA_META_VERSION,
    tool: TAOLU_TCGA_TOOL_NAME,
    topic: facts.topic,
    queryTerms: facts.queryTerms,
    status: facts.status,
    matchCount: facts.matchCount,
    records: facts.records,
    sources: facts.sources,
    conclusion: tcgaConclusion(facts),
    authorization: declarations.authorization,
    privacyClassification: declarations.privacyClassification,
  }
}

/**
 * The durable status of every failure this capability's own vocabulary can
 * produce, and of the abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluTcgaErrorCode}, so adding a failure
 * code without deciding whether it means cancellation fails to compile. Only
 * cancellation maps to `cancelled`; every other failure is a `failed` run.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
  SOURCE_MISSING: 'failed',
  SOURCE_INVALID: 'failed',
  INVALID_INPUT: 'failed',
  GATEWAY_ERROR: 'failed',
} as const satisfies Record<
  TaoluTcgaErrorCode | 'CANCELLED' | 'ABORTED' | 'ABORTED_BEFORE_DISPATCH',
  TaoluTcgaSettledStatus
>

/**
 * The status a settled failure carries, read from its durable error identity.
 *
 * The registry replaces an aborted call's result wholesale, so a cancelled run
 * has no `meta` at all: its status is derivable only from the error code, and
 * this mapping is the one place that decision lives. An unknown code — one
 * written by a build this reader does not know — is a failure.
 * @param error - the durable `tool/result.error` identity, when the tool attached one.
 * @returns the settled status and the stable code to report.
 */
export function tcgaStatusFromFailure(error: { name: string; code: string } | undefined): {
  status: TaoluTcgaSettledStatus
  code: string
} {
  const code: string = error?.code ?? 'TOOL_FAILED'
  const status = Object.hasOwn(FAILURE_STATUS, code)
    ? FAILURE_STATUS[code as keyof typeof FAILURE_STATUS]
    : 'failed'
  return { status, code }
}

/**
 * The durable status of one settled outcome: both source-side statuses
 * complete their run as themselves.
 * @param status - the settled run's status.
 * @returns the settled status.
 */
export function tcgaStatusFromOutcome(status: TaoluTcgaStatus): TaoluTcgaSettledStatus {
  return status
}

/**
 * Project one canonical tool value into its persisted presentation payload.
 * The envelope is the value itself, so this is the identity the projection
 * and the presenter both read.
 * @param value - the canonical `taolu_tcga_availability` result.
 * @returns the versioned envelope stored on `tool/result.meta`.
 */
export function tcgaMetaFromValue(value: TaoluTcgaResult): z.infer<typeof resultMetaSchema> {
  return resultMetaSchema.parse(value)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * Malformed, foreign, or otherwise unreadable metadata returns `undefined` so
 * a reader reports an unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function tcgaResultMeta(meta: unknown): TaoluTcgaResult | undefined {
  const parsed = resultMetaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/**
 * The record this package's presentation projector reads, or `undefined` for
 * a failed call or an unreadable payload.
 * @param result - the tool result handed to `presentResult`.
 * @returns the validated envelope, or `undefined`.
 */
export function tcgaMetaFromResult(result: ToolResult): TaoluTcgaResult | undefined {
  return result.isError ? undefined : tcgaResultMeta(result.meta)
}

/**
 * The model-facing text of one result: the conclusion with its file-count
 * qualifier, one line per retained record, and the two statements carried
 * verbatim so a reader sees both, separately.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderTaoluTcgaResult(value: TaoluTcgaResult): string {
  const lines = [
    value.conclusion,
    '',
    `主题词：${value.topic}`,
    `命中文件数：${String(value.matchCount)}（${FILE_COUNT_QUALIFIER}）`,
  ]
  for (const record of value.records) {
    lines.push(`- ${record.data[CLINICAL_FILE_KEY]}：${WORKSHEET_KEY} ${record.data[WORKSHEET_KEY]}，${CLINICAL_RECORD_ROWS_KEY} ${record.data[CLINICAL_RECORD_ROWS_KEY]}，${TOPIC_MATCH_CODE_KEY} ${record.data[TOPIC_MATCH_CODE_KEY]}`)
  }
  lines.push(
    '',
    AUTHORIZATION_STATEMENT,
    PRIVACY_CLASSIFICATION_STATEMENT,
  )
  return lines.join('\n')
}
