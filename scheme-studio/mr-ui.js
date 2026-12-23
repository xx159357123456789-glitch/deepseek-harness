import { MR_MARKER, GTEX_MARKER, GEO_MARKER, MR_SOURCES, WHOLE_BLOOD, createMrSelection, validateMrPicks, formatMrPicks, formatGtexSelection } from './mr-fields.js';
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const button = (text, handler, cls = 'btn sm') => {
  const node = el('button', text, cls);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
};
async function json(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  } finally { clearTimeout(timer); }
}

/** Build typed MR/GTEx controls. The hidden value is the same canonical text consumed by editor sync. */
export function buildMrField(cell, onChange) {
  const wrap = el('div', null, 'marker-row mr-field');
  const label = el('label', cell.name);
  const input = el('input');
  input.type = 'hidden';
  input.dataset.key = cell.key;
  input.dataset.param = cell.param;
  wrap.append(label, input);
  if (cell.param === MR_MARKER) mountOutcomeField(wrap, input, onChange);
  else mountTissueField(wrap, input, onChange);
  return wrap;
}

function mountOutcomeField(wrap, input, onChange) {
  let selection = createMrSelection();
  const list = el('div', null, 'mr-confirmed');
  const sync = () => {
    const picks = selection.confirmed;
    input.value = formatMrPicks(picks);
    input.dataset.mrKeys = JSON.stringify(picks.map(p => p.key));
    list.replaceChildren();
    if (!picks.length) list.append(el('p', '未选择MR结局，请选择两个不同结局ID。', 'tip'));
    for (const pick of picks) {
      const chip = el('div', null, 'mr-chip');
      chip.append(el('span', `${formatMrPicks([pick])} · ${pick.trait || '疾病名称未提供'}`), button('移除', () => {
        selection = createMrSelection(selection.confirmed.filter(p => p.key !== pick.key));
        sync();
      }));
      list.append(chip);
    }
    onChange();
  };
  const open = button('选择MR数据集', () => openOutcomeDialog(selection, sync), 'btn sm mr-open');
  wrap.append(open, list, el('p', '只读公开GWAS目录；不运行MR分析、不下载GWAS。', 'tip'));
  input.dataset.mrKeys = '[]';
  list.append(el('p', '未选择MR结局，请选择两个不同结局ID。', 'tip'));
}

/** Source, search and pagination replace only result rows, never the modal draft selection. */
export function openOutcomeDialog(selection, onConfirm) {
  selection.open();
  const previous = document.activeElement;
  const overlay = el('div', null, 'dlg-overlay mr-overlay');
  const panel = el('div', null, 'dlg-panel geo-panel mr-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '选择MR结局数据集');
  const head = el('div', null, 'dlg-head');
  head.append(el('b', '选择MR结局数据集'), el('span', '选择两个不同结局ID；性别分层保留但不能重复凑数', 'dlg-sub'));
  const filters = el('form', null, 'mr-filters');
  const source = el('select');
  source.setAttribute('aria-label', 'MR来源');
  for (const [key, name] of Object.entries(MR_SOURCES)) { const option = el('option', name); option.value = key; source.append(option); }
  const search = el('input');
  search.placeholder = '疾病英文名或数据集编号';
  search.setAttribute('aria-label', 'MR疾病或编号搜索');
  const searchButton = el('button', '搜索', 'btn primary sm');
  searchButton.type = 'submit';
  filters.append(source, search, searchButton);
  const status = el('p', '', 'dlg-status');
  status.setAttribute('role', 'status');
  const selected = el('div', null, 'mr-picked');
  const results = el('div', null, 'geo-list mr-results');
  const pagination = el('div', null, 'mr-pagination');
  const foot = el('div', null, 'dlg-foot');
  const count = el('span', '', 'dlg-count');
  let closed = false, sequence = 0, page = 1, pages = 1, rows = [];
  const close = () => {
    closed = true;
    sequence++;
    selection.cancel();
    document.removeEventListener('keydown', keyboard);
    overlay.remove();
    previous?.focus();
  };
  const confirm = button('确认选择', () => {
    try { selection.confirm(); onConfirm(); close(); }
    catch (error) { status.textContent = error.message; }
  }, 'btn primary sm mr-confirm');
  foot.append(count, button('取消', close), confirm);
  const refreshPicks = () => {
    const picks = selection.draft;
    count.textContent = `已选 ${picks.length} / 2 个结局`;
    selected.replaceChildren(el('b', `已选列表（${picks.length}/2）`));
    for (const pick of picks) {
      const line = el('div', null, 'mr-chip');
      line.append(el('span', `${formatMrPicks([pick])} · ${pick.trait || '疾病名称未提供'}`), button('取消勾选', () => { selection.toggle(pick); refreshPicks(); }));
      selected.append(line);
    }
    for (const checkbox of results.querySelectorAll('input[type="checkbox"]')) checkbox.checked = picks.some(p => p.key === checkbox.dataset.key);
    for (const checkbox of recommendList.querySelectorAll('input[type="checkbox"]')) checkbox.checked = picks.some(p => p.key === checkbox.dataset.key);
    try { validateMrPicks(picks); confirm.disabled = false; }
    catch { confirm.disabled = true; }
  };
  let recommendBusy = false;
  const recommendStatus = el('p', '', 'tip mr-recommend-note');
  recommendStatus.setAttribute('role', 'status');
  const recommendList = el('div', null, 'mr-recommend-list');
  const diseaseQueryText = () => {
    const direct = search.value.trim();
    if (direct) return direct;
    for (const param of ['[疾病英文名]', '疾病', '[疾病2英文名]', '疾病2']) {
      const value = document.querySelector(`input[data-param="${param}"]`)?.value?.trim();
      if (value) return value;
    }
    return '';
  };
  const renderRecommend = data => {
    recommendList.replaceChildren();
    const notes = [];
    if (data.mode === 'fallback') {
      notes.push(`本地规则排序（降级：${data.fallbackReason}）`);
      if (data.chineseNote) notes.push(data.chineseNote);
    }
    if (data.droppedNote) notes.push(data.droppedNote);
    if (data.emptyReason) { recommendStatus.textContent = data.emptyReason; for (const note of notes) recommendList.append(el('p', note, 'tip')); recommendList.append(el('p', '没有推荐结果。', 'tip')); return; }
    recommendStatus.textContent = data.mode === 'ai' ? `AI推荐 ${data.results.length} 条（欧洲人群默认；勾选加入草稿，确认后才生效）` : `本地规则排序 ${data.results.length} 条（欧洲人群默认；勾选加入草稿，确认后才生效）`;
    for (const note of notes) recommendList.append(el('p', note, 'tip'));
    for (const item of data.results) {
      const row = el('label', null, 'mr-recommend-row');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.key = item.record.key;
      checkbox.setAttribute('aria-label', `推荐 ${item.record.id}`);
      checkbox.addEventListener('change', () => {
        try { selection.toggle(item.record); status.textContent = '选择暂存于弹窗，点击确认后才回填。'; }
        catch (error) { status.textContent = error.message; checkbox.checked = selection.draft.some(p => p.key === item.record.key); }
        refreshPicks();
      });
      const text = `${item.record.id} · ${item.record.trait || '未提供'} · ${MR_SOURCES[item.record.source]} · ${item.record.population || '未提供'}${item.record.sex && item.record.sex !== 'both_sexes' ? ` · ${item.record.sex}` : ''}${data.mode === 'ai' && item.reason ? ` · 理由：${item.reason}` : ''}`;
      row.append(checkbox, el('span', text));
      recommendList.append(row);
    }
    if (!data.results.length) recommendList.append(el('p', '没有推荐结果。', 'tip'));
  };
  const runRecommend = async () => {
    if (recommendBusy) return;
    const query = diseaseQueryText();
    if (!query) { recommendStatus.textContent = '请先在搜索框或表单疾病字段填写疾病名称（中英文均可）。'; return; }
    recommendBusy = true;
    recommendButton.disabled = true;
    recommendButton.textContent = '推荐中…';
    recommendButton.classList.add('is-loading');
    recommendButton.setAttribute('aria-busy', 'true');
    recommendButton.setAttribute('aria-label', 'AI推荐MR结局（推荐中）');
    recommendStatus.textContent = `正在按「${query}」生成AI推荐…（一次点击最多两个模型请求：检索词转译与候选排序；欧洲人群默认）`;
    recommendList.replaceChildren();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50000);
    try {
      const response = await fetch('/api/mr-recommend', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ disease: query }), signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
      if (closed) return;
      recommendStatus.textContent = '';
      renderRecommend(data);
    } catch (error) {
      if (closed) return;
      recommendStatus.textContent = `AI推荐失败：${error.name === 'AbortError' ? '请求超时' : error.message}。可再次点击重试；不会自动重试。`;
    } finally {
      clearTimeout(timer);
      recommendBusy = false;
      recommendButton.disabled = false;
      recommendButton.textContent = 'AI推荐';
      recommendButton.classList.remove('is-loading');
      recommendButton.removeAttribute('aria-busy');
      recommendButton.setAttribute('aria-label', 'AI推荐MR结局');
    }
  };
  const recommendButton = button('AI推荐', () => { runRecommend(); }, 'btn sm mr-recommend-open');
  recommendButton.setAttribute('aria-label', 'AI推荐MR结局');
  const recommendBar = el('div', null, 'mr-recommend');
  recommendBar.append(recommendButton, recommendStatus, recommendList);
  const load = async () => {
    const request = ++sequence;
    status.textContent = '正在读取MR目录…';
    results.replaceChildren();
    pagination.replaceChildren();
    try {
      const data = await json(`/api/mr-catalog?${new URLSearchParams({ source: source.value, query: search.value.trim(), page, pageSize: 25 })}`);
      if (closed || request !== sequence) return;
      rows = data.results;
      page = data.page;
      pages = data.pages;
      status.textContent = rows.length ? `共 ${data.total.toLocaleString()} 条 · 第 ${page}/${pages} 页；未提供的元信息如实标注。` : '没有匹配的MR结局，请修改疾病英文名或编号。';
      const table = el('table', null, 'geo-table');
      const header = el('tr');
      for (const title of ['选择', '编号', '疾病/表型', '来源', '人群', '性别', '病例', '对照']) header.append(el('th', title));
      const thead = el('thead'); thead.append(header); table.append(thead);
      const tbody = el('tbody');
      for (const record of rows) {
        const tr = el('tr');
        const td = el('td');
        const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.dataset.key = record.key;
        checkbox.setAttribute('aria-label', `选择 ${record.id}${record.sex ? ' ' + record.sex : ''}`);
        checkbox.addEventListener('change', () => {
          try { selection.toggle(record); status.textContent = '选择暂存于弹窗，点击确认后才回填。'; }
          catch (error) { status.textContent = error.message; }
          refreshPicks();
        });
        td.append(checkbox); tr.append(td);
        for (const value of [record.id, record.trait, MR_SOURCES[record.source], record.population, record.sex, record.cases, record.controls]) tr.append(el('td', value === '' || value == null ? '未提供' : String(value)));
        tbody.append(tr);
      }
      table.append(tbody); results.append(table);
      const back = button('上一页', () => { page--; load(); }); back.disabled = page <= 1;
      const next = button('下一页', () => { page++; load(); }); next.disabled = page >= pages;
      pagination.append(back, el('span', `第 ${page} / ${pages} 页`), next);
      refreshPicks();
    } catch (error) {
      if (closed || request !== sequence) return;
      status.textContent = `MR目录读取失败：${error.message}。不会启用旧服务或猜测数据。`;
      results.replaceChildren(button('重试读取目录', load));
      refreshPicks();
    }
  };
  const keyboard = event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'Tab') {
      const targets = [...panel.querySelectorAll('button:not(:disabled),input,select')];
      const first = targets[0], last = targets.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', keyboard);
  filters.addEventListener('submit', event => { event.preventDefault(); page = 1; load(); });
  source.addEventListener('change', () => { page = 1; load(); });
  const x = button('关闭', close); x.setAttribute('aria-label', '关闭MR弹窗'); head.append(x);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  panel.append(head, filters, status, recommendBar, selected, results, pagination, foot);
  overlay.append(panel); document.body.append(overlay); source.focus(); refreshPicks(); load();
}

function mountTissueField(wrap, input, onChange) {
  input.dataset.gtexIds = JSON.stringify([WHOLE_BLOOD]);
  const status = el('p', '正在读取GTEx组织目录…', 'tip');
  const search = el('input'); search.type = 'search'; search.placeholder = '搜索GTEx组织（中文或英文）'; search.setAttribute('aria-label', '搜索GTEx组织');
  const picked = el('div', null, 'mr-confirmed');
  const list = el('div', null, 'gtex-options');
  const selected = new Set([WHOLE_BLOOD]);
  let tissues = [];
  const sync = () => {
    const ids = [...selected];
    input.dataset.gtexIds = JSON.stringify(ids);
    input.value = tissues.length ? formatGtexSelection(ids, tissues) : '';
    picked.replaceChildren();
    for (const id of ids) {
      const tissue = tissues.find(t => t.id === id);
      const chip = el('div', null, 'mr-chip');
      chip.append(el('span', `${tissue?.zh || id} · ${id}`));
      if (id !== WHOLE_BLOOD) chip.append(button('移除', () => { selected.delete(id); render(); sync(); }));
      else chip.append(el('span', '固定保留', 'tip'));
      picked.append(chip);
    }
    status.textContent = `48项原表组织 · 已选${ids.length}项（全血固定保留一次，另选至少1项）`;
    onChange();
  };
  const render = () => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const tissue of tissues.filter(t => `${t.en} ${t.zh}`.toLowerCase().includes(q))) {
      const row = el('label', null, 'gtex-option');
      const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.checked = selected.has(tissue.id); checkbox.disabled = tissue.id === WHOLE_BLOOD; checkbox.value = tissue.id;
      checkbox.addEventListener('change', () => { if (checkbox.checked) selected.add(tissue.id); else selected.delete(tissue.id); sync(); });
      row.append(checkbox, el('span', `${tissue.zh} · ${tissue.en}`)); list.append(row);
    }
    if (!list.children.length) list.append(el('p', '没有匹配的GTEx组织。', 'tip'));
  };
  const load = async () => {
    try {
      const data = await json('/api/gtex-tissues'); tissues = data.tissues;
      retry.hidden = true; render(); sync();
    } catch (error) { status.textContent = `GTEx目录读取失败：${error.message}，不会交AI自由填写。`; retry.hidden = false; }
  };
  const retry = button('重试GTEx目录', load); retry.hidden = true;
  search.addEventListener('input', render);
  wrap.append(search, status, retry, picked, list); load();
}

/** Rebind the three typed values after generated Word has removed green placeholder highlighting. */
export function bindMrGeneratedPreview(container, values) {
  const bindings = new Map();
  for (const param of [MR_MARKER, GTEX_MARKER, GEO_MARKER]) {
    const list = Array.isArray(values[param]) ? values[param] : [values[param]];
    for (const [index, value] of list.entries()) {
      if (typeof value !== 'string' || !value) continue;
      const paragraphs = [...container.querySelectorAll('p')].filter(p => param === MR_MARKER ? p.textContent.startsWith('MR_id：') : param === GEO_MARKER ? p.textContent.startsWith('GEO数据集：') : p.textContent.includes('GTEx（'));
      for (const paragraph of paragraphs) {
        const walker = container.ownerDocument.createTreeWalker(paragraph, 4);
        let node;
        while ((node = walker.nextNode())) {
          const start = node.textContent.indexOf(value);
          if (start < 0 || node.parentElement.closest('[data-mr-binding]')) continue;
          const range = container.ownerDocument.createRange();
          range.setStart(node, start); range.setEnd(node, start + value.length);
          const span = container.ownerDocument.createElement('span');
          span.dataset.mrBinding = param;
          range.surroundContents(span);
          if (!bindings.has(param)) bindings.set(param, []);
          bindings.get(param).push({ span, marker: param, ...(param === GEO_MARKER ? { datasetIndex: index } : {}) });
          break;
        }
      }
    }
  }
  return bindings;
}

/** Only typed controls contribute these request arrays; ordinary tissue/GEO fields remain independent. */
export function mrRequestFields(root = document) {
  const mr = root.querySelector('input[data-mr-keys]');
  const gtex = root.querySelector('input[data-gtex-ids]');
  return {
    ...(mr ? { mrSelections: JSON.parse(mr.dataset.mrKeys) } : {}),
    ...(gtex ? { gtexTissues: JSON.parse(gtex.dataset.gtexIds) } : {}),
  };
}
