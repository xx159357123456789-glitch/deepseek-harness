/**
 * The `taolu_product_match` tool: one deterministic decision-tree match of a
 * client profile against the compiled-in product catalogue, plus the
 * fund-application path of the profile's role.
 *
 * The tool is a thin relay over `@deepseek-ai/dsh-product-matching`: the
 * library's `matchProducts` and `fundPath` decide everything, and every
 * recommendation, reason, constraint, and fund condition in the result is the
 * library's output verbatim — the tool never rewrites, completes, or invents
 * one. When the tree falls back to the manual research review, the result
 * says so through its `manual_review` status instead of dressing the fallback
 * up as a recommendation.
 * @module @deepseek-ai/dsh-tool-product-matching/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { fundPath, matchProducts } from '@deepseek-ai/dsh-product-matching'
import type { ClientProfile, FundCategory, ProductMatch } from '@deepseek-ai/dsh-product-matching'
import { TAOLU_PRODUCT_MATCH_META_VERSION, TAOLU_PRODUCT_MATCH_TOOL_NAME } from './constants.ts'
import { TaoluProductMatchError } from './errors.ts'
import { productMatchMetaFromResult, productMatchMetaFromValue } from './result.ts'
import { requestSchema, WIRE_BOUNDS } from './wire.ts'
import type {
  TaoluProductFundCategory,
  TaoluProductMatch,
  TaoluProductMatchProfile,
  TaoluProductMatchResult,
  TaoluProductMatchStatus,
} from './wire.ts'

/**
 * Run one product match.
 *
 * Every failure this capability can produce is a thrown
 * {@link TaoluProductMatchError} with its stable code; the match itself is a
 * pure synchronous computation over compiled-in data, so there is no
 * cancellation point inside it.
 * @param args - the call's arguments, structurally validated by the registry.
 * @returns the settled result: the tree's matches and the role's fund path.
 * @throws {TaoluProductMatchError} `INVALID_INPUT` naming every violated rule.
 */
export function runProductMatch(args: unknown): TaoluProductMatchResult {
  const profile = parseProfile(args)
  const matches = matchProducts(profile)
  const status: TaoluProductMatchStatus = matches.every(match => match.product_id === 'manual_review')
    ? 'manual_review'
    : 'matched'
  return {
    tool: TAOLU_PRODUCT_MATCH_TOOL_NAME,
    metaVersion: TAOLU_PRODUCT_MATCH_META_VERSION,
    status,
    matches: matches.map(toMatchValue),
    fund_path: fundPath(profile).map(toFundValue),
    limitations: limitations(status),
  }
}

/**
 * Validate the model's profile argument at the tool boundary.
 *
 * The registry's parameter schema cannot express character bounds, so this
 * parse is the authority those rules answer to; the strict request object
 * also rejects keys the library contract does not know, so an unchecked value
 * cannot leak into the decision tree.
 * @param args - the model arguments, structurally validated by the registry.
 * @returns the profile as the library's `ClientProfile`.
 * @throws {TaoluProductMatchError} `INVALID_INPUT` naming every violated rule.
 */
function parseProfile(args: unknown): ClientProfile {
  const parsed = requestSchema.safeParse(args)
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map(issue => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.message}`)
      .join('; ')
      .slice(0, WIRE_BOUNDS.errorMessage)
    throw new TaoluProductMatchError('INVALID_INPUT', `the client profile is outside its schema: ${detail}`)
  }
  return toClientProfile(parsed.data.profile)
}

/**
 * Project the parsed profile into the library's `ClientProfile`.
 *
 * Zod omits absent optional keys, so the parsed value never carries an
 * `undefined` member; the cast narrows only the static type, where zod marks
 * every optional key as possibly-`undefined` while `ClientProfile` under
 * `exactOptionalPropertyTypes` spells the same runtime shape without it.
 * @param parsed - the schema-validated profile.
 * @returns the same fields as the library's `ClientProfile`.
 */
function toClientProfile(parsed: TaoluProductMatchProfile): ClientProfile {
  return { ...parsed } as ClientProfile
}

/** Project one library match into the wire shape, field by field, values verbatim. */
function toMatchValue(match: ProductMatch): TaoluProductMatch {
  return {
    product_id: match.product_id,
    name: match.name,
    price_text: match.price_text,
    priority: match.priority,
    reason: match.reason,
    deliverable: match.deliverable,
    selling_point: match.selling_point,
    /* v8 ignore next -- the upstream tree always sets constraint ('' for the manual review); '' is its dataclass default */
    constraint: match.constraint ?? '',
    /* v8 ignore next -- the upstream tree always sets capabilities ([] for the manual review); [] is its dataclass default */
    capabilities: [...(match.capabilities ?? [])],
  }
}

/** Project one library fund category into the wire shape, field by field, values verbatim. */
function toFundValue(category: FundCategory): TaoluProductFundCategory {
  return {
    id: category.id,
    name: category.name,
    level: category.level,
    fit_text: category.fit_text,
    conditions: [...category.conditions],
    suggest_when: [...category.suggest_when],
  }
}

/** The standing boundary statements every result carries, plus the hand-off reading when the tree falls back. */
function limitations(status: TaoluProductMatchStatus): string[] {
  const lines = [
    '产品目录、报价与文案来自编译内置快照；报价、套餐与商务承诺以业务负责人的更新为准，本结果不发明也不跟踪其变化。',
    '匹配只依据本次提交的画像字段：未填写的可选字段按上游默认（空值）参与决策树，结果不构成商务承诺或录取结论。',
    '基金申报路径按角色建议；各类目申报条件须以官方当年通告为准，并须经售前人工逐条确认后才可对客户承诺。',
  ]
  if (status === 'manual_review') {
    lines.push('manual_review 表示决策树将本次评估转交人工科研评估，未自动给出产品推荐；这不代表没有合适产品。')
  }
  return lines
}

/**
 * The model-facing text of one result: the status, every match with its
 * library-verbatim fields, the role's fund path with its conditions, and the
 * limitations. Only facts the result actually holds are printed: a match with
 * no constraint or capability tags renders no empty line for them.
 * @param value - the canonical result value.
 * @returns the bounded text block.
 */
export function renderResult(value: TaoluProductMatchResult): string {
  const lines = [
    value.status === 'matched'
      ? '产品匹配状态：matched（决策树命中产品推荐）'
      : '产品匹配状态：manual_review（决策树未给出产品推荐，转人工科研评估）',
    '',
    '匹配结果：',
  ]
  for (const match of value.matches) {
    lines.push(`- [${match.priority}] ${match.name}（${match.product_id}）`)
    lines.push(`  报价：${match.price_text}`)
    lines.push(`  理由：${match.reason}`)
    lines.push(`  交付：${match.deliverable}`)
    lines.push(`  卖点：${match.selling_point}`)
    if (match.constraint !== '') lines.push(`  约束：${match.constraint}`)
    if (match.capabilities.length > 0) lines.push(`  能力标签：${match.capabilities.join('、')}`)
  }
  lines.push('', '基金申报路径（按角色建议，条件须人工确认）：')
  for (const category of value.fund_path) {
    lines.push(`- ${category.name}（${category.level}）：${category.fit_text}`)
    for (const condition of category.conditions) lines.push(`  - ${condition}`)
  }
  lines.push('', '限制：')
  for (const limitation of value.limitations) lines.push(`- ${limitation}`)
  return lines.join('\n')
}

/**
 * Pending-call presentation: a card titled by the profile's disease.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluProductMatchCall(args: { profile: { disease: string } }): GenericCallView {
  const disease = args.profile.disease.trim()
  return { card: 'generic', title: disease === '' ? '产品匹配' : disease }
}

/**
 * Completed-call presentation: a card titled by the primary match, or by the
 * manual-review hand-off; `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluProductMatchResult(_args: unknown, result: ToolResult): GenericCallView | undefined {
  const meta = productMatchMetaFromResult(result)
  if (meta === undefined) return undefined
  // The validated envelope always carries at least one match; the manual
  // review presents its hand-off title instead of a product name.
  const primary = meta.status === 'matched' ? meta.matches[0] : undefined
  return { card: 'generic', title: primary?.name ?? '人工科研评估' }
}

/** One match entry as the output schema declares it. */
const matchEntrySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    product_id: { type: 'string', required: true },
    name: { type: 'string', required: true },
    price_text: { type: 'string', required: true },
    priority: { type: 'string', required: true },
    reason: { type: 'string', required: true },
    deliverable: { type: 'string', required: true },
    selling_point: { type: 'string', required: true },
    constraint: { type: 'string', required: true },
    capabilities: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/** One fund category as the output schema declares it. */
const fundCategoryEntrySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
    level: { type: 'string', required: true },
    fit_text: { type: 'string', required: true },
    conditions: { type: 'array', required: true, items: { type: 'string' } },
    suggest_when: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/**
 * The output schema of one settled call. The schema requires the envelope
 * fields every status carries, so a body that forgot one fails at the
 * registry instead of returning a value a reader would have to interpret. The
 * character bounds live in `./wire` alone; the fixture-alignment spec drives
 * full results through both this schema and the zod one, so a drift between
 * the two fails a test rather than a call.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tool: { type: 'string', required: true, const: TAOLU_PRODUCT_MATCH_TOOL_NAME },
    metaVersion: { type: 'integer', required: true, const: TAOLU_PRODUCT_MATCH_META_VERSION },
    status: { type: 'string', required: true, enum: ['matched', 'manual_review'] },
    matches: { type: 'array', required: true, items: matchEntrySchema },
    fund_path: { type: 'array', required: true, items: fundCategoryEntrySchema },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/** One optional bounded string profile field as the parameter schema declares it; the bound itself is enforced in the body. */
function optionalTag(description: string) {
  return { type: 'string', description } as const
}

/**
 * The profile parameter's properties, mirrored field by field from the
 * library's `ClientProfile`: the six required fields of the upstream V1 core,
 * then every optional field the upstream dataclass defaults. The schema
 * dialect carries no length keyword, so the descriptions state the bounds the
 * body enforces through `./wire`'s zod schema.
 */
const profileProperties = {
  role: { type: 'string', required: true, description: `客户角色，如 临床医生/在校老师/硕士在读/博士在读/其他；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  disease: { type: 'string', required: true, description: `研究疾病（中文）；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  goal: { type: 'string', required: true, description: `核心目标，如 发文/毕业/晋升/课题申报/学技能/迷茫；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  data_situation: { type: 'string', required: true, description: `数据情况，如 有测序数据/有临床数据/无数据；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  budget: { type: 'string', required: true, description: `预算区间；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  timeline: { type: 'string', required: true, description: `时间里程碑，如 3个月内/半年内/1年内/1年以上；至多 ${String(WIRE_BOUNDS.profileTag)} 字符。` },
  experiment_condition: optionalTag('可用的实验条件。'),
  product_preference: optionalTag('客户已倾向的产品。'),
  degree_type: optionalTag('学位类型。'),
  institution_type: optionalTag('单位类型。'),
  hospital_level: optionalTag('医院等级，如 三甲/三乙/二甲/其他。'),
  department: optionalTag('科室，自由文本。'),
  professional_title: optionalTag('职称。'),
  research_field: optionalTag('研究领域。'),
  sci_if: optionalTag('目标 SCI 影响因子。'),
  sci_status: optionalTag('SCI 发表经历。'),
  has_project: optionalTag('是否持有课题：有/无。'),
  current_stage: optionalTag('当前阶段，如 选题/数据收集/分析中/写作中/投稿中。'),
  proposal_status: optionalTag('开题状态。'),
  graduation_requirement: optionalTag('毕业要求。'),
  clinical_sample: optionalTag('临床样本获取方式。'),
  bioinfo_basis: optionalTag('生信基础。'),
  difficulties: optionalTag(`当前困难，逗号分隔多选；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  sample_models: optionalTag(`样本模型条件，逗号分隔多选；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  funding_source: optionalTag('实验经费来源。'),
  weekly_hours: optionalTag('每周可投入学习小时数。'),
  full_time_status: optionalTag('脱产情况。'),
  learning_preference: optionalTag('学习偏好，如 自己学习/AI辅助/老师陪跑/直接服务。'),
  evaluation_products: optionalTag('本次评估的产品 id，逗号分隔；空值按默认五个产品评估，只决定评估范围，不改变推荐结论。'),
  has_degree_delivery: optionalTag('是否有学位论文交付：是/否。'),
  research_problem: optionalTag(`研究问题；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  research_foundation: optionalTag(`研究基础：论文、初步数据、临床资源、样本、实验条件；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  hypothesis_status: optionalTag('假说状态，如 已有明确假说/有初步想法/暂无假说。'),
  hypothesis_text: optionalTag(`假说原文，逐字来自会员或导师；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  grant_year: optionalTag('计划申报基金的年份。'),
  grant_type: optionalTag('基金类型；具体申报类型以售前评审确认为准。'),
  grant_deadline_days: {
    oneOf: [{ type: 'integer' }, { type: 'null' }],
    description: `距基金截止的天数（已知时），0..${String(WIRE_BOUNDS.grantDeadlineDays)}；上游默认 null。`,
  },
  grant_materials: optionalTag(`在手申报材料：提纲、初稿、评审意见、既往论文或数据；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  grant_support_items: optionalTag(`希望获得的支持交付物，逗号分隔；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  network_research_type: optionalTag('网络研究类型；表单已归一到网络大类，仅为历史显式调用保留。'),
  chinese_medicines: optionalTag(`中药或方剂，可有多个；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  western_drugs: optionalTag(`西药，可有多个；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  toxicants: optionalTag(`毒物或环境污染物，可有多个；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  compound_molecular_weight: optionalTag('化合物分子量；表单不采集，仅为历史调用保留，不得据此自动下结论。'),
  planned_experiments: optionalTag(`计划开展的实验，逗号分隔；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
  snowball_routes: optionalTag(`本次选择的雪球/公共数据筛查路线，逗号分隔；空值按历史全量筛查；至多 ${String(WIRE_BOUNDS.profileText)} 字符。`),
} as const

/**
 * Register the `taolu_product_match` tool.
 * @param ctx - context whose `tools` registry receives the registration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluProductMatchTool(ctx: Context): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_PRODUCT_MATCH_TOOL_NAME,
    description: '按客户画像做售前产品匹配：把画像逐字段送入编译内置的产品匹配决策树，返回产品推荐（主推荐/备选，各带报价、'
      + '理由、交付、卖点、约束、能力标签）与按画像角色建议的基金申报路径。全部文案逐字来自产品匹配库，不改写、不补全、'
      + '不发明；决策树在信息不足时返回 manual_review（转人工科研评估），此时不代表没有合适产品。画像六个必填字段：role、'
      + 'disease、goal、data_situation、budget、timeline；可选字段未填按上游默认（空值）参与匹配。本工具不做商务承诺：'
      + '报价与目录内容以业务负责人更新为准，基金申报条件以官方当年通告为准并需人工逐条确认。',
    parameters: {
      profile: {
        type: 'object',
        required: true,
        additionalProperties: false,
        description: '客户画像：售前表单的标签式答案。契约外的字段会被拒绝；带字符上界的字段越界即失败。',
        properties: profileProperties,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
      presentationMeta: (_args, value) => productMatchMetaFromValue(value) as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      return runProductMatch(args)
    },
    presentCall: presentTaoluProductMatchCall,
    presentResult: (args, result) => presentTaoluProductMatchResult(args, result),
  }))
}
