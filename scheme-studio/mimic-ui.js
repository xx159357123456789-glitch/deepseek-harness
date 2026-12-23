/* DS-MIMIC-UI-001 · MIMIC 模块 UI 渲染（零依赖 DOM；2026-11-25 六卡流程改版）
   设计源：D:/pm/tasks/2026-11-25-sqtl-faers-mimic-mock/mock/mimic-mock.html（只读），两处 mock 毛病已修：
   ① 列表无内层滚动条（分组可折叠，只保留页面外层滚动）；② 右侧列说明（单位/公式）只在分组表头出现一次。
   暴露因素数据源：mimic.js 指标库（19 基础 + 21 复合，逐字移植 compoundIndicators.ts）；
   选复合指标 → 递归展开基础指标 → 每个基础指标 4 时间窗 × 3 统计量 = 12 口径；
   落库字段与旧项目同名同义（name/nameEn/formula/description/pmid/requiredMetrics/selectedTimeWindows/selectedCsvNames）。
   样式：mimic.css 为正式样式源；本文件内嵌同一份 CSS 常量作兜底（serve.mjs 静态路由未加 /mimic.css
   前页面也完整可用；两处必须同步修改，路由生效后以 mimic.css 为准）。 */

import {
  OUTCOME_OPTIONS,
  COVARIATE_CATEGORIES,
  COVARIATE_OPTIONS,
  defaultFilters,
  BASIC_METRICS,
  COMPOUND_INDICATORS,
  INDICATOR_TIME_WINDOWS,
  INDICATOR_STATISTICS,
  indicatorHits,
  compoundExposure,
  basicExposure,
  mockTable1Rows,
  table1Html,
} from './mimic.js';

/* ---------- 暴露条目持久化（localStorage；刷新/返回仍在；隐私模式降级为仅内存） ---------- */

const EXPOSURE_STORE_KEY = 'sqtl.scheme-studio.mimic.exposures';

function saveExposures(exposures) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(EXPOSURE_STORE_KEY, JSON.stringify(exposures));
  } catch {
    /* 配额满/隐私模式：持久化降级为仅内存，不阻塞交互 */
  }
}

function sanitizeOptions(options) {
  if (!Array.isArray(options)) return [];
  return options
    .filter((o) => o && typeof o.id === 'string' && typeof o.label === 'string' && typeof o.csv_name === 'string')
    .map((o) => ({ id: o.id, label: o.label, csv_name: o.csv_name }));
}

function sanitizeRequiredMetrics(rm) {
  if (!Array.isArray(rm)) return [];
  return rm
    .filter((m) => m && typeof m.name === 'string')
    .map((m) => ({
      name: m.name,
      displayName: typeof m.displayName === 'string' && m.displayName ? m.displayName : m.name,
      unit: typeof m.unit === 'string' ? m.unit : '',
      options: sanitizeOptions(m.options),
    }));
}

function sanitizeSelMap(v) {
  const out = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of Object.keys(v)) {
    if (typeof v[k] === 'string') out[k] = v[k];
  }
  return out;
}

function loadStoredExposures() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(EXPOSURE_STORE_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((e) => e && typeof e.name === 'string' && e.name)
      .map((e) => ({
        id: typeof e.id === 'string' && e.id ? e.id : `exp_${Date.now()}`,
        name: e.name,
        category: typeof e.category === 'string' && e.category ? e.category : '自定义',
        type: typeof e.type === 'string' && e.type ? e.type : 'lab',
        isCompound: Boolean(e.isCompound),
        rawMetrics: Array.isArray(e.rawMetrics) ? e.rawMetrics : [],
        // 指标库字段（旧项目同名同义；旧版存档无这些键时落空值，不阻塞）
        nameEn: typeof e.nameEn === 'string' ? e.nameEn : '',
        formula: typeof e.formula === 'string' ? e.formula : '',
        description: typeof e.description === 'string' ? e.description : '',
        pmid: typeof e.pmid === 'string' ? e.pmid : '',
        requiredMetrics: sanitizeRequiredMetrics(e.requiredMetrics),
        selectedTimeWindows: sanitizeSelMap(e.selectedTimeWindows),
        selectedCsvNames: sanitizeSelMap(e.selectedCsvNames),
      }));
  } catch {
    return null; // 损坏数据不阻塞初始化
  }
}

/* ---------- 样式注入：mimic.css 正式源 + 内嵌同款兜底（见文件头说明） ---------- */

const MIMIC_CSS = `
#mimicWizard{--mmb:#1d6ee0;--mmb-bg:#eaf3ff;--mmb-bg-hover:#dbebff;--mmb-border:#9cc3f0;
  --mmline:#e5e7eb;--mmtext:#1f2328;--mmuted:#6b7280;--mmamber-border:#ead9b0;--mmamber-bg:#fffaf0;
  --mmamber-text:#8a6d1f;color:var(--mmtext);font-size:13px;line-height:1.65;overflow-x:hidden}
#mimicWizard *{box-sizing:border-box}
#mimicWizard .mm-page{display:flex;flex-direction:column;gap:16px}
#mimicWizard .mm-card{border:1px solid var(--mmline);border-radius:10px;padding:14px 16px;background:#fff;
  box-shadow:0 1px 3px rgba(31,35,40,.05)}
#mimicWizard .mm-card-head{display:flex;align-items:baseline;gap:10px;margin-bottom:10px;font-weight:600;font-size:13px}
#mimicWizard .mm-card-head .mm-sub{font-weight:400;font-size:12px;color:var(--mmuted)}
#mimicWizard .mm-src{border:1px solid var(--mmline);border-left:3px solid var(--mmb-border);background:#f8fbff;
  border-radius:6px;padding:8px 12px;font-size:12.5px;color:var(--mmuted);margin-bottom:2px}
#mimicWizard .mm-src b{color:var(--mmtext);font-weight:600}
#mimicWizard .mm-btn{border:1px solid var(--mmline);background:#fff;color:var(--mmtext);border-radius:6px;
  padding:5px 14px;font-size:13px;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:6px}
#mimicWizard .mm-btn:hover{background:#f6f8fa}
#mimicWizard .mm-btn.primary{background:var(--mmb-bg);border-color:var(--mmb-border);color:var(--mmb);font-weight:500}
#mimicWizard .mm-btn.primary:hover{background:var(--mmb-bg-hover)}
#mimicWizard .mm-btn.sm{padding:2px 10px;font-size:12px}
#mimicWizard .mm-btn:disabled{opacity:.45;cursor:not-allowed}
#mimicWizard .mm-btn:disabled:hover{background:var(--mmb-bg)}
#mimicWizard .mm-ic{flex:none;width:14px;height:14px;position:relative;display:none}
#mimicWizard .mm-btn.busy .mm-ic{display:inline-block;border:2px solid var(--mmb-bg);border-top-color:var(--mmb);
  border-radius:50%;animation:mmrot .8s linear infinite}
@keyframes mmrot{to{transform:rotate(360deg)}}
#mimicWizard .mm-input{border:1px solid var(--mmline);border-radius:6px;padding:5px 10px;font-size:13px;
  font-family:inherit;color:var(--mmtext);background:#fff;min-width:0}
#mimicWizard .mm-input:focus{outline:none;border-color:var(--mmb-border);box-shadow:0 0 0 2px var(--mmb-bg)}
#mimicWizard .mm-input::placeholder{color:#9aa1ab}
#mimicWizard input[type=number].mm-input{width:72px;text-align:center}
#mimicWizard select.mm-input{padding:2px 6px;font-size:12px}
#mimicWizard .mm-chipbtn{border:1px solid var(--mmline);background:#fff;border-radius:999px;padding:1px 10px;
  font-size:12px;color:var(--mmuted);cursor:pointer;font-family:inherit}
#mimicWizard .mm-chipbtn:hover{background:#f6f8fa;color:var(--mmtext)}
#mimicWizard .mm-lockhint{font-size:12px;color:var(--mmamber-text);background:var(--mmamber-bg);
  border:1px solid var(--mmamber-border);border-radius:6px;padding:4px 10px;margin-bottom:8px}
#mimicWizard .mm-locked{opacity:.55}
#mimicWizard .mm-locked *{pointer-events:none}
#mimicWizard .mm-tagline{display:flex;align-items:flex-start;gap:6px;flex-wrap:wrap;margin:10px 0;min-height:24px}
#mimicWizard .mm-tagx{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--mmb);
  background:var(--mmb-bg);border:1px solid var(--mmb-border);border-radius:999px;padding:1px 6px 1px 10px}
#mimicWizard .mm-tagx i{font-style:normal;cursor:pointer;padding:0 3px;opacity:.7}
#mimicWizard .mm-tagx i:hover{opacity:1}
#mimicWizard .mm-tagx .mm-tagbadge{font-size:10.5px;color:var(--mmb);background:#fff;border:1px solid var(--mmb-border);
  border-radius:4px;padding:0 4px;line-height:15px}
#mimicWizard .mm-grp{border:1px solid var(--mmline);border-radius:6px;margin-top:8px}
#mimicWizard .mm-grp:first-of-type{margin-top:0}
#mimicWizard .mm-grp-h{display:flex;align-items:center;gap:8px;width:100%;background:none;border:none;cursor:pointer;
  padding:8px 12px;font-family:inherit;font-size:13px;font-weight:600;color:var(--mmtext);text-align:left}
#mimicWizard .mm-grp-h:hover{background:#fafbfc}
#mimicWizard .mm-grp-h .mm-chev{font-style:normal;color:#9aa1ab;width:12px}
#mimicWizard .mm-grp-h .mm-cnt{margin-left:auto;font-size:11.5px;color:var(--mmuted);border:1px solid var(--mmline);
  border-radius:999px;padding:1px 9px;font-weight:400;background:#fff;white-space:nowrap}
#mimicWizard .mm-grp-h .mm-cnt.on{color:var(--mmb);background:var(--mmb-bg);border-color:var(--mmb-border);font-weight:600}
#mimicWizard .mm-grp-h .mm-colcap{margin-left:8px;font-size:11.5px;color:#9aa1ab;font-weight:400;white-space:nowrap}
#mimicWizard .mm-grp.closed .mm-grp-b{display:none}
#mimicWizard .mm-grp-b{padding:2px 12px 8px}
#mimicWizard .mm-row{display:flex;align-items:center;gap:8px;padding:5px 4px;border-top:1px dashed #f0f1f4;cursor:pointer}
#mimicWizard .mm-row:hover{background:#fafbfc}
#mimicWizard .mm-row input[type=checkbox]{width:14px;height:14px;flex:none;margin:0}
#mimicWizard .mm-row .mm-rowname{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#mimicWizard .mm-row .mm-rowmeta{margin-left:auto;color:#9aa1ab;font-size:11.5px;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;max-width:46%}
#mimicWizard .mm-row.hide{display:none}
#mimicWizard .mm-none{color:var(--mmuted);padding:8px 4px}
#mimicWizard .mm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
#mimicWizard .mm-exp{border-top:1px dashed var(--mmline);margin:2px 0 4px 22px;padding:8px 0 4px 8px}
#mimicWizard .mm-exp-nameen{font-size:11.5px;color:var(--mmuted);margin:0 0 4px}
#mimicWizard .mm-desc{font-size:12px;color:var(--mmuted);margin:4px 0}
#mimicWizard .mm-formula{background:#f8fbff;border:1px solid var(--mmline);border-left:3px solid var(--mmb-border);
  border-radius:6px;padding:6px 10px;font-size:12.5px;color:var(--mmtext);margin:4px 0;overflow-wrap:anywhere}
#mimicWizard .mm-formula b{color:var(--mmb);font-weight:600}
#mimicWizard .mm-pmids{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0}
#mimicWizard .mm-pmids .mm-pmid-lab{font-size:11.5px;color:var(--mmuted)}
#mimicWizard .mm-pmid{display:inline-block;font-size:11px;color:var(--mmb);background:var(--mmb-bg);
  border:1px solid var(--mmb-border);border-radius:4px;padding:0 6px;line-height:18px;text-decoration:none}
#mimicWizard .mm-pmid:hover{background:var(--mmb-bg-hover)}
#mimicWizard .mm-metric{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 4px;border-top:1px dashed #f0f1f4}
#mimicWizard .mm-metric .mm-metric-name{font-size:12.5px;min-width:0}
#mimicWizard .mm-metric .mm-unit{font-size:11.5px;color:#9aa1ab;white-space:nowrap}
#mimicWizard .mm-metric select.mm-input{width:auto;flex:none}
#mimicWizard .mm-metric .mm-kv{margin-left:auto;font-size:11px;color:#9aa1ab;text-align:right;overflow-wrap:anywhere;max-width:100%}
#mimicWizard .mm-exp-empty{font-size:12px;color:var(--mmuted);padding:8px;margin:0}
#mimicWizard .mm-params{margin-top:12px;border-top:1px dashed var(--mmline);padding-top:10px}
#mimicWizard .mm-params-h{font-weight:600;font-size:12.5px;margin-bottom:6px}
#mimicWizard .mm-param{border:1px solid var(--mmline);border-radius:6px;padding:8px 10px;margin-bottom:6px;background:#fafbfc}
#mimicWizard .mm-param-h{display:flex;align-items:center;gap:8px;margin-bottom:2px;flex-wrap:wrap}
#mimicWizard .mm-param-h b{font-size:13px}
#mimicWizard .mm-param-badge{font-size:11px;color:var(--mmb);background:var(--mmb-bg);border:1px solid var(--mmb-border);
  border-radius:4px;padding:0 6px;line-height:16px;white-space:nowrap}
#mimicWizard .mm-param-line{font-size:12px;color:var(--mmuted);line-height:1.6;overflow-wrap:anywhere}
#mimicWizard .mm-ocards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
#mimicWizard .mm-ocard{border:1px solid var(--mmline);border-radius:8px;background:#fff;padding:10px 12px;cursor:pointer;
  text-align:left;font-family:inherit;font-size:13px;color:var(--mmtext)}
#mimicWizard .mm-ocard:hover{background:#f6f8fa}
#mimicWizard .mm-ocard.sel{background:var(--mmb-bg);border-color:var(--mmb-border)}
#mimicWizard .mm-ocard b{display:block;font-weight:600}
#mimicWizard .mm-filt{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#mimicWizard .mm-filt select.mm-input{width:auto;flex:none}
#mimicWizard .mm-fl{color:var(--mmuted);font-size:12.5px}
#mimicWizard .mm-warn{font-size:12px;color:var(--mmamber-text);background:var(--mmamber-bg);
  border:1px solid var(--mmamber-border);border-radius:6px;padding:4px 10px;margin-top:8px}
#mimicWizard .mm-check{display:flex;align-items:center;gap:6px;font-size:12.5px;margin-top:6px}
#mimicWizard .mm-check input[type=checkbox]{width:14px;height:14px;flex:none;margin:0}
#mimicWizard .mm-status{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--mmuted)}
#mimicWizard .mm-status .mm-statchip{border:1px solid var(--mmline);border-radius:999px;padding:1px 9px;
  font-size:12px;background:#fff;color:var(--mmtext)}
#mimicWizard .mm-status .mm-statchip.on{color:var(--mmb);background:var(--mmb-bg);border-color:var(--mmb-border);font-weight:600}
#mimicWizard .mm-nbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
#mimicWizard .mm-nhint{font-size:12px;color:var(--mmuted)}
#mimicWizard .mm-stats{display:flex;flex-wrap:wrap;margin-top:12px;border-top:1px dashed var(--mmline);padding-top:12px}
#mimicWizard .mm-stat{flex:1;min-width:170px;padding:2px 18px;border-left:1px solid var(--mmline)}
#mimicWizard .mm-stat:first-child{border-left:none;padding-left:2px}
#mimicWizard .mm-stat i{font-style:normal;font-size:12px;color:var(--mmuted);display:block}
#mimicWizard .mm-stat b{display:block;font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.35}
#mimicWizard .mm-stat span{display:block;font-size:11.5px;color:#9aa1ab;margin-top:2px;line-height:1.55}
#mimicWizard .mm-stale{font-size:12px;color:var(--mmamber-text);background:var(--mmamber-bg);
  border:1px solid var(--mmamber-border);border-radius:6px;padding:4px 10px;margin-top:10px}
#mimicWizard .mm-fade{animation:mmfin .35s ease}
@keyframes mmfin{from{opacity:0;transform:translateY(6px)}to{opacity:1}}
#mimicWizard .mm-table{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed;background:#fff}
#mimicWizard .mm-table th,#mimicWizard .mm-table td{border-bottom:1px solid #f0f1f4;padding:7px 10px;text-align:left;
  vertical-align:top;word-break:break-word}
#mimicWizard .mm-table th{background:#fafbfc;font-weight:500;color:var(--mmuted);border-bottom:1px solid var(--mmline);font-size:12.5px}
#mimicWizard .mm-table td.num,#mimicWizard .mm-table th.num{text-align:right;font-variant-numeric:tabular-nums}
#mimicWizard .mm-table tbody tr:hover{background:#fafbfc}
#mimicWizard .mm-rowname{font-weight:500}
#mimicWizard .mm-hi{color:var(--mmamber-text);font-weight:600}
#mimicWizard .mm-empty{color:#9aa1ab}
#mimicWizard .mm-foot{font-size:12px;color:var(--mmuted);margin-top:10px;line-height:1.7}
#mimicWizard .mm-sklnote{font-size:12px;color:var(--mmuted);margin-top:6px}
#mimicWizard .mm-sk{height:13px;border-radius:6px;background:linear-gradient(90deg,#eef2f6 25%,#f8fafc 50%,#eef2f6 75%);
  background-size:200% 100%;animation:mmsh 1.1s infinite}
@keyframes mmsh{0%{background-position:200% 0}100%{background-position:-200% 0}}
#mimicWizard .mm-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#1f2328;color:#fff;
  border-radius:999px;padding:6px 18px;font-size:12.5px;z-index:99;pointer-events:none}
`;

let mimicCssDone = false;
function ensureMimicCss() {
  if (mimicCssDone || typeof document === 'undefined') return;
  mimicCssDone = true;
  const injectFallback = () => {
    if (document.getElementById('mimicCssFallback')) return;
    const st = document.createElement('style');
    st.id = 'mimicCssFallback';
    st.textContent = MIMIC_CSS;
    document.head.appendChild(st);
  };
  try {
    const v = new URL(import.meta.url).searchParams.get('v');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `mimic.css${v ? `?v=${v}` : ''}`;
    let fell = false;
    link.addEventListener('load', () => {
      // 404 在部分浏览器也触发 load 但 sheet 为空——双保险判断
      const ok = link.sheet && link.sheet.cssRules && link.sheet.cssRules.length > 0;
      if (!ok && !fell) {
        fell = true;
        injectFallback();
      }
    });
    link.addEventListener('error', () => {
      if (!fell) {
        fell = true;
        injectFallback();
      }
    });
    document.head.appendChild(link);
  } catch {
    injectFallback();
  }
}

/* ---------- 状态 ---------- */

export function createMimicState() {
  const state = {
    filters: defaultFilters(),
    currentStep: 1, // 字段保留（六卡单页流程不再分步；第二期如需恢复向导可用）
    patientIdCount: 0,
    step2DataReady: false,
    step2DataMessage: '',
    baselineGenerated: false,
    customType: null,
    pipeline: null,
    nComputed: false,
    stale: false,
    nPanel: null, // {init, expo, unexpo, evTotal, evExpo, evUnexpo, evRates}（示例数字）
    table: null, // {outcomeName, n1, n2, covCount} 已生成 Table 1 的元信息
    expUI: { q: '', openBasic: true, openCompound: true }, // 暴露面板瞬态 UI 态（不持久化）
  };
  const stored = loadStoredExposures();
  if (stored) state.filters.exposures = stored; // 刷新/返回再进：已选暴露恢复
  return state;
}

/* ---------- DOM 工具 ---------- */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function showToastLite(msg) {
  // 独立轻提示（模块自含，不依赖宿主页 toast）
  let t = document.getElementById('mimicToastLite');
  if (!t) {
    t = document.createElement('div');
    t.id = 'mimicToastLite';
    t.className = 'mm-toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.hidden = true; }, 2400);
}

/** 条件变化 → 已算的 N 失效（mock 的 markStale 口径）。 */
function touchDirty(state) {
  if (state.nComputed) state.stale = true;
}

/* ---------- ① 暴露因素 ---------- */

/** 找到已选暴露条目（按名称；与旧 pickExposure 去重口径一致）。 */
function findExposure(state, name) {
  return state.filters.exposures.find((e) => e.name === name);
}

function toggleBasicExposure(state, bm, on) {
  const f = state.filters;
  const at = f.exposures.findIndex((e) => e.name === bm.displayName);
  if (!on) {
    if (at >= 0) f.exposures.splice(at, 1);
  } else if (at < 0) {
    f.exposures.push(basicExposure(bm.name));
  }
  saveExposures(f.exposures);
  touchDirty(state);
}

function toggleCompoundExposure(state, key, on) {
  const f = state.filters;
  const ind = COMPOUND_INDICATORS[key];
  const at = f.exposures.findIndex((e) => e.name === ind.name);
  if (!on) {
    if (at >= 0) f.exposures.splice(at, 1);
  } else if (at < 0) {
    f.exposures.push(compoundExposure(key));
  }
  saveExposures(f.exposures);
  touchDirty(state);
}

/** 更新某条已选暴露的第 idx 个基础指标口径（时间窗/统计量联动 → option.id/csv_name）。 */
function setExposureOption(state, exposure, idx, metricName, twId, statId) {
  const rm = exposure.requiredMetrics && exposure.requiredMetrics[idx];
  const options = rm && rm.options.length ? rm.options : null;
  const opt = options && options.find((o) => o.id === `${metricName}_${twId}_${statId}`);
  if (!opt) return;
  exposure.selectedTimeWindows[idx] = opt.label;
  exposure.selectedCsvNames[idx] = opt.csv_name;
  saveExposures(state.filters.exposures);
  touchDirty(state);
}

/** 时间窗/统计量两个下拉 + 口径说明行（12 口径 = 4 窗 × 3 统计量）。 */
function metricSelectors(state, exposure, idx, rm) {
  const curCsv = (exposure.selectedCsvNames || {})[idx] || '';
  const cur = rm.options.find((o) => o.csv_name === curCsv) || rm.options.find((o) => o.id === `${rm.name}_whole_stay_max`) || rm.options[0];
  const wrap = el('div', 'mm-metric');
  wrap.appendChild(el('span', 'mm-metric-name', rm.displayName || rm.name));
  wrap.appendChild(el('span', 'mm-unit', rm.unit ? `（${rm.unit}）` : ''));

  const twSel = el('select', 'mm-input');
  twSel.setAttribute('aria-label', `${rm.displayName || rm.name} 时间窗`);
  for (const tw of INDICATOR_TIME_WINDOWS) {
    const o = el('option', '', tw.label);
    o.value = tw.id;
    twSel.appendChild(o);
  }
  const statSel = el('select', 'mm-input');
  statSel.setAttribute('aria-label', `${rm.displayName || rm.name} 统计量`);
  for (const st of INDICATOR_STATISTICS) {
    const o = el('option', '', st.label);
    o.value = st.id;
    statSel.appendChild(o);
  }
  const kv = el('span', 'mm-kv');
  const paintKv = () => {
    const opt = rm.options.find((o) => o.id === `${rm.name}_${twSel.value}_${statSel.value}`);
    kv.textContent = opt ? `口径 ${opt.id} · CSV 列 ${opt.csv_name}` : '';
  };
  if (cur) {
    const m = cur.id.match(/^(.+)_(first_24h|first_48h|first_72h|whole_stay)_(min|max|mean)$/);
    if (m) {
      twSel.value = m[2];
      statSel.value = m[3];
    }
  }
  const apply = () => {
    setExposureOption(state, exposure, idx, rm.name, twSel.value, statSel.value);
    paintKv();
    state._rerender && state._rerender();
  };
  twSel.addEventListener('change', apply);
  statSel.addEventListener('change', apply);
  wrap.appendChild(el('span', 'mm-unit', '时间窗'));
  wrap.appendChild(twSel);
  wrap.appendChild(el('span', 'mm-unit', '统计量'));
  wrap.appendChild(statSel);
  paintKv();
  wrap.appendChild(kv);
  return wrap;
}

/** 复合指标展开区：公式 + PMID + 递归展开的基础指标（各带单位与 12 口径选择）。 */
function compoundExpansion(state, key) {
  const ind = COMPOUND_INDICATORS[key];
  const exposure = findExposure(state, ind.name);
  const box = el('div', 'mm-exp');
  box.appendChild(el('p', 'mm-exp-nameen', ind.nameEn));
  const fBox = el('div', 'mm-formula');
  fBox.appendChild(el('span', '', '计算公式：'));
  const b = el('b', '', ind.formula);
  fBox.appendChild(b);
  box.appendChild(fBox);
  box.appendChild(el('p', 'mm-desc', ind.description));
  if (exposure && exposure.pmid) {
    const pmids = el('div', 'mm-pmids');
    pmids.appendChild(el('span', 'mm-pmid-lab', '参考文献 (PMID)：'));
    for (const p of exposure.pmid.split(', ').filter(Boolean)) {
      const a = el('a', 'mm-pmid', p);
      a.href = `https://pubmed.ncbi.nlm.nih.gov/${p}/`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      pmids.appendChild(a);
    }
    box.appendChild(pmids);
  }
  (exposure && exposure.requiredMetrics.length ? exposure.requiredMetrics : ind.requiredMetrics).forEach((rm, idx) => {
    if (!exposure) return; // 未选不展开（勾选即建条目，正常路径都在）
    box.appendChild(metricSelectors(state, exposure, idx, rm));
  });
  return box;
}

/** 基础指标展开区：12 口径选择。 */
function basicExpansion(state, bm) {
  const exposure = findExposure(state, bm.displayName);
  const box = el('div', 'mm-exp');
  if (!exposure) return box;
  box.appendChild(metricSelectors(state, exposure, 0, exposure.requiredMetrics[0]));
  return box;
}

function buildExposureCard(state, rerender) {
  const ui = state.expUI;
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '① 暴露因素 ');
  head.appendChild(el('span', 'mm-sub', '可搜索 · 基础/复合指标 · 多选（建议 1–3 个），选完显示为标签'));
  sec.appendChild(head);

  // 搜索框：输入只重绘列表区，不整页重渲染（输入框不丢焦点）
  const input = el('input', 'mm-input');
  input.type = 'text';
  input.style.width = '100%';
  input.placeholder = '搜索暴露因素：中文名 / 英文名 / 公式 / PMID / CSV 列名，如：SIRI、乳酸…';
  input.setAttribute('aria-label', '搜索暴露因素');
  input.value = ui.q || '';
  sec.appendChild(input);

  const tagsWrap = el('div', 'mm-tagline');
  sec.appendChild(tagsWrap);
  const listWrap = el('div');
  sec.appendChild(listWrap);

  const paintTags = () => {
    tagsWrap.innerHTML = '';
    const exps = state.filters.exposures;
    if (!exps.length) {
      tagsWrap.appendChild(el('span', 'mm-none', '尚未选择暴露因素（建议 1–3 个）'));
      return;
    }
    tagsWrap.appendChild(el('span', 'mm-none', `已选 ${exps.length}：`));
    for (const exp of exps) {
      const tag = el('span', 'mm-tagx');
      tag.appendChild(el('span', '', exp.name));
      if (exp.isCompound) tag.appendChild(el('span', 'mm-tagbadge', '复合'));
      const x = el('i', '', '×');
      x.title = '移除';
      x.addEventListener('click', () => {
        const at = state.filters.exposures.indexOf(exp);
        if (at >= 0) state.filters.exposures.splice(at, 1);
        saveExposures(state.filters.exposures);
        touchDirty(state);
        rerender();
      });
      tag.appendChild(x);
      const selSummary = Object.values(exp.selectedCsvNames || {}).join('；');
      tag.title = [exp.nameEn, exp.formula, selSummary ? `口径：${selSummary}` : ''].filter(Boolean).join('｜');
      tagsWrap.appendChild(tag);
    }
  };

  const paintList = () => {
    listWrap.innerHTML = '';
    const hits = indicatorHits(ui.q);
    const groups = [
      { key: 'basic', name: '基础指标', open: ui.openBasic, total: BASIC_METRICS.length, colcap: '单位',
        pickedCount: state.filters.exposures.filter((e) => e.category === '基础指标').length },
      { key: 'compound', name: '复合指标', open: ui.openCompound, total: Object.keys(COMPOUND_INDICATORS).length, colcap: '公式',
        pickedCount: state.filters.exposures.filter((e) => e.isCompound).length },
    ];
    for (const g of groups) {
      const grp = el('div', 'mm-grp' + (g.open ? '' : ' closed'));
      const gh = el('button', 'mm-grp-h');
      gh.type = 'button';
      gh.setAttribute('aria-expanded', g.open ? 'true' : 'false');
      gh.appendChild(el('i', 'mm-chev', g.open ? '▾' : '▸'));
      gh.appendChild(el('span', '', g.name));
      gh.appendChild(el('span', 'mm-cnt' + (g.pickedCount > 0 ? ' on' : ''), `已选 ${g.pickedCount}/${g.total}`));
      gh.appendChild(el('span', 'mm-colcap', g.colcap)); // 列说明只在表头出现一次（mock 毛病②修正）
      gh.addEventListener('click', () => {
        if (g.key === 'basic') ui.openBasic = !ui.openBasic;
        else ui.openCompound = !ui.openCompound;
        rerender();
      });
      grp.appendChild(gh);
      const body = el('div', 'mm-grp-b');
      let visible = 0;
      if (g.key === 'basic') {
        for (const bm of BASIC_METRICS) {
          const hit = hits.basics.includes(bm);
          if (!hit) continue;
          visible += 1;
          const picked = Boolean(findExposure(state, bm.displayName));
          const row = el('label', 'mm-row');
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = picked;
          cb.addEventListener('change', () => {
            toggleBasicExposure(state, bm, cb.checked);
            rerender();
          });
          row.appendChild(cb);
          row.appendChild(el('span', 'mm-rowname', bm.displayName));
          const meta = el('span', 'mm-rowmeta');
          meta.textContent = bm.unit; // 行内只放数值/取值，不放列说明文案
          meta.title = `${bm.name} · CSV 列 ${bm.csvName}`;
          row.appendChild(meta);
          body.appendChild(row);
          if (picked) body.appendChild(basicExpansion(state, bm));
        }
      } else {
        for (const key of Object.keys(COMPOUND_INDICATORS)) {
          if (!hits.compounds.includes(key)) continue;
          visible += 1;
          const ind = COMPOUND_INDICATORS[key];
          const picked = Boolean(findExposure(state, ind.name));
          const row = el('label', 'mm-row');
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = picked;
          cb.addEventListener('change', () => {
            toggleCompoundExposure(state, key, cb.checked);
            rerender();
          });
          row.appendChild(cb);
          row.appendChild(el('span', 'mm-rowname', ind.name));
          const meta = el('span', 'mm-rowmeta');
          meta.textContent = ind.formula;
          meta.title = `${ind.nameEn}｜${ind.formula}`;
          row.appendChild(meta);
          body.appendChild(row);
          if (picked) body.appendChild(compoundExpansion(state, key));
        }
      }
      if (!visible) body.appendChild(el('p', 'mm-none', '无匹配指标——可换关键词，或用下方自由文本添加「自定义」暴露'));
      grp.appendChild(body);
      listWrap.appendChild(grp);
    }
  };

  paintTags();
  paintList();
  input.addEventListener('input', () => {
    ui.q = input.value;
    paintList();
  });

  // 兜底：自由文本自定义暴露（原能力保留，录入归「自定义」分组）
  const row = el('div', 'mm-filt');
  row.style.marginTop = '10px';
  const cusInput = el('input', 'mm-input');
  cusInput.placeholder = '兜底：输入自定义暴露名称，如：机械通气…';
  cusInput.style.flex = '1';
  row.appendChild(cusInput);
  const addBtn = el('button', 'mm-btn sm', '＋ 添加自定义暴露');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    const name = cusInput.value.trim();
    if (!name) {
      showToastLite('请输入暴露因素名称');
      return;
    }
    state.filters.exposures.push({
      id: `exp_${Date.now()}`, name, category: '自定义', type: 'lab', isCompound: false, rawMetrics: [],
    });
    saveExposures(state.filters.exposures);
    touchDirty(state);
    rerender();
  });
  row.appendChild(addBtn);
  sec.appendChild(row);
  return sec;
}

/* ---------- ② 结局事件 ---------- */

function buildOutcomeCard(state, rerender) {
  const f = state.filters;
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '② 结局事件 ');
  head.appendChild(el('span', 'mm-sub', '单选卡片'));
  sec.appendChild(head);
  const locked = !state.filters.exposures.length;
  if (locked) sec.appendChild(el('div', 'mm-lockhint', '请先在 ① 选择至少 1 个暴露因素，再选择结局事件。'));
  const grid = el('div', 'mm-ocards' + (locked ? ' mm-locked' : ''));
  for (const o of OUTCOME_OPTIONS) {
    const card = el('button', 'mm-ocard' + (f.outcomes.includes(o.key) ? ' sel' : ''));
    card.type = 'button';
    card.appendChild(el('b', '', o.name));
    card.addEventListener('click', () => {
      f.outcomes = [o.key]; // 单选（旧版同口径）
      state.table = null; // 结局变了旧表作废
      state.baselineGenerated = false;
      touchDirty(state);
      rerender();
    });
    grid.appendChild(card);
  }
  sec.appendChild(grid);
  return sec;
}

/* ---------- ③ 协变量 ---------- */

function covSubKey(option) {
  const hasWindow = !['demographics', 'comorbidities_charlson', 'vital'].includes(option.category) && option.id !== 'los_hospital';
  return hasWindow ? `${option.id}_whole_stay_max` : option.id;
}

function buildCovariateCard(state, rerender) {
  const f = state.filters;
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '③ 协变量 ');
  head.appendChild(el('span', 'mm-sub', '按组折叠 / 展开，组标题显示已选数；默认纳入集来自旧版口径'));
  sec.appendChild(head);
  const locked = !f.exposures.length;
  if (locked) sec.appendChild(el('div', 'mm-lockhint', '请先在 ① 选择至少 1 个暴露因素，再勾选协变量。'));
  const selected = new Set(f.covariates);
  const box = el('div');
  for (const cat of COVARIATE_CATEGORIES) {
    const opts = COVARIATE_OPTIONS.filter((o) => o.category === cat.id);
    if (!opts.length) continue;
    const grp = el('div', 'mm-grp');
    const gh = el('button', 'mm-grp-h');
    gh.type = 'button';
    gh.setAttribute('aria-expanded', 'true');
    gh.appendChild(el('i', 'mm-chev', '▾'));
    gh.appendChild(el('span', '', cat.name));
    const selCount = () => opts.filter((o) => selected.has(covSubKey(o))).length;
    const cnt = el('span', 'mm-cnt' + (selCount() > 0 ? ' on' : ''), `已选 ${selCount()}/${opts.length}`);
    gh.appendChild(cnt);
    grp.appendChild(gh);
    const body = el('div', 'mm-grp-b');
    const grid = el('div', 'mm-grid2');
    for (const o of opts) {
      const line = el('label', 'mm-row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selected.has(covSubKey(o));
      cb.addEventListener('change', () => {
        const sub = covSubKey(o);
        if (cb.checked) f.covariates.push(sub);
        else f.covariates = f.covariates.filter((c) => !String(c).startsWith(o.id));
        touchDirty(state);
        rerender();
      });
      line.appendChild(cb);
      line.appendChild(el('span', 'mm-rowname', o.name + (o.unit ? `（${o.unit}）` : '')));
      grid.appendChild(line);
    }
    body.appendChild(grid);
    grp.appendChild(body);
    gh.addEventListener('click', () => {
      const closed = grp.classList.toggle('closed');
      grp.querySelector('.mm-chev').textContent = closed ? '▸' : '▾';
      gh.setAttribute('aria-expanded', closed ? 'false' : 'true');
    });
    box.appendChild(grp);
  }
  sec.appendChild(box);
  return sec;
}

/* ---------- ④ 筛选条件 ---------- */

function readFiltersValidated(state) {
  const f = state.filters;
  const ok = Number.isFinite(f.ageMin) && Number.isFinite(f.ageMax) && f.ageMin >= 0 && f.ageMax <= 120 &&
    f.ageMin <= f.ageMax && Number.isFinite(f.losMin) && f.losMin >= 0;
  return ok;
}

function buildFilterCard(state, rerender) {
  const f = state.filters;
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '④ 筛选条件 ');
  head.appendChild(el('span', 'mm-sub', '进入人群计算的门槛'));
  sec.appendChild(head);
  const locked = !f.exposures.length;
  if (locked) sec.appendChild(el('div', 'mm-lockhint', '请先在 ① 选择至少 1 个暴露因素，再设置筛选条件。'));
  const wrap = el('div', locked ? 'mm-locked' : '');
  const row = el('div', 'mm-filt');
  const warn = el('div', 'mm-warn', '筛选条件无效：请检查年龄范围（0–120 且下限 ≤ 上限）与最短入院时长（≥ 0）。');
  warn.hidden = true;
  const revalidate = () => { warn.hidden = readFiltersValidated(state); }; // 输入即校验（不整页重渲染，输入框不丢焦点）
  const numIn = (val, label, onChange) => {
    const inp = el('input', 'mm-input');
    inp.type = 'number';
    inp.value = String(val);
    inp.setAttribute('aria-label', label);
    inp.addEventListener('input', () => {
      onChange(Number(inp.value));
      touchDirty(state);
      revalidate();
    });
    return inp;
  };
  row.appendChild(el('span', 'mm-fl', '年龄范围'));
  row.appendChild(numIn(f.ageMin, '年龄下限', (v) => { f.ageMin = v || 0; }));
  row.appendChild(el('span', 'mm-fl', '～'));
  row.appendChild(numIn(f.ageMax, '年龄上限', (v) => { f.ageMax = v || 0; }));
  row.appendChild(el('span', 'mm-fl', '岁'));
  row.appendChild(numIn(f.losMin, '最短入院时长（小时）', (v) => { f.losMin = v || 0; }));
  row.appendChild(el('span', 'mm-fl', '小时（最短入院时长）'));
  const sp = el('span');
  sp.style.flex = '1';
  row.appendChild(sp);
  const chipAdult = el('button', 'mm-chipbtn', '全部成人 ≥18');
  chipAdult.type = 'button';
  chipAdult.addEventListener('click', () => {
    f.ageMin = 18;
    f.ageMax = 120;
    touchDirty(state);
    rerender();
  });
  row.appendChild(chipAdult);
  const chipElder = el('button', 'mm-chipbtn', '老年 ≥65');
  chipElder.type = 'button';
  chipElder.addEventListener('click', () => {
    f.ageMin = 65;
    touchDirty(state);
    rerender();
  });
  row.appendChild(chipElder);
  wrap.appendChild(row);
  wrap.appendChild(warn);
  revalidate();
  const gRow = el('div', 'mm-filt');
  gRow.appendChild(el('span', 'mm-fl', '性别'));
  const gSel = el('select', 'mm-input');
  for (const g of ['不限', '男', '女']) {
    const o = el('option', '', g);
    o.value = g;
    gSel.appendChild(o);
  }
  gSel.value = f.gender;
  gSel.addEventListener('change', () => { f.gender = gSel.value; touchDirty(state); });
  gRow.appendChild(gSel);
  wrap.appendChild(gRow);
  const first = el('label', 'mm-check');
  const fc = document.createElement('input');
  fc.type = 'checkbox';
  fc.checked = f.onlyFirstAdmission !== false;
  fc.addEventListener('change', () => { f.onlyFirstAdmission = fc.checked; touchDirty(state); });
  first.appendChild(fc);
  first.appendChild(el('span', '', '仅首次入院'));
  wrap.appendChild(first);
  const exc = el('label', 'mm-check');
  const ec = document.createElement('input');
  ec.type = 'checkbox';
  ec.checked = f.excludeMissingExposure !== false;
  ec.addEventListener('change', () => { f.excludeMissingExposure = ec.checked; touchDirty(state); });
  exc.appendChild(ec);
  exc.appendChild(el('span', '', '剔除缺失暴露因素原始指标的患者'));
  wrap.appendChild(exc);
  sec.appendChild(wrap);
  return sec;
}

/* ---------- ⑤ 人群规模 ---------- */

/** 示例人群数字（模拟数据，页面明确标注；初筛 1286 与既有示例管线一致）。 */
function examplePopulation() {
  return { init: 1286, expo: 412, unexpo: 874, evExpo: 96, evUnexpo: 91 };
}

function buildNCard(state, rerender) {
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '⑤ 人群规模 ');
  head.appendChild(el('span', 'mm-sub', '先算 N，再决定是否生成基线表'));
  sec.appendChild(head);
  const noExp = !state.filters.exposures.length;
  const bar = el('div', 'mm-nbar');
  // 操作条：已选概况（暴露/结局/协变量）与「先算人群 N」同条（业主 2026-11-25 口径）
  const status = el('span', 'mm-status');
  const chipOf = (label, on) => el('span', 'mm-statchip' + (on ? ' on' : ''), label);
  status.appendChild(chipOf(`暴露 ${state.filters.exposures.length}`, state.filters.exposures.length > 0));
  status.appendChild(chipOf(`结局 ${state.filters.outcomes.length}`, state.filters.outcomes.length > 0));
  status.appendChild(chipOf(`已选协变量 ${state.filters.covariates.length} 项`, state.filters.covariates.length > 0));
  bar.appendChild(status);
  const btn = el('button', 'mm-btn primary', '');
  btn.type = 'button';
  const ic = el('i', 'mm-ic');
  btn.appendChild(ic);
  btn.appendChild(el('span', '', '先算人群 N'));
  btn.disabled = noExp || !readFiltersValidated(state);
  const hint = el('span', 'mm-nhint');
  hint.textContent = noExp
    ? '请先在 ① 选择至少 1 个暴露因素'
    : '暴露组＝同时满足全部所选暴露因素（示例口径）；其余为非暴露组';
  bar.appendChild(btn);
  bar.appendChild(hint);
  sec.appendChild(bar);

  const panel = el('div');
  sec.appendChild(panel);
  if (state.stale && state.nComputed) {
    panel.appendChild(el('div', 'mm-stale', '条件已变化，请重新「先算人群 N」'));
  }
  if (state.nComputed && state.nPanel) {
    const n = state.nPanel;
    const stats = el('div', 'mm-stats mm-fade');
    const tile = (label, num, sub) => {
      const d = el('div', 'mm-stat');
      d.appendChild(el('i', '', label));
      d.appendChild(el('b', '', num));
      if (sub) d.appendChild(el('span', '', sub));
      return d;
    };
    stats.appendChild(tile('初筛人群', String(n.init), '符合 ④ 的年龄与入院时长条件（示例）'));
    stats.appendChild(tile('暴露组', String(n.expo), `同时满足全部 ${state.filters.exposures.length} 个所选暴露（示例）`));
    stats.appendChild(tile('非暴露组', String(n.unexpo), '初筛人群中不满足暴露定义（示例）'));
    if (state.filters.outcomes.length) {
      const o = OUTCOME_OPTIONS.find((x) => x.key === state.filters.outcomes[0]);
      const evTotal = n.evExpo + n.evUnexpo;
      stats.appendChild(tile(
        `结局事件 · ${o ? o.name : state.filters.outcomes[0]}`,
        String(evTotal),
        `暴露组 ${n.evExpo}（${((n.evExpo / n.expo) * 100).toFixed(1)}%）· 非暴露组 ${n.evUnexpo}（${((n.evUnexpo / n.unexpo) * 100).toFixed(1)}%）（示例）`
      ));
    } else {
      const d = el('div', 'mm-stat');
      d.appendChild(el('i', '', '结局事件'));
      d.appendChild(el('b', '', '未选结局'));
      d.appendChild(el('span', '', '在 ② 选择结局事件后，此处将显示事件数与发生率'));
      stats.appendChild(d);
    }
    panel.appendChild(stats);
  } else if (!noExp) {
    panel.appendChild(el('p', 'mm-sklnote', state.nComputed ? '' : '尚未计算——「先算人群 N」通过后才能生成基线表（守卫条件）'));
  }

  btn.addEventListener('click', () => {
    if (!readFiltersValidated(state)) return;
    btn.disabled = true;
    btn.classList.add('busy');
    hint.textContent = '正在统计人群…';
    panel.innerHTML = '';
    const sk = el('div', 'mm-stats');
    for (let i = 0; i < 4; i++) {
      const d = el('div', 'mm-stat');
      const s1 = el('div', 'mm-sk');
      s1.style.width = '70%';
      const s2 = el('div', 'mm-sk');
      s2.style.width = '45%';
      s2.style.marginTop = '8px';
      d.appendChild(s1);
      d.appendChild(s2);
      sk.appendChild(d);
    }
    panel.appendChild(sk);
    panel.appendChild(el('div', 'mm-sklnote', '正在按筛选条件与暴露定义统计…（示例队列，约 0.7 秒）'));
    setTimeout(() => {
      const ex = examplePopulation();
      state.nPanel = ex;
      state.nComputed = true;
      state.stale = false;
      const f = state.filters;
      f.populationCountValidated = true;
      f.filteredPopulationCount = ex.init;
      state.patientIdCount = ex.init;
      state.pipeline = [
        { step: '脓毒症/ICU/住院基础人群', count: 2100, excluded: 0 },
        { step: '年龄与首次入院筛选', count: 1620, excluded: 480 },
        { step: '剔除缺失暴露原始指标', count: ex.init, excluded: 334 },
      ];
      rerender();
      showToastLite('人群计算完成（示例数据）');
    }, 700);
  });
  return sec;
}

/* ---------- ⑥ 基线表 + 参数确认 ---------- */

/** 落库参数确认区（生成后展示：每条暴露的提交口径，字段与旧项目同名同义）。 */
function buildParamsConfirm(state) {
  const box = el('div', 'mm-params');
  box.appendChild(el('div', 'mm-params-h', `落库参数确认（共 ${state.filters.exposures.length} 条暴露 · 与旧项目字段同名同义）`));
  for (const exp of state.filters.exposures) {
    const item = el('div', 'mm-param');
    const head = el('div', 'mm-param-h');
    head.appendChild(el('b', '', exp.name));
    head.appendChild(el('span', 'mm-param-badge', exp.category + (exp.isCompound ? ' · 复合' : '')));
    item.appendChild(head);
    if (exp.nameEn) item.appendChild(el('div', 'mm-param-line', `英文名：${exp.nameEn}`));
    if (exp.formula) item.appendChild(el('div', 'mm-param-line', `公式：${exp.formula}`));
    if (exp.pmid) item.appendChild(el('div', 'mm-param-line', `PMID：${exp.pmid}`));
    (exp.requiredMetrics || []).forEach((rm, idx) => {
      const label = (exp.selectedTimeWindows || {})[idx] || '未选';
      const csv = (exp.selectedCsvNames || {})[idx] || '—';
      item.appendChild(el('div', 'mm-param-line', `${rm.displayName}（${rm.unit || '无单位'}）｜口径：${label}｜CSV 列：${csv}`));
    });
    box.appendChild(item);
  }
  return box;
}

function covariateDisplayNames(covariates) {
  const names = [];
  for (const key of covariates) {
    const base = COVARIATE_OPTIONS.find((o) => key === o.id || String(key).startsWith(`${o.id}_`));
    if (!base || base.id === 'age' || base.id === 'gender') continue; // 年龄/性别为固定行
    if (!names.includes(base.name)) names.push(base.name);
  }
  return names;
}

function tableGateReason(state) {
  if (!state.filters.exposures.length) return '请先在 ① 选择暴露因素';
  if (!state.filters.outcomes.length) return '请先在 ② 选择结局事件';
  if (!state.nComputed) return '请先点击「先算人群 N」';
  if (state.stale) return '条件已变化，请重新「先算人群 N」';
  return '';
}

function buildTableCard(state, rerender) {
  const sec = el('section', 'mm-card');
  const head = el('div', 'mm-card-head', '⑥ 基线表（Table 1） ');
  head.appendChild(el('span', 'mm-sub', '对比「结局＝是 / 否」两组'));
  sec.appendChild(head);
  const bar = el('div', 'mm-nbar');
  const btn = el('button', 'mm-btn primary', '');
  btn.type = 'button';
  const ic = el('i', 'mm-ic');
  btn.appendChild(ic);
  btn.appendChild(el('span', '', '生成基线表'));
  const why = tableGateReason(state);
  btn.disabled = why !== '';
  const hint = el('span', 'mm-nhint');
  hint.textContent = why || '将对比「结局＝是 / 否」两组的基线特征（示例数据）';
  bar.appendChild(btn);
  bar.appendChild(hint);
  sec.appendChild(bar);
  const panel = el('div');
  panel.style.marginTop = '10px';
  sec.appendChild(panel);

  if (state.baselineGenerated && state.table) {
    const t = state.table;
    const rows = mockTable1Rows(t.covNames);
    const meta = el('div', 'mm-foot', `结局：${t.outcomeName} · 初筛人群 ${state.filters.filteredPopulationCount || 1286} 例（示例），其中结局＝是 ${t.n1} 例 / 结局＝否 ${t.n2} 例`);
    meta.style.margin = '0 0 10px';
    panel.appendChild(meta);
    panel.insertAdjacentHTML('beforeend', table1Html(rows, { outcomeName: t.outcomeName, n1: t.n1, n2: t.n2, covCount: t.covNames.length }));
    panel.appendChild(buildParamsConfirm(state));
  }

  btn.addEventListener('click', () => {
    const reason = tableGateReason(state);
    if (reason) {
      showToastLite(reason);
      return;
    }
    btn.disabled = true;
    btn.classList.add('busy');
    panel.innerHTML = '';
    const tbl = el('table', 'mm-table');
    tbl.innerHTML =
      '<thead><tr><th style="width:34%">指标</th><th class="num">结局＝是</th><th class="num">结局＝否</th><th class="num" style="width:14%">SMD</th></tr></thead>' +
      `<tbody>${Array.from({ length: 7 }, (_, i) =>
        `<tr><td><div class="mm-sk" style="width:${55 - i * 5}%"></div></td>` +
        '<td><div class="mm-sk" style="width:60%"></div></td>' +
        '<td><div class="mm-sk" style="width:55%"></div></td>' +
        '<td><div class="mm-sk" style="width:30%"></div></td></tr>').join('')}</tbody>`;
    panel.appendChild(tbl);
    panel.appendChild(el('div', 'mm-sklnote', '正在生成基线表…（示例队列，约 0.6 秒）'));
    setTimeout(() => {
      const covNames = covariateDisplayNames(state.filters.covariates);
      const o = OUTCOME_OPTIONS.find((x) => x.key === state.filters.outcomes[0]);
      const ex = state.nPanel || examplePopulation();
      state.table = {
        outcomeName: o ? o.name : state.filters.outcomes[0],
        n1: ex.evExpo + ex.evUnexpo,
        n2: ex.init - (ex.evExpo + ex.evUnexpo),
        covNames,
      };
      state.baselineGenerated = true;
      state.step2DataReady = true;
      rerender();
      showToastLite('基线表已生成（示例数据）');
    }, 600);
  });
  return sec;
}

/* ---------- 主渲染入口（mock 六卡流程；app.js 首次进入视图时调用一次，此后自渲染） ---------- */

export function renderMimicWizard(root, state) {
  ensureMimicCss();
  const rerender = () => renderMimicWizard(root, state);
  state._rerender = rerender;
  root.innerHTML = '';

  const page = el('div', 'mm-page');
  const src = el('div', 'mm-src');
  src.appendChild(el('span', '', '数据来源：'));
  src.appendChild(el('b', '', 'MIMIC-IV'));
  src.appendChild(el('span', '', '（Beth Israel Deaconess Medical Center 重症医疗数据库）。当前为模拟示例数据：指标口径与参数结构为真实口径，人群数字为示例，不代表真实统计结果，真实查询为第二期。'));
  page.appendChild(src);

  page.appendChild(buildExposureCard(state, rerender));
  page.appendChild(buildOutcomeCard(state, rerender));
  page.appendChild(buildCovariateCard(state, rerender));
  page.appendChild(buildFilterCard(state, rerender));
  page.appendChild(buildNCard(state, rerender));
  page.appendChild(buildTableCard(state, rerender));
  page.appendChild(el('p', 'mm-none', '示例数据声明：人群数字与基线表为模拟示例；暴露指标库（19 基础 + 21 复合）与口径参数为真实数据结构，真实 MIMIC-IV 查询为第二期。'));
  root.appendChild(page);
}
