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
