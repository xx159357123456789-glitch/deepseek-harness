/**
 * The product catalogue, compiled from `D:\claude\yunying\config\products.yaml`.
 *
 * The upstream matcher reads that YAML at runtime (`load_products` in
 * `core/product_matcher.py`). That loader is not ported: the data becomes this
 * compiled module, so the package keeps no YAML dependency and performs no
 * runtime file read.
 *
 * Source of record: `D:\claude\yunying\config\products.yaml`, business version
 * `2026-07-31` (上游注释：「价格、套餐、交付周期和适配范围须由业务负责人更新」).
 * Every value below — names, quotations, constraints, customer copy — is
 * copied verbatim from the source file. Upstream YAML edits therefore require
 * recompiling this module; quotations and commercial commitments follow the
 * business owner's updates, and this snapshot only mirrors them.
 *
 * @module
 */

import type { ProductDefinition, ProductId } from './types.ts'

/**
 * Every catalogue entry, keyed by product id.
 *
 * Entries keep the source file's declaration order (`xueqiu` first,
 * `linghang` last). `xueqiu_tutor` omits the four `customer_*` keys upstream,
 * so they are absent here rather than empty strings.
 */
export const PRODUCTS: Readonly<Record<ProductId, ProductDefinition>> = {
  xueqiu: {
    id: 'xueqiu',
    name: '雪球个性化陪跑',
    category: '成果陪跑',
    capabilities: ['陪跑型', '服务型'],
    price_text: '按研究路线报价：2 万起；具体以人工深度调研后的方案为准',
    price_min_wan: 2.0,
    fit: '以发文为目标，希望获得公共数据研究与个性化分析服务',
    audience: ['临床医生', '在校老师', '硕士在读', '博士在读', '其他'],
    deliverable: '公共数据研究初筛、人工方案评估及按确认方案提供的分析/陪跑服务',
    selling_point: '可根据疾病与公开文献判断是否具备进一步调研基础',
    constraint: '不承诺创新性、数据质量、发文结果或最终报价；自有数据、影像组学、Shiny、多中心项目转人工评估',
    customer_what: '面向发文目标的个性化科研成果陪跑服务。',
    customer_can_do: '围绕研究方向调研研究创新性与课题可行性，设计分析方案并产出分析报告；后续可衔接写作、选刊投稿与返修服务。',
    customer_pain: '把有研究问题但缺少数据路线、可行性核验和分析产出的断点，整理成可以继续推进的成果路径。',
    customer_result: '形成从研究方向评估、方案设计、分析报告到后续写作投稿衔接的服务路径。',
  },
  xueqiu_tutor: {
    id: 'xueqiu_tutor',
    name: '雪球个性化陪跑带教',
    category: '成果陪跑+带教',
    capabilities: ['陪跑型', '服务型'],
    price_text: '待业务确认',
    price_min_wan: 0.0,
    fit: '希望围绕个性化项目参与学习与优化的会员',
    audience: ['临床医生', '在校老师', '硕士在读', '博士在读', '其他'],
    deliverable: '在人工确认服务范围后，提供项目相关的学习与沟通支持',
    selling_point: '成果服务与能力培养可结合',
    constraint: '具体内容、价格与可承接范围均需人工确认',
  },
  shuobo: {
    id: 'shuobo',
    name: '硕博陪跑',
    category: '毕业陪跑',
    capabilities: ['陪跑型', '服务型'],
    price_text: '待业务确认',
    price_min_wan: 0.0,
    fit: '本人在读且有学位论文交付，需要统筹毕业论文、小论文与实验/数据资源的会员',
    audience: ['硕士在读', '博士在读', '在职研究生'],
    deliverable: '毕业课题可行性评估、论文与科研过程陪跑；具体实验/分析范围以人工评估为准',
    selling_point: '围绕毕业时间、课题基础、实验条件与资源压力进行整体规划',
    constraint: '不自动确定动物模型、实验方案或发文结果；复杂实验进入人工科研评估',
    customer_what: '面向硕博在读会员的毕业成果陪跑服务。',
    customer_can_do: '围绕学位论文交付统筹课题、数据、分析、论文写作与阶段安排，具体实验或分析范围由科研老师确认。',
    customer_pain: '把毕业时间、课题推进、数据条件和论文交付之间缺少整体安排的问题，拆成可执行的阶段任务。',
    customer_result: '形成围绕毕业节点的课题与成果推进安排，并明确后续需要补齐的研究条件。',
  },
  zhuoyue: {
    id: 'zhuoyue',
    name: '卓越计划',
    category: '能力培养',
    capabilities: ['学习型', 'AI辅助型', '服务型'],
    price_text: '待业务确认',
    price_min_wan: 0.0,
    fit: '希望系统掌握生信与公共数据库研究能力，并在后续自主发文',
    audience: ['临床医生', '在校老师', '硕士在读', '博士在读', '其他'],
    deliverable: '生信必修、案例复现、R 语言、临床专题、答疑与作业等课程学习',
    selling_point: '从科研工具、图表理解和代码复现逐步建立可复用能力',
    constraint: '课程不替代具体课题的创新性调研、数据可用性确认或论文发表服务',
    customer_what: '面向自主发文的科研与生信能力培养课程。',
    customer_can_do: '通过科研工具与图表解读、生信必修、案例复现、R 基础与进阶、临床专题、答疑和作业，逐步建立自主分析能力。',
    customer_pain: '解决想自己发文但缺少生信工具基础、分析方法和系统学习路径的问题。',
    customer_result: '建立可复用的科研工具、图表解读与生信分析能力，为后续自主选题和分析打基础。',
  },
  longmen: {
    id: 'longmen',
    name: '龙门计划',
    category: '标书能力培养',
    capabilities: ['学习型', '服务型'],
    price_text: '3 万/人',
    price_min_wan: 3.0,
    fit: '希望自己学会选题、验证、设计和撰写标书，并愿意完成训练与作业',
    audience: ['临床医生', '在校老师', '硕士在读', '博士在读', '其他'],
    deliverable: '3 个月线上系统训练、线下实操、六步中标法、直播回放与双层答疑',
    selling_point: '建立长期可复用的标书申报能力',
    constraint: '需要每周稳定投入约 5–8 小时；不承诺完成标书或中标结果',
    customer_what: '面向自主申报的标书写作训练营。',
    customer_can_do: '通过系统训练、线下实操、六步中标法、直播回放和双层答疑，学习选题、验证、设计和撰写标书的方法。',
    customer_pain: '解决想自己写标书但不会组织科学问题、研究设计和申报材料的问题。',
    customer_result: '建立可复用的标书申报能力，并围绕作业与训练逐步完善申报材料。',
  },
  linghang: {
    id: 'linghang',
    name: '领航国自然',
    category: '标书个性化辅导',
    capabilities: ['服务型'],
    price_text: '国自然单次辅导 2.8 万起；省自然 1.8 万/次；具体套餐与周期售前确认',
    price_min_wan: 1.8,
    fit: '近期有真实申报需求，希望专家直接参与假说设计、提纲、修改、图件与答疑',
    audience: ['临床医生', '在校老师', '科研院所人员', '其他'],
    deliverable: '基于已有研究基础的科学假说设计、写作大纲设计、全文修改建议、图件支持与答疑',
    selling_point: '针对具体申报类型和研究基础开展个性化辅导',
    constraint: '至少需具备论文、初步数据、临床资源、样本/实验条件中的一项；售前确认标书类型；不足 1 个月需加急人工确认；不承诺中标',
    customer_what: '面向真实申报需求的专家个性化标书设计、写作支持与优化服务。',
    customer_can_do: '由科研老师结合已有研究基础参与科学假说设计、写作大纲设计、全文修改、图件支持与答疑，覆盖面上、青年、地区及省自然等申报场景。',
    customer_pain: '解决近期要真实申报但科学问题、假说、提纲和标书修改缺少专家直接支持的问题。',
    customer_result: '形成与申报类型和已有研究基础相匹配的标书推进方案，并明确后续修改与提交准备。',
  },
}
