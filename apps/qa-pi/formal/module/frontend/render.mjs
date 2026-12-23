const MATH_NS = 'http://www.w3.org/1998/Math/MathML';
const MAX_SOURCE_LENGTH = 1_000_000;
const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ',
  mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω'
};
const MATH_SYMBOLS = { ...GREEK, infty: '∞', times: '×', cdot: '·', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠' };
const PLAIN_GREEK = MATH_SYMBOLS;
const SUBSCRIPT = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', i: 'ᵢ', j: 'ⱼ', n: 'ₙ', x: 'ₓ' };
const SUPERSCRIPT = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', i: 'ⁱ', n: 'ⁿ' };
const STYLES = `
.stream-render{color:inherit;font:inherit;line-height:1.65;overflow-wrap:anywhere}
.stream-render h1,.stream-render h2,.stream-render h3,.stream-render h4,.stream-render h5,.stream-render h6{margin:.8em 0 .4em;line-height:1.3}
.stream-render p{margin:.45em 0;white-space:pre-wrap}
.stream-render ul,.stream-render ol{margin:.45em 0;padding-inline-start:1.6em}
.stream-render blockquote{margin:.5em 0;padding:.15em .8em;border-inline-start:3px solid #9ca3af;color:#6b7280}
.stream-render blockquote>:first-child{margin-top:0}.stream-render blockquote>:last-child{margin-bottom:0}
.stream-render table{border-collapse:collapse;margin:.7em 0;max-width:100%;display:block;overflow-x:auto}
.stream-render th,.stream-render td{border:1px solid #d1d5db;padding:.3em .6em;text-align:start;vertical-align:top}
.stream-render th{background:#f3f4f6}
.stream-render pre{overflow:auto;padding:.7em;border-radius:6px;background:#f3f4f6;white-space:pre}
.stream-render code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.stream-render :not(pre)>code{padding:.08em .25em;border-radius:3px;background:#f3f4f6}
.stream-render a{color:#2563eb;text-decoration:underline}
.stream-render .stream-math{overflow-x:auto;max-width:100%;vertical-align:middle}
`;

function sourceText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

function element(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function mathElement(doc, tag, text) {
  const node = doc.createElementNS(MATH_NS, tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function readGroup(input, start) {
  if (input[start] !== '{') return { value: input[start] || '', end: Math.min(input.length, start + 1) };
  let depth = 1;
  let end = start + 1;
  while (end < input.length && depth) {
    if (input[end] === '\\') { end += 2; continue; }
    if (input[end] === '{') depth++;
    if (input[end] === '}') depth--;
    end++;
  }
  return { value: input.slice(start + 1, depth ? end : end - 1), end };
}

function mathNodes(doc, input, depth = 0) {
  if (depth > 32) return [mathElement(doc, 'mtext', input)];
  const nodes = [];
  let index = 0;
  while (index < input.length) {
    const current = input[index];
    if (/\s/.test(current)) { index++; continue; }
    let node;
    if (current === '\\' && /[A-Za-z]/.test(input[index + 1] || '')) {
      let end = index + 1;
      while (/[A-Za-z]/.test(input[end] || '')) end++;
      const command = input.slice(index + 1, end);
      index = end;
      if (command === 'frac') {
        const numerator = readGroup(input, index); index = numerator.end;
        const denominator = readGroup(input, index); index = denominator.end;
        node = mathElement(doc, 'mfrac');
        node.append(mathRow(doc, numerator.value, depth + 1), mathRow(doc, denominator.value, depth + 1));
      } else if (command === 'sqrt') {
        const radicand = readGroup(input, index); index = radicand.end;
        node = mathElement(doc, 'msqrt'); node.append(mathRow(doc, radicand.value, depth + 1));
      } else {
        const symbol = MATH_SYMBOLS[command];
        node = mathElement(doc, symbol && !GREEK[command] ? 'mo' : 'mi', symbol || `\\${command}`);
      }
    } else if (current === '{') {
      const group = readGroup(input, index); index = group.end;
      node = mathRow(doc, group.value, depth + 1);
    } else if (/[_^]/.test(current) && nodes.length) {
      const base = nodes.pop();
      const group = readGroup(input, index + 1); index = group.end;
      const script = mathRow(doc, group.value, depth + 1);
      if (base.localName === 'msub') {
        node = current === '^' ? mathElement(doc, 'msubsup') : mathElement(doc, 'msub');
        if (current === '^') node.append(base.firstChild, base.lastChild, script);
        else node.append(base.firstChild, script);
      } else if (base.localName === 'msup' && current === '_') {
        node = mathElement(doc, 'msubsup');
        node.append(base.firstChild, script, base.lastChild);
      } else {
        node = mathElement(doc, current === '_' ? 'msub' : 'msup');
        node.append(base, script);
      }
    } else {
      const tag = /[0-9]/.test(current) ? 'mn' : /[A-Za-z]/.test(current) ? 'mi' : 'mo';
      node = mathElement(doc, tag, current);
      index++;
    }
    nodes.push(node);
  }
  return nodes;
}

function mathRow(doc, input, depth = 0) {
  const row = mathElement(doc, 'mrow');
  row.append(...mathNodes(doc, input, depth));
  return row;
}

function appendMath(doc, parent, expression) {
  const math = mathElement(doc, 'math');
  math.setAttribute('display', 'inline');
  math.classList.add('stream-math');
  math.append(mathRow(doc, expression));
  parent.append(math);
}

function safeHttpUrl(href) {
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

function appendInline(doc, parent, input) {
  let index = 0;
  let plain = '';
  const flush = () => {
    if (!plain) return;
    parent.append(doc.createTextNode(plain));
    plain = '';
  };
  while (index < input.length) {
    const rest = input.slice(index);
    let match;
    if ((match = rest.match(/^`([^`\n]+)`/))) {
      flush(); parent.append(element(doc, 'code', match[1])); index += match[0].length; continue;
    }
    if ((match = rest.match(/^https?:\/\/[^\s<>"'，。！？；：、]+/i))) {
      const rawUrl = match[0];
      const url = rawUrl.replace(/[.,!?;:，。！？；：、）】]+$/u, '');
      const href = safeHttpUrl(url);
      if (href) {
        flush();
        const link = element(doc, 'a');
        link.textContent = url;
        link.setAttribute('href', href);
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
        parent.append(link);
        index += url.length;
        continue;
      }
    }
    if ((match = rest.match(/^\$\$([\s\S]+?)\$\$/)) || (match = rest.match(/^\$([^$\n]+)\$/)) || (match = rest.match(/^\\\[([\s\S]+?)\\\]/)) || (match = rest.match(/^\\\((.+?)\\\)/))) {
      flush(); appendMath(doc, parent, match[1]); index += match[0].length; continue;
    }
    if ((match = rest.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/i))) {
      const href = safeHttpUrl(match[2]);
      if (href) {
        flush();
        const link = element(doc, 'a');
        link.setAttribute('href', href);
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
        appendInline(doc, link, match[1]);
        parent.append(link);
        index += match[0].length;
        continue;
      }
    }
    const underscoreBoundary = !/[\p{L}\p{N}]/u.test(input[index - 1] || '');
    if ((match = rest.match(/^\*\*(.+?)\*\*/)) || (underscoreBoundary && (match = rest.match(/^__(.+?)__(?![\p{L}\p{N}])/u)))) {
      flush(); const strong = element(doc, 'strong'); appendInline(doc, strong, match[1]); parent.append(strong); index += match[0].length; continue;
    }
    if ((match = rest.match(/^\*([^*\n]+)\*/)) || (underscoreBoundary && (match = rest.match(/^_([^_\n]+)_(?![\p{L}\p{N}])/u)))) {
      flush(); const em = element(doc, 'em'); appendInline(doc, em, match[1]); parent.append(em); index += match[0].length; continue;
    }
    plain += input[index++];
  }
  flush();
}

function isTableDelimiter(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function tableCells(line) {
  return line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
}

function isHorizontalRule(line) {
  return /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line);
}

function isBlockStart(lines, index) {
  const line = lines[index] || '';
  return isHorizontalRule(line) || /^\s{0,3}(?:#{1,6}\s|```|>|[-+*]\s|\d+[.)]\s)/.test(line) || (index + 1 < lines.length && isTableDelimiter(lines[index + 1]));
}

function renderBlocks(doc, lines, host, depth = 0) {
  if (depth > 32) {
    host.append(doc.createTextNode(lines.join('\n')));
    return;
  }
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    let match;
    if ((match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/))) {
      const heading = element(doc, `h${match[1].length}`);
      appendInline(doc, heading, match[2]); host.append(heading); index++; continue;
    }
    if ((match = line.match(/^\s{0,3}```([^\n]*)$/))) {
      const info = match[1].trim().split(/\s+/)[0];
      let end = index + 1;
      while (end < lines.length && !/^\s{0,3}```\s*$/.test(lines[end])) end++;
      const pre = element(doc, 'pre');
      if (info) pre.dataset.language = info.replace(/[^\w+-]/g, '');
      pre.append(element(doc, 'code', lines.slice(index + 1, end).join('\n')));
      host.append(pre);
      index = end < lines.length ? end + 1 : end;
      continue;
    }
    if (isHorizontalRule(line)) { host.append(element(doc, 'hr')); index++; continue; }
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (index < lines.length && /^\s{0,3}>\s?/.test(lines[index])) quoteLines.push(lines[index++].replace(/^\s{0,3}>\s?/, ''));
      const quote = element(doc, 'blockquote'); renderBlocks(doc, quoteLines, quote, depth + 1); host.append(quote); continue;
    }
    if (index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
      const headers = tableCells(line);
      const table = element(doc, 'table');
      const thead = element(doc, 'thead'); const headRow = element(doc, 'tr');
      headers.forEach(cell => { const th = element(doc, 'th'); appendInline(doc, th, cell); headRow.append(th); });
      thead.append(headRow); table.append(thead);
      index += 2;
      const tbody = element(doc, 'tbody');
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        const row = element(doc, 'tr');
        tableCells(lines[index++]).forEach(cell => { const td = element(doc, 'td'); appendInline(doc, td, cell); row.append(td); });
        tbody.append(row);
      }
      table.append(tbody); host.append(table); continue;
    }
    if ((match = line.match(/^\s{0,3}([-+*])\s+(.+)$/)) || (match = line.match(/^\s{0,3}(\d+)[.)]\s+(.+)$/))) {
      const ordered = /^\d/.test(match[1]);
      const firstNumber = ordered ? Number(match[1]) : 1;
      const list = element(doc, ordered ? 'ol' : 'ul');
      if (ordered) list.setAttribute('start', String(firstNumber));
      while (index < lines.length) {
        const itemMatch = lines[index].match(ordered ? /^\s{0,3}(\d+)[.)]\s+(.+)$/ : /^\s{0,3}[-+*]\s+(.+)$/);
        if (!itemMatch) break;
        const item = element(doc, 'li');
        if (ordered) item.value = Number(itemMatch[1]);
        appendInline(doc, item, ordered ? itemMatch[2] : itemMatch[1]);
        list.append(item); index++;
      }
      host.append(list); continue;
    }
    const paragraph = [line]; index++;
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines, index)) paragraph.push(lines[index++]);
    const p = element(doc, 'p'); appendInline(doc, p, paragraph.join('\n')); host.append(p);
  }
}

/**
 * Replace `container` contents with safely constructed Markdown DOM and its local styles.
 * Input is plain text; HTML is never parsed, URLs are limited to HTTP and HTTPS, and incomplete
 * code fences remain visible as code while a response is still streaming.
 * @param {Element} container Element whose children will be replaced.
 * @param {string} text Markdown source to render.
 * @returns {void}
 */
export function renderMessage(container, text) {
  if (!container || typeof container.replaceChildren !== 'function' || !container.ownerDocument) throw new TypeError('container must be a DOM element');
  const source = sourceText(text);
  const doc = container.ownerDocument;
  const style = element(doc, 'style', STYLES);
  const body = element(doc, 'div'); body.className = 'stream-render';
  if (source.length > MAX_SOURCE_LENGTH) body.textContent = source;
  else renderBlocks(doc, source.split('\n'), body);
  container.replaceChildren(style, body);
}

function mathToPlain(value) {
  return value.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\([A-Za-z]+)/g, (all, command) => PLAIN_GREEK[command] || all)
    .replace(/_\{?([A-Za-z0-9+=-]+)\}?/g, (all, script) => [...script].map(char => SUBSCRIPT[char] || char).join(''))
    .replace(/\^\{?([A-Za-z0-9+=-]+)\}?/g, (all, script) => [...script].map(char => SUPERSCRIPT[char] || char).join(''))
    .replace(/[{}]/g, '');
}

function plainInline(line) {
  return line.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 ($2)')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 ($2)')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)/g, (all, display, dollar, bracket, paren) => mathToPlain(display || dollar || bracket || paren))
    .replace(/\*\*(.+?)\*\*|(?<![\p{L}\p{N}])__(.+?)__(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/\*([^*\n]+)\*|(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu, '$1$2');
}

/**
 * Remove Markdown formatting syntax while keeping readable message content for text-based exports.
 * Links keep both their label and destination; code keeps its content and math uses Unicode notation.
 * @param {string} text Markdown source to clean.
 * @returns {string} Plain text without Markdown block or inline markers.
 */
export function plainText(text) {
  const source = sourceText(text);
  const lines = source.split('\n');
  const output = [];
  let inFence = false;
  let inTable = false;
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    if (/^\s{0,3}```/.test(raw)) { inFence = !inFence; continue; }
    if (inFence) { output.push(raw); continue; }
    if (inTable) {
      if (isTableDelimiter(raw)) continue;
      if (raw.includes('|') && raw.trim()) { output.push(tableCells(raw).map(plainInline).join('\t')); continue; }
      inTable = false;
    }
    if (isHorizontalRule(raw)) continue;
    let line = raw;
    const heading = line.match(/^\s{0,3}#{1,6}\s+/);
    if (heading) line = line.slice(heading[0].length).replace(/\s+#+\s*$/, '');
    line = line.replace(/^\s{0,3}>\s?/, '');
    const ordered = line.match(/^\s{0,3}(\d+)[.)]\s+(.+)$/);
    if (ordered) line = `${ordered[1]}. ${ordered[2]}`;
    else line = line.replace(/^\s{0,3}[-+*]\s+/, '• ');
    if (index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
      output.push(tableCells(line).map(plainInline).join('\t'));
      inTable = true;
      continue;
    }
    output.push(plainInline(line));
  }
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
