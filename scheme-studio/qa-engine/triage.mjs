// 答疑引擎 · 分诊（规则 + LLM 双层）
// 铁律层：分析方法/参数/统计/图表安排/分析量/敲除筛选深度/增项置换付费/投稿分区 → 一律不答，归「转办批注」。
// 细簇层：其余按 taxonomy_fine.json 的 23 个可答簇分诊（簇名+判定规则打分，LLM 兜底）。

/* 铁律关键词：命中任一 → 转办（现阶段一律不答）。 */
export const DEFER_PATTERNS = [
  /分析方法|分析思路|分析策略|分析量|几项分析|分析个数据/,
  /参数|阈值|cutoff|Cutoff/,
  /统计[学方法]{0,2}(检验|分析|方法|口径)|假设检验|P\s*值|p值|显著性|置信|回归|Cox|Logistic|logistic|单因素|多因素|方差分析|卡方/,
  /图表|图几|出图|热图|火山图|箱线图|小提琴|韦恩图|ROC|生存曲线|峰图|圈图|弦图|桑基|配图/,
  /WGCNA|机器学习|随机森林|LASSO|lasso|SVM|XGBoost|xgboost|深度学习/,
  /富集|免疫浸润|细胞通讯|拟时序|差异表达|差异基因|降维|聚类分析/,
  /分析量|工作量的分析|敲除|敲低|过表达|沉默|siRNA|shRNA|CRISPR|qPCR|WB|western|Western|蛋白印/,
  /筛选深度|筛多少|筛选多少|基因个数|多少个基因|多少个细胞|细胞比例.*筛选/,
  /预后模型|风险模型|模型构建| nomogram|列线图/,
  // 2026-11-18 自进化校准#1：需求动词+方法名词同句 = 请求执行分析（如"需要 分子对接复核+排序对比"），一律转办。
  // 注意与 SY-包含内容确认（"是否有X的图/包含X"）区分：后者无需求动词，仍可答。
  /(需要|希望|建议|能否|可否|增加|加做|新增|补做|换用|改用|先做|再做|一并)[^。？]{0,50}(分子对接|分子动力学|AutoDock|Vina|CB-Dock|docking|排序评分|评分排序|虚拟筛选)/,
  /(分子对接|分子动力学|AutoDock|Vina|CB-Dock)[^。？]{0,25}(复核|复筛|验证|对比|评估)/,
  // 2026-11-25 工单（qa-kb-style#1）：SY-增项置换付费 整簇移入转对接——加钱/工作量/置换类正文不答复，走转办批注（buildDeferComment）。
  /加做|增项|置换|收费|付费|加钱|等量|工作量|加一个模块|新增分析|费用/,
  // 2026-11-25 工单（qa-kb-style#2）：投稿/分区/期刊类（投稿、分区、Q1-Q4、中科院分区、JCR、影响因子、SCI 几区）
  // 一律转对接——23 个可答簇无对口簇，放行会被当普通问题无范式自由发挥。
  /投稿|分区|几区|影响因子|JCR|中科院分区|\bQ[1-4]\b/,
];

/* 铁律判定：true = 转办（不答）。 */
export function isDeferredByRule(text) {
  const t = String(text || '');
  return DEFER_PATTERNS.some((re) => re.test(t));
}

/* 细簇关键词表：从簇名+判定规则手工提炼的强特征词（规则层，无需 LLM）。
   键 = taxonomy_fine.json 的簇名（除 ZZ-分析类-转对接）。 */
export const CLUSTER_LEXICON = {
  'DS-数据集替换调整': ['换成', '替换', '更换', '换用', '更新数据集', '改为其他数据', '替代数据', '新的数据集', '数据集陈旧', '年份久'],
  'DS-样本量统计效力': ['样本量少', '样本量不够', '样本数太少', '例数少', '组间不平衡', '统计效力', '审稿人会质疑样本', '样本够不够', '支撑结论'],
  'DS-适用性与信息匹配': ['是否适用', '组织匹配', '物种匹配', '平台一致', '批次效应', '临床信息齐全', '分组信息', '能否胜任', '数据匹配', '适配'],
  'DS-数据集信息查询': ['哪些数据库', '数据集版本', '样本量是多少', '年限', '用了哪几个数据集', '数据来源是', 'GSE号', '数据集信息'],
  'DS-验证数据补充': ['外部验证', '验证数据集', '增加验证', '验证集数量', '独立验证', '补充验证', '验证队列'],
  'DB-队列库内容年限': ['MIMIC', 'SEER', 'FAERS', 'NHANES', '队列数据库', '病例量', '年份范围', '变量可得', '数据库里有没有', '库内是否包含'],
  'FZ-对照组与分组界定': ['对照组', '正常对照', '健康对照', '如何分组', '分组依据', '高低表达', '界定', '怎么定义组', '疾病组'],
  'FZ-纳排标准与样本量': ['纳入标准', '排除标准', '纳排', 'ICD', '入组', '样本量估算', '入选'],
  'FZ-细胞注释界定': ['细胞注释', '注释依据', 'marker', 'Marker', '注释出', '细胞亚群', '注释不到', '目标细胞', '细胞类型定义'],
  'FA-步骤衔接递进': ['衔接', '递进', '下一步', '上一步结果', '喂给', '承接', 'Part之间', '步骤之间', '割裂', '怎么过渡'],
  'FA-故事主线呼应': ['故事', '主线', '贯穿', '互相印证', '串起来', '整体逻辑闭环', '主题一致'],
  'FA-机制逻辑质询': ['机制是否', '桥接', '伴随', '因果关系', '因果', '证据链', '逻辑是否成立', '说得通', '牵强'],
  'FA-预期结果可达': ['能否做出', '阳性结果', '预期结果', '有把握', '能得到', '结果方向', '做不出来怎么办', '结论成立'],
  'FA-阴性应对预案': ['阴性', '不理想', '筛不出', '备选', '兜底', '没做出来', '结果不好', '备选方案'],
  'FA-选题创新必要性': ['创新性', '必要性', '临床意义', '已有研究', '重复', '新意', '指南已有', '是否有必要'],
  'FA-题目定位调整': ['题目', '定位', '改写', '术语', '研究方向', '结局', '概念', '标题', '文章定位', 'research gap'],
  'FA-分析聚焦主轴': ['围绕', '聚焦', '主轴', '重点突出', '支线', '为核心', '为主线', '目的服务', '突出'],
  'FA-个性化关注请求': ['重点关注', '额外关注', '特别关注', '预设', '锚点', '我们关注', '我们感兴趣', '感兴趣的基因', '感兴趣的细胞'],
  'BJ-表型基因集来源': ['基因集', '表型定义', '暴露定义', '来源是', '权威', '构建方式', 'GMVA', '孟德尔', 'Rice', 'rhw', '怎么定义的', '依据什么'],
  'SJ-方案事实核对': ['是不是', '是否属实', '什么意思', '哪一版', '核对', '确认一下', '名词解释', '是指'],
  'SW-湿实验衔接': ['湿实验', '实验验证', '验证实验', '可验证', '候选基因清单', 'qPCR验证', '实验安排', '给到基因'],
  'SY-包含内容确认': ['包含', '含有', '是否保留', '案例图', '套餐', '交付什么', '有没有.图', '示例图'],
  'SY-流程沟通确认': ['流程', '时间', '周期', '提前提供', '沟通机制', '复核', '确认流程', '多久', '工期', '什么时候给'],
  // SY-增项置换付费 已于 2026-11-25 移出可答簇（铁律层拦截，见 DEFER_PATTERNS）；范式定义仍保留在 paradigms_*.json。
};

const ANSWERABLE_CLUSTERS = Object.keys(CLUSTER_LEXICON);

export function answerableClusters() {
  return [...ANSWERABLE_CLUSTERS];
}

/* 规则层分簇：按关键词命中数打分，最高且 >0 才算命中。 */
export function classifyByLexicon(text) {
  const t = String(text || '');
  let best = null;
  let bestScore = 0;
  for (const [cluster, kws] of Object.entries(CLUSTER_LEXICON)) {
    const score = kws.reduce((n, kw) => n + (t.includes(kw) ? 1 : 0), 0);
    if (score > bestScore) {
      best = cluster;
      bestScore = score;
    }
  }
  return bestScore > 0 ? { cluster: best, score: bestScore } : null;
}

/* LLM 分簇兜底：给候选簇名+规则，让模型选一个；返回非法簇名时回 null（由上层保守转办）。 */
export async function classifyWithLlm(text, taxonomy, llm) {
  const candidates = (taxonomy || answerableClusters()).map((c) => c.name || c);
  const content = await llm.chat(
    [
      {
        role: 'system',
        content:
          '你是方案答疑流水线的分诊器。判断客户问句属于哪个簇。只输出 JSON：' +
          '{"cluster":"<候选簇名之一>"}。候选簇：\n' +
          candidates.join('\n'),
      },
      { role: 'user', content: String(text || '').slice(0, 2000) },
    ],
    { json: true }
  );
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    const m = /\{[\s\S]*\}/.exec(content);
    if (!m) return null;
    parsed = JSON.parse(m[0]);
  }
  const c = parsed && parsed.cluster;
  return candidates.includes(c) ? c : null;
}

/* 单条分诊主入口：{ exit: 'defer'|'answer', cluster, reason }。
   llm 可注入；taxonomy 为簇定义数组（taxonomy_fine.json 的 clusters）。 */
export async function triageItem(item, { taxonomy, llm } = {}) {
  if (isDeferredByRule(item.text)) {
    return { exit: 'defer', cluster: 'ZZ-分析类-转对接', reason: '命中铁律：分析方法/参数/统计/图表/分析量/敲除筛选深度/增项置换付费/投稿分区类问句不答' };
  }
  const lex = classifyByLexicon(item.text);
  if (lex) return { exit: 'answer', cluster: lex.cluster, reason: `词表命中（${lex.score} 个特征词）` };
  if (llm) {
    const c = await classifyWithLlm(item.text, taxonomy, llm);
    if (c) return { exit: 'answer', cluster: c, reason: 'LLM 分诊' };
  }
  return { exit: 'defer', cluster: 'ZZ-分析类-转对接', reason: '无法判簇，保守转办' };
}
