/* DS-EDITOR-001 · 阉割版 Word 编辑器内核（零依赖，浏览器/Node 双端纯逻辑）
   选型结论（勘察记录 2026-11-23）：方案 B——WordCraft 桥接面在本瘦身构建里只暴露
   font.add/file.open/save（格式命令为应用内部枚举非桥接 API；工具栏定制需 Rust 重编，
   工单禁改 wordcraft 资产本体）→ 以已批准原型（contenteditable+execCommand）落地。
   本模块承担：docx⇄HTML 往返、绿色审查语义承载（.hl 类）、浏览器内置
   Compression/DecompressionStream(deflate-raw) 做零依赖 zip 读写。
   rPr 子元素按 OOXML CT_RPr 规范序序列化（rFonts<b<i<sz<highlight<u<vertAlign）。 */

/* ---------- crc32（zip 用） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    t[i] = c;
  }
  return t;
})();

export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ---------- 零依赖 zip 读（浏览器内置 DecompressionStream） ---------- */

function u8of(buffer) {
  if (buffer instanceof Uint8Array) return buffer;
  return new Uint8Array(buffer); // ArrayBuffer / TypedArray 视图
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}

async function deflateRaw(bytes) {
  const cs = new CompressionStream('deflate-raw');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(buf);
}

/* 解包 zip（central directory 遍历，逻辑与 generate.mjs parseZip 同源；method 8 走内置流）。
   返回 [{ name, data:Uint8Array }]；跳过目录条目。 */
export async function unzipDoc(buffer) {
  const b = u8of(buffer);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const findEocd = () => {
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) return i;
    }
    throw new Error('未找到 EOCD（不是 zip 或含过大注释）');
  };
  const eocd = findEocd();
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error(`central directory 签名不符 @${off}`);
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commentLen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = new TextDecoder().decode(b.subarray(off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (dv.getUint32(lho, true) !== 0x04034b50) throw new Error(`local header 签名不符 @${lho}`);
    const ln = dv.getUint16(lho + 26, true);
    const le = dv.getUint16(lho + 28, true);
    const start = lho + 30 + ln + le;
    const raw = b.subarray(start, start + csize);
    const data = method === 0 ? u8of(raw) : method === 8 ? await inflateRaw(raw) : null;
    if (!data) throw new Error(`不支持的压缩方法 ${method}：${name}`);
    entries.push({ name, data });
  }
  return entries;
}

function concat(list) {
  const total = list.reduce((s, x) => s + x.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const x of list) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}

/* 打包 zip（全部 deflateRaw + crc32；三段头与 generate.mjs buildZip 同构）。 */
export async function zipDoc(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = new TextEncoder().encode(e.name);
    const deflated = await deflateRaw(e.data);
    const crc = crc32(e.data);
    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, deflated.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, nameBuf.length, true);
    parts.push(local, nameBuf, deflated);
    const cd = new Uint8Array(46);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, deflated.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, nameBuf.length, true);
    cv.setUint32(42, offset, true);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + deflated.length;
  }
  const cdStart = offset;
  const cdBuf = concat(central);
  parts.push(cdBuf);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdBuf.length, true);
  ev.setUint32(16, cdStart, true);
  parts.push(eocd);
  return concat(parts);
}

/* ---------- XML 转义 ---------- */

export const xmlEscape = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const xmlUnescape = (s) =>
  String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/* ---------- docx document.xml → 编辑器 HTML ---------- */

/* 段落级标题判定（真模板实测校准 2026-11-23；文本模式优先——模板粗体标记不一致）：
   h1=字号≥30（文档主标题）；h2=「一、二、…」章节；h3=「N、短标签：」形式；其余 p。 */
function paraLevel(pXml, plain) {
  const maxSz = Math.max(0, ...[...pXml.matchAll(/<w:sz w:val="(\d+)"\/>/g)].map((m) => +m[1]));
  if (maxSz >= 30) return 'h1';
  if (/^[一二三四五六七八九十]+、/.test(plain)) return 'h2';
  if (/^\d{1,2}、\S{0,14}：\s*$/.test(plain)) return 'h3';
  return 'p';
}

/* 段内 runs → 行内 HTML。绿高亮承载审查语义 → <span class="hl">；w:br → <br>；
   其余 rPr（字体/字号差异）不进编辑器（保真边界：所见样式为编辑器规范形制）。 */
function runsToInline(pXml) {
  let html = '';
  const runRe = /<w:r[\s>][\s\S]*?<\/w:r>|<w:r\/>/g;
  let m;
  while ((m = runRe.exec(pXml))) {
    const run = m[0];
    if (/<w:br\s*\/>/.test(run)) {
      html += '<br>';
      continue;
    }
    const texts = [...run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((x) => x[1]);
    if (!texts.length) continue;
    const text = xmlUnescape(texts.join(''));
    if (!text) continue;
    const esc = xmlEscape(text);
    html += /<w:highlight w:val="green"\s*\/>/.test(run) ? `<span class="hl">${esc}</span>` : esc;
  }
  return html;
}

function tblToHtml(tblXml) {
  let html = '<table>';
  const trRe = /<w:tr[\s>][\s\S]*?<\/w:tr>/g;
  let tr;
  while ((tr = trRe.exec(tblXml))) {
    html += '<tr>';
    const tcRe = /<w:tc>[\s\S]*?<\/w:tc>/g;
    let tc;
    while ((tc = tcRe.exec(tr[0]))) {
      const inner = tc[0]
        .replace(/<w:tcPr>[\s\S]*?<\/w:tcPr>/g, '')
        .replace(/<\/?w:p[^>]*>/g, '')
        .replace(/<[^>]+>/g, '');
      html += `<td>${xmlEscape(xmlUnescape(inner)).trim() || ' '}</td>`;
    }
    html += '</tr>';
  }
  return html + '</table>';
}

/* document.xml → 编辑器 HTML（body 级块：段落/表格；页眉页脚不进编辑器——保真边界）。 */
export function docxXmlToEditorHtml(xml) {
  const out = [];
  const blockRe = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>|<w:tbl>[\s\S]*?<\/w:tbl>/g;
  let m;
  while ((m = blockRe.exec(xml))) {
    const block = m[0];
    if (block.startsWith('<w:tbl>')) {
      out.push(tblToHtml(block));
      continue;
    }
    const plain = block.replace(/<[^>]+>/g, '');
    if (!plain.trim() && !/<w:br\s*\/>/.test(block)) continue;
    const level = paraLevel(block, plain);
    out.push(`<${level}>${runsToInline(block)}</${level}>`);
  }
  return out.join('');
}

/* ---------- 编辑器 HTML → docx ---------- */

const HEADING_SZ = { h1: 36, h2: 28, h3: 26 };
const DOC_HEAD =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:body>';
const DOC_TAIL =
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" ' +
  'w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>';
const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '</Types>';
const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '</Relationships>';

/* rPr 规范序（OOXML CT_RPr 子元素次序子集）：rFonts < b < i < sz < highlight < u < vertAlign。 */
function rprXml(fmt, sz, bold) {
  let x = '';
  if (fmt.font) x += `<w:rFonts w:ascii="${xmlEscape(fmt.font)}" w:hAnsi="${xmlEscape(fmt.font)}" w:eastAsia="${xmlEscape(fmt.font)}"/>`;
  if (bold || fmt.b) x += '<w:b/>';
  if (fmt.i) x += '<w:i/>';
  const size = sz || 24;
  x += `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`;
  if (fmt.hl) x += '<w:highlight w:val="green"/>';
  if (fmt.u) x += '<w:u/>';
  if (fmt.va) x += fmt.va;
  return `<w:rPr>${x}</w:rPr>`;
}

/* 行内 HTML（我们子集 + execCommand 常见产物）→ runs XML。
   子集：文本、<br>、<span class="hl">、<b>/<strong>、<i>/<em>、<u>、<sup>/<sub>、
   <font face="…">、<span style="…font-family:…">；未知标签忽略（保底不丢文本）。 */
function inlineHtmlToRuns(html, sz, bold) {
  let out = '';
  const stack = [];
  const fmt = () => {
    const f = {};
    for (const s of stack) Object.assign(f, s);
    return f;
  };
  const re = /<\/?([a-zA-Z]+)[^>]*>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[2] !== undefined) {
      const text = m[2];
      if (!text) continue;
      out += `<w:r>${rprXml(fmt(), sz, bold)}<w:t xml:space="preserve">${xmlEscape(xmlUnescape(text))}</w:t></w:r>`;
      continue;
    }
    const tag = m[1].toLowerCase();
    const closing = m[0][1] === '/';
    if (tag === 'br') {
      out += '<w:r><w:br/></w:r>';
      continue;
    }
    if (closing) {
      const idx = stack.map((s) => s._tag).lastIndexOf(tag);
      if (idx >= 0) stack.splice(idx, 1);
      continue;
    }
    const push = (frag) => stack.push({ ...frag, _tag: tag });
    if (tag === 'span' || tag === 'font') {
      const cls = /class="hl"/.test(m[0]);
      const face =
        (m[0].match(/face="([^"]*)"/) || [])[1] ||
        (m[0].match(/font-family:\s*"?([^";]+)"?/) || [])[1];
      push({ hl: cls || undefined, font: face || undefined });
    } else if (tag === 'b' || tag === 'strong') push({ b: true });
    else if (tag === 'i' || tag === 'em') push({ i: true });
    else if (tag === 'u') push({ u: true });
    else if (tag === 'sup') push({ va: '<w:vertAlign w:val="superscript"/>' });
    else if (tag === 'sub') push({ va: '<w:vertAlign w:val="subscript"/>' });
    // 其余标签（ul 等）忽略壳层，文本照收
  }
  return out;
}

function htmlTblToW(html) {
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
  let tr;
  while ((tr = trRe.exec(html))) {
    const cells = [];
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/g;
    let td;
    while ((td = tdRe.exec(tr[1]))) cells.push(td[1].replace(/<[^>]+>/g, '').trim() || ' ');
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return '';
  const cols = Math.max(...rows.map((r) => r.length));
  const border =
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:left w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:right w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="808080"/></w:tblBorders>';
  let x = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${border}</w:tblPr><w:tblGrid>`;
  for (let i = 0; i < cols; i++) x += '<w:gridCol/>';
  x += '</w:tblGrid>';
  for (const row of rows) {
    x += '<w:tr>';
    for (const cell of row) {
      x += `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${xmlEscape(cell)}</w:t></w:r></w:p></w:tc>`;
    }
    x += '</w:tr>';
  }
  return x + '</w:tbl>';
}

/* 编辑器 HTML → 完整 word/document.xml。
   标题映射为编辑器规范形制（h1=36bold/h2=28bold/h3=26bold/p=24）——导出保真边界：
   不逐字节还原模板原样式；.hl → 绿高亮（审查语义回写 docx）；列表项=「• 」字面前缀。 */
export function editorHtmlToDocxXml(html) {
  const blocks = [];
  const blockRe = /<(h1|h2|h3|p|li|table)[\s>][\s\S]*?<\/\1>/g;
  let m;
  while ((m = blockRe.exec(html))) {
    const tag = m[1];
    const inner = m[0].replace(/^<[^>]*>/, '').replace(/<\/[^>]*>$/, '');
    if (tag === 'table') {
      const tblXml = htmlTblToW(inner);
      if (tblXml) blocks.push(tblXml);
      continue;
    }
    const sz = HEADING_SZ[tag] || 24;
    const bold = tag === 'h1' || tag === 'h2' || tag === 'h3';
    let runs = inlineHtmlToRuns(inner, sz, bold);
    if (tag === 'li')
      runs = `<w:r><w:rPr><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">• </w:t></w:r>${runs}`;
    if (!/<w:t/.test(runs)) runs = `<w:r><w:rPr><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve"></w:t></w:r>`;
    blocks.push(`<w:p>${runs}</w:p>`);
  }
  if (!blocks.length) blocks.push('<w:p><w:r><w:rPr><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve"></w:t></w:r></w:p>');
  return DOC_HEAD + blocks.join('') + DOC_TAIL;
}

/* ---------- 高层往返 ---------- */

/* docx 字节 → { html }（取 word/document.xml 转编辑器 HTML）。 */
export async function docxToEditorHtml(buffer) {
  const entries = await unzipDoc(buffer);
  const doc = entries.find((e) => e.name === 'word/document.xml');
  if (!doc) throw new Error('docx 缺少 word/document.xml');
  return { html: docxXmlToEditorHtml(new TextDecoder().decode(doc.data)) };
}

/* 编辑器 HTML → docx 字节（三件套：content types/rels/document）。 */
export async function editorHtmlToDocx(html) {
  const enc = (s) => new TextEncoder().encode(s);
  return zipDoc([
    { name: '[Content_Types].xml', data: enc(CONTENT_TYPES) },
    { name: '_rels/.rels', data: enc(RELS) },
    { name: 'word/document.xml', data: enc(editorHtmlToDocxXml(html)) },
  ]);
}

/* ---------- 工具栏数据（与原型逐项对齐） ---------- */

export const INSERT_SNIPPETS = {
  cite: '〔参考文献：PMID: 38902757〕',
  figlist: '【图录】Figure 1 项目流程图；Figure 2 森林图；Figure 3 K-M 曲线；Figure 4 RCS 图',
  table: '<table><tr><td>分组</td><td>例数</td></tr><tr><td>组 1</td><td> </td></tr></table>',
  footnote: '〔脚注1〕',
  endnote: '〔尾注1〕',
  formula: 'GPR = 葡萄糖(mg/dL) / 钾(mmol/L)',
};

/* 实时字数（原型口径：去空白后字符数）。 */
export function editorWordCount(text) {
  return String(text || '').replace(/\s/g, '').length;
}

/* ---------- 表单 ⇄ 编辑器实时联动（并入指令 2026-11-23） ----------
   口径：表单填值 → 对应标记跨度（.hl）文本变为该值并去绿（预览=最终文档样子）；
   清空 → 恢复绿色标记原文（预览里绿=还没填，与生成链路同一审查语义）。
   映射：标记文本 {{X}} → 表单参数 X；[X] → 表单参数 [X]；⟦槽:暴露因素N⟧ → 暴露槽联动。 */

/** 标记文本 → 表单参数名（{{疾病}}→疾病；[英文名]→[英文名]；槽标记/未知→null）。 */
export function markerParamOf(marker) {
  const m = String(marker || '').trim().match(/^\{\{([^{}]+)\}\}$/);
  if (m) return m[1];
  const b = String(marker || '').trim().match(/^\[([^\[\]]+)\]$/);
  if (b) return `[${b[1]}]`;
  return null;
}

/** 槽标记识别：⟦槽:暴露因素N⟧ → N；其余 → null。 */
export function slotNoOfMarker(marker) {
  const m = String(marker || '').trim().match(/^⟦槽:暴露因素([12])⟧$/);
  return m ? +m[1] : null;
}

/* 槽标记 → 登记簿钥匙（工单修复② 2026-11-23）：与 app.js exposureSlotOf 同源字符串
   （slot1/slot2），并容忍「暴露因素 1」空格变体（docx 运行块拼接/历史模板形态）。
   转换器本身不插空格（runsToInline 逐 run 原文拼接），此处仅匹配容忍。 */
export function slotRegistryKeyOfMarker(marker) {
  const m = String(marker || '').trim().match(/^⟦槽:暴露因素\s*([12])⟧$/);
  return m ? `slot${m[1]}` : null;
}

/** 表单参数名 → 标记原文（疾病→{{疾病}}；[英文名]→[英文名]）。 */
export function paramToMarker(param) {
  const p = String(param || '');
  return /^\[[^\[\]]+\]$/.test(p) ? p : `{{${p}}}`;
}

/* 联动决策（纯函数）：spanItems=[{param, text}]（DOM 层由登记簿展开，同名多跨度各自
   一条），逐条产出决策（含 skip 及原因）——同名标记多跨度各自独立出计划（修复①）。
   决策序与输入序一一对应，DOM 层按下标回填到对应跨度。 */
export function planMarkerSyncDecisions(items, values) {
  const v = values && typeof values === 'object' ? values : {};
  const out = [];
  for (const item of items || []) {
    const param = item && item.param;
    if (!param || !(param in v)) {
      out.push({ param: param || null, action: 'skip', reason: 'no-link' });
      continue;
    }
    const text = String(item.text == null ? '' : item.text);
    const value = String(v[param] == null ? '' : v[param]).trim();
    const marker = paramToMarker(param);
    if (!value) {
      out.push(
        text === marker
          ? { param, action: 'skip', reason: 'already-marker' }
          : { param, action: 'restore', text: marker }
      );
    } else {
      out.push(
        text === value ? { param, action: 'skip', reason: 'unchanged' } : { param, action: 'fill', text: value }
      );
    }
  }
  return out;
}

/* 联动更新计划（纯函数）：decisions 的非 skip 投影（既有口径，测试与调用兼容）。 */
export function planMarkerSync(items, values) {
  return planMarkerSyncDecisions(items, values).filter((d) => d.action !== 'skip');
}

/* 单跨度决策应用（纯数据）：返回该跨度的新状态 { text, hl }（skip 原样返回）。
   fill=去绿（hl:false）；restore=恢复绿色标记（hl:true）。 */
export function applySpanDecision(rec, decision) {
  if (!decision || decision.action === 'skip') return { text: rec.text, hl: rec.hl !== false };
  return { text: decision.text != null ? decision.text : rec.text, hl: decision.action !== 'fill' };
}

/* 暴露槽联动（纯函数）：所选标准件全文行 → 槽段替换 HTML（去绿，预览=最终样子）。 */
export function slotParaHtml(lines) {
  const list = (lines || []).map((x) => String(x || '').trim()).filter(Boolean);
  if (!list.length) return '';
  return list.map((line) => `<p>${xmlEscape(line)}</p>`).join('');
}

/* 防抖器（可测：flush/cancel 手动驱动，不依赖真实时钟）。 */
export function createDebouncer(ms) {
  let timer = null;
  let pending = null;
  return {
    schedule(fn) {
      pending = fn;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const f = pending;
        pending = null;
        if (f) f();
      }, ms);
    },
    flush() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      const f = pending;
      pending = null;
      if (f) f();
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}

/* ---------- 视图切换模式类管理（TDD 修复工单 2026-11-24） ----------
   白屏根因：四个视图切换函数各自摘除不同的模式类子集，多模式类并存导致
   「互相 :not 全隐」CSS 规则叠加 → 白屏。统一口径：切换 = 摘除全部四个
   模式类，再挂目标模式类；纯函数 modeClassesAfterSwitch 供矩阵测试钉死。 */

/** 四个视图模式类（lit/qa/mimic/faers）。 */
export const VIEW_MODE_CLASSES = ['lit-mode', 'qa-mode', 'mimic-mode', 'faers-mode'];

/** 纯函数：当前类数组 × 目标视图 → 切换后的类数组。
   规则：摘除全部四个模式类；目标非 design 时挂 `${target}-mode`；非模式类原样保留。 */
export function modeClassesAfterSwitch(currentClasses, targetView) {
  const target = targetView === 'design' || !targetView ? null : `${targetView}-mode`;
  const kept = (currentClasses || []).filter((c) => !VIEW_MODE_CLASSES.includes(c));
  return target ? [...kept, target] : kept;
}

/* ---------- STEP3 文件名默认值（并入指令 2026-11-23） ---------- */

/** 当日日期戳 YYYYMMDD（与台账文件命名惯例一致；本地时区）。 */
export function dateStampOf(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

/** 默认文件名组装：日期-客户名-工作量-产品名，空段跳过（全空只余日期段）。 */
export function buildFilenameDefault({ date, customer, workload, productName } = {}) {
  return [date, customer, workload, productName]
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .join('-');
}

/** 预填决策（纯函数）：手改过（dirty）→ 不覆盖；模板切换/首次进入 → 预填一次。 */
export function prefillDecision(prefilledFor, templateId, dirty) {
  return !dirty && prefilledFor !== templateId;
}
