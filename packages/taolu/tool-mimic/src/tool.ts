/**
 * The `taolu_mimic_cohort_feasibility` tool: one bounded read-only precheck of
 * a cohort definition against the deployment's configured MIMIC source.
 *
 * The run's order is the contract: parse the definition, read the knowledge
 * base, then, inside one `READ ONLY` transaction, probe every field the
 * definition depends on and only then run the funnel count statement. A
 * missing field degrades the run explicitly (`incomplete_source`, funnel
 * reported as unexecuted, no counts); a failed statement throws its stable
 * error; a successful statement reports every step executed with monotonically
 * non-increasing counts. A count of zero is a successful observation with a
 * `not_met` verdict — never an error.
 * @module @deepseek-ai/dsh-tool-mimic/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  parseCohortDefinitionInput,
  cohortDefinitionHash,
  deriveCohortCountVerdict,
  type CohortDefinitionInput,
} from './contracts.ts'
import { TaoluMimicError, mimicAbortError } from './errors.ts'
import { TAOLU_MIMIC_META_VERSION, TAOLU_MIMIC_TOOL_NAME, MIMIC_COHORT_COUNT_THRESHOLD } from './constants.ts'
import {
  buildFieldAvailabilityProbes,
  decodeFieldAvailability,
  requiredSourceFields,
} from './availability.ts'
import { aggregateFunnelRows, parseMimicCohortCountResult, unexecutedFunnelSteps } from './funnel.ts'
import { buildMimicCohortCountQuery } from './query.ts'
import { readMimicConnectionConfig } from './pg-client.ts'
import type { MimicSourceLike } from './source.ts'
import type { KnowledgeBaseSnapshot, KnowledgeBaseReadPolicy } from './knowledge-base.ts'
import type { FieldAvailability } from './availability.ts'
import type { MimicConnectionConfig } from './pg-client.ts'
import type { TaoluMimicConfig, TaoluMimicFeasibilityResult, TaoluMimicProvenance, TaoluMimicToolArgs } from './types.ts'
import { mimicMetaFromValue, renderFeasibilityResult } from './result.ts'

/** Everything one run needs beyond its request; injectable so specs script the source. */
export interface RunFeasibilityDeps {
  /** Validated deployment configuration. */
  config: TaoluMimicConfig
  /** The environment the connection variables are read from. */
  env: Record<string, string | undefined>
  /** Reads the configured knowledge base in place. */
  readKnowledgeBase: (policy: KnowledgeBaseReadPolicy) => Promise<KnowledgeBaseSnapshot>
  /** Runs the body inside one read-only source session. */
  withSource: <T>(
    config: MimicConnectionConfig,
    signal: AbortSignal,
    body: (source: MimicSourceLike) => Promise<T>,
  ) => Promise<T>
  /** The clock the result's timestamp reads. */
  now: () => Date
}

/**
 * Runs one feasibility precheck.
 *
 * Every failure is a thrown {@link TaoluMimicError} with its stable code;
 * caller cancellation alone throws the registry's cancellation identity.
 * @param args - the call's arguments, schema-validated but not yet parsed.
 * @param deps - the configuration, environment, knowledge-base reader, and source runner.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result: an observed funnel or an explicit degradation.
 * @throws {TaoluMimicError} for every stable failure this capability can produce.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runFeasibility(
  args: TaoluMimicToolArgs,
  deps: RunFeasibilityDeps,
  signal: AbortSignal,
): Promise<TaoluMimicFeasibilityResult> {
  if (signal.aborted) throw mimicAbortError()
  const definition = parseCohortDefinitionInput({ id: args.cohortId, basePopulation: args.basePopulation, criteria: args.criteria })
  if ((deps.config.gatewayUrl ?? '').trim() !== '') {
    return await runViaGateway(definition, deps.config, signal)
  }
  const definitionHash = cohortDefinitionHash(definition)
  const knowledgeBase = await deps.readKnowledgeBase(knowledgePolicy(deps.config))
  const connection = readMimicConnectionConfig(deps.env, deps.config.connectionEnvPrefix, {
    sslMode: deps.config.sslMode,
    connectTimeoutMs: deps.config.connectTimeoutMs,
    statementTimeoutMs: deps.config.statementTimeoutMs,
  })
  return await deps.withSource(connection, signal, async source => await runAgainstSource(
    definition,
    definitionHash,
    knowledgeBase,
    deps,
    source,
    signal,
  ))
}

/**
 * Runs one feasibility precheck through the remote taolu gateway: POSTs the
 * parsed cohort definition to `{gatewayUrl}/api/mimic/check` and returns the
 * gateway's check result as the settled run.
 *
 * @param definition - the parsed cohort definition, the gateway's request body.
 * @param config - the configuration carrying `gatewayUrl` and the timeout.
 * @param signal - the caller's cancellation signal, honored beside the timeout.
 * @returns the gateway's 200 body, as the settled result.
 * @throws {TaoluMimicError} `GATEWAY_ERROR` on a network failure, a timeout,
 * or any non-200 answer; the message carries the gateway's own code.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runViaGateway(
  definition: CohortDefinitionInput,
  config: TaoluMimicConfig,
  signal: AbortSignal,
): Promise<TaoluMimicFeasibilityResult> {
  const controller = new AbortController()
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 60_000
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const forwardAbort = (): void => controller.abort()
  signal.addEventListener('abort', forwardAbort)
  try {
    const url = `${(config.gatewayUrl ?? '').trim().replace(/\/+$/u, '')}/api/mimic/check`
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: definition.id, basePopulation: definition.basePopulation, criteria: definition.criteria }),
        signal: controller.signal,
      })
    } catch (error) {
      if (signal.aborted) throw mimicAbortError()
      if (controller.signal.aborted) {
        throw new TaoluMimicError('GATEWAY_ERROR', `the MIMIC feasibility gateway did not answer within ${String(timeoutMs)}ms`)
      }
      throw new TaoluMimicError('GATEWAY_ERROR', `the MIMIC feasibility gateway request failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const payload: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      const code = isGatewayErrorBody(payload) && payload.code !== '' ? payload.code : `HTTP_${String(response.status)}`
      const detail = isGatewayErrorBody(payload) ? payload.error : response.statusText
      throw new TaoluMimicError('GATEWAY_ERROR', `${code}: ${detail}`)
    }
    return payload as TaoluMimicFeasibilityResult
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

/** @returns whether `value` is a gateway failure body (`{error, code}`). */
function isGatewayErrorBody(value: unknown): value is { error: string; code: string } {
  return typeof value === 'object' && value !== null
    && typeof (value as { error?: unknown }).error === 'string'
    && typeof (value as { code?: unknown }).code === 'string'
}

async function runAgainstSource(
  definition: CohortDefinitionInput,
  definitionHash: string,
  knowledgeBase: KnowledgeBaseSnapshot,
  deps: RunFeasibilityDeps,
  source: MimicSourceLike,
  signal: AbortSignal,
): Promise<TaoluMimicFeasibilityResult> {
  const availability: FieldAvailability[] = []
  for (const probe of buildFieldAvailabilityProbes(requiredSourceFields(definition))) {
    if (signal.aborted) throw mimicAbortError()
    const rows = await source.query(probe.text, probe.values)
    availability.push(decodeFieldAvailability(probe, rows))
  }
  const observedAt = deps.now().toISOString()
  const missingFields = availability.filter(field => !field.available)
  if (missingFields.length > 0) {
    const missingNames = missingFields
      .map(field => field.column === null ? `${field.schema}.${field.table}` : `${field.schema}.${field.table}.${field.column}`)
      .join('、')
    return {
      status: 'incomplete_source',
      metaVersion: TAOLU_MIMIC_META_VERSION,
      tool: TAOLU_MIMIC_TOOL_NAME,
      conclusion: `配置的 MIMIC 来源缺少本人群定义所依赖的字段（${missingNames}），本次未执行漏斗计数，无法判断可行性。`,
      limitations: [
        '字段缺失属于显式降级：漏斗未执行，不存在任何本步或后续步骤的计数。',
        '漏斗计数是数据库聚合结果，不等于合格样本量。',
        '本结果不含任何患者级数据行，仅包含字段可用性与知识库来源信息。',
      ],
      cohortId: definition.id,
      basePopulation: definition.basePopulation,
      definitionHash,
      source: sourceSnapshot(deps.config),
      knowledgeBase,
      fieldAvailability: availability,
      funnel: unexecutedFunnelSteps(funnelIdentities(definition)),
      verdict: 'unable_to_determine',
      threshold: { operator: 'gt', value: 1000 },
      observedAt,
      provenance: provenanceOf(definition.id, deps.config, observedAt),
    }
  }
  const query = buildMimicCohortCountQuery(definition)
  const rows = await source.query(query.text, query.values)
  const executedSteps = aggregateFunnelRows(query.funnelSteps, rows)
  // v8 ignore next -- aggregateFunnelRows returns exactly the planned non-empty steps; the fallback only completes the type.
  const observedFinalCount = executedSteps.at(-1)?.count ?? 0
  const countResult = parseMimicCohortCountResult(definition, {
    source: sourceSnapshot(deps.config),
    observedAt,
    funnel: executedSteps,
    finalCount: observedFinalCount,
    definitionHash,
  })
  const verdict = deriveCohortCountVerdict(countResult.finalCount)
  const verdictText = verdict.verdict === 'met'
    ? `超过 ${String(MIMIC_COHORT_COUNT_THRESHOLD)}，判定为可行`
    : `未超过 ${String(MIMIC_COHORT_COUNT_THRESHOLD)}，判定为暂不可行（${String(countResult.finalCount)} 例）`
  return {
    status: 'observed',
    metaVersion: TAOLU_MIMIC_META_VERSION,
    tool: TAOLU_MIMIC_TOOL_NAME,
    conclusion: `在声明的 MIMIC 来源上完成逐步骤漏斗计数：最终 ${String(countResult.finalCount)} 例，${verdictText}。报告计数不等于合格样本量。`,
    limitations: [
      '漏斗计数是只读聚合查询的瞬时结果，不等于研究可用的合格样本量；缺失值处理与分析变量需在后续分析阶段确认。',
      '字段可用性仅确认表与列存在，不承诺该字段在本队列中的数据完整性。',
      '本结果不含任何患者级数据行，仅包含计数、字段可用性与知识库来源信息。',
    ],
    cohortId: definition.id,
    basePopulation: definition.basePopulation,
    definitionHash,
    source: countResult.source,
    knowledgeBase,
    fieldAvailability: availability,
    funnel: countResult.funnel,
    finalCount: countResult.finalCount,
    verdict: verdict.verdict,
    threshold: verdict.threshold,
    observedAt,
    provenance: provenanceOf(definition.id, deps.config, observedAt),
  }
}

/** The step identities the definition fixes, in funnel order. */
function funnelIdentities(definition: CohortDefinitionInput): Array<{ criterionId: string; label: string }> {
  return [
    { criterionId: 'base_population', label: definition.basePopulation === 'icu' ? 'ICU population' : 'Hospital population' },
    ...definition.criteria.map(criterion => ({
      criterionId: criterion.id,
      label: 'label' in criterion ? criterion.label : criterion.kind,
    })),
  ]
}

function sourceSnapshot(config: TaoluMimicConfig): { id: string; locator: string; version: string } {
  return { id: config.sourceId, locator: config.sourceLocator, version: config.sourceVersion }
}

/** The provenance block every settled result carries: source, request, time, version. */
function provenanceOf(cohortId: string, config: TaoluMimicConfig, observedAt: string): TaoluMimicProvenance {
  return {
    sourceId: config.sourceId,
    query: cohortId,
    queriedAt: observedAt,
    dataVersion: config.sourceVersion,
    toolName: TAOLU_MIMIC_TOOL_NAME,
  }
}

function knowledgePolicy(config: TaoluMimicConfig): KnowledgeBaseReadPolicy {
  return {
    icdCodesPath: config.icdCodesPath,
    sqlTemplateDir: config.sqlTemplateDir,
    maxIcdCodesBytes: config.maxIcdCodesBytes,
    maxIcdDiseaseNames: config.maxIcdDiseaseNames,
    maxSqlTemplateFiles: config.maxSqlTemplateFiles,
    maxSqlTemplateBytes: config.maxSqlTemplateBytes,
  }
}

/**
 * A hard rejection gate: at most `max` concurrent runs, and a run beyond the
 * bound fails with `SOURCE_UNAVAILABLE` instead of queueing unbounded work.
 */
export class MimicCallGate {
  private active = 0

  /** @param max - the configured concurrency bound, already validated at activation. */
  constructor(private readonly max: number) {}

  /**
   * Takes one slot or rejects.
   * @throws {TaoluMimicError} `SOURCE_UNAVAILABLE` when the gate is at capacity.
   */
  acquire(): void {
    if (this.active >= this.max) {
      throw new TaoluMimicError('SOURCE_UNAVAILABLE', `this MIMIC feasibility capability is already running its maximum of ${String(this.max)} concurrent calls`)
    }
    this.active += 1
  }

  /** Returns the slot taken by {@link acquire}. */
  release(): void {
    this.active = Math.max(0, this.active - 1)
  }
}

/** The output schema of one settled run: closed, with only this capability's fields. */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', required: true, enum: ['observed', 'incomplete_source'] },
    metaVersion: { type: 'integer', required: true, const: TAOLU_MIMIC_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_MIMIC_TOOL_NAME },
    conclusion: { type: 'string', required: true },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    cohortId: { type: 'string', required: true },
    basePopulation: { type: 'string', required: true, enum: ['icu', 'hospital'] },
    definitionHash: { type: 'string', required: true },
    source: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        id: { type: 'string', required: true },
        locator: { type: 'string', required: true },
        version: { type: 'string', required: true },
      },
    },
    knowledgeBase: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        entries: {
          type: 'array',
          required: true,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', required: true, enum: ['icd_codes', 'sql_template'] },
              name: { type: 'string', required: true },
              sha256: { type: 'string', required: true },
              bytes: { type: 'integer', required: true },
            },
          },
        },
        icdDiseaseNames: { type: 'array', required: true, items: { type: 'string' } },
        icdDiseaseNamesTruncated: { type: 'boolean', required: true },
        icdCodeEntryCount: { type: 'integer', required: true },
      },
    },
    fieldAvailability: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          schema: { type: 'string', required: true },
          table: { type: 'string', required: true },
          // Table-level requirements carry an explicit null column: `null`,
          // unlike `undefined`, survives the lossless-JSON check `Session.append`.
          column: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
          available: { type: 'boolean', required: true },
        },
      },
    },
    funnel: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          criterionId: { type: 'string', required: true },
          label: { type: 'string', required: true },
          executed: { type: 'boolean', required: true },
          // Only an executed step carries counts; a degraded run's steps omit them.
          count: { type: 'integer' },
          excluded: { type: 'integer' },
        },
      },
    },
    finalCount: { type: 'integer' },
    verdict: { type: 'string', required: true, enum: ['met', 'not_met', 'unable_to_determine'] },
    threshold: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        operator: { type: 'string', required: true, const: 'gt' },
        value: { type: 'integer', required: true, const: 1000 },
      },
    },
    observedAt: { type: 'string', required: true },
    provenance: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        sourceId: { type: 'string', required: true },
        query: { type: 'string', required: true },
        queriedAt: { type: 'string', required: true },
        dataVersion: { type: 'string', required: true },
        toolName: { type: 'string', required: true },
      },
    },
  },
} as const

/**
 * Registers the `taolu_mimic_cohort_feasibility` tool.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @param deps - injectable environment, clock, knowledge-base reader, and source runner.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluMimicTool(
  ctx: Context,
  config: TaoluMimicConfig,
  deps: {
    env: Record<string, string | undefined>
    now: () => Date
    readKnowledgeBase: (policy: KnowledgeBaseReadPolicy) => Promise<KnowledgeBaseSnapshot>
    withSource: RunFeasibilityDeps['withSource']
  },
): () => void {
  const gate = new MimicCallGate(config.maxConcurrentCalls)
  return ctx.tools.register(defineTool({
    name: TAOLU_MIMIC_TOOL_NAME,
    description: '对一份人群定义做 MIMIC 队列可行性只读预检：在只读事务中逐步骤漏斗计数（每步单调不增、带 executed 语义）、报告定义所需字段的可用性，并附知识库文件的 SHA-256 来源快照。结果只含聚合计数与可用性，绝不含患者级数据行；筛选步骤失败会显式失败或显式降级，绝不静默跳过。报告计数不等于合格样本量。',
    parameters: {
      cohortId: {
        type: 'string',
        required: true,
        description: '人群定义标识，1..128 个字符，仅用于结果溯源。',
      },
      basePopulation: {
        type: 'string',
        required: true,
        enum: ['icu', 'hospital'],
        description: '基线人群：icu（首次 ICU 基线用 icustays）或 hospital（住院基线用 admissions）。',
      },
      criteria: {
        type: 'array',
        required: true,
        description: '筛选判据列表，至多 32 条；每条按 kind 携带各自字段，顺序即漏斗顺序。',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', required: true, enum: ['diagnosis', 'procedure', 'comorbidity', 'age', 'first_admission', 'min_admission_hours'] },
            id: { type: 'string', required: true, description: '判据标识，1..128 个字符。' },
            mode: { type: 'string', description: 'coded 判据必填：include 或 exclude。' },
            label: { type: 'string', description: 'coded 判据必填：展示标签，1..500 个字符。' },
            codes: {
              type: 'array',
              description: 'coded 判据必填：1..128 个 ICD 编码。',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  system: { type: 'string', required: true, enum: ['icd9', 'icd10'] },
                  code: { type: 'string', required: true, description: 'ICD 编码，仅字母、数字与点。' },
                  label: { type: 'string', required: true, description: '编码展示标签。' },
                  version: { type: 'string', required: true, description: '编码体系版本说明。' },
                },
              },
            },
            min: { type: 'integer', description: 'age 判据必填：最小年龄 0..120。' },
            max: { type: 'integer', description: 'age 判据必填：最大年龄 0..120，不小于 min。' },
            value: { type: 'boolean', description: 'first_admission 判据必填：true 表示仅首次入院。' },
            hours: { type: 'number', description: 'min_admission_hours 判据必填：最短住院时长 0..8760 小时。' },
          },
        },
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderFeasibilityResult(value as TaoluMimicFeasibilityResult) }],
      // The page's record: the aggregate envelope only, so no patient-level
      // field has a channel into the durable presentation payload. A nested
      // call carries none, because the registry projects only a top-level one.
      presentationMeta: (_args, value) => mimicMetaFromValue(value as TaoluMimicFeasibilityResult) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as TaoluMimicToolArgs
      gate.acquire()
      try {
        return await runFeasibility(request, {
          config,
          env: deps.env,
          readKnowledgeBase: deps.readKnowledgeBase,
          withSource: deps.withSource,
          now: deps.now,
        }, exec.signal)
      } finally {
        gate.release()
      }
    },
    presentCall: args => ({
      card: 'generic',
      title: (args as TaoluMimicToolArgs).cohortId,
      kind: 'search',
      rawInput: (args as TaoluMimicToolArgs).cohortId,
    }),
  }))
}
