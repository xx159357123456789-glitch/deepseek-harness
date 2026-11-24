/* 飞书台账同步脚本（零依赖 · 只读飞书不写台账）
   用途：读多维表格 tblz6NxDhEQiaCCZ（自动化方案设计表，套路目录）的
        模板ID / 文件名原文 / 活动标签(MultiSelect) / 在售状态 / 标准化（自动化）
        / 套路大类 / 工作量 / 海报产品名
   写出：assets/scheme/feishu-ledger.json（随发布部署；服务端读它生成 STEP1 筛选项）
   凭证（不进 git）：本地 C:/Users/xiaozhan/Desktop/123132.txt；
                    云端设 FEISHU_CRED_FILE=<service.env 路径>
   用法：node scripts/sync-feishu-ledger.mjs
   （2026-11-24 起：同一套拉取逻辑也在服务端 POST /api/sync-ledger，网页按钮可触发） */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncLedger, DEFAULT_CRED_PATH } from '../ledger-sync.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, '..', 'assets', 'scheme', 'feishu-ledger.json');

async function main() {
  const credPath = process.env.FEISHU_CRED_FILE || DEFAULT_CRED_PATH;
  const ledger = await syncLedger({ outPath: OUT, credPath });
  const tagDist = {};
  const catDist = {};
  for (const row of ledger.rows) {
    for (const tag of row.activityTags) tagDist[tag] = (tagDist[tag] || 0) + 1;
    for (const cat of row.categories) catDist[cat] = (catDist[cat] || 0) + 1;
  }
  console.log(`台账已落盘：${OUT}`);
  console.log(`行数 ${ledger.rows.length} | 活动标签 ${Object.keys(tagDist).length} 种 → ${JSON.stringify(tagDist)}`);
  console.log(`套路大类 ${Object.keys(catDist).length} 种 → ${JSON.stringify(catDist)}`);
  console.log(`凭证来源：${credPath}（只读飞书，未写台账）`);
}

main().catch((err) => {
  console.error('同步失败：', err.message);
  process.exit(1);
});
