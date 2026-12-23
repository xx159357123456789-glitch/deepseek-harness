/* tests/fixtures/mimic-original/mock-upstream.mjs · 本地 mock 上游（模拟成功流测试用）
   合成数据，零患者数据（工单数据边界）。覆盖代理白名单全部路径。
   环境变量 MIMIC_MOCK_FAIL_TABLE1=1 时 table1/stream 返回 500（错误态测试）。
   同理 MIMIC_MOCK_FAIL_COX / _SUBGROUP / _SENSITIVITY / _EXPORT。 */

import http from 'node:http';
import { deflateRawSync } from 'node:zlib';

/* 1×1 红色 PNG（合法图，避免 base64 假数据） */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/* ---------- 最小 ZIP 写入器（store 方法，CRC32 手算） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; }
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; }

/** entries: [{name, data:Buffer, deflate?:bool}] → xlsx Buffer */
export function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.data);
    let data = e.data;
    let method = 0;
    if (e.deflate) {
      data = deflateRawSync(e.data);
      method = 8;
    }
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(method), u16(0), u16(0), // time/date 0
      u32(crc), u32(data.length), u32(e.data.length), u16(nameBuf.length), u16(0), nameBuf,
    ]);
    locals.push(local, data);
    const central = Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(method), u16(0), u16(0),
      u32(crc), u32(data.length), u32(e.data.length), u16(nameBuf.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBuf,
    ]);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const cdStart = offset;
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(cd.length), u32(cdStart), u16(0),
  ]);
  return Buffer.concat([...locals, cd, eocd]);
}

function sheetXml(rows) {
  const colName = (n) => {
    let s = '';
    n += 1;
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let body = '';
  rows.forEach((row, ri) => {
    let cells = '';
    row.forEach((v, ci) => {
      cells += `<c r="${colName(ci)}${ri + 1}" t="str"><v>${esc(v)}</v></c>`;
    });
    body += `<row r="${ri + 1}">${cells}</row>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

/** 合成暴露清单（3 项：2 复合 + 1 基础；全部 mock 元数据，无患者数据） */
export function mockExposureRows() {
  const win12 = '入院24h内平均值；入院24h内最小值；入院24h内最大值；入院48h内平均值；入院48h内最小值；入院48h内最大值；入院72h内平均值；入院72h内最小值；入院72h内最大值；全程平均值；全程最小值；全程最大值';
  const metric = (cn, en, unit) => `${cn}；英文名称：${en}；单位：${unit}；时间窗口选择：${win12}`;
  return [
    ['常用暴露名', '中文名', '是否是复合指标', '计算公式（复合指标需要填）', '变量说明', '参考文献PMID', '基础指标1', '基础指标2', '基础指标3'],
    ['SIRI (Systemic Inflammatory Response Index)', 'SIRI（全身炎症反应指数）', '是', '(neutrophil count × monocyte count) / lymphocyte count', '合成指标（mock）', '1234567',
      metric('中性粒细胞计数', 'neutrophil', '10^9/L'), metric('单核细胞计数', 'monocyte', '10^9/L'), metric('淋巴细胞计数', 'lymphocyte', '10^9/L')],
    ['NLR (Neutrophil-to-Lymphocyte Ratio)', 'NLR（中性粒细胞/淋巴细胞比值）', '是', 'neutrophil count / lymphocyte count', '合成指标（mock）', '1234568',
      metric('中性粒细胞计数', 'neutrophil', '10^9/L'), metric('淋巴细胞计数', 'lymphocyte', '10^9/L'), ''],
    ['乳酸 (Lactate)', '乳酸（血气分析）', '否', '', '合成基础指标（mock）', '',
      metric('乳酸', 'lactate', 'mmol/L'), '', ''],
  ];
}

export function buildMockXlsx() {
  return buildZip([
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml(mockExposureRows()), 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>', 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'utf8') },
  ]);
}

/* ---------- SSE 帮手 ---------- */
function sseWrite(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}
function sseDone(res) {
  res.write('data: [DONE]\n\n');
  res.end();
}

const R_SCRIPT = `# mock r_script（合成文本，非真实代码）
suppressPackageStartupMessages(library(mock))
main <- function() { cat("ok\\n") }
main()
`;

export function createMimicMockUpstream(opts = {}) {
  const fail = (k) => opts.fail && opts.fail[k];
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'GET' && url === '/exposure_factors.xlsx') {
      const x = buildMockXlsx();
      res.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-length': x.length });
      res.end(x);
      return;
    }
    // slow=毫秒：延迟后响应（代理超时回归测试用）
    if (req.method === 'POST' && (req.url || '').includes('slow=') && (req.url || '').includes('calculate-population-size')) {
      const ms = Number(url.match(/slow=(d+)/)?.[1] || 5000);
      const t = setTimeout(() => json({ pipeline: [], filteredCount: 1 }), ms);
      req.on('close', () => clearTimeout(t));
      return;
    }
    if (req.method === 'POST' && url === '/api/calculate-population-size') {
      json({
        pipeline: [
          { label: '初始ICU人群', count: 1234 },
          { label: '年龄18-120岁', count: 1200 },
          { label: '仅首次入院', count: 1200 },
        ],
        filteredCount: 1200,
        sqlLog: '-- mock 人群筛选 SQL\nSELECT 1',
        patientIdsSql: 'SELECT stay_id FROM mock',
        code_snapshot: { sql: '-- mock SQL\nSELECT 1' },
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/patients/random') {
      json({ patientCount: 1200, totalAvailable: 1200, patientIds: [] });
      return;
    }
    if (req.method === 'POST' && url === '/api/session/init') {
      json({ sessionDir: '/tmp/mock-mimic-session', sessionName: 'mock-session', code_snapshot: { sql: '-- mock SQL\nSELECT 1' } });
      return;
    }
    if (req.method === 'GET' && url.startsWith('/api/code/r_')) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(R_SCRIPT.replace('r_script', url.split('/').pop()));
      return;
    }
    if (req.method === 'GET' && (url === '/api/procedure-categories' || url === '/api/diagnosis-categories')) {
      json({ categories: [{ prefix: 'E11', codes: [{ code: 'E11', description: 'mock 2型糖尿病', enTitle: 'T2DM mock' }] }] });
      return;
    }
    if (req.method === 'POST' && url === '/api/analyze-icd') {
      json({ icdCodes: [{ code: 'E11', description: 'mock AI 匹配' }] });
      return;
    }
    if (req.method === 'POST' && url === '/api/table1/stream') {
      if (fail('table1')) { json({ type: 'error', message: 'mock table1 failure' }, 500); return; }
      json({
        table1: [
          { Variable: 'n', Overall: '120', Survivor: '80', NonSurvivor: '40', 'p-value': '-' },
          { Variable: '年龄, 岁 (mean ± SD)', Overall: '60.1 ± 12.0', Survivor: '59.0 ± 11.5', NonSurvivor: '62.3 ± 12.8', 'p-value': '0.32', Type: 'categorical' },
          { Variable: '合成指标（mock）', Overall: '1.2 (1.0, 1.5)', Survivor: '1.1 (0.9, 1.4)', NonSurvivor: '1.4 (1.1, 1.8)', 'p-value': '0.04' },
        ],
        total_n: 120,
        survival_n: 80,
        death_n: 40,
        code_snapshot: '# mock r_table1.R',
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/cox/stream') {
      if (fail('cox')) { json({ type: 'error', message: 'mock cox failure' }, 500); return; }
      json({
        cox: {
          models: {
            model1: { n: 120, events: 40, hr: 1.21, ci_lower: 0.92, ci_upper: 1.59, p_value: 0.17, significant: false },
            model2: { n: 118, events: 39, hr: 1.25, ci_lower: 0.94, ci_upper: 1.66, p_value: 0.12, significant: false },
            model3: { n: 116, events: 38, hr: 1.28, ci_lower: 0.95, ci_upper: 1.72, p_value: 0.10, significant: false },
          },
          imputation: { method: 'MICE 多重插补', n_dropped: 4, pct_retained: 96.7 },
          n_after_impute: 116,
          n_dropped_avoided: 0,
          ph_test: [{ variable: 'mock 暴露', p_value: 0.41, passed: true }],
        },
        km: { plot_base64: PNG_1PX.toString('base64'), high_n: 60, high_events: 21, low_n: 56, low_events: 17, logrank_p: 0.42, median_split: 1.15 },
        log: [{ timestamp: '00:00:01', step: 'cox', message: 'mock cox done' }],
        code_snapshot: '# mock r_survival.R',
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/rcs/stream') {
      json({
        rcs: { plot_base64: PNG_1PX.toString('base64'), knots: [0.8, 1.2, 1.9], reference: 1.2 },
        lowess: { plot_base64: PNG_1PX.toString('base64'), n_samples: 116 },
        log: [{ timestamp: '00:00:02', step: 'rcs', message: 'mock rcs done' }],
        code_snapshot: '# mock r_survival.R (rcs)',
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/subgroup/stream') {
      // hold=1：先发一个事件后挂住连接（测客户端中止 → 上游断开）；closed 记录到 server.sawClose
      if (url.includes('hold=1') || (opts.holdSubgroup && !fail('subgroup'))) {
        server.sawClose = false;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        sseWrite(res, { type: 'progress', message: 'mock holding...' });
        const timer = setInterval(() => {
          try { res.write(': keepalive\n\n'); } catch { /* closed */ }
        }, 200);
        req.on('close', () => {
          server.sawClose = true;
          clearInterval(timer);
          try { res.end(); } catch { /* closed */ }
        });
        return;
      }
      if (fail('subgroup')) {
        sseWrite(res, { type: 'error', message: 'mock subgroup failure' });
        sseDone(res);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      sseWrite(res, { type: 'progress', message: 'mock 分组计算中...' });
      sseWrite(res, {
        code_snapshot: '# mock r_subgroup.R',
        overall: { n: 116, events: 38, hr: 1.28, ci_lower: 0.95, ci_upper: 1.72, p_value: 0.10 },
        subgroups: [
          { subgroup: '年龄 < 65', n: 58, events: 15, hr: 1.10, ci_lower: 0.62, ci_upper: 1.95, p_value: 0.74 },
          { subgroup: '年龄 ≥ 65', n: 58, events: 23, hr: 1.45, ci_lower: 0.94, ci_upper: 2.24, p_value: 0.09 },
        ],
        plot_base64: PNG_1PX.toString('base64'),
        log: [{ timestamp: '00:00:03', step: 'subgroup', message: 'mock subgroup done' }],
      });
      sseDone(res);
      return;
    }
    if (req.method === 'POST' && url === '/api/sensitivity/stream') {
      if (fail('sensitivity')) {
        sseWrite(res, { type: 'error', message: 'mock sensitivity failure' });
        sseDone(res);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      sseWrite(res, { type: 'progress', message: 'mock E-value 计算中...' });
      sseWrite(res, {
        code_snapshot: '# mock r_sensitivity.R',
        e_value: { e_value_point: 1.61, e_value_ci: 1.0 },
        scenarios: [
          { scenario: '基准', description: 'mock 基准分析', n: 116, hr: 1.28, ci_lower: 0.95, ci_upper: 1.72, p_value: 0.10 },
          { scenario: '不同阈值', description: 'mock 阈值敏感性', n: 100, hr: 1.33, ci_lower: 0.97, ci_upper: 1.83, p_value: 0.08 },
        ],
        log: [{ timestamp: '00:00:04', step: 'sensitivity', message: 'mock sensitivity done' }],
      });
      sseDone(res);
      return;
    }
    if (req.method === 'POST' && url === '/api/exposure/batch-scan') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        let list = [];
        try { list = JSON.parse(body).exposures || []; } catch { list = []; }
        sseWrite(res, { type: 'progress', step: 0, total: list.length, message: `开始扫描 ${list.length} 个暴露因素` });
        list.forEach((item, idx) => {
          const pValue = idx === 0 ? 0.03 : idx === 1 ? 0.42 : null;
          sseWrite(res, {
            type: 'result',
            result: {
              id: item.id,
              status: idx === 0 ? 'RECOMMENDED' : idx === 1 ? 'NOT_SIGNIFICANT' : 'INSUFFICIENT_DATA',
              exposureName: item.name,
              exposureNameEn: item.nameEn,
              category: item.category,
              formula: item.formula,
              pmids: item.pmid ? [item.pmid] : [],
              pValue,
              aliveMean: pValue != null ? 1.2 : undefined,
              deadMean: pValue != null ? 1.8 : undefined,
              patientCount: 100,
              initialPopulationCount: 100,
            },
          });
        });
        sseWrite(res, {
          type: 'complete',
          summary: { total: list.length, duplicated: 0, recommended: Math.min(1, list.length), notSignificant: Math.min(1, list.length), insufficientData: Math.max(0, list.length - 2), errors: 0 },
        });
        sseDone(res);
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/session/export-patient-data') {
      if (fail('export')) { json({ type: 'error', message: 'mock export failure' }, 500); return; }
      json({ ok: true });
      return;
    }
    if (req.method === 'POST' && url === '/api/download-report') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('mock report');
      return;
    }
    json({ error: 'mock upstream: unknown path' }, 404);
  });
  return server;
}

export default createMimicMockUpstream;
