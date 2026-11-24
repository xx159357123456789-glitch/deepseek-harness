// 答疑引擎 · docx 手术：把答复/转办批注写回客户反馈 docx
// - 答复：锚点段落后插入蓝色（0070C0）普通文本段落（无修订标记、无草稿标记，面向客户）
// - 转办：真批注——word/comments.xml + relationships + [Content_Types] + 锚点
//   w:commentRangeStart/End + w:commentReference
// - 复用 generate.mjs 的 buildZip 重打包
import { buildZip } from '../generate.mjs';
import { parseDocumentXml, encodeXmlEntities, parseCommentsXml } from './docx-parse.mjs';

const COMMENTS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';
const COMMENTS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml';

/* 答复段落 XML：蓝色 run，普通 w:p/w:r，不挂任何修订/批注/草稿标记。 */
export function buildAnswerParagraphXml(text) {
  const lines = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return lines
    .map(
      (line) =>
        '<w:p><w:r><w:rPr><w:color w:val="0070C0"/></w:rPr>' +
        `<w:t xml:space="preserve">${encodeXmlEntities(line)}</w:t></w:r></w:p>`
    )
    .join('');
}

/* 批注正文 XML（comments.xml 里的 w:comment 内容体）。 */
function commentBodyXml(text) {
  const lines = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return lines
    .map(
      (line) =>
        `<w:p><w:r><w:t xml:space="preserve">${encodeXmlEntities(line)}</w:t></w:r></w:p>`
    )
    .join('');
}

/* 锚点段内批注标记：rangeStart 紧跟 pPr 之后，rangeEnd+reference 紧贴 </w:p>。 */
function insertCommentMarkers(paraXml, id) {
  const open = /<w:p\b[^>]*>/.exec(paraXml);
  if (!open) return paraXml;
  let insertAt = open.index + open[0].length;
  const ppr = /<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/.exec(paraXml.slice(insertAt));
  if (ppr && ppr.index === 0) insertAt += ppr[0].length;
  const marker =
    `<w:commentRangeStart w:id="${id}"/>` +
    `<w:commentRangeEnd w:id="${id}"/>` +
    `<w:r><w:commentReference w:id="${id}"/></w:r>`;
  const closeAt = paraXml.lastIndexOf('</w:p>');
  return paraXml.slice(0, insertAt) + paraXml.slice(insertAt, closeAt) + marker + paraXml.slice(closeAt);
}

/* 现有 comments.xml → { xml, nextId }；不存在 → 新建骨架。 */
function ensureCommentsXml(commentsXml, author) {
  if (commentsXml) {
    const existing = parseCommentsXml(commentsXml);
    const maxId = existing.reduce((m, c) => Math.max(m, parseInt(c.id, 10) || 0), 0);
    return { xml: commentsXml, nextId: maxId + 1 };
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:comments>';
  return { xml, nextId: 1, author };
}

function appendComment(commentsXml, id, text, author) {
  const date = new Date().toISOString().slice(0, 19) + 'Z';
  const comment =
    `<w:comment w:id="${id}" w:author="${encodeXmlEntities(author)}" w:date="${date}" ` +
    `w:initials="QA">${commentBodyXml(text)}</w:comment>`;
  return commentsXml.replace('</w:comments>', comment + '</w:comments>');
}

/* document.xml.rels 追加 comments 关系（已存在则不动）。 */
function ensureCommentsRelationship(relsXml) {
  if (!relsXml) return relsXml;
  if (relsXml.includes(`Type="${COMMENTS_REL_TYPE}"`)) return relsXml;
  const ids = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((m) => parseInt(m[1], 10));
  const next = (ids.length ? Math.max(...ids) : 0) + 1;
  const rel =
    `<Relationship Id="rId${next}" Type="${COMMENTS_REL_TYPE}" Target="comments.xml"/>`;
  return relsXml.replace('</Relationships>', rel + '</Relationships>');
}

/* [Content_Types].xml 补 comments Override（已存在则不动）。 */
function ensureCommentsContentType(typesXml) {
  if (!typesXml) return typesXml;
  if (typesXml.includes('PartName="/word/comments.xml"')) return typesXml;
  const ov = `<Override PartName="/word/comments.xml" ContentType="${COMMENTS_CONTENT_TYPE}"/>`;
  return typesXml.replace('</Types>', ov + '</Types>');
}

/* 主入口：按 plan 对客户反馈 docx 做手术并重打包。
   ctx = openDocx() 的返回（entries/documentXml/commentsXml）。
   plan = [{ anchorParaIndex, kind: 'answer'|'comment', text }]（order 即输出顺序）。
   opts.author：批注作者名（默认「方案答疑」）。
   返回 { docx: Buffer, commentCount, answerCount, documentXml, commentsXml }。 */
export function composeQaDocx(ctx, plan, opts = {}) {
  const author = opts.author || '方案答疑';
  const { paragraphs } = parseDocumentXml(ctx.documentXml);
  const lastIdx = paragraphs.length - 1;
  const byAnchor = new Map();
  for (const row of plan || []) {
    const idx = Math.min(Math.max(0, row.anchorParaIndex ?? 0), Math.max(0, lastIdx));
    if (!byAnchor.has(idx)) byAnchor.set(idx, []);
    byAnchor.get(idx).push(row);
  }

  const { xml: commentsXml0, nextId: nextId0 } = ensureCommentsXml(ctx.commentsXml, author);
  let commentsXml = commentsXml0;
  let nextCommentId = nextId0;
  let answerCount = 0;
  let commentCount = 0;

  // 逐段重建：段内嵌批注标记，段后接答复段落
  const pieces = [];
  let cursor = 0;
  for (const p of paragraphs) {
    const rows = byAnchor.get(p.index);
    pieces.push(ctx.documentXml.slice(cursor, p.start));
    let paraXml = ctx.documentXml.slice(p.start, p.end);
    let after = '';
    if (rows) {
      for (const row of rows) {
        if (row.kind === 'comment') {
          paraXml = insertCommentMarkers(paraXml, nextCommentId);
          commentsXml = appendComment(commentsXml, nextCommentId, row.text, author);
          nextCommentId += 1;
          commentCount += 1;
        } else {
          after += buildAnswerParagraphXml(row.text);
          answerCount += 1;
        }
      }
    }
    pieces.push(paraXml, after);
    cursor = p.end;
  }
  pieces.push(ctx.documentXml.slice(cursor));
  const documentXml = pieces.join('');

  // 配套部件：comments.xml / rels / content types
  const entries = ctx.entries.map((e) => {
    if (e.dir) return e;
    if (e.name === 'word/document.xml') return { ...e, data: Buffer.from(documentXml, 'utf8') };
    if (e.name === 'word/comments.xml') return { ...e, data: Buffer.from(commentsXml, 'utf8') };
    if (e.name === 'word/_rels/document.xml.rels') {
      return { ...e, data: Buffer.from(ensureCommentsRelationship(e.data.toString('utf8')), 'utf8') };
    }
    if (e.name === '[Content_Types].xml') {
      return { ...e, data: Buffer.from(ensureCommentsContentType(e.data.toString('utf8')), 'utf8') };
    }
    return e;
  });
  const hasCommentsEntry = entries.some((e) => !e.dir && e.name === 'word/comments.xml');
  if (!hasCommentsEntry) {
    entries.push({
      name: 'word/comments.xml',
      utf8Flag: false,
      time: 0,
      date: 0,
      externalAttrs: 0,
      dir: false,
      data: Buffer.from(commentsXml, 'utf8'),
    });
  }
  return {
    docx: buildZip(entries),
    commentCount,
    answerCount,
    documentXml,
    commentsXml,
  };
}
