/* mimic-original/xlsx-reader.mjs · 最小 XLSX 读取器（零依赖；仅支持本场景）
   用途：解析原站 /exposure_factors.xlsx（无 sharedStrings、内联字符串 t="str"、单工作表）。
   实现：EOCD → 中央目录 → 本地头 → zlib.inflateRaw（method 8）或原样（method 0）→ 正则抽单元格。
   只读数据（暴露清单元数据），不含任何患者数据；不落盘、不打日志。 */

import { inflateRawSync } from 'node:zlib';

/** 解析 xlsx Buffer → { sheets: { name: rows[][] }, sheetNames: [] }（行内空单元格补齐） */
export function readXlsx(buf) {
  const entries = readZipDirectory(buf);
  const files = new Map();
  for (const e of entries) files.set(e.name, unzip(buf, e));
  const workbookXml = text(files.get('xl/workbook.xml')) || '';
  const relsXml = text(files.get('xl/_rels/workbook.xml.rels')) || '';
  const sheetNames = [...workbookXml.matchAll(/<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map((m) => ({
    name: xmlDecode(m[1]),
    rid: m[2],
  }));
  const ridTarget = new Map(
    [...relsXml.matchAll(/<Relationship[^>]*Id="([^"]*)"[^>]*Target="([^"]*)"/g)].map((m) => [m[1], m[2]])
  );
  const sheets = {};
  const order = [];
  for (const s of sheetNames) {
    let target = ridTarget.get(s.rid) || '';
    target = target.replace(/^\//, '').replace(/^xl\//, '');
    const key = target.startsWith('worksheets/') ? `xl/${target}` : `xl/worksheets/${target}`;
    let xml = text(files.get(key));
    if (!xml) {
      // 兜底：按顺序取第一个 worksheet
      for (const [name, data] of files) {
        if (name.includes('worksheets/') && name.endsWith('.xml')) { xml = text(data); break; }
      }
    }
    if (!xml) continue;
    sheets[s.name] = parseSheet(xml);
    order.push(s.name);
  }
  return { sheetNames: order, sheets };
}

function text(data) {
  return data ? data.toString('utf8') : '';
}

function readZipDirectory(buf) {
  // 找 EOCD（从尾部向前）
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('xlsx: EOCD not found');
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
  return entries;
}

function unzip(buf, e) {
  const h = e.lho;
  if (h + 30 > buf.length || buf.readUInt32LE(h) !== 0x04034b50) throw new Error(`xlsx: bad local header for ${e.name}`);
  const nameLen = buf.readUInt16LE(h + 26);
  const extraLen = buf.readUInt16LE(h + 28);
  const dataStart = h + 30 + nameLen + extraLen;
  const raw = buf.slice(dataStart, dataStart + e.csize);
  return e.method === 0 ? raw : inflateRawSync(raw);
}

/** 解析 worksheet XML → 二维数组（t="str"/t="s"/默认数字；仅支持内联字符串与缺失 sharedStrings 时的降级） */
function parseSheet(xml) {
  const rows = [];
  for (const rowM of xml.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowIdx = Number(rowM[1]);
    const cells = {};
    for (const cM of rowM[2].matchAll(/<c r="([A-Z]+)(\d+)"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = colToIndex(cM[1]);
      const attrs = cM[3] || '';
      const inner = cM[4] || '';
      const typeM = attrs.match(/t="([^"]+)"/);
      const type = typeM ? typeM[1] : '';
      let value = '';
      if (type === 'inlineStr') {
        value = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('');
      } else {
        const vM = inner.match(/<v(?:[^>]*)>([\s\S]*?)<\/v>/);
        if (vM) value = vM[1];
      }
      cells[col] = xmlDecode(String(value));
    }
    rows[rowIdx - 1] = cells;
  }
  // 展开为稠密二维数组（maxCol 为最大列索引 +1 = 列数；否则吞掉最后一列）
  const maxCol =
    rows.reduce((m, r) => Math.max(m, ...Object.keys(r).map(Number), -1), -1) + 1;
  return rows.filter(Boolean).map((r) => {
    const line = [];
    for (let c = 0; c < maxCol; c++) line.push(r[c] != null ? r[c] : '');
    return line;
  });
}

function colToIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function xmlDecode(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

/** 暴露清单专用：解析「常用暴露名/中文名/是否是复合指标/计算公式/变量说明/参考文献PMID/基础指标1..6」表 → UI 数据 */
export function parseExposureWorkbook(buf) {
  const { sheets, sheetNames } = readXlsx(buf);
  const rows = sheets[sheetNames[0]] || [];
  if (!rows.length) return { indicators: [] };
  const header = rows[0].map((h) => String(h).trim());
  const colOf = (name) => header.indexOf(name);
  const cEn = colOf('常用暴露名');
  const cCn = colOf('中文名');
  const cCompound = colOf('是否是复合指标');
  const cFormula = colOf('计算公式（复合指标需要填）') >= 0 ? colOf('计算公式（复合指标需要填）') : header.findIndex((h) => h.includes('计算公式'));
  const cDesc = colOf('变量说明');
  const cPmid = colOf('参考文献PMID') >= 0 ? colOf('参考文献PMID') : header.findIndex((h) => h.includes('PMID'));
  const metricCols = [];
  header.forEach((h, idx) => {
    if (/^基础指标\d+$/.test(h)) metricCols.push(idx);
  });
  const indicators = [];
  for (const row of rows.slice(1)) {
    const nameEn = String(row[cEn] || '').trim();
    const name = String(row[cCn] || '').trim();
    if (!nameEn && !name) continue;
    const compound = String(row[cCompound] || '').trim() === '是';
    const metrics = [];
    for (const mc of metricCols) {
      const raw = String(row[mc] || '').trim();
      if (!raw) continue;
      // 格式：显示名；英文名称：xxx；单位：yyy；时间窗口选择：w1；w2；…
      const parts = raw.split('；').map((s) => s.trim()).filter(Boolean);
      const displayName = parts[0] || '';
      const enM = raw.match(/英文名称：([^；]+)/);
      const unitM = raw.match(/单位：([^；]+)/);
      const winM = raw.match(/时间窗口选择：([\s\S]+)$/);
      const windowLabels = winM ? winM[1].split('；').map((s) => s.trim()).filter(Boolean) : [];
      metrics.push({
        displayName,
        name: enM ? enM[1].trim() : '',
        unit: unitM ? unitM[1].trim() : '',
        windowLabels,
      });
    }
    indicators.push({
      nameEn,
      name,
      isCompound: compound,
      formula: String(row[cFormula] || '').trim(),
      description: String(row[cDesc] || '').trim(),
      pmid: String(row[cPmid] || '').trim(),
      metrics,
    });
  }
  return { indicators };
}
