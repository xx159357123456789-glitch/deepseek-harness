/* DS-FAERS-UI · FAERS 药物安全模块内核（零依赖；界面/流程自 gongzuotai FaersApp 移植）
   数据链路勘察（2026-11-23）：gongzuotai 的 FAERS 数据在 PostgreSQL 库（faers）经
   Express 后端 ~12 个查询端点提供（药物解析/适应症/SOC/PT 分布/疾病关联等），
   售前方案台无该后端与库 → 本期模拟数据先行（页面标注示例），真库接入为后续阶段。 */

/** 七种查询类型（旧版 ActiveQuery 联合类型逐条移植）。 */
export const QUERY_TYPES = [
  { id: 'indications', label: '适应症分布' },
  { id: 'soc', label: '不良反应 SOC 分布' },
  { id: 'pt', label: '不良反应 PT 分布' },
  { id: 'disease-indication', label: '疾病-适应症计数' },
  { id: 'disease-reaction', label: '疾病-不良反应计数' },
  { id: 'disease-drug', label: '疾病-用药类型计数' },
  { id: 'meddra-pt', label: '疾病 MedDRA PT 术语' },
];

/** 药物解析模拟（旧版 /drug/resolve 分组形态：通用名/商品名两组，默认全选）。 */
export function mockResolveDrug(query) {
  const q = String(query || '').trim() || '示例药物';
  return {
    groups: [
      {
        type: 'generic',
        searchTerm: q,
        items: [
          { en: q.toLowerCase(), zh: `${q}（通用名）` },
          { en: `${q.toLowerCase()}-acid`, zh: `${q} 酸` },
        ],
      },
      {
        type: 'brand',
        searchTerm: q,
        items: [
          { en: 'Aspirin-Brand-A', zh: '示例商品名 A' },
          { en: 'Aspirin-Brand-B', zh: '示例商品名 B' },
        ],
      },
    ],
  };
}

/** 信号检测四格表指标：PRR/ROR/chi2（a=药物且事件, b=药物非事件, c=非药物事件, d=其余）。 */
export function signalMetrics(a, b, c, d) {
  const prr = c > 0 ? (a / (a + b)) / (c / (c + d)) : null;
  const ror = b * c > 0 ? (a * d) / (b * c) : null;
  const total = a + b + c + d;
  const chi2 =
    total > 0
      ? (total * Math.pow(a * d - b * c, 2)) / ((a + b) * (c + d) * (a + c) * (b + d) || 1)
      : 0;
  return { prr, ror, chi2: Number(chi2.toFixed(2)) };
}

/** 信号判定（FAERS 惯例启发式）：PRR≥2 且 chi2≥4 且 a≥3 → 信号；阈值注明内部启发式。 */
export function isSignal(metrics, a) {
  if (!metrics || metrics.prr == null) return false;
  return metrics.prr >= 2 && metrics.chi2 >= 4 && a >= 3;
}

/** 模拟药物-事件四格表 → 信号检测结果表（按 PRR 降序，标注信号/示例）。 */
export function mockSignalTable(drug) {
  const d = String(drug || '示例药物');
  const reactions = [
    { reaction: '胃肠出血', a: 38, b: 240, c: 210, d: 5100 },
    { reaction: '过敏反应', a: 12, b: 266, c: 260, d: 5050 },
    { reaction: '肝功能异常', a: 9, b: 269, c: 300, d: 5010 },
    { reaction: '头痛', a: 2, b: 276, c: 305, d: 5005 },
  ];
  return reactions.map((r) => {
    const m = signalMetrics(r.a, r.b, r.c, r.d);
    return {
      drug: d,
      reaction: r.reaction,
      a: r.a,
      prr: m.prr == null ? 'N/A' : m.prr.toFixed(2),
      ror: m.ror == null ? 'N/A' : m.ror.toFixed(2),
      chi2: m.chi2,
      signal: isSignal(m, r.a),
      note: '示例数据',
    };
  }).sort((x, y) => Number(y.prr) - Number(x.prr));
}

/** 结果行 → CSV 文本（旧版 exportCsv 同口径：含逗号/引号加引号转义，BOM 由调用方加）。 */
export function rowsToCsv(rows) {
  if (!rows || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escCell = (v) => {
    const s = String(v == null ? '' : v);
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => escCell(r[h])).join(','))].join('\n');
}

/* ---------- 真数据转发映射（DS-FAERS 真数据接入 2026-11-24） ---------- */

/** 查询类型 → 适配器/后端网关路径映射（转发白名单；刻意不含 reactions-pt——
    后端 SQL 缺陷必 500，真模式遇 pt 由调用方拒绝）。 */
export const FAERS_FORWARD_PATHS = {
  'drug-resolve': '/api/faers/drug/resolve',
  indications: '/api/faers/query/indications',
  soc: '/api/faers/query/reactions-soc',
  'disease-indication': '/api/faers/query/disease-indication-count',
  'disease-reaction': '/api/faers/query/disease-reaction-count',
  'disease-drug': '/api/faers/query/disease-drug-count',
  'meddra-pt': '/api/faers/query/meddra-pt-search',
};

/** 真模式支持判定：pt（reactions-pt 缺陷端点）在真模式不支持（模拟模式仍可演示）。 */
export function faersRealSupported(type) {
  return Boolean(FAERS_FORWARD_PATHS[String(type || '').trim()]);
}

/** 查询类型 → 网关路径；未知/不支持 → null。 */
export function faersGatewayPath(type) {
  return FAERS_FORWARD_PATHS[String(type || '').trim()] || null;
}

/* ---------- A2 最小真库归一（工单 2026-11-25 sqtl-faers-original-ui） ----------
   原版缺陷：faers-ui.js run() 调用 normalizeFaersRows 但全仓库无定义 → 真库查询即使
   成功也抛 ReferenceError 落示例。本段只补这一个函数（业主选 A2：结构原样，接线最小修复），
   不改上方任何既有导出与行为。口径：
   · 输入 = /api/faers-query 的 raw（上游 gongzuotai 业务端点 JSON，行形实读其后端源码）；
   · 输出 = 「原版 renderResultTable 能直接渲染」的中文键行数组（列头 = 对象键名）；
   · 计数只收安全整数：JS 整数或纯数字字符串（/^\d+$/），转换后必须 Number.isSafeInteger；
     null/undefined/空串/空白/布尔/小数/科学计数法/非数字字符串/超安全整数一律抛错，绝不静默转换；
   · 文本标识（soc_name/indication/drugname）不得为空，缺失即抛「行形未确认」；
   · 行形未确认 / 字段不可解析 → 抛错（原版 catch 落示例并在来源行写明原因），绝不伪造；
   · 空行数组仍返回空结果（真实零结果 ≠ 伪造畸形行）；
   · 占比 = 本表合计为分母（meddra-pt 用 total_patients，一份报告可属多个 SOC）。

   打回修复（工单 task_e7c38d1834b4，2026-11-25）：独立负向探针实测 5 类畸形被 Number()
   静默转换（null/''→0、true→1、缺文本标识→空名、9007199254740993→…992 丢精度）——
   本段收紧为严格守卫：faersCount 只收安全整数、faersText 拒空文本标识。成功形态、
   中文键名、占比分母与真实来源行口径不变。 */
const faersCount = (v, field) => {
  let n;
  if (typeof v === 'number') {
    if (!Number.isInteger(n = v)) throw new Error(`计数字段 ${field} 不可解析（行形未确认，拒绝小数）：${String(v)}`);
  } else if (typeof v === 'string' && /^\d+$/.test(v)) {
    n = Number(v);
  } else {
    throw new Error(`计数字段 ${field} 不可解析（行形未确认，只收整数或纯数字字符串）：${JSON.stringify(v === undefined ? 'undefined' : String(v))}`);
  }
  if (!Number.isSafeInteger(n)) throw new Error(`计数字段 ${field} 超出安全整数（不得精度失真）：${String(v)}`);
  return n;
};
const faersText = (v, field) => {
  const s = String(v ?? '').trim();
  if (!s) throw new Error(`文本字段 ${field} 缺失（行形未确认）`);
  return s;
};
const faersPctOf = (count, total) => (total > 0 ? `${((count / total) * 100).toFixed(1)}%` : '—');

export function normalizeFaersRows(type, data) {
  const d = data && typeof data === 'object' ? data : {};
  const rowsOf = (v, what) => {
    if (!Array.isArray(v)) throw new Error(`响应缺 ${what} 数组（行形未确认）`);
    return v;
  };
  const withPctSum = (rows) => {
    const sum = rows.reduce((s, r) => s + r['报告数'], 0);
    for (const r of rows) r['占比'] = faersPctOf(r['报告数'], sum);
    return rows;
  };
  const withPctTotal = (rows, total) => {
    for (const r of rows) r['占比'] = faersPctOf(r['报告数'], total);
    return rows;
  };
  switch (String(type || '').trim()) {
    case 'indications': {
      return withPctSum(
        rowsOf(d.rows, 'rows').map((r) => ({ 适应症: faersText(r.indication, 'indication'), 报告数: faersCount(r.patient_count, 'patient_count') }))
      );
    }
    case 'soc': {
      return withPctSum(
        rowsOf(d.rows, 'rows').map((r) => ({ SOC: faersText(r.soc_name, 'soc_name'), 报告数: faersCount(r.patient_count, 'patient_count') }))
      );
    }
    case 'pt': {
      // reactions-pt 后端缺陷被转发白名单拒绝，真模式到不了这里；防御性兜底同口径
      throw new Error('PT 分布行形未确认（reactions-pt 端点缺陷，第二期修）');
    }
    case 'disease-indication':
    case 'disease-reaction':
      return [{ 病例数: faersCount(d.patient_count, 'patient_count') }];
    case 'disease-drug': {
      const rows = [];
      for (const r of rowsOf(d.indication_drugs && d.indication_drugs.drugs, 'indication_drugs.drugs'))
        rows.push({ 类别: '治疗药物', 药物名: faersText(r.drugname, 'drugname'), 病例数: faersCount(r.case_count, 'case_count') });
      for (const r of rowsOf(d.reaction_drugs && d.reaction_drugs.drugs, 'reaction_drugs.drugs'))
        rows.push({ 类别: '致不良反应药物', 药物名: faersText(r.drugname, 'drugname'), 病例数: faersCount(r.case_count, 'case_count') });
      return rows;
    }
    case 'meddra-pt': {
      // 上游给 pt_names[] + soc_distribution[]；原版结果区只有一张表 → 按 SOC 分布出表，
      // 占比分母固定用 total_patients（一份报告可属多个 SOC，行合计可超分母，原版如实展示）
      return withPctTotal(
        rowsOf(d.soc_distribution, 'soc_distribution').map((r) => ({ SOC: faersText(r.soc_name, 'soc_name'), 报告数: faersCount(r.soc_count, 'soc_count') })),
        faersCount(d.total_patients, 'total_patients')
      );
    }
    default:
      throw new Error(`未知查询类型：${String(type)}`);
  }
}
