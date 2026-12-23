// 从 stats.json / review-sets.jsonl / sample20.json 组装归一统计报告
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const WORK = 'D:/sqtl/assets/GEO/enrich-tools';
const REPORT = 'D:/sqtl/assets/GEO/2026-11-24-curated-library-enrich-report.md';

const stats = JSON.parse(readFileSync(path.join(WORK, 'stats.json'), 'utf8'));
const sample = JSON.parse(readFileSync(path.join(WORK, 'sample20.json'), 'utf8'));
const review = existsSync(path.join(WORK, 'review-sets.jsonl'))
  ? readFileSync(path.join(WORK, 'review-sets.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
  : [];

const j = (v) => JSON.stringify(v);
const mdTable = (rows, header) =>
  ['| ' + header.join(' | ') + ' |', '|' + header.map(() => '---').join('|') + '|', ...rows].join('\n');

review.sort((a, b) => b.affectedRows - a.affectedRows);

const parts = [];
parts.push(`# 精选库疾病别名归一报告（2026-11-24）

## 口径说明

- 任务书称 3,514 条 = \`curated-library.jsonl\` 3,250 行（入库）+ \`curated-quarantine.jsonl\` 264 行（隔离区）。
- 本次按任务指定输入只处理 **入库 3,250 行**；隔离区属「精选库其他资产」，未触碰。
- 归一以「别名集」为单位去重执行：3,250 行 → **${stats.uniqueSets} 个唯一别名集**，同集行共享归一结果，再映射回每一行。

## 统计

| 指标 | 数值 |
|---|---|
| 源记录行数 | ${stats.sourceRows} |
| 唯一别名集 | ${stats.uniqueSets} |
| 高置信行（high） | ${stats.rowsHigh} |
| 低置信行（low） | ${stats.rowsLow} |
| 跳过行（skipped，LLM 连续失败） | ${stats.rowsSkipped} |
| 人工复核建议集数 | ${stats.reviewSetCount} |
| LLM 调用次数（含重试） | ${stats.llmCalls} |
| 批次总数 / 失败批次 | ${stats.batchesTotal} / ${stats.batchesFailed} |

## 归一规则（写进提示词，全部条目同规则执行）

1. 综合全部别名与 groups 分组描述判断数据集研究疾病；
2. 输出 1-3 个医学规范中文标准病名（如「2型糖尿病」「急性B淋巴细胞白血病」）；
3. 噪音别名（对话残留、手术/操作、生理过程、物种描述）忽略不硬凑；
4. 截断片段由 groups 上下文可唯一确定的正常归一，否则置 low 转人工；
5. 无法确定 → 空数组 + low + 原因；模型连续失败 → skipped 记录不硬凑。

## 抽验 20 条对照表（随机种子 20261124，可复现）

${mdTable(sample.map((s) => `| ${s.gse} | ${j(s.diseases)} | ${j(s.standardDiseases)} | ${s.stdConfidence} |`), ['GSE', '原别名 (diseases)', '归一结果 (standardDiseases)', '置信'])}

## 人工复核建议清单（低置信/跳过，按影响行数降序）

完整清单见 \`assets/GEO/enrich-tools/review-sets.jsonl\`（含全部 ${review.length} 个集）。影响行数最多的前 20 条：

${mdTable(review.slice(0, 20).map((r) => `| ${r.exampleGse} | ${j(r.diseases)} | ${j(r.std)} | ${r.conf} | ${r.why} | ${r.affectedRows} |`), ['示例GSE', '原别名', '现结果', '置信', '原因', '影响行数'])}

## 产出

- \`assets/GEO/curated-library-enriched.jsonl\`：原 3,250 行逐行原样保留 + 追加 \`standardDiseases\`（数组）、\`stdConfidence\`（high/low/skipped）、\`stdNote\`（低置信原因，仅非 high 行）三列。
- \`assets/GEO/enrich-tools/\`：脚本 \`enrich-disease.mjs\`、断点状态 \`state-sets.jsonl\`、复核清单 \`review-sets.jsonl\`、抽验样本 \`sample20.json\`、统计 \`stats.json\`。
`);

writeFileSync(REPORT, parts.join('\n'));
console.log('报告已写：' + REPORT);
