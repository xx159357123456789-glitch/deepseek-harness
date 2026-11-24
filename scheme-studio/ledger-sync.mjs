/* 飞书台账拉取（单一实现）：多维表格 → 台账快照 JSON
   两处使用：① 命令行 scripts/sync-feishu-ledger.mjs（手动同步）
             ② 服务端 POST /api/sync-ledger（网页「刷新台账」按钮，2026-11-24 工单）
   只读飞书，不写台账；凭证只在本进程内使用，不回显、不入日志。 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { customerFromFileName } from './bibliometrics.js';

export const LEDGER_APP_ID = 'I6XzbLsdOasEoMs6Ev5cKUIjnQc'; // 多维表格所属应用
export const LEDGER_TABLE_ID = 'tblz6NxDhEQiaCCZ'; // 自动化方案设计表（套路目录）
export const DEFAULT_CRED_PATH = 'C:/Users/xiaozhan/Desktop/123132.txt';
export const TOKEN_URL = 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal';
export const recordsUrl = (pageToken = '') =>
  `https://open.feishu.cn/open-apis/bitable/v1/apps/${LEDGER_APP_ID}/tables/${LEDGER_TABLE_ID}/records?page_size=100${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`;

/* 凭证文件为「键: 值」行；取 App ID / Secret（无键名时退化为第一、第二个值）。 */
export function readFeishuCreds(credPath = DEFAULT_CRED_PATH, readFile = readFileSync) {
  let raw;
  try {
    raw = readFile(credPath, 'utf8');
  } catch (err) {
    throw new Error(`凭证文件不可读：${credPath}（${err.message}）`);
  }
  const kv = {};
  for (const line of String(raw).split('\n')) {
    const m = line.match(/([^:：]+)[:：]\s*(.+)/);
    if (m) kv[m[1].trim()] = m[2].trim();
  }
  const appId = kv['App ID'] || Object.values(kv)[0];
  const secret = kv['Secret'] || Object.values(kv)[1];
  if (!appId || !secret) throw new Error(`凭证解析失败（键：${Object.keys(kv).join('/')}）`);
  return { appId, secret };
}

/* 单元格 → 稳定文本：附件/多选取 name/text；空 → null。 */
export function cellText(v) {
  if (v == null) return null;
  if (typeof v === 'string') return v.trim() || null;
  if (Array.isArray(v)) {
    const parts = v
      .map((x) => (x && typeof x === 'object' ? x.text || x.name || '' : String(x)))
      .map((s) => String(s).trim())
      .filter(Boolean);
    return parts.length ? parts.join('、') : null;
  }
  if (typeof v === 'object') return v.text || v.name || v.file_name || null;
  return String(v);
}

const multiOf = (v) =>
  Array.isArray(v)
    ? v.map((x) => String((x && (x.text || x.name)) || x).trim()).filter(Boolean)
    : [];

/* 飞书记录 → 台账行（纯函数，页面/脚本同口径）。 */
export function ledgerRowsFromRecords(records) {
  return (records || []).map((r) => {
    const f = (r && r.fields) || {};
    const std = f['标准化（自动化）'];
    return {
      recordId: (r && r.record_id) || null,
      templateId: cellText(f['模板ID']),
      fileName: cellText(f['文件名原文']),
      posterName: cellText(f['海报产品名']),
      categories: multiOf(f['套路大类']),
      activityTags: multiOf(f['活动标签']),
      saleStatus: cellText(f['在售状态']),
      standardized: std ? true : false,
      workload: cellText(f['工作量']),
      productName: cellText(f['海报产品名']),
      customer: customerFromFileName(cellText(f['文件名原文']) || ''),
    };
  });
}

/* 拉全量记录（分页）。失败抛错，调用方决定降级口径。 */
export async function fetchLedgerRecords({ credPath = DEFAULT_CRED_PATH, fetchImpl = fetch } = {}) {
  const { appId, secret } = readFeishuCreds(credPath);
  const tok = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: secret }),
  }).then((r) => r.json());
  if (!tok || !tok.tenant_access_token) {
    throw new Error(`取 tenant_access_token 失败：${(tok && tok.msg) || '返回缺少令牌'}`);
  }
  const token = tok.tenant_access_token;
  let items = [];
  let pageToken = '';
  for (let page = 0; page < 50; page++) {
    const res = await fetchImpl(recordsUrl(pageToken), {
      headers: { Authorization: 'Bearer ' + token },
    }).then((r) => r.json());
    if (res && res.code !== 0) throw new Error(`拉取记录失败：code=${res.code} ${res.msg || ''}`);
    const data = (res && res.data) || {};
    items = items.concat(data.items || []);
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return items;
}

/* 拉取 + 落盘快照；返回落盘内容（页面用它立即重算准入，不必等下一次读文件）。 */
export async function syncLedger({
  outPath,
  credPath = DEFAULT_CRED_PATH,
  fetchImpl = fetch,
  now = () => new Date(),
} = {}) {
  const items = await fetchLedgerRecords({ credPath, fetchImpl });
  const ledger = {
    fetchedAt: now().toISOString(),
    source: 'feishu-bitable',
    app: LEDGER_APP_ID,
    table: LEDGER_TABLE_ID,
    rowCount: items.length,
    rows: ledgerRowsFromRecords(items),
  };
  if (outPath) {
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(ledger, null, 1), 'utf8');
  }
  return ledger;
}
