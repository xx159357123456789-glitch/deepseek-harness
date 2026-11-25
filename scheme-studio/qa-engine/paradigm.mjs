// 答疑引擎 · 范式加载与提示词组装
// 范式来源：仓内 qa-engine/data/paradigms_g1/g2/g3.json（2026-11-25 起副本入库，读取优先仓内），
// 缺失时回退外部目录 D:/fady/kb/_work/（KB_WORK_DIR 可覆盖）。记录结构：
// cluster/paradigm{structure,tone,must,forbid}/example。一致性校验见 scripts/check-paradigms.mjs。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kbDir } from './kb.mjs';

/* 仓内范式副本目录（与本文件同级的 data/）。 */
const REPO_PARADIGM_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');

/* 加载三组范式 → Map<cluster, paradigmRecord>。每个文件优先读仓内副本，仓内缺失才回退外部目录。 */
export function loadParadigms(dir = kbDir()) {
  const map = new Map();
  for (const g of ['g1', 'g2', 'g3']) {
    const repoFile = path.join(REPO_PARADIGM_DIR, `paradigms_${g}.json`);
    const file = existsSync(repoFile) ? repoFile : path.join(dir, `paradigms_${g}.json`);
    if (!existsSync(file)) continue;
    const arr = JSON.parse(readFileSync(file, 'utf8'));
    for (const rec of Array.isArray(arr) ? arr : []) {
      if (rec && rec.cluster) map.set(rec.cluster, rec);
    }
  }
  return map;
}

/* 全局规则：逐条写进系统提示（与工单规格逐字对齐）。 */
export const GLOBAL_RULES = [
  '答复面向客户：第一句给结论；分点短句；不复述客户诉求；无任何内部标记/分诊标签；结尾给动作（改哪里/二选一/下一步）。',
  '客户意愿优先：客户点名先满足，做不到如实说，降级中性呈现由客户定夺，禁先推荐省事默认项。',
  '解释性说明配文献：引 PMID 或作者+年份；无法核验时写"（文献待核）"；禁止编造文献；流程/计价/边界类不配文献。',
  '技术能力与分析量额度分开说；分析量数字只能照参考片段原样引用并标注"以往项目口径，需对接确认"。',
  '去AI味：禁"值得注意的是/总而言之/综上所述"，禁排比堆砌。',
];

/* 组装单条可答项的 LLM 提示。
   输入：item（拆条条目）、cluster（细簇名）、paradigmRec（范式记录，可 null）、
   refs（kb 参考片段）、planContext（方案相关段落文本，可空）。
   返回 messages 数组（system + user）。 */
export function buildAnswerPrompt({ item, cluster, paradigmRec, refs, planContext, supplementContext }) {
  const p = (paradigmRec && paradigmRec.paradigm) || null;
  const sysLines = [
    `你是售前方案答疑的撰写人。本次客户问句的分诊簇：${cluster}。`,
    p ? `该簇作答范式：
- 结构：${p.structure}
- 语气：${p.tone}
- 必含：${p.must}
- 禁止：${p.forbid}` : '该簇暂无范式，按全局规则与参考片段口径作答。',
    '全局规则（逐条遵守）：',
    ...GLOBAL_RULES.map((r, i) => `${i + 1}. ${r}`),
    p && paradigmRec.example
      ? `范式示例（仅体会口径，禁止照抄）：\n问：${paradigmRec.example.q}\n答：${paradigmRec.example.a}`
      : '',
    '输出：只输出答复正文本身（面向客户的中文），不带任何标签、前缀或解释。',
  ].filter(Boolean);
  const userLines = [
    '【知识库参考片段（仅口径参考，禁止照抄）】',
    (refs || []).length
      ? (refs || [])
          .map(
            (r, i) =>
              `(${i + 1}) 问：${r.question}\n    答：${r.answer}\n    出处：${r.doc}`
          )
          .join('\n')
      : '（库内无命中——如实按自身知识作答，涉及分析量数字处不编造）',
    planContext ? `\n【方案相关段落（上下文）】\n${planContext.slice(0, 4000)}` : '',
    supplementContext ? `\n【客户提供补充材料摘录（综合评估时参考）】\n${supplementContext.slice(0, 6000)}` : '',
    `\n【客户问句】\n${item.text}`,
    '\n请按上述范式与规则写出答复正文。',
  ].filter(Boolean);
  return [
    { role: 'system', content: sysLines.join('\n') },
    { role: 'user', content: userLines.join('\n') },
  ];
}

/* 转办批注文本（不调 LLM，本地模板生成）。 */
export function buildDeferComment({ item, cluster, refs }) {
  const src = (refs || []).map((r) => r.doc).filter(Boolean).join('、');
  const demand = item.text.length > 60 ? item.text.slice(0, 60) + '…' : item.text;
  return (
    `【转对接分析】客户诉求：${demand}` +
    ` → 对接时确认：①可行性${src ? `（库内相关先例：${src}）` : '（库内无先例，如实注明）'}` +
    `②分析量与计价 ③衔接位置与结果预期 → 登记出处：${src || '无'}（分诊簇：${cluster}）`
  );
}
