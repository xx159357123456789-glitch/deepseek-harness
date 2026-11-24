// 答疑引擎 · 知识库查参考（395 对历史答疑）
// 用途边界：只作口径参考片段交给 LLM，禁止照抄进答复。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/* 知识库根目录（可用环境变量 KB_WORK_DIR 覆盖；默认为本次标数工作目录）。 */
export function kbDir() {
  return process.env.KB_WORK_DIR || 'D:/fady/kb/_work';
}

/* 细簇 → 粗簇（pairs_v3 的 cluster 字段）映射。ZZ 不映射（转办不查库）。 */
const FINE_TO_COARSE = {
  'DS-数据集替换调整': '数据集选择与替换',
  'DS-样本量统计效力': '数据集选择与替换',
  'DS-适用性与信息匹配': '数据集选择与替换',
  'DS-数据集信息查询': '数据集选择与替换',
  'DS-验证数据补充': '数据集选择与替换',
  'DB-队列库内容年限': '数据集选择与替换',
  'FZ-对照组与分组界定': '分组与样本定义',
  'FZ-纳排标准与样本量': '分组与样本定义',
  'FZ-细胞注释界定': '分组与样本定义',
  'FA-步骤衔接递进': '方案设计与研究逻辑',
  'FA-故事主线呼应': '方案设计与研究逻辑',
  'FA-机制逻辑质询': '方案设计与研究逻辑',
  'FA-预期结果可达': '方案设计与研究逻辑',
  'FA-阴性应对预案': '方案设计与研究逻辑',
  'FA-选题创新必要性': '方案设计与研究逻辑',
  'FA-题目定位调整': '方案设计与研究逻辑',
  'FA-分析聚焦主轴': '方案设计与研究逻辑',
  'FA-个性化关注请求': '方案设计与研究逻辑',
  'BJ-表型基因集来源': '表型与基因集来源',
  'SJ-方案事实核对': '方案设计与研究逻辑',
  'SW-湿实验衔接': '实验验证衔接',
  'SY-包含内容确认': '商务与交付边界',
  'SY-流程沟通确认': '商务与交付边界',
  'SY-增项置换付费': '商务与交付边界',
};

export function coarseClusterOf(fineCluster) {
  return FINE_TO_COARSE[fineCluster] || null;
}

/* 加载 395 对（一次性读入内存；调用方可在进程内缓存返回值）。 */
export function loadPairs(dir = kbDir()) {
  const file = path.join(dir, 'pairs_v3_reconstructed.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/* 简易中文关键词评分：抽 2-gram + 命中计数。 */
function bigrams(s) {
  const t = String(s || '').replace(/\s+/g, '');
  const out = new Set();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

function scorePair(pair, qGrams, keywords) {
  let score = 0;
  for (const g of qGrams) if (pair.question && pair.question.includes(g)) score += 1;
  for (const kw of keywords) {
    if (pair.question && pair.question.includes(kw)) score += 3;
    if (pair.answer && pair.answer.includes(kw)) score += 1;
  }
  return score;
}

/* 簇内查参考：按关键词评分取 top N（默认 3）。无簇或无命中时退化为全库评分。
   返回 [{ question, answer, cluster, doc, score }]。 */
export function findRefs(itemText, fineCluster, pairs, topN = 3) {
  const list = Array.isArray(pairs) ? pairs : [];
  if (!list.length) return [];
  const qGrams = [...bigrams(itemText)].slice(0, 80);
  const keywords = (String(itemText || '').match(/[\u4e00-\u9fa5A-Za-z]{2,12}/g) || []).slice(0, 12);
  const coarse = coarseClusterOf(fineCluster);
  const inCluster = coarse ? list.filter((p) => p.cluster === coarse) : [];
  const pool = inCluster.length ? inCluster : list;
  const scored = pool
    .map((p) => ({ ...p, score: scorePair(p, qGrams, keywords) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, topN).map(({ question, answer, cluster, doc, score }) => ({
    question,
    answer,
    cluster,
    doc,
    score,
  }));
}
