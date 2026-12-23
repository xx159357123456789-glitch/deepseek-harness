/* mimic-original/backend/docx-tables.mjs · 零依赖 docx 表格解析（替代 py parse_docx，targeted TDD）
   docx = zip（word/document.xml）：<w:tbl><w:tr><w:tc> 文本抽取。
   纯同步、确定性、无子进程——与 py 解析的行数漂移根除。Node 可测。 */

import { inflateRawSync } from 'node:zlib';

/** 最小 zip 读取（EOCD→中央目录→inflateRaw） */
export function readZipEntries(buf) {
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('docx: EOCD not found');
  const count = buf.readUInt16LE(i + 10);
  let p = buf.readUInt32LE(i + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, csize, lho });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return entries.map((e) => {
    const h = e.lho;
    if (buf.readUInt32LE(h) !== 0x04034b50) throw new Error('docx: bad local header ' + e.name);
    const nameLen = buf.readUInt16LE(h + 26);
    const extraLen = buf.readUInt16LE(h + 28);
    const dataStart = h + 30 + nameLen + extraLen;
    const raw = buf.slice(dataStart, dataStart + e.csize);
    return { name: e.name, data: e.method === 0 ? raw : inflateRawSync(raw) };
  });
}

function xmlText(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

function cellsOf(rowXml) {
  // 打回工单 D1 修复：先按 <w:tc> 边界切单元格块，再在每块内抽 <w:t> 文本。
  // 旧实现直接在整行上抽 w:t，空单元格（无 w:t）会让非贪婪匹配跨 tc 吞后续 XML。
  const cells = [];
  for (const cM of rowXml.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)) {
    const tcXml = cM[1];
    const texts = [...tcXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => xmlText(m[1]));
    cells.push(xmlText(texts.join('')).trim());
  }
  return cells;
}

/** docx Buffer → 表格数组（每表 = 行数组，每行 = 单元格文本数组）。仅抽 w:tbl。 */
export function parseDocxTablesFromBuffer(buf) {
  const entries = readZipEntries(buf);
  let xml = '';
  for (const e of entries) {
    if (e.name === 'word/document.xml') {
      xml = e.data.toString('utf8');
      break;
    }
  }
  if (!xml) return { tables: [] };
  const tables = [];
  for (const tM of xml.matchAll(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g)) {
    const rows = [];
    for (const rM of tM[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
      rows.push(cellsOf(rM[1]));
    }
    if (rows.length) tables.push(rows);
  }
  return { tables };
}

/** 从多张表里选 grouped 表（浏览器真链第二还原钉死）：本地 R 与原站都输出 overall（2 列）+ grouped（5 列）两张表，
    两表行数常相同——「取最长」会错选 overall，导致表头 N 提取与数据行映射全灭。
    规则：优先表头同时含 No 与 Yes 列头的表；否则回退最长表。 */
export function pickGroupedTable(tables) {
  const arr = (tables || []).filter((t) => Array.isArray(t) && t.length);
  const byHeader = arr.find((t) => {
    const head = t[0].map((c) => String(c));
    return head.some((c) => /^No\b/.test(c)) && head.some((c) => /^Yes\b/.test(c));
  });
  if (byHeader) return byHeader;
  return arr.reduce((best, t) => (!best || t.length > best.length ? t : best), null);
}

/** grouped 表头文本 → { totalN, survivalN, deathN }（原站契约 120/103/17 形态；本地 R 为 "Overall  N = 652" 双空格） */
export function extractHeaderNs(headerText) {
  const nMatch = String(headerText || '').match(/Overall\s*N\s*=\s*(\d+)/);
  const sMatch = String(headerText || '').match(/No\s*N\s*=\s*(\d+)/);
  const dMatch = String(headerText || '').match(/Yes\s*N\s*=\s*(\d+)/);
  return { totalN: nMatch ? Number(nMatch[1]) : 0, survivalN: sMatch ? Number(sMatch[1]) : 0, deathN: dMatch ? Number(dMatch[1]) : 0 };
}

/** grouped 表 → 前端 table1 行（原站 parse_docx.py 等价：跳表头与脚注，Variable/Overall/Survivor/NonSurvivor/p-value） */
export function mapTable1Rows(groupedTable) {
  const rows = [];
  const t = groupedTable || [];
  for (let ri = 1; ri < t.length; ri++) {
    const cells = t[ri];
    if (!Array.isArray(cells) || cells.length < 4) continue;
    const c0 = String(cells[0]);
    // 脚注行：全列相同文本（或数据列全空且首列含 test 关键词）→ 跳过
    if (cells.slice(1).every((c) => String(c) === c0)) continue;
    rows.push({
      Variable: c0,
      Overall: String(cells[1] || '-'),
      Survivor: String(cells[2] || '-'),
      NonSurvivor: String(cells[3] || '-'),
      'p-value': String(cells[4] || '-'),
      Type: /Fisher|卡方|chi/i.test(c0) ? 'footnote' : 'categorical',
    });
  }
  return rows;
}

export default parseDocxTablesFromBuffer;
