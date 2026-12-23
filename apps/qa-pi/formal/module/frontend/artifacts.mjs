const encoder = new TextEncoder();
const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const fileName = encoder.encode(name);
    const data = encoder.encode(content);
    const crc = crc32(data);
    const header = new Uint8Array(30 + fileName.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x800, true);
    view.setUint16(8, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, fileName.length, true);
    header.set(fileName, 30);
    local.push(header, data);
    const record = new Uint8Array(46 + fileName.length);
    const directory = new DataView(record.buffer);
    directory.setUint32(0, 0x02014b50, true);
    directory.setUint16(4, 20, true);
    directory.setUint16(6, 20, true);
    directory.setUint16(8, 0x800, true);
    directory.setUint16(10, 0, true);
    directory.setUint32(16, crc, true);
    directory.setUint32(20, data.length, true);
    directory.setUint32(24, data.length, true);
    directory.setUint16(28, fileName.length, true);
    directory.setUint32(42, offset, true);
    record.set(fileName, 46);
    central.push(record);
    offset += header.length + data.length;
  }
  const directorySize = central.reduce((size, record) => size + record.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...local, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

function docx(text) {
  const source = String(text);
  if (encoder.encode(source).length > 5_000_000) throw new Error('文档超过 5 MB，无法生成');
  const paragraphs = source.replace(/\r\n?/g, '\n').split('\n').map(line => `<w:p><w:r><w:t xml:space="preserve">${esc(line)}</w:t></w:r></w:p>`).join('');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`],
    ['word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="宋体"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>']
  ]);
}

function exportPng(text) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法创建图片画布');
  const width = 1240;
  const margin = 100;
  const lineHeight = 48;
  const fontSize = 32;
  context.font = `${fontSize}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  const lines = [];
  for (const paragraph of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    let line = '';
    for (const char of paragraph || ' ') {
      if (line && context.measureText(line + char).width > width - margin * 2) {
        lines.push(line);
        line = char;
      } else line += char;
    }
    lines.push(line);
    lines.push('');
  }
  const pageHeight = Math.max(1600, margin * 2 + lines.length * lineHeight);
  if (pageHeight > 16000) throw new Error('内容过长，无法生成单张 PNG；请缩短内容后重试');
  canvas.width = width;
  canvas.height = pageHeight;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, pageHeight);
  context.fillStyle = '#1f2937';
  context.textBaseline = 'top';
  context.font = `${fontSize}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  lines.forEach((line, index) => context.fillText(line, margin, margin + index * lineHeight));
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 图片生成失败')), 'image/png'));
}

const wordNs = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wordIds = { main: 'word/document.xml', comments: 'word/comments.xml', extensions: 'word/commentsExtended.xml' };

async function inflateEntry(bytes, method, size) {
  if (size > 20_000_000) throw new Error('Word 内部文件超过 20 MB 解压限制');
  if (method === 0) return new TextDecoder().decode(bytes);
  if (method !== 8 || typeof DecompressionStream !== 'function') throw new Error('此 Word 压缩格式当前浏览器不支持');
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 20_000_000) {
        await reader.cancel();
        throw new Error('Word 内部文件超过 20 MB 解压限制');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) { output.set(chunk, cursor); cursor += chunk.length; }
  return new TextDecoder().decode(output);
}

function parseXml(xml) {
  if (/<!DOCTYPE\b/i.test(xml)) throw new Error('Word XML 禁止包含 DOCTYPE');
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.querySelector('parsererror')) throw new Error('Word 文件内容无法解析');
  return parsed;
}

function wordText(element) {
  return [...element.childNodes].map(node => {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.namespaceURI === wordNs && node.localName === 't') return node.textContent;
    if (node.namespaceURI === wordNs && node.localName === 'tab') return '\t';
    if (node.namespaceURI === wordNs && node.localName === 'br') return '\n';
    return node.childNodes ? wordText(node) : '';
  }).join('');
}

function parseComments(commentsXml, extensionsXml) {
  const comments = new Map();
  if (commentsXml) {
    for (const item of commentsXml.getElementsByTagNameNS(wordNs, 'comment')) {
      const id = item.getAttributeNS(wordNs, 'id');
      const paragraphs = [...item.getElementsByTagNameNS(wordNs, 'p')];
      const paragraph = paragraphs[0];
      comments.set(id, { id, author: item.getAttributeNS(wordNs, 'author') || '批注者', text: paragraphs.map(wordText).join('\n'), messages: paragraphs.map(wordText), parent: '' });
      if (paragraph) comments.get(id).paraId = paragraph.getAttributeNS('http://schemas.microsoft.com/office/word/2010/wordml', 'paraId');
    }
  }
  if (extensionsXml) {
    for (const item of extensionsXml.getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2018/wordml/cex', 'commentEx')) {
      const paraId = item.getAttributeNS('http://schemas.microsoft.com/office/word/2018/wordml/cex', 'paraId');
      const parentId = item.getAttributeNS('http://schemas.microsoft.com/office/word/2018/wordml/cex', 'paraIdParent');
      const comment = [...comments.values()].find(value => value.paraId === paraId);
      const parent = [...comments.values()].find(value => value.paraId === parentId);
      if (comment && parent) comment.parent = parent.id;
    }
  }
  return comments;
}

async function readDocx(blob) {
  if (blob.size > 25_000_000) throw new Error('Word 文件超过 25 MB，无法预览');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let position = bytes.length - 22; position >= Math.max(0, bytes.length - 65_557); position--) {
    if (position + 22 <= bytes.length && view.getUint32(position, true) === 0x06054b50) { end = position; break; }
  }
  if (end < 0) throw new Error('Word 压缩包目录缺失或不受支持');
  const entries = new Map();
  const count = view.getUint16(end + 10, true);
  const directoryOffset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  let cursor = directoryOffset;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Word 压缩包目录损坏');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const expandedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (Object.values(wordIds).includes(name)) {
      if (flags & 1) throw new Error('加密 Word 文档无法预览');
      if (compressedSize > 25_000_000 || expandedSize > 20_000_000) throw new Error('Word 内部文件超过解压限制');
      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Word 文件条目损坏');
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > bytes.length) throw new Error('Word 文件条目长度无效');
      const xml = await inflateEntry(bytes.slice(dataStart, dataEnd), method, expandedSize);
      entries.set(name, parseXml(xml));
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  const doc = entries.get(wordIds.main);
  if (!doc) throw new Error('Word 文档正文缺失');
  const comments = parseComments(entries.get(wordIds.comments), entries.get(wordIds.extensions));
  const referencedIds = new Set([...doc.getElementsByTagNameNS(wordNs, 'commentRangeStart'), ...doc.getElementsByTagNameNS(wordNs, 'commentReference')].map(item => item.getAttributeNS(wordNs, 'id')));
  if ([...referencedIds].some(id => !comments.has(id))) throw new Error('Word 中存在批注锚点，但批注内容缺失，无法完整预览');
  return { doc, comments };
}

function addWordText(parent, text, style) {
  const span = document.createElement('span');
  span.textContent = text;
  if (style.color && /^[0-9a-f]{6}$/i.test(style.color)) span.style.color = `#${style.color}`;
  if (style.highlight && /^[0-9a-f]{6}$/i.test(style.highlight)) span.style.backgroundColor = `#${style.highlight}`;
  if (style.bold) span.style.fontWeight = 'bold';
  if (style.italic) span.style.fontStyle = 'italic';
  if (style.underline) span.style.textDecoration = 'underline';
  parent.append(span);
}

function renderParagraph(source) {
  const paragraph = document.createElement('p');
  paragraph.style.cssText = 'margin:0 0 10px;white-space:pre-wrap;min-height:1em';
  const commentIds = new Set([...source.getElementsByTagNameNS(wordNs, 'commentRangeStart')].map(item => item.getAttributeNS(wordNs, 'id')));
  if (commentIds.size) paragraph.style.backgroundColor = '#fff3c4';
  for (const run of source.getElementsByTagNameNS(wordNs, 'r')) {
    const props = run.getElementsByTagNameNS(wordNs, 'rPr')[0];
    const color = props?.getElementsByTagNameNS(wordNs, 'color')[0]?.getAttributeNS(wordNs, 'val');
    const highlight = props?.getElementsByTagNameNS(wordNs, 'highlight')[0]?.getAttributeNS(wordNs, 'val');
    const style = { color, highlight, bold: Boolean(props?.getElementsByTagNameNS(wordNs, 'b').length), italic: Boolean(props?.getElementsByTagNameNS(wordNs, 'i').length), underline: Boolean(props?.getElementsByTagNameNS(wordNs, 'u').length) };
    addWordText(paragraph, wordText(run), style);
  }
  if (!source.getElementsByTagNameNS(wordNs, 'r').length) paragraph.textContent = wordText(source);
  for (const id of commentIds) {
    const marker = document.createElement('sup');
    marker.textContent = ` [批注 ${id}]`;
    marker.style.cssText = 'color:#9a6700;font-size:11px';
    paragraph.append(marker);
  }
  return paragraph;
}

function renderWordBlock(source) {
  if (source.localName !== 'tbl') return renderParagraph(source);
  const table = document.createElement('table');
  table.style.cssText = 'width:100%;border-collapse:collapse;margin:12px 0;font-size:13px';
  for (const rowSource of source.getElementsByTagNameNS(wordNs, 'tr')) {
    const row = document.createElement('tr');
    for (const cellSource of rowSource.getElementsByTagNameNS(wordNs, 'tc')) {
      const cell = document.createElement('td');
      cell.style.cssText = 'border:1px solid #9ca3af;padding:6px;vertical-align:top';
      const shading = cellSource.getElementsByTagNameNS(wordNs, 'shd')[0]?.getAttributeNS(wordNs, 'fill');
      if (shading && /^[0-9a-f]{6}$/i.test(shading)) cell.style.backgroundColor = `#${shading}`;
      for (const paragraph of cellSource.getElementsByTagNameNS(wordNs, 'p')) cell.append(renderParagraph(paragraph));
      row.append(cell);
    }
    table.append(row);
  }
  return table;
}

function renderComments(comments) {
  if (!comments.size) return null;
  const section = document.createElement('section');
  section.style.cssText = 'margin:16px auto;padding:14px;max-width:794px;background:#fff8db;border:1px solid #e8c547;font:13px/1.6 "Microsoft YaHei",sans-serif';
  const heading = document.createElement('strong');
  heading.textContent = `批注与回复（${comments.size}）`;
  section.append(heading);
  for (const comment of comments.values()) {
    const item = document.createElement('div');
    item.style.cssText = `padding:8px;margin-top:8px;border-left:3px solid ${comment.parent ? '#9ca3af' : '#d4a72c'};${comment.parent ? 'margin-left:20px' : ''}`;
    const author = document.createElement('strong');
    author.textContent = comment.author;
    item.append(author);
    comment.messages.forEach((message, index) => {
      const body = document.createElement('div');
      body.textContent = message;
      if (index > 0) body.style.marginLeft = '20px';
      item.append(body);
    });
    section.append(item);
  }
  return section;
}


export function mountArtifacts(container, onError) {
  let currentUrl;
  let previewData = null;
  let page = 0;
  let zoom = 1;
  const report = error => onError(error instanceof Error ? error.message : '预览或生成失败');
  const render = () => {
    container.replaceChildren();
    if (!previewData) return;
    const blocks = previewData.kind === 'word' ? [...previewData.doc.getElementsByTagNameNS(wordNs, 'body')[0].children].filter(node => node.localName !== 'sectPr') : previewData.text.split('\n');
    const pages = [];
    for (let index = 0; index < blocks.length; index += 30) pages.push(blocks.slice(index, index + 30));
    if (!pages.length) pages.push([]);
    page = Math.min(page, pages.length - 1);
    const toolbar = document.createElement('div');
    toolbar.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px;background:#f3f4f6;position:sticky;top:0;z-index:1';
    const makeButton = (label, action, disabled = false) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.disabled = disabled;
      button.addEventListener('click', action);
      toolbar.append(button);
    };
    makeButton('−', () => { zoom = Math.max(.5, zoom - .1); render(); });
    const zoomLabel = document.createElement('span');
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    toolbar.append(zoomLabel);
    makeButton('+', () => { zoom = Math.min(1.8, zoom + .1); render(); });
    makeButton('上一页', () => { page--; render(); }, page === 0);
    const pageLabel = document.createElement('span');
    pageLabel.textContent = `${page + 1} / ${pages.length}`;
    toolbar.append(pageLabel);
    makeButton('下一页', () => { page++; render(); }, page >= pages.length - 1);
    const sheet = document.createElement('div');
    sheet.style.cssText = `box-sizing:border-box;margin:18px auto;padding:48px;max-width:794px;min-height:1123px;background:white;color:#222;overflow-wrap:anywhere;box-shadow:0 2px 12px #0002;font:14px/1.8 "Microsoft YaHei",sans-serif;transform:scale(${zoom});transform-origin:top center`;
    if (previewData.kind === 'word') {
      for (const block of pages[page]) sheet.append(renderWordBlock(block));
    } else {
      sheet.style.whiteSpace = 'pre-wrap';
      const text = document.createElement('pre');
      text.style.cssText = 'white-space:pre-wrap;font:inherit';
      text.textContent = pages[page].join('\n');
      sheet.append(text);
    }
    container.append(toolbar, sheet);
    if (previewData.kind === 'word') {
      const comments = renderComments(previewData.comments);
      if (comments) container.append(comments);
    }
  };
  return {
    async preview(blob, name = '') {
      try {
        if (!(blob instanceof Blob)) throw new Error('预览内容必须是文件');
        const type = blob.type.toLowerCase();
        const filename = String(name).toLowerCase();
        if (type.startsWith('image/')) {
          if (currentUrl) URL.revokeObjectURL(currentUrl);
          currentUrl = URL.createObjectURL(blob);
          previewData = null;
          const image = document.createElement('img');
          image.src = currentUrl;
          image.alt = '文件预览';
          image.style.cssText = 'display:block;max-width:100%;max-height:90vh;margin:auto';
          container.replaceChildren(image);
        } else if (type.includes('wordprocessingml') || filename.endsWith('.docx')) {
          previewData = { ...await readDocx(blob), kind: 'word' };
          page = 0;
          render();
        } else if (type.startsWith('text/') || filename.endsWith('.txt') || type === 'application/json') {
          previewData = { kind: 'text', text: await blob.text() };
          page = 0;
          render();
        } else {
          throw new Error('暂不支持此格式的预览；当前支持 DOCX、PNG/JPEG/GIF/WebP 和纯文本');
        }
      } catch (error) { report(error); }
    },
    async exportDocx(text) {
      try { return docx(text); } catch (error) { report(error); throw error; }
    },
    async exportImage(text) {
      try { return await exportPng(text); } catch (error) { report(error); throw error; }
    }
  };
}
