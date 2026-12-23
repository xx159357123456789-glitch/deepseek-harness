/* mimic-original/scan.js · 自动扫描可用暴露弹窗（原版复制，协议按 bundle 解码）
   请求体：filters + exposures=内置目录（按类别过滤，id=exposure_序号_英文名下划线化）。
   SSE 事件：progress{step,total,message} / result{result}（逐条推送） / complete{summary} / error{message}。
   结果行字段：exposureName/NameEn/category/formula/pmids[]/pValue/aliveMean/deadMean/patientCount/initialPopulationCount。
   失败：友好文案 + 重试；停止 = AbortController；不卡死。 */

import { friendlyAnalysisError } from './core.js';
import { SCAN_CATALOG, SCAN_STATUS } from './scan-catalog.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** 扫描类别（bundle c6 + 显示映射：复合指标 → 复合指标（默认）；另含「全部」） */
const SCAN_CATEGORY_LABELS = [
  ['复合指标', '复合指标（默认）'],
  ['全部', '全部'],
  ['实验室指标', '实验室指标'],
  ['生理指标', '生理指标'],
  ['评分量表', '评分量表'],
  ['药物暴露', '药物暴露'],
];

export function mountScanModal(state, actions) {
  const overlay = el('div', 'mo-modal-overlay');
  const dlg = el('div', 'mo-modal');
  const scan =
    state.scanState ||
    (state.scanState = {
      phase: 'idle', // idle | running | stopped | done | error
      category: '复合指标',
      filter: 'all',
      results: [],
      summary: null,
      progress: null, // {step,total,message}
      controller: null,
      error: null,
    });

  /* ---------- 头部 ---------- */
  const head = el('div', 'mo-modal-head');
  const headLeft = el('div', '');
  headLeft.appendChild(el('span', 'mo-modal-title', '🔍 自动扫描可用暴露因素'));
  headLeft.appendChild(el('div', 'mo-modal-subtitle', 'PubMed 查重 → 快速基线分析 → P 值筛选'));
  head.appendChild(headLeft);
  const headRight = el('div', 'mo-frow');
  const catSel = el('select', 'mo-select');
  for (const [v, label] of SCAN_CATEGORY_LABELS) {
    const o = el('option', '', label);
    o.value = v;
    catSel.appendChild(o);
  }
  catSel.value = scan.category;
  catSel.disabled = scan.phase === 'running';
  catSel.addEventListener('change', () => {
    scan.category = catSel.value;
  });
  const closeX = el('button', 'mo-modal-x', '×');
  closeX.type = 'button';
  closeX.addEventListener('click', () => actions.closeScan());
  headRight.appendChild(catSel);
  headRight.appendChild(closeX);
  head.appendChild(headRight);
  dlg.appendChild(head);

  /* ---------- 进度行 ---------- */
  if (scan.phase === 'running' || scan.progress) {
    const prog = el('div', 'mo-scan-progress');
    if (scan.phase === 'running') prog.appendChild(el('span', 'mo-scan-spinner', ''));
    prog.appendChild(el('span', 'mo-scan-progressmsg', (scan.progress && scan.progress.message) || '扫描中...'));
    if (scan.progress && scan.progress.total > 0) {
      prog.appendChild(el('span', 'mo-scan-progress-right', `${scan.progress.step}/${scan.progress.total}`));
      const bar = el('div', 'mo-scan-progressbar');
      const fill = el('div', 'mo-scan-progressfill');
      fill.style.width = `${Math.round((scan.progress.step / scan.progress.total) * 100)}%`;
      bar.appendChild(fill);
      prog.appendChild(bar);
    }
    dlg.appendChild(prog);
  }

  /* ---------- 汇总条 ---------- */
  if ((scan.phase === 'running' || scan.summary) && scan.results.length > 0) {
    const c = countByStatus();
    const line = el('div', 'mo-scan-summrow');
    line.appendChild(el('span', 'mo-scan-sumtitle', scan.phase === 'running' ? '扫描中...' : '扫描完成'));
    line.appendChild(
      el(
        'span',
        'mo-scan-sumcounts',
        `已扫描 ${scan.results.length} 个 | 🟢 推荐 ${c.RECOMMENDED} | 🔴 已重复 ${c.DUPLICATED} | 🟡 不显著 ${c.NOT_SIGNIFICANT} | ⚪ 数据不足 ${c.INSUFFICIENT_DATA}`
      )
    );
    dlg.appendChild(line);
    // 过滤 chips
    const filterRow = el('div', 'mo-chiprow mo-scan-filters');
    for (const [key, label] of [
      ['all', `全部 (${scan.results.length})`],
      ['RECOMMENDED', `🟢 推荐 (${c.RECOMMENDED})`],
      ['DUPLICATED', `🔴 已重复 (${c.DUPLICATED})`],
      ['NOT_SIGNIFICANT', `🟡 不显著 (${c.NOT_SIGNIFICANT})`],
      ['INSUFFICIENT_DATA', `⚪ 数据不足 (${c.INSUFFICIENT_DATA})`],
    ]) {
      const on = scan.filter === key;
      const chip = el('button', 'mo-chip mo-sm-chip' + (on ? ' on' : ''));
      chip.type = 'button';
      chip.textContent = label;
      chip.addEventListener('click', () => {
        scan.filter = key;
        actions.repaintScan();
      });
      filterRow.appendChild(chip);
    }
    dlg.appendChild(filterRow);
    // 结果表
    dlg.appendChild(buildResultTable());
  }

  /* ---------- 初始空态 ---------- */
  if (scan.phase === 'idle') {
    const body = el('div', 'mo-modal-body');
    body.appendChild(
      el(
        'p',
        'mo-modal-hint',
        '选择暴露因素类别后，点击「开始扫描」。扫描结果基于全院死亡结局，住院 < 24h 已剔除，剔除缺失暴露指标'
      )
    );
    body.appendChild(el('div', 'mo-modal-empty', '尚未开始扫描'));
    dlg.appendChild(body);
  }

  /* ---------- 错误态 ---------- */
  if (scan.phase === 'error') {
    const friendly = friendlyAnalysisError(scan.error);
    const box = el('div', 'mo-error-box mo-modal-error');
    box.appendChild(el('span', '', `${friendly.title}：${friendly.detail}`));
    const retry = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
    retry.type = 'button';
    retry.addEventListener('click', () => startScan());
    box.appendChild(retry);
    dlg.appendChild(box);
  }

  /* ---------- 底部 ---------- */
  const foot = el('div', 'mo-modal-foot');
  if (scan.phase === 'idle') {
    const start = el('button', 'mo-btn mo-btn-primary', '🚀 开始扫描');
    start.type = 'button';
    start.addEventListener('click', () => startScan());
    foot.appendChild(start);
  }
  if (scan.phase === 'running') {
    const stop = el('button', 'mo-btn mo-btn-outline', '⏹ 停止扫描');
    stop.type = 'button';
    stop.addEventListener('click', () => {
      if (scan.controller) scan.controller.abort();
    });
    foot.appendChild(stop);
  }
  const recCount = scan.results.filter((r) => r.status === 'RECOMMENDED').length;
  if (scan.results.length > 0) {
    const addRec = el('button', 'mo-btn mo-btn-primary', `✅ 添加推荐的 ${recCount} 个暴露因素`);
    addRec.type = 'button';
    addRec.disabled = recCount === 0 || scan.phase === 'running';
    addRec.addEventListener('click', () => {
      if (addRec.disabled) return;
      actions.addRecommended(scan.results.filter((r) => r.status === 'RECOMMENDED'));
      actions.closeScan();
    });
    foot.appendChild(addRec);
  }
  const close = el('button', 'mo-btn mo-btn-outline', '关闭');
  close.type = 'button';
  close.addEventListener('click', () => actions.closeScan());
  foot.appendChild(close);
  dlg.appendChild(foot);

  overlay.appendChild(dlg);

  /* ---------- 内部 ---------- */

  function countByStatus() {
    const c = { RECOMMENDED: 0, DUPLICATED: 0, NOT_SIGNIFICANT: 0, INSUFFICIENT_DATA: 0, ERROR: 0 };
    for (const r of scan.results) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }

  function buildResultTable() {
    const rows = scan.filter === 'all' ? scan.results : scan.results.filter((r) => r.status === scan.filter);
    const wrap = el('div', 'mo-scan-tablewrap');
    const table = el('table', 'mo-scan-table');
    const thead = el('thead');
    const hr = el('tr');
    for (const th of ['状态', '暴露因素', '类别', '公式', 'PubMed', 'P 值', '存活均值', '死亡均值', '患者数']) {
      const cell = el('th', '', th);
      if (['PubMed', 'P 值', '存活均值', '死亡均值', '患者数'].includes(th)) cell.classList.add('mo-right');
      hr.appendChild(cell);
    }
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const r of rows) {
      const st = SCAN_STATUS[r.status] || SCAN_STATUS.ERROR;
      const tr = el('tr', st.cls);
      const tdStatus = el('td', 'mo-scan-status');
      tdStatus.appendChild(el('span', `mo-scan-stlabel ${st.cls}-text`, `${st.icon} ${st.label}`));
      tr.appendChild(tdStatus);
      const tdName = el('td', '');
      tdName.appendChild(el('div', 'mo-scan-name', r.exposureName));
      tdName.appendChild(el('div', 'mo-scan-nameen', r.exposureNameEn));
      if (r.warning) tdName.appendChild(el('div', 'mo-scan-warning', `⚠️ ${r.warning}`));
      if (r.error) tdName.appendChild(el('div', 'mo-scan-errtext', `⚠️ ${r.error}`));
      tr.appendChild(tdName);
      tr.appendChild(el('td', 'mo-scan-cat', r.category));
      {
        const td = el('td', 'mo-scan-formula');
        td.textContent = r.formula || '';
        td.title = r.formula || '';
        tr.appendChild(td);
      }
      const tdPmid = el('td', 'mo-right');
      if (Array.isArray(r.pmids) && r.pmids.length > 0) {
        r.pmids.slice(0, 5).forEach((p, idx) => {
          if (idx > 0) tdPmid.appendChild(el('span', '', ' '));
          const a = el('a', 'mo-pmid-link', String(p));
          a.href = `https://pubmed.ncbi.nlm.nih.gov/${p}/`;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          tdPmid.appendChild(a);
        });
        if (r.pmids.length > 5) tdPmid.appendChild(el('span', 'mo-muted', ` +${r.pmids.length - 5}`));
      } else {
        tdPmid.appendChild(el('span', 'mo-muted mo-small', '不重复'));
      }
      tr.appendChild(tdPmid);
      const tdP = el('td', 'mo-right mo-scan-pcell' + (r.pValue != null && r.pValue < 0.05 ? ' sig' : ''));
      tdP.textContent = r.pValue !== undefined && r.pValue !== null ? (r.pValue < 0.001 ? '<0.001' : r.pValue.toFixed(3)) : '-';
      tr.appendChild(tdP);
      tr.appendChild(el('td', 'mo-right', r.aliveMean !== undefined ? String(r.aliveMean) : '-'));
      tr.appendChild(el('td', 'mo-right', r.deadMean !== undefined ? String(r.deadMean) : '-'));
      const tdCount = el('td', 'mo-right');
      if (r.initialPopulationCount !== undefined && r.patientCount !== undefined && r.initialPopulationCount !== r.patientCount) {
        tdCount.appendChild(el('div', '', String(r.patientCount)));
        tdCount.appendChild(el('div', 'mo-muted mo-small', `/ ${r.initialPopulationCount}`));
      } else {
        tdCount.textContent = r.patientCount !== undefined ? String(r.patientCount) : '-';
      }
      tr.appendChild(tdCount);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  async function startScan() {
    scan.phase = 'running';
    scan.results = [];
    scan.summary = null;
    scan.error = null;
    scan.progress = { step: 0, total: 0, message: '准备中...' };
    scan.controller = new AbortController();
    actions.repaintScan();
    // 目录按类别过滤（bundle Nw.map + category filter；'全部' 不过滤）
    let list = SCAN_CATALOG.map((n, idx) => ({
      ...n,
      id: `exposure_${idx}_${String(n.nameEn || '').replace(/[\s()/]+/g, '_').toLowerCase()}`,
    }));
    if (scan.category && scan.category !== '全部') list = list.filter((n) => n.category === scan.category);
    scan.progress = { step: 0, total: list.length, message: `开始扫描 ${list.length} 个暴露因素` };
    actions.repaintScan();
    const f = state.filters;
    const body = {
      disease: f.disease,
      populationType: f.populationType,
      customBaseType: f.customBaseType,
      customType: f.customType,
      icdCodes: f.icdCodes,
      operationIcdCodes: f.operationIcdCodes,
      comorbidityGroups: f.comorbidityGroups,
      ageMin: f.ageMin,
      ageMax: f.ageMax,
      gender: f.gender,
      minAdmissionHours: f.minAdmissionHours || 24,
      onlyFirstAdmission: f.onlyFirstAdmission !== false,
      exposures: list,
      category: scan.category,
    };
    try {
      const res = await fetch('/api/mimic/original/api/exposure/batch-scan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: scan.controller.signal,
      });
      if (!res.ok) {
        const err = new Error(`上游请求失败（${res.status}）`);
        err.upstreamStatus = res.status;
        throw err;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const payload = line.slice(6).trim();
          if (!payload || payload === '[DONE]') continue;
          let ev;
          try {
            ev = JSON.parse(payload);
          } catch {
            continue;
          }
          if (ev.type === 'progress') {
            scan.progress = { step: ev.step, total: ev.total, message: ev.message };
            actions.repaintScan();
          } else if (ev.type === 'result') {
            scan.results.push(ev.result);
            actions.repaintScan();
          } else if (ev.type === 'complete') {
            scan.summary = ev.summary;
            scan.phase = 'done';
            scan.progress = null;
            actions.repaintScan();
          } else if (ev.type === 'error') {
            scan.phase = 'error';
            scan.error = new Error(ev.message || '扫描失败');
            scan.progress = null;
            actions.repaintScan();
          }
        }
      }
      if (scan.phase === 'running') {
        // 流自然结束而无 complete 事件：按已收结果收尾
        scan.phase = scan.results.length > 0 ? 'done' : 'error';
        if (scan.phase === 'error') scan.error = new Error('上游流提前结束');
        scan.progress = null;
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        scan.phase = 'stopped';
        scan.progress = null;
      } else {
        scan.phase = 'error';
        scan.error = err;
        scan.progress = null;
      }
    }
    actions.repaintScan();
  }

  return overlay;
}

export default mountScanModal;
