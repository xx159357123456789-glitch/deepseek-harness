const MAX_FILES = 80;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 80 * 1024 * 1024;
const MAX_ENTRIES = 4000;
const MAX_RATIO = 100;

/**
 * Mounts a browser-local attachment picker. Files are read only after the user selects them or grants a directory handle.
 * @param {HTMLElement} container
 * @param {(files: Array<{name: string, text: string, blob: Blob}>) => void} onChange
 * @param {(message: string) => void} onError
 * @returns {{clear: () => void, getFiles: () => Array<{name: string, text: string, blob: Blob}>}}
 */
export function mountFiles(container, onChange, onError) {
  const selected = new Map();
  let directory = null;
  let generation = 0;
  let directoryGeneration = null;
  let totalBytes = 0;
  const root = document.createElement('section');
  root.style.cssText = 'font:14px/1.45 system-ui,sans-serif;color:#173d32;background:#f5faf7;border:1px solid #d4e7dc;border-radius:12px;padding:12px;max-width:100%;';
  const heading = document.createElement('strong');
  heading.textContent = '本地附件';
  const tip = document.createElement('div');
  tip.textContent = '可多选、拖放或粘贴文件；仅处理你主动选择的内容。';
  tip.style.cssText = 'color:#587268;font-size:12px;margin:3px 0 9px;';
  const controls = document.createElement('div');
  controls.style.cssText = 'display:flex;gap:7px;flex-wrap:wrap;align-items:center;';
  const buttonStyle = 'border:1px solid #b8d8c7;border-radius:8px;background:#fff;color:#176347;padding:6px 10px;cursor:pointer;';
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.accept = '.txt,.md,.csv,.json,.xml,.html,.docx,.xlsx,.pptx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.bmp';
  picker.hidden = true;
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.textContent = '选择文件';
  choose.style.cssText = buttonStyle;
  choose.addEventListener('click', () => picker.click());
  const chooseDirectory = document.createElement('button');
  chooseDirectory.type = 'button';
  chooseDirectory.textContent = '连接本机目录';
  chooseDirectory.style.cssText = buttonStyle;
  const disconnect = document.createElement('button');
  disconnect.type = 'button';
  disconnect.textContent = '断开目录';
  disconnect.style.cssText = buttonStyle;
  disconnect.hidden = true;
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = '在已授权目录按文件名查找';
  search.setAttribute('aria-label', '在已授权目录按文件名查找');
  search.style.cssText = 'min-width:180px;flex:1;border:1px solid #d4e7dc;border-radius:8px;padding:7px 9px;';
  search.hidden = true;
  const results = document.createElement('div');
  results.style.cssText = 'display:grid;gap:4px;margin-top:7px;';
  const list = document.createElement('ul');
  list.setAttribute('aria-label', '已选文件');
  list.style.cssText = 'list-style:none;padding:0;margin:10px 0 0;display:grid;gap:5px;';
  const drop = document.createElement('div');
  drop.textContent = '拖放文件到此处';
  drop.style.cssText = 'border:1px dashed #91bea6;border-radius:8px;padding:9px;text-align:center;color:#527967;margin-top:9px;';
  controls.append(choose, chooseDirectory, disconnect, search, picker);
  root.append(heading, tip, controls, results, list, drop);
  container.append(root);

  function notify() {
    render();
    onChange(getFiles());
  }

  function render() {
    list.replaceChildren();
    for (const [key, item] of selected) {
      const row = document.createElement('li');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e1eee6;border-radius:7px;padding:5px 8px;';
      const label = document.createElement('span');
      label.textContent = `${item.name} · ${item.blob.size.toLocaleString()} 字节${item.text.startsWith('未提取：') ? ` · ${item.text}` : ''}`;
      label.style.cssText = 'overflow-wrap:anywhere;flex:1;';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '移除';
      remove.setAttribute('aria-label', `移除 ${item.name}`);
      remove.style.cssText = buttonStyle;
      remove.addEventListener('click', () => {
        selected.delete(key);
        totalBytes -= item.blob.size;
        notify();
      });
      row.append(label, remove);
      list.append(row);
    }
  }

  function getFiles() {
    return Array.from(selected.values(), ({ name, text, blob }) => ({ name, text, blob }));
  }

  async function addFiles(files, expectedGeneration = generation, sourceDirectoryGeneration = null) {
    for (const file of files) {
      if (expectedGeneration !== generation || (sourceDirectoryGeneration !== null && sourceDirectoryGeneration !== directoryGeneration)) return;
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (selected.has(key)) continue;
      if (selected.size >= MAX_FILES || file.size > MAX_FILE_BYTES || totalBytes + file.size > MAX_TOTAL_BYTES) {
        onError(`附件数量或大小超出限制（最多 ${MAX_FILES} 个、单个 20 MB、合计 80 MB）。`);
        continue;
      }
      try {
        const text = await extract(file);
        if (expectedGeneration !== generation) return;
        if (sourceDirectoryGeneration !== null && sourceDirectoryGeneration !== directoryGeneration) return;
        selected.set(key, { name: file.name, text, blob: file, sourceDirectoryGeneration });
        totalBytes += file.size;
        notify();
      } catch (error) {
        if (expectedGeneration === generation && (sourceDirectoryGeneration === null || sourceDirectoryGeneration === directoryGeneration)) {
          onError(`无法读取「${file.name}」：${error instanceof Error ? error.message : '格式无效'}。`);
        }
      }
    }
  }

  picker.addEventListener('change', () => {
    const files = Array.from(picker.files ?? []);
    void addFiles(files);
    picker.value = '';
  });
  chooseDirectory.addEventListener('click', async () => {
    if (!('showDirectoryPicker' in window)) {
      onError('此浏览器不支持本机目录授权，请使用“选择文件”。');
      return;
    }
    try {
      const requestGeneration = ++generation;
      const handle = await window.showDirectoryPicker({ mode: 'read' });
      if (requestGeneration !== generation) return;
      for (const [key, item] of selected) {
        if (item.sourceDirectoryGeneration !== null) {
          selected.delete(key);
          totalBytes -= item.blob.size;
        }
      }
      directory = handle;
      directoryGeneration = requestGeneration;
      search.hidden = false;
      disconnect.hidden = false;
      chooseDirectory.textContent = '切换目录';
      notify();
      await findMatches();
    } catch (error) {
      if (error?.name !== 'AbortError') onError('无法连接所选目录。');
    }
  });
  disconnect.addEventListener('click', () => {
    ++generation;
    const connectedGeneration = directoryGeneration;
    directory = null;
    directoryGeneration = null;
    for (const [key, item] of selected) {
      if (item.sourceDirectoryGeneration === connectedGeneration) {
        selected.delete(key);
        totalBytes -= item.blob.size;
      }
    }
    search.value = '';
    search.hidden = true;
    disconnect.hidden = true;
    chooseDirectory.textContent = '连接本机目录';
    results.replaceChildren();
    notify();
  });
  let searchTimer;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void findMatches(), 180);
  });
  async function findMatches() {
    const operationGeneration = generation;
    const connectedDirectory = directory;
    const connectedGeneration = directoryGeneration;
    results.replaceChildren();
    if (!connectedDirectory || !search.value.trim()) return;
    const needle = search.value.trim().toLocaleLowerCase();
    const matches = [];
    let visited = 0;
    const current = () => operationGeneration === generation && connectedDirectory === directory && connectedGeneration === directoryGeneration;
    try {
      async function walk(handle) {
        if (!current()) return;
        for await (const child of handle.values()) {
          if (!current()) return;
          if (++visited > MAX_ENTRIES) throw new Error('目录条目过多，请缩小授权目录。');
          if (child.kind === 'directory') await walk(child);
          else if (child.name.toLocaleLowerCase().includes(needle)) matches.push(child);
          if (!current() || matches.length >= 100) return;
        }
      }
      await walk(connectedDirectory);
      if (!current()) return;
      for (const handle of matches) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = handle.name;
        button.style.cssText = buttonStyle;
        button.addEventListener('click', async () => {
          if (!current()) return;
          try {
            const file = await handle.getFile();
            if (!current()) return;
            await addFiles([file], operationGeneration, connectedGeneration);
          } catch {
            if (current()) onError(`无法读取「${handle.name}」，请检查目录授权。`);
          }
        });
        results.append(button);
      }
    } catch (error) {
      if (current()) onError(error instanceof Error ? error.message : '搜索授权目录失败。');
    }
  }
  for (const type of ['dragenter', 'dragover']) root.addEventListener(type, event => {
    event.preventDefault();
    drop.style.background = '#e9f5ed';
  });
  for (const type of ['dragleave', 'drop']) root.addEventListener(type, event => {
    event.preventDefault();
    drop.style.background = '';
    if (type === 'drop' && event.dataTransfer?.files) void addFiles(Array.from(event.dataTransfer.files));
  });
  root.addEventListener('paste', event => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length) {
      event.preventDefault();
      void addFiles(files);
    }
  });

  return {
    clear() {
      ++generation;
      selected.clear();
      totalBytes = 0;
      notify();
      void findMatches();
    },
    getFiles,
    addFiles(files) {
      return addFiles(Array.from(files ?? []));
    },
  };
}

async function extract(file) {
  const name = file.name.toLocaleLowerCase();
  if (/\.(txt|md|csv|json|xml|html|log)$/.test(name)) return file.text();
  if (/\.(png|jpe?g|gif|webp|bmp)$/.test(name)) return `未提取：图片（${file.type || '未知格式'}）`;
  if (name.endsWith('.pdf')) return '未提取：PDF；当前模块无 PDF 文本解析器。';
  if (/\.(docx|xlsx|pptx)$/.test(name)) return extractOffice(await file.arrayBuffer(), name);
  return '未提取：当前模块不支持此文件类型。';
}

async function extractOffice(buffer, name) {
  const entries = readZip(buffer);
  const get = async path => {
    const entry = entries.get(path);
    if (!entry) return '';
    if (entry.size > MAX_FILE_BYTES) throw new Error('文档解压后超过限制。');
    let bytes;
    if (entry.method === 0) bytes = entry.data;
    else if (entry.method === 8 && 'DecompressionStream' in globalThis) {
      const reader = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > entry.size || length > MAX_FILE_BYTES) {
          await reader.cancel();
          throw new Error('文档解压后超过限制。');
        }
        chunks.push(value);
      }
      bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else throw new Error('浏览器不支持此文档的压缩格式。');
    if (bytes.byteLength !== entry.size) throw new Error('文档条目长度不匹配。');
    return new TextDecoder().decode(bytes);
  };
  const xmlText = value => {
    if (/<!DOCTYPE\b/i.test(value)) throw new Error('Office XML 禁止包含 DOCTYPE。');
    const xml = new DOMParser().parseFromString(value, 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Office XML 格式无效。');
    return xml;
  };
  const render = xml => {
    const output = [];
    let previousCell = null;
    let previousRow = null;
    let previousTable = null;
    const ancestor = (node, localName) => {
      while (node && node.localName !== localName) node = node.parentElement;
      return node;
    };
    for (const paragraph of xml.getElementsByTagName('w:p')) {
      const text = Array.from(paragraph.getElementsByTagName('w:t'), node => node.textContent ?? '').join('');
      const cell = ancestor(paragraph.parentElement, 'tc');
      if (!text && !cell) continue;
      const row = cell && ancestor(cell.parentElement, 'tr');
      const table = row && ancestor(row.parentElement, 'tbl');
      if (table) {
        if (table !== previousTable) output.push('[表格]\n');
        else if (cell !== previousCell) output.push(row === previousRow ? '\t' : '\n');
        else output.push('\n');
      } else if (previousTable) output.push('\n[/表格]\n');
      else if (output.length) output.push('\n');
      output.push(text);
      previousCell = cell;
      previousRow = row;
      previousTable = table;
    }
    if (previousTable) output.push('\n[/表格]');
    return output.join('');
  };
  if (name.endsWith('.docx')) {
    const body = xmlText(await get('word/document.xml'));
    let text = render(body);
    const commentsFile = await get('word/comments.xml');
    if (commentsFile) {
      const comments = xmlText(commentsFile);
      const records = Array.from(comments.getElementsByTagName('w:comment'), comment => {
        const paragraphs = comment.getElementsByTagName('w:p');
        const lastParagraph = paragraphs[paragraphs.length - 1];
        const paraId = Array.from(lastParagraph?.attributes ?? []).find(attribute => attribute.localName === 'paraId')?.value;
        return {
          id: comment.getAttribute('w:id'),
          paraId,
          text: `${comment.getAttribute('w:author') || '批注'}：${render(comment)}`,
        };
      });
      const extendedFile = await get('word/commentsExtended.xml');
      const parents = new Map();
      if (extendedFile) {
        const extended = xmlText(extendedFile);
        for (const item of extended.getElementsByTagNameNS('*', 'commentEx')) {
          const attributes = Array.from(item.attributes);
          const paraId = attributes.find(attribute => attribute.localName === 'paraId')?.value;
          const parent = attributes.find(attribute => attribute.localName === 'paraIdParent')?.value;
          if (paraId && parent) parents.set(paraId, parent);
        }
      }
      const byParaId = new Map(records.filter(record => record.paraId).map(record => [record.paraId, record]));
      const children = new Map();
      for (const record of records) {
        const parentId = record.paraId && parents.get(record.paraId);
        const parent = parentId && byParaId.get(parentId);
        const group = parent ? children.get(parent.id) ?? [] : children.get(null) ?? [];
        group.push(record);
        children.set(parent ? parent.id : null, group);
      }
      const output = [];
      const emitted = new Set();
      const append = (record, depth) => {
        if (emitted.has(record.id)) return;
        emitted.add(record.id);
        output.push(`${'  '.repeat(depth)}${record.text}`);
        for (const child of children.get(record.id) ?? []) append(child, depth + 1);
      };
      for (const root of children.get(null) ?? []) append(root, 0);
      for (const record of records) append(record, 0);
      if (output.length) text += `\n\n批注线程（回复缩进表示关联）：\n${output.join('\n')}`;
    }
    return text || '未提取：Word 文档中没有可读取的正文。';
  }
  if (name.endsWith('.xlsx')) {
    const sharedXml = await get('xl/sharedStrings.xml');
    const shared = sharedXml ? Array.from(xmlText(sharedXml).getElementsByTagName('si'), item => Array.from(item.getElementsByTagNameNS('*', 't'), node => node.textContent ?? '').join('')) : [];
    const sheets = Array.from(entries.keys()).filter(path => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)).sort();
    const rows = [];
    for (const path of sheets) {
      const sheet = xmlText(await get(path));
      for (const row of sheet.getElementsByTagName('row')) {
        rows.push(Array.from(row.getElementsByTagName('c'), cell => {
          const value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
          return cell.getAttribute('t') === 's' ? shared[Number(value)] ?? '' : value;
        }).join('\t'));
      }
    }
    return rows.join('\n') || '未提取：Excel 工作簿中没有可读取的单元格。';
  }
  const slides = Array.from(entries.keys()).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).sort();
  const text = [];
  for (const path of slides) text.push(render(xmlText(await get(path))));
  return text.join('\n\n') || '未提取：PowerPoint 中没有可读取的幻灯片文字。';
}

function readZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = -1;
  for (let offset = Math.max(0, bytes.length - 65557); offset <= bytes.length - 22; offset++) {
    if (view.getUint32(offset, true) === 0x06054b50) end = offset;
  }
  if (end < 0) throw new Error('不是有效的 Office ZIP 文档。');
  const count = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  if (count > MAX_ENTRIES || cursor + view.getUint32(end + 12, true) > bytes.length) throw new Error('文档条目数量或目录无效。');
  const entries = new Map();
  let totalExpanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Office ZIP 目录无效。');
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const path = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    totalExpanded += size;
    if (cursor > bytes.length || totalExpanded > MAX_TOTAL_BYTES || size > MAX_FILE_BYTES || (compressedSize === 0 ? size > 0 : size / compressedSize > MAX_RATIO)) throw new Error('文档压缩比例、解压总大小或目录超过限制。');
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Office ZIP 条目无效。');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > bytes.length || entries.has(path)) throw new Error('Office ZIP 条目越界或重复。');
    entries.set(path, { method, size, data: bytes.slice(dataStart, dataStart + compressedSize) });
  }
  return entries;
}
