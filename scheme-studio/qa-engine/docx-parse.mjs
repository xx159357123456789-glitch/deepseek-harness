// 答疑引擎 · docx 解析（零依赖，复用 generate.mjs 的 zip 能力）
// 解 word/document.xml：段落文本（含 w:ins 修订插入）、批注锚点、批注内容（comments.xml）。
// 思路：顺序扫标签——w:t 之间的解码文本即正文，w:ins 内的 w:t 记为「客户插入」，
// w:delText / w:del 内内容剔除（客户删除不算诉求），commentRangeStart/Reference 记锚点。
import { parseZip } from '../generate.mjs';

/* 解码 XML 实体（含数字字符引用）。 */
export function decodeXmlEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function encodeXmlEntities(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/>/g, '&gt;');
}

function attrValue(tag, name) {
  const m = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`).exec(tag);
  return m ? m[1] : null;
}

/* 扫描 document.xml → 段落列表。
   每个 paragraph：{ index, start, end, text, insertedRanges, commentIds }
   - start/end：该段 <w:p…>…</w:p> 在 xml 中的切片边界（供插入/锚点定位）
   - text：解码后的可见正文（拼接全部 w:t，剔除 w:del/w:delText）
   - insertedRanges：客户修订插入文本在 text 中的 [start,end) 区间
   - commentIds：本段出现的批注 id（commentRangeStart 或 commentReference） */
export function parseDocumentXml(xml) {
  const paragraphs = [];
  const pRe = /<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let pm;
  let index = 0;
  while ((pm = pRe.exec(xml))) {
    const body = pm[0];
    const para = {
      index,
      start: pm.index,
      end: pm.index + body.length,
      text: '',
      insertedRanges: [],
      commentIds: [],
    };
    // 标签游走：只关心 ins/del 边界、w:t、批注标记
    const tagRe =
      /(<w:ins\b[^>]*>)|(<\/w:ins>)|(<w:del\b[^>]*>)|(<\/w:del>)|(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>|(<w:delText(?:\s[^>]*)?>)([\s\S]*?)<\/w:delText>|(<w:commentRangeStart\b[^>]*>)|(<w:commentReference\b[^>]*>)/g;
    let tm;
    let insDepth = 0;
    let delDepth = 0;
    const openTags = []; // { textStart } 记录 ins 起点对应的 text 长度
    while ((tm = tagRe.exec(body))) {
      if (tm[1]) {
        insDepth += 1;
        openTags.push(para.text.length);
      } else if (tm[2]) {
        insDepth = Math.max(0, insDepth - 1);
        const s = openTags.pop();
        if (s != null && para.text.length > s) para.insertedRanges.push([s, para.text.length]);
      } else if (tm[3]) {
        delDepth += 1;
      } else if (tm[4]) {
        delDepth = Math.max(0, delDepth - 1);
      } else if (tm[5]) {
        // w:t：del 内的 w:t 不算正文（非常规但防御）
        if (delDepth === 0) para.text += decodeXmlEntities(tm[6]);
      } else if (tm[7]) {
        // w:delText：客户删除内容，忽略
      } else if (tm[9]) {
        const id = attrValue(tm[9], 'w:id');
        if (id != null && !para.commentIds.includes(id)) para.commentIds.push(id);
      } else if (tm[10]) {
        const id = attrValue(tm[10], 'w:id');
        if (id != null && !para.commentIds.includes(id)) para.commentIds.push(id);
      }
    }
    paragraphs.push(para);
    index += 1;
  }
  return { paragraphs };
}

/* 解析 comments.xml（可能不存在）→ [{ id, author, text }]。 */
export function parseCommentsXml(xml) {
  if (!xml) return [];
  const out = [];
  const cRe = /<w:comment\b[^>]*>([\s\S]*?)<\/w:comment>|<w:comment\b[^>]*\/>/g;
  let m;
  while ((m = cRe.exec(xml))) {
    const openTag = /<w:comment\b[^>]*>/.exec(m[0])[0];
    const id = attrValue(openTag, 'w:id');
    const author = attrValue(openTag, 'w:author') || '';
    let text = '';
    const tRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let t;
    while ((t = tRe.exec(m[1] || ''))) text += decodeXmlEntities(t[1]);
    out.push({ id, author, text: text.trim() });
  }
  return out;
}

/* docx Buffer → { documentXml, commentsXml, commentsPathExists, entries } */
export function openDocx(buf) {
  const entries = parseZip(buf);
  const find = (name) => entries.find((e) => !e.dir && e.name === name);
  const doc = find('word/document.xml');
  if (!doc) throw new Error('docx 缺少 word/document.xml');
  const comments = find('word/comments.xml');
  return {
    entries,
    documentXml: doc.data.toString('utf8'),
    commentsXml: comments ? comments.data.toString('utf8') : null,
  };
}

/* 方案 docx → 纯文本（供 LLM 上下文；截断上限 maxChars）。 */
export function extractPlanText(buf, maxChars = 12000) {
  const { documentXml } = openDocx(buf);
  const { paragraphs } = parseDocumentXml(documentXml);
  const text = paragraphs.map((p) => p.text).filter((t) => t.trim()).join('\n');
  return text.length > maxChars ? text.slice(0, maxChars) + '\n…（后文截断）' : text;
}
