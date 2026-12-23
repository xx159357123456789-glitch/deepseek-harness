// 方案设计群历史采集器（答疑机器人身份）
// 用法: node harvest.mjs <凭证文件> inventory|download
// inventory: 全量翻页 2026-01-01~今，输出统计 + 文件清单 manifest
// download:  按 manifest 下载全部文件消息附件到目标目录（只对 msg_type=file）
import fs from 'node:fs';
import path from 'node:path';

const CREDS_PATH = process.argv[2];
const MODE = process.argv[3] || 'inventory';
const BASE = 'https://open.feishu.cn/open-apis';
const CHAT_ID = 'oc_4dff92eb16989ecff8771dcd7d17425f'; // 方案设计
const START_TS = Math.floor(new Date('2026-01-01T00:00:00+08:00').getTime() / 1000);
const END_TS = Math.floor(Date.now() / 1000);
const MANIFEST = 'C:/Users/xiaozhan/AppData/Local/Temp/feishu-permcheck/manifest.json';
const OUT_DIR = 'D:/sqtl/assets/scheme/_incoming/feishu-fangan-qun-20261119';
const KEYWORDS = [/极速交付/i, /10\s*(?:day|ady)/i, /14\s*day/i, /28\s*day/i, /30\s*day/i];
const SCHEME_LABELS = ['极速交付', '10DAY', '14DAY', '28DAY', '30DAY'];

const TOKEN_CACHE = 'C:/Users/xiaozhan/AppData/Local/Temp/feishu-permcheck/token-cache.json';
function parseCreds(txt) {
  let appId, secret;
  for (const line of txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
    const m = line.match(/^([^:：]+)[：:]\s*(.+)$/);
    const v = m ? m[2].trim() : line;
    const k = m ? m[1].trim().toLowerCase() : '';
    if (/^cli_[A-Za-z0-9]+$/.test(v)) { appId = appId || v; continue; }
    if (k.includes('secret') || (!m && v.length >= 20 && /^[A-Za-z0-9]+$/.test(v))) { secret = secret || v; }
  }
  return { appId, secret };
}
async function getToken(appId, secret) {
  try {
    const c = JSON.parse(fs.readFileSync(TOKEN_CACHE, 'utf8'));
    if (c.token && c.expireAt > Date.now() + 60000) return c.token;
  } catch {}
  const j0 = await (await fetch(`${BASE}/auth/v3/tenant_access_token/internal`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: secret }),
  })).json();
  if (!(j0.code === 0 && j0.tenant_access_token)) throw new Error(`token FAIL code=${j0.code} msg=${j0.msg}`);
  fs.writeFileSync(TOKEN_CACHE, JSON.stringify({ token: j0.tenant_access_token, expireAt: Date.now() + (j0.expire - 120) * 1000 }));
  return j0.tenant_access_token;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function apiGet(url, H, tries = 5) {
  for (let i = 0; i < tries; i++) {
    let r, text;
    try {
      r = await fetch(url, { headers: { ...H, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } });
      text = await r.text();
    } catch (e) {
      console.log(`  [网络] 第${i + 1}次 ${e.message}`);
      await sleep(3000 * (i + 1)); continue;
    }
    let j = null;
    try { j = JSON.parse(text); } catch {}
    if (!j) {
      console.log(`  [非JSON] status=${r.status} 第${i + 1}次 body前80字符=${JSON.stringify(text.slice(0, 80))}`);
      if (i < tries - 1) { await sleep(5000 * (i + 1)); continue; }
      throw new Error(`连续非JSON响应 status=${r.status} body前80=${JSON.stringify(text.slice(0, 80))}`);
    }
    if (j.code === 0) return j;
    if (i < tries - 1) { console.log(`  [重试] code=${j.code} msg=${j.msg} 第${i + 1}次`); await sleep(3000 * (i + 1)); continue; }
    throw new Error(`API code=${j.code} msg=${j.msg}`);
  }
}

function matchSchemes(name) {
  const hits = [];
  KEYWORDS.forEach((re, i) => { if (re.test(name)) hits.push(SCHEME_LABELS[i]); });
  return hits;
}

async function main() {
  const { appId, secret } = parseCreds(fs.readFileSync(CREDS_PATH, 'utf8'));
  const token = await getToken(appId, secret);
  const H = { Authorization: `Bearer ${token}` };

  if (MODE === 'inventory') {
    let pageToken = '', hasMore = true, pages = 0;
    const all = [], fileMsgs = [];
    const parseFails = [];
    while (hasMore) {
      const url = `${BASE}/im/v1/messages?container_id_type=chat&container_id=${CHAT_ID}&start_time=${START_TS}&end_time=${END_TS}&page_size=50&sort=ByCreateTimeAsc${pageToken ? `&page_token=${pageToken}` : ''}`;
      const j = await apiGet(url, H);
      const items = j.data?.items || [];
      pages++;
      for (const it of items) {
        all.push(it);
        if (it.msg_type === 'file') {
          let f = {};
          try {
            f = it.body?.content ? JSON.parse(it.body.content) : {};
          } catch {
            parseFails.push({ message_id: it.message_id, contentPrefix: (it.body?.content || '').slice(0, 60) });
          }
          fileMsgs.push({
            message_id: it.message_id,
            file_key: f.file_key || null,
            file_name: f.file_name || `(无名:${(it.body?.content || '').slice(0, 30)})`,
            create_time: Number(it.create_time), // 毫秒
            schemes: matchSchemes(f.file_name || ''),
          });
        }
      }
      hasMore = !!j.data?.has_more;
      pageToken = j.data?.page_token || '';
      if (pages % 10 === 0) console.log(`  …已翻 ${pages} 页，累计 ${all.length} 条`);
      await sleep(400);
    }
    const fmt = ms => new Date(ms).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
    const types = {};
    for (const it of all) types[it.msg_type] = (types[it.msg_type] || 0) + 1;
    const matched = fileMsgs.filter(f => f.schemes.length);
    const byScheme = {};
    for (const lb of SCHEME_LABELS) byScheme[lb] = fileMsgs.filter(f => f.schemes.includes(lb)).length;
    console.log(`=== 盘点完成 ===`);
    console.log(`翻页 ${pages} 页，消息总数 ${all.length}（时间窗 ${fmt(START_TS * 1000)} ~ ${fmt(Date.now())}）`);
    console.log(`消息实际最早 ${fmt(all.length ? Number(all[0].create_time) : 0)}，最晚 ${fmt(all.length ? Number(all[all.length - 1].create_time) : 0)}`);
    console.log(`类型分布: ${JSON.stringify(types)}`);
    console.log(`文件消息 ${fileMsgs.length} 个，其中命中套路关键词 ${matched.length} 个`);
    console.log(`按套路分布: ${JSON.stringify(byScheme)}`);
    if (parseFails.length) {
      console.log(`⚠ ${parseFails.length} 条文件消息内容无法解析（file_key 未知，无法下载）:`);
      parseFails.slice(0, 10).forEach(p => console.log(`  - ${p.message_id} content=${JSON.stringify(p.contentPrefix)}`));
    }
    fs.writeFileSync(MANIFEST, JSON.stringify({ window: { start: START_TS * 1000, end: END_TS * 1000 }, chatId: CHAT_ID, fileMsgs, totalMsgs: all.length }, null, 2));
    console.log(`manifest 已写: ${MANIFEST}`);
  }

  if (MODE === 'download') {
    const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const targets = m.fileMsgs.filter(f => f.schemes.length);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    let ok = 0, fail = 0, skip = 0;
    const errors = [];
    for (const f of targets) {
      const safe = f.file_name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 100);
      const dateTag = new Date(f.create_time).toISOString().slice(0, 10);
      const mid = f.message_id.replace(/^om_/, '').slice(-8); // 消息指纹，防同名覆盖
      const extM = safe.match(/(\.[A-Za-z0-9]+)?$/);
      const ext = extM && extM[1] ? extM[1] : '';
      const stem = ext ? safe.slice(0, safe.length - ext.length) : safe;
      const out = path.join(OUT_DIR, `${dateTag}_${stem}_${mid}${ext}`);
      if (fs.existsSync(out) && fs.statSync(out).size > 0) { skip++; continue; }
      try {
        const url = `${BASE}/im/v1/messages/${f.message_id}/resources/${f.file_key}?type=file`;
        const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) { throw new Error(`HTTP ${r.status}`); }
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 100) throw new Error(`响应过小(${buf.length}B)，疑似错误响应`);
        fs.writeFileSync(out, buf);
        ok++;
        if ((ok + skip) % 10 === 0) console.log(`  …已下载 ${ok} 个`);
        await sleep(200);
      } catch (e) {
        fail++;
        errors.push(`${f.file_name}: ${e.message}`);
      }
    }
    console.log(`=== 下载完成 ===`);
    console.log(`命中套路文件 ${targets.length} 个：成功 ${ok}，跳过(已存在) ${skip}，失败 ${fail}`);
    // 未命中但也一并下载，做全量留底
    const others = m.fileMsgs.filter(f => !f.schemes.length);
    let ok2 = 0, fail2 = 0;
    for (const f of others) {
      const safe = f.file_name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 120);
      const dateTag = new Date(f.create_time).toISOString().slice(0, 10);
      const out = path.join(OUT_DIR, `_unmatched_${dateTag}_${safe}`);
      if (fs.existsSync(out) && fs.statSync(out).size > 0) continue;
      try {
        const url = `${BASE}/im/v1/messages/${f.message_id}/resources/${f.file_key}?type=file`;
        const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 100) throw new Error(`响应过小(${buf.length}B)`);
        fs.writeFileSync(out, buf);
        ok2++;
        await sleep(200);
      } catch (e) { fail2++; errors.push(`[其他]${f.file_name}: ${e.message}`); }
    }
    console.log(`未命中文件 ${others.length} 个：成功 ${ok2}，失败 ${fail2}（一并留底在 _unmatched_ 前缀下）`);
    if (errors.length) { console.log(`--- 失败明细（前 20 条）---`); errors.slice(0, 20).forEach(e => console.log('  ' + e)); }
  }
}

main().catch(e => { console.log('FATAL: ' + e.message); process.exit(1); });
