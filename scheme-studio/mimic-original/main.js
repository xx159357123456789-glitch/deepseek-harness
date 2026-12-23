/* mimic-original/main.js · 原版复制层主壳
   结构：原版顶部导航（临床研究数据工作台 + MIMIC/FAERS/NHANES/MR 页签）→ 标题 → 五步步进器
   → Step1–5 视图 → 底部导航（上一步/下一步）→ 右侧代码控制台（576px，可收 36px）。
   挂载点：#mimicOriginal。所有数据经同源代理 /api/mimic/original/*。
   工单修正：失败态明确+重试；不卡死；不把 500 包装成成功。 */

import {
  MO_STEPS,
  nextLabelOf,
  canGoNext,
  isAgeRangeValid,
  createMoState,
  CONSOLE_TAB_CONTEXT,
  friendlyAnalysisError,
  buildCountPayload,
  buildSessionInitPayload,
  buildTable1Payload,
  TABLE1_PROGRESS_STEPS,
  defaultStep3Tasks,
  exposureColumnName,
  knotList,
} from './core.js';
import { moApi } from './api.js';
import { renderStep1 } from './step1.js';
import { renderStep2, renderStep3, renderStep4, renderStep5 } from './steps.js';
import { mountConsole } from './console.js';
// 会话/数据存在性检查在后端 export-patient-data 端点（打回工单 D2 修正分层：
// main.js 是浏览器模块，不得 import 服务端 sessions.mjs——曾导致浏览器 import 链 404）

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let booted = false;

/** 样式表注入（幂等）：mimic-original.css 由服务端静态路由提供（no-cache） */
function ensureCss() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('mimicOriginalCss')) return;
  const link = document.createElement('link');
  link.id = 'mimicOriginalCss';
  link.rel = 'stylesheet';
  link.href = 'mimic-original/mimic-original.css';
  document.head.appendChild(link);
}

export async function mountMimicOriginal(rootEl, opts = {}) {
  if (!rootEl) return;
  ensureCss();
  const state = createMoState();
  rootEl.innerHTML = '';
  const layout = el('div', 'mo-root');
  rootEl.appendChild(layout);

  const main = el('div', 'mo-main');
  const wizard = el('div', 'mo-wizard');
  main.appendChild(wizard);
  const consoleHost = el('div', 'mo-console-host');
  layout.appendChild(main);
  layout.appendChild(consoleHost);

  const actions = buildActions(state, wizard, consoleHost);
  const { sync: syncConsole } = mountConsoleShell(state, consoleHost, actions);

  // 顶部导航 + 标题 + 步进器（只建一次）
  wizard.appendChild(buildTopNav(opts));
  wizard.appendChild(buildHeader());
  wizard.appendChild(buildStepper(state));
  wizard.appendChild(buildStepBody(state, actions));
  wizard.appendChild(buildBottomNav(state, actions));
  wizard.appendChild(buildFooter());

  // 首屏：拉暴露清单（失败可视，不阻塞页面）
  actions.loadExposures();

  // 每次重渲染同步控制台
  state._syncConsole = syncConsole;
  syncConsole();
  booted = true;
  return state;
}

function buildTopNav(actions) {
  const nav = el('nav', 'mo-topnav');
  const inner = el('div', 'mo-topnav-inner');
  // 打回工单缺陷 1：全视口层需要返回外壳的出口（隐藏了方案台侧栏/横幅）
  const back = el('a', 'mo-topnav-back', '← 方案台');
  back.href = 'javascript:void(0)';
  back.addEventListener('click', () => { if (actions.onExit) actions.onExit(); });
  inner.appendChild(back);
  inner.appendChild(el('span', 'mo-topnav-brand', '临床研究数据工作台'));
  const tabs = el('div', 'mo-topnav-tabs');
  const defs = [
    ['MIMIC', '重症监护数据', true],
    ['FAERS', '不良事件报告', false],
    ['NHANES', '健康与营养调查', false],
    ['MR', '孟德尔随机化', false],
  ];
  for (const [name, sub, active] of defs) {
    const a = el('a', 'mo-topnav-tab' + (active ? ' on' : ''));
    a.href = 'javascript:void(0)';
    a.appendChild(el('span', 'mo-topnav-tabname', name));
    a.appendChild(el('span', 'mo-topnav-tabsub', sub));
    tabs.appendChild(a);
  }
  inner.appendChild(tabs);
  nav.appendChild(inner);
  return nav;
}

function buildHeader() {
  const head = el('header', 'mo-header');
  head.appendChild(el('h1', 'mo-h1', 'MIMIC 数据清洗工具'));
  head.appendChild(el('p', 'mo-subtitle', '使用预计算CSV数据快速生成临床基线表'));
  return head;
}

function buildStepper(state) {
  const row = el('div', 'mo-stepper');
  MO_STEPS.forEach((s, idx) => {
    const done = state.step > s.id;
    const current = state.step === s.id;
    const node = el('div', 'mo-stepnode');
    const circle = el('div', 'mo-stepcircle' + (done ? ' done' : current ? ' cur' : ''));
    if (done) {
      circle.innerHTML =
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    } else {
      circle.textContent = String(s.id);
    }
    node.appendChild(circle);
    const label = el('div', 'mo-steplabel' + (done ? ' done' : current ? ' cur' : ''), s.name);
    node.appendChild(label);
    // 完成步标签下显示计数（原版：研究人群 65,366）
    if (done && s.id === 1 && state.filters.filteredPopulationCount) {
      label.appendChild(el('div', 'mo-stepcount', String(state.filters.filteredPopulationCount)));
    }
    row.appendChild(node);
    if (idx < MO_STEPS.length - 1) row.appendChild(el('div', 'mo-stepconnector' + (done ? ' done' : '')));
  });
  return row;
}

function buildStepBody(state, actions) {
  const body = el('div', 'mo-stepbody');
  renderInto(body, state, actions);
  return body;
}

function renderInto(body, state, actions) {
  if (state.step === 1) renderStep1(body, state, actions);
  else if (state.step === 2) renderStep2(body, state, actions);
  else if (state.step === 3) renderStep3(body, state, actions);
  else if (state.step === 4) renderStep4(body, state, actions);
  else if (state.step === 5) renderStep5(body, state, actions);
}

function buildBottomNav(state, actions) {
  const row = el('div', 'mo-bottomnav');
  const prev = el('button', 'mo-btn mo-btn-outline mo-lg', '上一步');
  prev.type = 'button';
  prev.disabled = state.step === 1;
  prev.addEventListener('click', () => actions.goStep(state.step - 1));
  row.appendChild(prev);
  const right = el('div', 'mo-bottomnav-right');
  const label = nextLabelOf(state.step);
  if (label) {
    const next = el('button', 'mo-btn mo-btn-primary mo-lg', label);
    next.type = 'button';
    // 工单修正：Step2 生成失败时不解锁下一步（原版会放行，属缺陷——失败不得当成完成）
    const gateOpen = canGoNext(state.step, state) && !(state.step === 2 && (state.table1Error || state.generating));
    next.disabled = !gateOpen;
    next.addEventListener('click', () => {
      if (canGoNext(state.step, state) && !(state.step === 2 && (state.table1Error || state.generating))) actions.goStep(state.step + 1);
    });
    right.appendChild(next);
  }
  row.appendChild(right);
  return row;
}

function buildFooter() {
  return el('footer', 'mo-footer', '数据来源: 预计算CSV大表 | MIMIC-IV Database');
}

function mountConsoleShell(state, host, actions) {
  const consoleApi = mountConsole(state, {
    onToggleCollapse: () => {},
    onSelectTab: () => {},
  });
  host.appendChild(consoleApi.root);
  return consoleApi;
}

/* ---------- 动作集合 ---------- */

function buildActions(state, wizard, consoleHost) {
  function repaint() {
    const body = wizard.querySelector('.mo-stepbody');
    const bottom = wizard.querySelector('.mo-bottomnav');
    const stepper = wizard.querySelector('.mo-stepper');
    if (body) renderInto(body, state, actions);
    if (bottom) bottom.replaceWith(buildBottomNav(state, actions));
    if (stepper) stepper.replaceWith(buildStepper(state));
    if (state._syncConsole) state._syncConsole();
  }

  function consoleSnapshot(patch) {
    const cur = state.console.snapshots[state.step] || {};
    state.console.snapshots[state.step] = { ...cur, ...patch };
    if (state._syncConsole) state._syncConsole();
  }

  /** code_snapshot 归一写入（D2 钉死 ⑭⑨）：R 侧 code_snapshot 可能是 {note, r_script} 元数据对象——
      只有字符串（或含 .code 字符串）才覆盖 code 字段，否则保留已有真代码快照（bootStep2 从 /api/code 拉取）。 */
  function applyCodeSnapshot(step, cs) {
    if (typeof cs === 'string') {
      state.console.snapshots[step] = { ...(state.console.snapshots[step] || {}), code: cs };
    } else if (cs && typeof cs.code === 'string') {
      state.console.snapshots[step] = { ...(state.console.snapshots[step] || {}), code: cs.code };
    }
    if (state._syncConsole) state._syncConsole();
  }

  function logStep(message) {
    const cur = state.console.snapshots[state.step] || {};
    const log = cur.log || [];
    log.push({ timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }), step: state.step, message });
    state.console.snapshots[state.step] = { ...cur, log };
    if (state._syncConsole) state._syncConsole();
  }

  const actions = {
    repaint,
    repaintExposure: repaint,
    repaintExposureList: () => {
      const list = wizard.querySelector('[data-role=exp-list]');
      if (list && state.step === 1) {
        // 只重绘列表区（搜索输入不丢焦点）：借 step1 的 paint 函数重跑整步太重，
        // 这里直接重渲染整页（input 值保存在 state.expUI.query，不丢）
        repaint();
        const input = wizard.querySelector('.mo-search-input');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }
    },
    repaintStep1: repaint,
    repaintScan: repaint,

    goStep(step) {
      if (step < 1 || step > 5) return;
      state.step = step;
      if (step === 2 && !state._step2Booted) {
        state._step2Booted = true;
        actions.bootStep2();
      }
      if ([2, 3, 4, 5].includes(step)) actions.loadStepCode(step);
      logStep(`进入 Step ${step}`);
      repaint();
    },

    async loadExposures() {
      state.exposuresLoading = true;
      state.exposuresError = '';
      repaint();
      try {
        const res = await moApi.exposures({ timeoutMs: 60000 });
        state.exposuresLibrary = res.indicators || [];
        state.exposuresLoading = false;
        logStep(`暴露清单加载完成（${state.exposuresLibrary.length} 项）`);
      } catch (err) {
        state.exposuresLoading = false;
        state.exposuresError = err.message || '网络错误';
        logStep(`暴露清单加载失败：${state.exposuresError}`);
      }
      repaint();
    },

    setPopulationType(v) {
      state.filters.populationType = v;
      if (v !== 'custom') state.filters.customType = undefined;
      repaint();
    },
    setCustomBaseType(v) {
      state.filters.customBaseType = v;
      repaint();
    },
    setCustomType(v) {
      state.filters.customType = v;
      repaint();
    },
    setCustomTab(tab) {
      state.customTab = tab;
      repaint();
    },
    async browseIcdCodes() {
      state.icdBrowse = state.icdBrowse || { loading: false };
      if (state.icdBrowse.categories) {
        state.icdBrowse = null;
        repaint();
        return;
      }
      state.icdBrowse.loading = true;
      repaint();
      try {
        const [dx, pr] = await Promise.all([
          moApi.diagnosisCategories({ timeoutMs: 30000 }).catch(() => null),
          moApi.procedureCategories({ timeoutMs: 30000 }).catch(() => null),
        ]);
        const categories = [];
        for (const src of [dx, pr]) {
          if (src && Array.isArray(src.categories)) categories.push(...src.categories);
          else if (src && Array.isArray(src)) categories.push(...src);
        }
        state.icdBrowse = { loading: false, categories };
      } catch (err) {
        state.icdBrowse = { loading: false, categories: [], error: err.message };
      }
      repaint();
    },
    async analyzeIcd(q) {
      if (!q || !q.trim()) return;
      state.aiIcdStatus = 'AI 分析中…';
      repaint();
      try {
        const res = await moApi.analyzeIcd({ query: q.trim() }, { timeoutMs: 60000 });
        const codes = (res && (res.icdCodes || res.codes)) || [];
        state.filters.icdCodes = [...state.filters.icdCodes, ...codes.map((c) => c.code || c)].filter(
          (v, i, a) => a.indexOf(v) === i
        );
        state.aiIcdStatus = `AI 匹配到 ${codes.length} 个编码，已加入`;
      } catch (err) {
        state.aiIcdStatus = `AI 分析暂不可用，请改用搜索或自定义输入`;
      }
      repaint();
    },
    pickIcdCode(code, group) {
      const v = code.code || '';
      if (v && !state.filters.icdCodes.includes(v)) state.filters.icdCodes.push(v);
      repaint();
    },

    openScan() {
      state.scanOpen = true;
      repaint();
    },
    closeScan() {
      if (state.scanState && state.scanState.controller && state.scanState.phase === 'running') {
        state.scanState.controller.abort();
      }
      state.scanOpen = false;
      repaint();
    },
    addRecommended(items) {
      for (const r of items || []) {
        const name = r.exposureName || r.name || '';
        if (!name) continue;
        const exists = state.filters.exposures.some((e) => e.name === name);
        if (exists) continue;
        state.filters.exposures.push({
          id: r.id || `exp_scan_${name}_${Date.now()}`,
          name,
          nameEn: r.exposureNameEn || r.nameEn || '',
          category: r.category || '复合指标',
          isCompound: true,
          formula: r.formula || '',
          pmid: Array.isArray(r.pmids) ? r.pmids.join(', ') : '',
          requiredMetrics: r.requiredMetrics || '',
          selectedTimeWindows: {},
          selectedCsvNames: {},
        });
      }
      repaint();
    },

    addExposure(exp) {
      const exists = state.filters.exposures.some((e) => e.name === exp.name); // 原版按 id 去重；同名同指示符视为同项
      if (!exists) state.filters.exposures.push(exp);
      repaint();
    },
    removeExposure(exp) {
      const at = state.filters.exposures.indexOf(exp);
      if (at >= 0) state.filters.exposures.splice(at, 1);
      repaint();
    },
    clearExposures() {
      state.filters.exposures = [];
      repaint();
    },

    setOutcome(key) {
      state.filters.outcomes = [key];
      repaint();
    },

    clearCovariates() {
      state.filters.covariates = [];
      repaint();
    },
    toggleCovGroup(category) {
      state.covExpanded = state.covExpanded || {};
      state.covExpanded[category] = !state.covExpanded[category];
      repaint();
    },
    toggleCovItem(option) {
      state.filters.covariates = toggleCovItemLocal(state.filters.covariates, option);
      repaint();
    },
    toggleCovSub(subId) {
      const covs = state.filters.covariates;
      state.filters.covariates = covs.includes(subId) ? covs.filter((c) => c !== subId) : [...covs, subId];
      repaint();
    },

    setExcludeMissing(v) {
      state.filters.excludeMissingExposure = v;
      repaint();
    },
    setExtraExclude(v) {
      state.filters.extraExcludeItemids = v;
    },
    setMinHours(v) {
      state.filters.minAdmissionHours = Number.isFinite(v) ? v : 0;
    },
    setAgeMin(v) {
      state.filters.ageMin = Number.isFinite(v) ? v : 0;
      repaint();
    },
    setAgeMax(v) {
      state.filters.ageMax = Number.isFinite(v) ? v : 0;
      repaint();
    },
    setFilter(key, value) {
      state.filters[key] = value;
      repaint();
    },
    setStep2Config(key, value) {
      state.step2Config[key] = value;
      repaint();
    },

    async calculatePopulation() {
      state.counting = true;
      state.countError = null;
      state.countResult = null;
      repaint();
      const t0 = Date.now();
      try {
        const countPayload = buildCountPayload(state.filters);
      consoleSnapshot({ params: countPayload });
      const res = await moApi.calculatePopulationSize(countPayload, { timeoutMs: 300000 });
        const pipeline = res.pipeline || [];
        const finalCount = pipeline.length
          ? pipeline[pipeline.length - 1].count
          : res.filteredCount != null
            ? res.filteredCount
            : 0;
        state.countResult = {
          pipeline: pipeline.map((p, i) => ({
            label: p.label || p.name || p.step || `节点${i + 1}`,
            count: p.count != null ? p.count : p.n,
          })),
          final: finalCount,
          retained: pipeline.length && pipeline[0].count ? Math.round((finalCount / pipeline[0].count) * 1000) / 10 : 100,
          sqlLog: res.sqlLog || null,
        };
        state.filters.populationCountValidated = true;
        state.filters.filteredPopulationCount = finalCount;
        state.filters.patientIdsSql = res.patientIdsSql || null;
        if (res.code_snapshot && res.code_snapshot.sql) consoleSnapshot({ sql: res.code_snapshot.sql });
        logStep(`筛选人群完成：最终 ${finalCount} 例`);
      } catch (err) {
        // 原始错误仅进控制台（无患者数据）；界面给友好文案
        console.error('[mimic] 人数计算失败:', err);
        const friendly = friendlyAnalysisError(err);
        state.countError = `${friendly.title}：${friendly.detail}`;
        logStep(`筛选人群失败`);
      }
      state.counting = false;
      repaint();
    },
    showNodeSql(node) {
      if (state.countResult && state.countResult.sqlLog) {
        state.console.tab = 'sql';
        consoleSnapshot({ sql: state.countResult.sqlLog && (state.countResult.sqlLog.filteredSql || state.countResult.sqlLog.totalSql) || '' });
      }
    },

    async bootStep2() {
      // 原版顺序：patients/random → code/r_table1.R → session/init
      logStep('正在加载患者数据...');
      try {
        const pr = await moApi.patientsRandom(
          {
            populationType: state.filters.populationType,
            customBaseType: state.filters.customBaseType,
            count: -1,
            filteredCount: state.filters.filteredPopulationCount,
            patientIdsSql: state.filters.patientIdsSql || undefined,
          },
          { timeoutMs: 300000 }
        );
        const totalAvail = pr.total_available != null ? pr.total_available : pr.totalAvailable;
        const idList = pr.patient_ids || pr.patientIds || [];
        state.patientIds = idList;
        state.patientIdCount = idList.length || totalAvail || state.filters.filteredPopulationCount || 0;
        logStep(`患者数据加载完成（${state.patientIdCount} 例）`);
      } catch (err) {
        const friendly = friendlyAnalysisError(err);
        state.step2DataReady = true; // 原版口径：加载失败也放行（"数据加载遇到问题"）
        state.step2DataMessage = friendly.title;
        logStep(`患者数据加载失败（可继续操作）`);
        repaint();
      }
      try {
        const code = await moApi.codeR('r_table1.R', { timeoutMs: 30000 });
        const text = typeof code === 'string' ? code : code && code.code ? code.code : '';
        if (text) consoleSnapshot({ code: text });
      } catch {
        /* R 代码拉取失败不阻塞 */
      }
      try {
        const init = await moApi.sessionInit(buildSessionInitPayload(state.filters), { timeoutMs: 120000 });
        state.sessionDir = init.sessionDir || init.session_dir || '';
        state.sessionName = init.sessionName || init.session_name || '';
        state.step2DataReady = true;
        state.step2DataMessage = '分析数据准备完成';
        if (init.code_snapshot && init.code_snapshot.sql) {
          consoleSnapshot({ sql: init.code_snapshot.sql });
        }
        logStep('分析会话初始化完成');
      } catch (err) {
        state.step2DataReady = true;
        state.step2DataMessage = '数据准备遇到问题，可继续操作';
        logStep('会话初始化失败（将以无会话模式继续）');
      }
      repaint();
    },

    async loadStepCode(step) {
      const fileOf = { 2: 'r_table1.R', 3: 'r_survival.R', 4: 'r_subgroup.R', 5: 'r_sensitivity.R' };
      const file = fileOf[step];
      if (!file) return;
      const cur = state.console.snapshots[step] || {};
      if (cur.code) return;
      try {
        const code = await moApi.codeR(file, { timeoutMs: 30000 });
        const text = typeof code === 'string' ? code : code && code.code ? code.code : '';
        if (text) {
          state.console.snapshots[step] = { ...cur, code: text };
          if (state._syncConsole) state._syncConsole();
        }
      } catch {
        /* 拉不到就保持等待文案 */
      }
    },

    async generateTable1() {
      if (state.generating) return;
      state.generating = true;
      // 打回工单 D2 时序修复：抽样异步未回时 patientIds 为空 → export 查 0 行 → 假链路。
      // 此处先确保患者 ID 集就绪（与 bootStep2 同款调用）。
      if (!state.patientIds.length) {
        try {
          const rnd = await moApi.patientsRandom({
            populationType: state.filters.populationType,
            customBaseType: state.filters.customBaseType,
            count: -1,
            filteredCount: state.filters.filteredPopulationCount,
            patientIdsSql: state.filters.patientIdsSql || undefined,
          }, { timeoutMs: 300000 });
          state.patientIds = rnd.patient_ids || [];
          state.patientIdCount = state.patientIds.length || rnd.patientCount || state.filters.filteredPopulationCount || 0;
          logStep('患者抽样补齐（' + state.patientIdCount + ' 例）');
        } catch { /* 失败不阻断：export 阶段会给出明确错误 */ }
      }
      // 打回工单 D2：生成前必须先导出患者数据（原站链路：Step2 生成前 Node 先 export）——
      // 否则 table1/R 读不到 02_patient_data.json，后端只能返回空表或错误
      {
        try {
          const exp = await moApi.exportPatientData({
            sessionDir: state.sessionName,
            patientIds: state.patientIds.length ? state.patientIds : [],
            population: state.filters.customBaseType === 'hospital' ? 'hospital' : 'icu',
            outcome: state.filters.outcomes[0] || 'hospital_expire_flag',
          }, { timeoutMs: 600000 });
          // 打回工单 D2：export 端点可能 200+{success:false}（缺参/无数据）——必须校验 success
          if (!exp || exp.success !== true) {
            throw new Error('export 未成功（rowCount=' + (exp && exp.rowCount != null ? exp.rowCount : '?') + '）');
          }
          logStep('患者数据导出完成（rowCount=' + (exp.rowCount || 0) + '）');
        } catch (err) {
          const friendly = friendlyAnalysisError(err);
          state.table1Error = { text: '患者数据导出失败：' + friendly.title + '（' + (friendly.detail || '') + '），请点击重试' };
          state.generating = false;
          repaint();
          return;
        }
      }
      state.generating = true;
      state.table1Error = null;
      state.table1 = null;
      state.table1Downloadable = false;
      const sim = { step: 1, message: TABLE1_PROGRESS_STEPS[0].message };
      state.table1Progress = sim;
      const timers = [];
      for (const s of TABLE1_PROGRESS_STEPS) {
        timers.push(
          setTimeout(() => {
            // 失败即停：出错后不再推进假进度（工单修正点）
            if (state.table1Error) return;
            sim.step = s.step;
            sim.message = s.message;
            if (state._syncConsole) state._syncConsole();
            repaint();
          }, s.delay)
        );
      }
      repaint();
      const t0 = Date.now();
      try {
        const t1Payload = buildTable1Payload(state.filters, state.step2Config, state.sessionDir, state.patientIds);
      consoleSnapshot({ params: t1Payload });
      const res = await moApi.table1(t1Payload);
        timers.forEach(clearTimeout);
        if (res && res.type === 'error') {
          throw new Error(res.message || '上游返回错误');
        }
        const rows = (res.table1_grouped && res.table1_grouped.length > 0 ? res.table1_grouped : res.table1) || [];
        state.table1 = {
          rows,
          grouped: res.table1_grouped || null,
          totals: res.total_n != null ? { total: res.total_n, survival: res.survival_n, death: res.death_n } : null,
          missingReport: res.missing_report || null,
        };
        state.table1Progress = null;
        state.generating = false;
        state.table1Downloadable = true;
        if (res.code_snapshot) {
          // D2 钉死（⑭⑨）：R 侧 code_snapshot 是 {note, r_script} 元数据对象，不是代码文本——
          // 直接写进 code 字段会让控制台渲染 code.split 抛 TypeError 整页崩。
          applyCodeSnapshot(2, res.code_snapshot);
        }
        logStep(`基线表生成完成（${rows.length} 行）`);
      } catch (err) {
        timers.forEach(clearTimeout); // 失败即停表
        state.table1Progress = null;
        state.generating = false;
        const friendly = friendlyAnalysisError(err);
        state.table1Error = { text: `${friendly.title}：${friendly.detail}` };
        logStep('基线表生成失败');
      }
      repaint();
    },

    async downloadReport() {
      try {
        // ⑰① 钉死：download-report 返回 application/zip 二进制——按 blob() 读取，
        // 用对象 URL 触发真实浏览器下载，完成后释放；不得走 moJson 的 res.json()。
        const { blob, filename } = await moApi.downloadReport(
          { sessionDir: state.sessionDir || undefined },
          { timeoutMs: 600000 }
        );
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename && filename.endsWith('.zip') ? filename : 'mimic-analysis-report.zip';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        logStep(`报告已下载（${filename}，${Math.max(1, Math.round(blob.size / 1024))} KB）`);
      } catch (err) {
        const friendly = friendlyAnalysisError(err);
        logStep(`报告下载失败：${friendly.title}`);
      }
    },

    async runStep3() {
      if (state.step3.running) return;
      const s3 = state.step3;
      s3.running = true;
      s3.error = null;
      s3.result = null;
      s3.tasks = defaultStep3Tasks();
      s3.seconds = 0;
      const timer = setInterval(() => {
        s3.seconds += 1;
        if (state._syncConsole) state._syncConsole();
        const pctEl = wizard.querySelector('.mo-s3elapsed');
        if (pctEl) pctEl.textContent = `已运行 ${s3.seconds} 秒 · 已完成 ${s3.tasks.filter((t) => t.status === 'done').length}/${s3.tasks.length} 项分析`;
      }, 1000);
      const controller = new AbortController();
      s3._controller = controller;
      repaint();
      const f = state.filters;
      const base = { session_dir: state.sessionDir || undefined, patient_ids: state.patientIds.length ? state.patientIds : undefined, exposure_col: analysisExposureCol(f), exposure_compound: undefined, covariates: f.covariates, impute_method: s3Impute(state), exposure_transform: f.exposureTransform || 'continuous' };
      const setTask = (id, status, detail) => {
        s3.tasks = s3.tasks.map((t) => (t.id === id ? { ...t, status, detail: detail || t.detail } : t));
        repaint();
      };
      try {
        setTask('cox', 'loading', '启动Cox回归引擎...');
        consoleSnapshot({ params: base });
        const coxRes = await moApi.cox(base, { signal: controller.signal });
        if (coxRes && coxRes.type === 'error') throw new Error(coxRes.message || '上游返回错误');
        s3.result = { ...(s3.result || {}), cox: coxRes && coxRes.cox, ph: coxRes && coxRes.cox };
        s3._coxRaw = coxRes || {};
        if (coxRes && coxRes.code_snapshot) {
          applyCodeSnapshot(3, coxRes.code_snapshot);
        }
        setTask('cox', 'done', `Cox模型完成 (n=${(coxRes && coxRes.cox && coxRes.cox.n_after_impute) || '?'})`);
        setTask('km', 'loading', '绘制生存曲线...');
        const km = coxRes && coxRes.km;
        setTask('km', 'done', km ? `Log-rank p=${km.logrank_p != null ? km.logrank_p : '完成'}` : '完成');
        if (coxRes && Array.isArray(coxRes.log)) s3._log = coxRes.log;
        // ⑯① km 结果先行落地（拿到即合入，后续任何文案/后处理崩溃不丢已取得的结果）
        s3.result = { ...(s3.result || {}), km: km, log: [...((coxRes && coxRes.log) || [])] };
        setTask('rcs', 'loading', '计算限制立方样条...');
        const rcsRes = await moApi.rcs(base, { signal: controller.signal });
        if (rcsRes && rcsRes.type === 'error') throw new Error(rcsRes.message || '上游返回错误');
        if (rcsRes && rcsRes.code_snapshot) {
          applyCodeSnapshot(3, rcsRes.code_snapshot);
        }
        // ⑯① rcs 结果先行落地（同上）
        s3.result = {
          ...(s3.result || {}),
          rcs: rcsRes && rcsRes.rcs,
          lowess: rcsRes && rcsRes.lowess,
          log: [...((s3.result && s3.result.log) || []), ...((rcsRes && rcsRes.log) || [])],
        };
        const knots = rcsRes && rcsRes.rcs && rcsRes.rcs.knots;
        const knotArr = knotList(knots);
        setTask('rcs', 'done', knotArr.length ? `结点: ${knotArr.map((k) => Number(k).toFixed(1)).join(', ')}` : '完成');
        const lowess = rcsRes && rcsRes.lowess;
        setTask('lowess', 'done', lowess && lowess.n_samples != null ? `n=${Number(lowess.n_samples).toLocaleString()}` : '完成');
        logStep('生存分析完成');
      } catch (err) {
        if (err.name === 'AbortError') {
          s3.tasks = s3.tasks.map((t) => (t.status === 'loading' ? { ...t, status: 'pending', detail: '已中止' } : t));
          s3.error = err;
          logStep('生存分析已中止');
        } else {
          s3.tasks = s3.tasks.map((t) => (t.status === 'loading' ? { ...t, status: 'error', detail: '失败' } : t));
          s3.error = err;
          logStep('生存分析失败');
        }
      } finally {
        clearInterval(timer);
        s3.running = false;
        s3.controller = s3._controller;
      }
      repaint();
    },
    abortStep3() {
      if (state.step3._controller) state.step3._controller.abort();
    },

    async runStep4() {
      if (state.step4.running) return;
      const s4 = state.step4;
      s4.running = true;
      s4.error = null;
      s4.result = null;
      s4.progress = '正在执行亚组分析...';
      const controller = new AbortController();
      s4._controller = controller;
      repaint();
      try {
        const res = await moApi.subgroupSse(
          (() => { const p = { session_dir: state.sessionDir || undefined, patient_ids: state.patientIds.length ? state.patientIds : undefined, exposure_col: analysisExposureCol(state.filters) }; consoleSnapshot({ params: p }); return p; })(),
          {
            signal: controller.signal,
            onEvent: (ev) => {
              if (ev && ev.type === 'progress' && ev.message) {
                s4.progress = ev.message;
                repaint();
              }
            },
          }
        );
        if (!res) throw new Error('上游未返回结果');
        if (res.code_snapshot) {
          applyCodeSnapshot(4, res.code_snapshot);
        }
        s4.result = res;
        s4.log = res.log || [];
        logStep('亚组分析完成');
      } catch (err) {
        s4.error = err;
        logStep('亚组分析失败');
      } finally {
        s4.running = false;
      }
      repaint();
    },

    async runStep5() {
      if (state.step5.running) return;
      const s5 = state.step5;
      s5.running = true;
      s5.error = null;
      s5.result = null;
      s5.progress = '正在执行敏感性分析...';
      const controller = new AbortController();
      s5._controller = controller;
      repaint();
      try {
        const res = await moApi.sensitivitySse(
          (() => { const p = { session_dir: state.sessionDir || undefined, patient_ids: state.patientIds.length ? state.patientIds : undefined, exposure_col: analysisExposureCol(state.filters), covariates: state.filters.covariates && state.filters.covariates.length ? state.filters.covariates : ['age', 'gender', 'sofa'] }; consoleSnapshot({ params: p }); return p; })(),
          {
            signal: controller.signal,
            onEvent: (ev) => {
              if (ev && ev.type === 'progress' && ev.message) {
                s5.progress = ev.message;
                repaint();
              }
            },
          }
        );
        if (!res) throw new Error('上游未返回结果');
        if (res.code_snapshot) {
          applyCodeSnapshot(5, res.code_snapshot);
        }
        s5.result = res;
        s5.log = res.log || [];
        logStep('敏感性分析完成');
      } catch (err) {
        s5.error = err;
        logStep('敏感性分析失败');
      } finally {
        s5.running = false;
      }
      repaint();
    },
  };

  return actions;
}

function toggleCovItemLocal(covariates, option) {
  const rest = covariates.filter((c) => !option.subOptions.some((s) => s.id === c));
  const wasSelected = rest.length !== covariates.length;
  if (!wasSelected) rest.push(...option.subOptions.map((s) => s.id));
  return rest;
}

function firstCsv(filters) {
  const e = (filters.exposures || [])[0];
  return (e && e.csv_name) || 'neutrophil_count_10^9/L_first_24h_mean';
}

/** 分析端点暴露列（⑮② 钉死）：必须用 02_patient_data 的派生复合列（SIRI→siri，小写），
    不得用 firstCsv 的基础指标 CSV 列（该列在 02 中不存在 → R df[[exposure]]=NULL → safe_cut_group integer(0) 崩 500）。 */
function analysisExposureCol(filters) {
  const name = exposureColumnName(filters.exposures || []);
  const lower = String(name || '').toLowerCase();
  return lower || 'siri';
}

function s3Impute(state) {
  // Step3 配置卡的插补方式（与 Step2 的 cfg 独立——原版即两处配置；radio 卡写入 filters.imputeMethod）
  return state.filters.imputeMethod || 'mice';
}

export default mountMimicOriginal;
