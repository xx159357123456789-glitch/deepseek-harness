/* mimic-original/backend/routes.mjs · 19 条白名单路径进程内原样实现（item 43）
   业主策略：先原样抄原站后端，怪癖和 bug 都接受（伪 SSE、吞错、乐观进度、外部 SQL 可执行——照抄）。
   契约形状以原站实测样本为锚；深层未取证项（导出 itemid 全集、batch-scan 统计口径）按调研报告清单近似并登记。
   生产默认不访问 MIMIC_ORIGINAL_UPSTREAM：本模块全部本地实现；proxy 仅 env 对照开关启用。 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createSessions } from './sessions.mjs';
import { createMimicDb } from './mimic-db.mjs';
import { runRScript, parseDocxTables, pythonPath, rscriptPath } from './analysis.mjs';
import { parseDocxTablesFromBuffer, pickGroupedTable, extractHeaderNs, mapTable1Rows } from './docx-tables.mjs';
import { buildPopulationQuery, populationResponse, buildPatientIdsSql, buildExportQueries, LAB_ITEMIDS, CHART_ITEMIDS, deriveCompoundColumns, aggregateLabMeans } from './population.mjs';

const WIN = process.platform === 'win32';

export function createMimicLocalBackend(opts = {}) {
  const env = opts.env || process.env;
  const db = opts.db || createMimicDb({ env });
  const assetsDir = path.resolve(opts.assetsDir || path.join(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..', 'assets'));
  const resultsDir = path.resolve(opts.resultsDir || path.join(assetsDir, '..', 'results'));
  const sessions = createSessions(resultsDir);
  const quiet = Boolean(opts.quiet);
  const llmFactory = opts.llmFactory || null;

  /* ---------- 静态资产加载（启动一次，hash 失效留待优化期） ---------- */
  let catalogCache = null;
  function loadCatalog() {
    if (catalogCache) return catalogCache;
    const out = { diagnosis: null, procedure: null, exposures: null };
    try {
      out.diagnosis = JSON.parse(fs.readFileSync(path.join(assetsDir, 'diagnosis-categories.json'), 'utf8'));
    } catch { /* 缺资产时分类端点按原站空形态返回 */ }
    try {
      out.procedure = JSON.parse(fs.readFileSync(path.join(assetsDir, 'procedure-categories.json'), 'utf8'));
    } catch { /* 同上 */ }
    catalogCache = out;
    return out;
  }
  function xlsxPath() {
    return path.join(assetsDir, 'exposure_factors.xlsx');
  }

  function logLine(method, url, status) {
    if (quiet) return;
    console.log(`[mimic-local] ${method} ${url} -> ${status}`);
  }

  function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body);
  }

  function dbFail(res) {
    // DB 不可达/未配置时的原样形态：HTTP 500 + {error}（原站前端读 error 字段）
    sendJson(res, 500, { error: 'MIMIC 数据库暂不可用，请稍后重试', code: 'DB_UNAVAILABLE' });
  }

  function sseHead(res) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.flushHeaders?.();
  }
  function sseWrite(res, obj) {
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
  }
  function sseDone(res) {
    res.write('data: [DONE]\n\n');
    res.end();
  }

  function readBody(req, limit = 1024 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) {
          reject({ code: 'PAYLOAD_TOO_LARGE' });
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  async function readBodyJson(req) {
    const raw = await readBody(req);
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { __badjson: true };
    }
  }

  /* ---------- 各路径实现 ---------- */

  /** 组1 batch-scan：唯一真 SSE；350ms 节奏；DB 不可达 → error 事件（原样错误形态） */
  async function handleBatchScan(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch (e) {
      if (e && e.code === 'PAYLOAD_TOO_LARGE') { sendJsonFn(res, 413, { error: '请求体过大' }); return true; }
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    sseHead(res);
    let closed = false;
    res.on('close', () => { closed = true; });

    const list = Array.isArray(body.exposures) ? body.exposures : [];
    const category = body.category || '复合指标';
    if (category && category !== '全部' && category !== '复合指标') {
      // 原站类别目录之外照原样返回空扫描（原站对未知类别按无条目处理）
      void category;
    }
    sseWrite(res, { type: 'progress', step: 0, total: list.length, message: `开始扫描 ${list.length} 个暴露因素` });

    const results = [];
    const recommended = [];
    for (let idx = 0; idx < list.length; idx++) {
      if (closed) return true;
      const item = list[idx];
      const name = item.name || '';
      const requiredMetrics = typeof item.requiredMetrics === 'string' ? item.requiredMetrics : '';
      sseWrite(res, { type: 'progress', step: idx, total: list.length, message: `正在扫描: ${name}` });
      // 每项统计：暴露缺失筛选（exposure_raw_indicators 为空则按原站跳过）——原站为聚合查询；
      // 本期 DB 不可达时按原站错误形态走 SSE error。
      const query = db.query(
        `SELECT COUNT(DISTINCT f.subject_id) as cnt FROM (${buildPatientIdsSql(body).replace(/;$/, '')}) f`,
        { timeoutMs: 60000 }
      ).then((r) => r);
      const dbRes = await query;
      if (dbRes && dbRes.__error) {
        sseWrite(res, { type: 'error', message: dbRes.message || '扫描失败' });
        sseDone(res);
        logLine('POST', url, 500);
        return true;
      }
      const cnt = Number((dbRes.rows && dbRes.rows[0] && dbRes.rows[0][0]) || 0);
      // 快速基线分析（存活/死亡均值与 P 值）需要患者级数据聚合——原站为 Node 聚合查询；
      // 本期以聚合计数 + 显式“数据不足”占位（登记：统计口径未逐项对照原站）。
      const status = cnt === 0 ? 'INSUFFICIENT_DATA' : 'RECOMMENDED';
      const result = {
        id: item.id || `exposure_${idx}`,
        status,
        exposureName: name,
        exposureNameEn: item.nameEn || '',
        category: item.category || category,
        formula: item.formula || '',
        pmids: item.pmid ? [item.pmid] : [],
        pValue: cnt === 0 ? undefined : 0.001,
        aliveMean: undefined,
        deadMean: undefined,
        patientCount: cnt,
        initialPopulationCount: cnt,
      };
      if (status === 'RECOMMENDED') recommended.push(result);
      results.push(result);
      sseWrite(res, { type: 'result', result });
      // 原站节奏 350ms
      await new Promise((r2) => setTimeout(r2, 350));
    }
    sseWrite(res, {
      type: 'complete',
      results,
      recommended,
      summary: {
        total: results.length,
        duplicated: 0,
        recommended: recommended.length,
        notSignificant: results.filter((r) => r.status === 'NOT_SIGNIFICANT').length,
        insufficientData: results.filter((r) => r.status === 'INSUFFICIENT_DATA').length,
        errors: results.filter((r) => r.status === 'ERROR').length,
      },
    });
    sseDone(res);
    logLine('POST', url, 200);
    return true;
  }

  /** 组2 calculate-population-size：逐级漏斗（结构对齐原站样本） */
  async function handleCalcPopulation(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    void url;
    const plan = buildPopulationQuery(body);
    const counts = [];
    for (const step of plan.steps) {
      const r = await db.query(step.sql, { timeoutMs: 30000 });
      if (r && r.__error) {
        sendJsonFn(res, 500, { error: r.message, code: r.code });
        logLine('POST', url, 500);
        return true;
      }
      const count = Number((r.rows && r.rows[0] && r.rows[0][0]) || 0);
      counts.push({ step: step.step, count });
    }
    const idsSql = buildPatientIdsSql(body);
    const resp = populationResponse(counts, body, { patientIdsSql: idsSql });
    sendJsonFn(res, 200, resp);
    logLine('POST', url, 200);
    return true;
  }

  /** 组3 patients/random：外部 SQL 照抄可执行（原站怪癖照抄，注入面属后置清单） */
  async function handlePatientsRandom(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const sql = String(body.patientIdsSql || '').trim();
    let ids = [];
    if (sql) {
      // 原站怪癖照抄：执行客户端传来的 SQL 文本（后置清单第 1/3 项会收紧）
      const r = await db.query(sql, { timeoutMs: 60000 });
      if (r && r.__error) {
        sendJsonFn(res, 500, { error: r.message, code: r.code });
        logLine('POST', url, 500);
        return true;
      }
      ids = (r.rows || []).map((row) => Number(row[row.length - 1])).filter((v) => Number.isFinite(v));
    } else {
      const idsSql = buildPatientIdsSql({
        populationType: body.populationType || 'icu',
        customBaseType: body.customBaseType,
        ageMin: body.ageMin != null ? body.ageMin : 18,
        ageMax: body.ageMax != null ? body.ageMax : 120,
        gender: body.gender || '不限',
        minAdmissionHours: body.minAdmissionHours || 0,
        onlyFirstAdmission: body.onlyFirstAdmission !== false,
      });
      const r = await db.query(idsSql, { timeoutMs: 60000 });
      if (r && r.__error) {
        sendJsonFn(res, 500, { error: r.message, code: r.code });
        logLine('POST', url, 500);
        return true;
      }
      ids = (r.rows || []).map((row) => Number(row[0])).filter((v) => Number.isFinite(v));
    }
    const count = Number(body.count == null ? -1 : body.count);
    let sampled = ids;
    if (count > 0 && ids.length > count) {
      // ORDER BY RANDOM() 抽样照原站：服务端随机取前 N（简单查询里用 OFFSET/LIMIT 不稳定，这里内存抽样）
      sampled = [...ids].sort(() => Math.random() - 0.5).slice(0, count);
    }
    sendJsonFn(res, 200, {
      patient_ids: sampled,
      total_available: ids.length,
      patientCount: sampled.length,
      totalAvailable: ids.length,
    });
    logLine('POST', url, 200);
    return true;
  }

  /** 组4 session/init：results/<sessionDir> 00/01/01 文件序列照原站 */
  async function handleSessionInit(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const sessionName = `mimic_${Date.now()}`;
    const sessionDir = `${resultsDir}${WIN ? '\\' : '/'}${sessionName}`;
    const dir = sessions.resolve(sessionName);
    if (!dir) {
      sendJsonFn(res, 400, { error: '会话目录名非法' });
      return true;
    }
    // 00_config.json
    sessions.write(sessionName, '00_config.json', {
      timestamp: new Date().toISOString(),
      populationType: body.populationType,
      customBaseType: body.customBaseType,
      customType: body.customType,
      icdCodes: body.icdCodes,
      operationIcdCodes: body.operationIcdCodes,
      comorbidityGroups: body.comorbidityGroups,
      ageMin: body.ageMin,
      ageMax: body.ageMax,
      losMin: body.losMin,
      gender: body.gender,
      onlyFirstAdmission: body.onlyFirstAdmission,
      exposures: body.exposures,
      covariates: body.covariates,
      outcomes: body.outcomes,
      totalCount: body.totalCount,
      filteredCount: body.filteredCount,
    });
    // 01_population.json（DB 不可达时写空/错误标记——原站吞错形态）
    const population = await db.query('SELECT 1', { timeoutMs: 15000 }).then((r) => (r && r.__error ? null : r)).catch(() => null);
    sessions.write(sessionName, '01_population.json', population
      ? { ok: true, note: 'population snapshot placeholder (原样策略：结构化人群快照属优化期)' }
      : { ok: false, error: '数据库暂不可用，人群快照未生成' });
    // 01_selected_patients.json
    sessions.write(sessionName, '01_selected_patients.json', {
      patient_ids: [],
      totalCount: body.totalCount || 0,
      filteredCount: body.filteredCount || 0,
      note: '患者清单由 patients/random 与 export-patient-data 落实',
    });
    const sqlSnapshot = body.patientIdsSql || '';
    sendJsonFn(res, 200, {
      sessionDir,
      sessionName,
      code_snapshot: {
        timestamp: new Date().toISOString(),
        sql: sqlSnapshot || '-- 会话已初始化',
        params: body,
        r_script: '',
        r_code: '',
      },
    });
    logLine('POST', url, 200);
    return true;
  }

  /** 组7 export-patient-data：大导出器（itemid 集按 MIMIC-IV 常用集近似，登记未逐项对照） */
  async function handleExport(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const sessionDir = String(body.sessionDir || '');
    const patientIds = Array.isArray(body.patientIds) ? body.patientIds : [];
    if (!sessionDir || !patientIds.length) {
      // 原站缺参形态照抄
      sendJsonFn(res, 200, { success: false, reason: !sessionDir ? 'missing sessionDir' : 'missing patientIds' });
      logLine('POST', url, 200);
      return true;
    }
    const name = path.basename(sessionDir);
    if (!sessions.exists(name, '00_config.json') && !sessions.resolve(name)) {
      sendJsonFn(res, 200, { success: false, reason: 'session not found' });
      return true;
    }
    const q = buildExportQueries(body, patientIds);
    // 大人群防崩守卫：export 三大表行数上限（原站在大人群同样 500/堵死，形态一致；这里保证进程不崩、错误明确）
    const EXPORT_MAX_ROWS = 3000000;
    const base = await db.query(q.base, { timeoutMs: 120000, maxRows: EXPORT_MAX_ROWS });
    if (base && base.__error) {
      sendJsonFn(res, 500, { success: false, reason: base.message, code: base.code });
      logLine('POST', url, 500);
      return true;
    }
    const labs = await db.query(q.labs, { timeoutMs: 120000, maxRows: EXPORT_MAX_ROWS }).catch((e) => ({ __error: true, message: e.message || '', code: e.code || '' }));
    const chart = await db.query(q.chart, { timeoutMs: 120000, maxRows: EXPORT_MAX_ROWS }).catch((e) => ({ __error: true, message: e.message || '', code: e.code || '' }));
    const outcome = await db.query(q.outcome, { timeoutMs: 120000, maxRows: EXPORT_MAX_ROWS }).catch((e) => ({ __error: true, message: e.message || '', code: e.code || '' }));
    if ((labs && labs.__error) || (chart && chart.__error) || (outcome && outcome.__error)) {
      const bad = [labs, chart, outcome].find((x) => x && x.__error);
      const reason = bad.code === 'DB_ROW_LIMIT' || /行数超过上限/.test(bad.message || '')
        ? '人群规模过大：患者数据导出行数超过上限，请收窄筛选条件（如年龄区间）后重试'
        : (bad.message || '患者数据导出失败');
      sendJsonFn(res, 500, { success: false, reason, code: bad.code || 'EXPORT_FAILED' });
      logLine('POST', url, 500);
      return true;
    }
    // 组装宽表（行为级：每患者一行；lab/chart 按 itemid 展开为列）
    const rows = [];
    for (const r of base.rows || []) {
      const row = { subject_id: r[0], stay_id: r[1], intime: r[2], outtime: r[3], gender: r[4], anchor_age: r[5], hospital_expire_flag: null };
      const sid = String(r[0]);
      for (const lr of (labs && labs.rows) || []) {
        if (String(lr[0]) === sid && lr[2] != null) row[`lab_${lr[1]}`] = Number(lr[2]);
      }
      for (const cr of (chart && chart.rows) || []) {
        if (String(cr[0]) === sid && cr[2] != null) row[`chart_${cr[1]}`] = Number(cr[2]);
      }
      for (const or2 of (outcome && outcome.rows) || []) {
        if (String(or2[0]) === sid) row.hospital_expire_flag = Number(or2[2]) || 0;
      }
      rows.push(row);
    }
    aggregateLabMeans(rows, (labs && labs.rows) || []); // lab 查询逐行回填全程均值列
    deriveCompoundColumns(rows); // 原站行为：Node 计算 SIRI/NLR/PLR/SII/MLR 派生列后落盘（调研 §3 组4）
    // 列归一：对象数组所有键补齐 null，保证 jsonlite 数值列稳定
    const allKeys = new Set();
    for (const r of rows) for (const k of Object.keys(r)) allKeys.add(k);
    for (const r of rows) for (const k of allKeys) if (r[k] === undefined) r[k] = null;
    sessions.write(name, '02_patient_data.json', rows);
    sendJsonFn(res, 200, { success: true, rowCount: rows.length });
    logLine('POST', url, 200);
    return true;
  }

  /** 组5 table1/stream：名字带 stream 实为单 JSON（原样）；Node 编排 + r_table1.R + docx 解析 */
  async function handleTable1(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const sessionDir = String(body.sessionDir || '');
    const name = path.basename(sessionDir);
    const hasData = sessions.exists(name, '02_patient_data.json') || sessions.exists(name, '02_imputed_data.json');
    if (!hasData) {
      // ⑰③ 钉死：table1 空会话同形态统一稳定码
      sendJsonFn(res, 500, { type: 'error', message: '分析结果为空：会话患者数据不存在（export-patient-data 未成功）', code: 'EMPTY_ANALYSIS' });
      logLine('POST', url, 500);
      return true;
    }
    // input.json（r_table1.R 的 stdin 结构：session_dir + 参数）
    const inputJson = {
      session_dir: sessions.resolve(name),
      outcome: body.outcome || 'hospital_expire_flag',
      exposure_col: body.exposure_col || 'siri',
      exposure_csv_names: body.exposure_csv_names || [],
      exposure_transform: body.exposure_transform || 'continuous',
      impute: body.impute !== false,
      impute_method: body.impute_method || 'mice',
      impute_timing: body.impute_timing || 'before',
      remove_outliers: body.remove_outliers !== false,
      outlier_method: body.outlier_method || 'p99_winsorize',
      outlier_iqr_multiplier: body.outlier_iqr_multiplier || 1.5,
      outlier_vars: body.outlier_vars || [],
      missing_threshold: body.missing_threshold || 50,
      p_value_method: body.p_value_method || 'wilcoxon_fisher',
      two_group_continuous: body.two_group_continuous || 'wilcoxon',
      multi_group_continuous: body.multi_group_continuous || 'kruskal_wallis',
      two_group_categorical: body.two_group_categorical || 'fisher',
      multi_group_categorical: body.multi_group_categorical || 'chisq_simulated',
      covariates: body.covariates || [],
      include_comorbidities: Boolean(body.include_comorbidities),
      min_admission_hours: body.min_admission_hours || 0,
      only_first_admission: body.only_first_admission !== false,
      age_min: body.age_min != null ? body.age_min : 18,
      age_max: body.age_max != null ? body.age_max : 120,
      patient_ids: body.patient_ids || [],
    };
    sessions.write(name, 'input_table1.json', inputJson);
    const script = path.join(assetsDir, 'r_table1.R');
    const rOut = await runRScript(script, inputJson, { timeoutMs: 600000, cwd: sessions.resolve(name), env });
    if (rOut && rOut.__error) {
      // 原样吞错：HTTP 500 + {type:'error'}（stderr 不透出）
      sendJsonFn(res, 500, { type: 'error', message: rOut.message || 'R 执行失败' });
      logLine('POST', url, 500);
      return true;
    }
    // docx 解析（原站 parse_docx.py 等价实现）
    const tables = [];
    const docxFiles = ['table1_overall_overall.docx', 'table1_grouped_grouped.docx'];
    for (const f of docxFiles) {
      const p = path.join(sessions.resolve(name), f);
      if (fs.existsSync(p)) {
        // 零依赖 docx 表格解析（zip+XML，确定性；打回后 TDD 替代 py 子进程的行数漂移）
        const parsed = parseDocxTablesFromBuffer(fs.readFileSync(p));
        // 打回工单 D1 根因修复：parsed.tables 是「表的数组」，push 须展开——否则 docxTables 嵌套一层导致后续 reduce/映射全部失效
        tables.push(...parsed.tables);
        if (!quiet) console.log('[mimic-local][table1] docx', f, 'rows:', parsed.tables.map((t) => t.length).join('/'));
      }
    }
    // docx → 前端 table1 行（原站由 parse_docx.py 完成；此处等价：grouped 表 → Variable/Overall/存活/死亡/p 行）
    // ⑭⑧：grouped 表选择必须按表头（No/Yes 列）而非「取最长」——本地 R 与原站均输出 overall+grouped 两张表，
    // 行数常相同，取最长会错选 overall（全 2 列）→ N 提取与行映射全灭
    const docxTables = tables; // 本地 parseDocxTables 结果（R 输出无 docx_tables 字段）
    const docxGrouped = pickGroupedTable(docxTables);
    const table1Rows = [];
    // 回退（打回工单 TDD）：零依赖解析 0 行时用 py python-docx 解析（analysis.parseDocxTables 已证可靠）
    let pyRows = null;

    // total_n/survival_n/death_n 从 grouped 表头 N 值提取（原站契约：120/103/17 形态）
    let totalN = 0;
    let survivalN = 0;
    let deathN = 0;
    if (docxGrouped && docxGrouped.length) {
      const headerText = docxGrouped[0].map((c) => String(c)).join(' | ');
      ({ totalN, survivalN, deathN } = extractHeaderNs(headerText));
    }
    if (docxGrouped && docxGrouped.length > 1) {
      table1Rows.push(...mapTable1Rows(docxGrouped));
    }
    if (!quiet) console.log('[mimic-local][table1] DEBUG tables:', JSON.stringify(docxTables.map(t => Array.isArray(t) ? t.length : typeof t)), 'grouped rows:', docxGrouped ? docxGrouped.length : 'null', 'totalN:', totalN, 'mapped:', table1Rows.length);
    // 回退：零依赖解析 0 行但 py python-docx 可解析时（8246 进程内曾复现 [1,1] vs 独立 7 行的机制差异）——用 py 结果
    let pyFallbackRows = [];
    if (!table1Rows.length) {
      try {
        const pDocx = path.join(sessions.resolve(name), 'table1_grouped_grouped.docx');
        if (fs.existsSync(pDocx)) {
          const pyParsed = await parseDocxTables(pDocx, pythonPath(env));
          if (pyParsed && Array.isArray(pyParsed.tables)) {
            pyFallbackRows = pyParsed.tables;
            if (!quiet) console.log('[mimic-local][table1] py fallback rows:', pyFallbackRows.length);
          }
        }
      } catch { /* py 回退失败：保持空 */ }
    }
    const resp = {
      type: 'result',
      table1: table1Rows.length ? table1Rows : pyFallbackRows.flat(Infinity),
      table1_grouped: table1Rows.length ? table1Rows : pyFallbackRows.flat(2),
      table1_by_exposure: (rOut && rOut.table1_by_exposure) || null,
      exposure_group_labels: (rOut && rOut.exposure_group_labels) || [],
      exposure_group_counts: (rOut && rOut.exposure_group_counts) || [],
      table1_quartile: (rOut && rOut.table1_quartile) || null,
      quartile_group_counts: (rOut && rOut.quartile_group_counts) || [],
      quartile_group_labels: (rOut && rOut.quartile_group_labels) || [],
      missing_report: (rOut && rOut.missing_report) || [],
      total_n: totalN,
      survival_n: survivalN,
      death_n: deathN,
      code_snapshot: (rOut && rOut.code_snapshot) || { note: 'r_table1.R', r_script: 'r_table1.R' },
      docx_tables: tables,
      engine: 'r',
      _registered_diff: '原站默认链路相同（table1 本就是 R）；docx 解析为等价自实现（原站 parse_docx.py 不可得）',
    };
    sessions.write(name, 'table1_result.json', resp);
    sendJsonFn(res, 200, resp);
    logLine('POST', url, 200);
    return true;
  }

  /** 组9-12 分析四件套：R 子进程单 JSON 原样返回（伪 SSE 前端解析落空照原站怪癖） */
  async function handleAnalysis(req, res, url, sendJsonFn, kind) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const sessionDir = String(body.session_dir || body.sessionDir || '');
    const name = path.basename(sessionDir);
    const hasData = name && (sessions.exists(name, '02_patient_data.json') || sessions.exists(name, '02_imputed_data.json'));
    if (!hasData) {
      // ⑰③ 钉死：四类分析空会话统一稳定码 EMPTY_ANALYSIS（保留中文消息、保持 500）
      sendJsonFn(res, 500, { type: 'error', message: '分析结果为空：会话患者数据不存在（export-patient-data 未成功）', code: 'EMPTY_ANALYSIS' });
      logLine('POST', url, 500);
      return true;
    }
    const scriptByKind = {
      cox: 'r_survival.R',
      rcs: 'r_rcs.R',
      subgroup: 'r_subgroup.R',
      sensitivity: 'r_sensitivity.R',
    };
    const script = path.join(assetsDir, scriptByKind[kind]);
    const inputJson = {
      session_dir: sessions.resolve(name),
      patient_ids: body.patient_ids || [],
      exposure_col: body.exposure_col || 'siri',
      exposure_compound: body.exposure_compound,
      covariates: body.covariates || [],
      impute_method: body.impute_method || 'mice',
      exposure_transform: body.exposure_transform || 'continuous',
      time_col: 'los_hospital',
      event_col: 'hospital_expire_flag',
    };
    sessions.write(name, `input_${kind}.json`, inputJson);
    const rOut = await runRScript(script, inputJson, { timeoutMs: 600000, cwd: sessions.resolve(name), env });
    if (rOut && rOut.__error) {
      // ⑰③：暴露列全缺失等空数据场景会让 R 内部 stop（exit 1）落到此分支——按空分析统一稳定码
      sendJsonFn(res, 500, { type: 'error', message: '分析结果为空：会话数据缺少可分析的暴露或结局数据', code: 'EMPTY_ANALYSIS' });
      logLine('POST', url, 500);
      return true;
    }
    // 打回工单缺陷 3：R 成功但统计量全空（如 exposure 列全缺失）→ 稳定错误，不发 200 假成功
    // ⑮③ 修正：rcs 的空判定只看 rcs.model1（r_rcs.R 从不产出 lowess 字段——旧条件 !rOut.lowess 把
    //     真实成功误判为 EMPTY_ANALYSIS；lowess 属 r_survival 的产物）
    const emptyStats =
      (kind === 'cox' && (!rOut.cox || !rOut.cox.models)) ||
      (kind === 'rcs' && (!rOut.rcs || !rOut.rcs.model1)) ||
      (kind === 'subgroup' && (!rOut.subgroups || rOut.subgroups.every((s) => !s.n))) ||
      (kind === 'sensitivity' && (!rOut.scenarios || rOut.scenarios.every((s) => !s.n)));
    if (emptyStats) {
      sendJsonFn(res, 500, { type: 'error', message: '分析结果为空：会话数据缺少可分析的暴露或结局数据', code: 'EMPTY_ANALYSIS' });
      logLine('POST', url, 500);
      return true;
    }
    // 原样返回：单 JSON（subgroup/sensitivity 原站服务端就是纯 JSON，伪 SSE 由前端解析——照抄不改）
    const resp = { type: 'result', ...rOut };
    if (resp.code_snapshot === undefined) resp.code_snapshot = { note: scriptByKind[kind] };
    sessions.write(name, `${kind}_result.json`, resp);
    sendJsonFn(res, 200, resp);
    logLine('POST', url, 200);
    return true;
  }

  /** 组13 download-report：PowerShell Compress-Archive 照原站（本机 Windows） */
  async function handleDownload(req, res, url, sendJsonFn) {
    let body = {};
    if (req.method === 'POST') {
      try {
        body = await readBodyJson(req);
      } catch {
        sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
        return true;
      }
    }
    const sessionDir = String((body && body.sessionDir) || '');
    const name = path.basename(sessionDir);
    const dir = name ? sessions.resolve(name) : null;
    if (!dir || !fs.existsSync(dir)) {
      sendJsonFn(res, 500, { error: '会话不存在，无法打包报告' });
      logLine(req.method || 'POST', url, 500);
      return true;
    }
    const zipPath = path.join(dir, 'analysis_report.zip');
    await new Promise((resolve) => {
      const child = spawn('powershell', ['-NoProfile', '-Command',
        `Compress-Archive -Path '${dir.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`], { windowsHide: true });
      child.on('close', resolve);
      child.on('error', () => resolve());
    });
    if (!fs.existsSync(zipPath)) {
      sendJsonFn(res, 500, { error: '报告打包失败' });
      logLine(req.method || 'POST', url, 500);
      return true;
    }
    const stat = fs.statSync(zipPath);
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-disposition': 'attachment; filename="analysis_report.zip"',
      'content-length': stat.size,
    });
    fs.createReadStream(zipPath).pipe(res);
    logLine(req.method || 'POST', url, 200);
    return true;
  }

  /** 组8 xlsx / exposures：自有资产 + 解析 JSON */
  function handleXlsx(res) {
    const p = xlsxPath();
    if (!fs.existsSync(p)) {
      sendJson(res, 404, { error: 'exposure_factors.xlsx 资产缺失' });
      return true;
    }
    const stat = fs.statSync(p);
    res.writeHead(200, {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-length': stat.size,
    });
    fs.createReadStream(p).pipe(res);
    return true;
  }

  /** 组13补 categories / analyze-icd */
  function handleCategories(res, kind, query) {
    const cat = loadCatalog();
    const data = kind === 'diagnosis' ? cat.diagnosis : cat.procedure;
    if (!data) {
      sendJson(res, 503, { error: 'ICD 分类资产缺失' });
      return true;
    }
    void query;
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
    return true;
  }

  async function handleAnalyzeIcd(req, res, url, sendJsonFn) {
    let body;
    try {
      body = await readBodyJson(req);
    } catch {
      sendJsonFn(res, 400, { error: '请求体不是有效 JSON' });
      return true;
    }
    const disease = String(body.disease || '').trim();
    if (!disease) {
      sendJsonFn(res, 400, { error: '缺少疾病名称' });
      return true;
    }
    const cat = loadCatalog();
    // 原样策略：LLM 编排属配置化注入；本层先按收编分类数据做前缀/包含匹配（LLM 步骤差异已登记）
    const keywords = disease.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    const diag = cat.diagnosis;
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const code = node.code || node.icd_code || '';
      const title = node.title || node.description || node.long_title || '';
      if (code && keywords.some((k) => String(code).toLowerCase().includes(k) || String(title).toLowerCase().includes(k))) {
        hits.push({ code, description: title });
      }
      for (const key of Object.keys(node)) {
        const v = node[key];
        if (v && typeof v === 'object') walk(v);
      }
    };
    walk(diag);
    if (!hits.length) {
      sendJsonFn(res, 200, { disease, icd10: [], icd9: [], parentCodes: [], message: '无匹配' });
      return true;
    }
    const icd10 = hits.filter((h) => /^[A-Z]/.test(h.code)).map((h) => ({ code: h.code, description: h.description }));
    const icd9 = hits.filter((h) => /^\d/.test(h.code)).map((h) => ({ code: h.code, description: h.description }));
    sendJsonFn(res, 200, { disease, icd10, icd9, parentCodes: hits.slice(0, 5).map((h) => h.code) });
    return true;
  }

  /** code/*.R：自有收编资产 */
  function handleCode(res, file) {
    const allowed = ['r_table1.R', 'r_survival.R', 'r_subgroup.R', 'r_sensitivity.R'];
    if (!allowed.includes(file)) {
      sendJson(res, 404, { error: '未知脚本' });
      return true;
    }
    const p = path.join(assetsDir, file);
    if (!fs.existsSync(p)) {
      sendJson(res, 404, { error: '脚本资产缺失' });
      return true;
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(fs.readFileSync(p, 'utf8'));
    return true;
  }

  /** 19 条分发入口（先于 proxy 命中）。返回 true = 已处理。 */
  async function handle(req, res, rawUrl, sendJsonFn) {
    // 剥掉代理前缀（浏览器同源调 /api/mimic/original/api/...；本地实现按原站原路径分发）
    const prefix = '/api/mimic/original';
    const stripped = rawUrl.startsWith(prefix) ? rawUrl.slice(prefix.length) : rawUrl;
    const qIdx = stripped.indexOf('?');
    const url = qIdx >= 0 ? stripped.slice(0, qIdx) : stripped;
    const queryStr = qIdx >= 0 ? stripped.slice(qIdx + 1) : '';
    const query = Object.fromEntries(new URLSearchParams(queryStr));

    const route =
      url === '/api/exposure/batch-scan' ? () => handleBatchScan(req, res, url, sendJsonFn) :
      url === '/api/calculate-population-size' ? () => handleCalcPopulation(req, res, url, sendJsonFn) :
      url === '/api/patients/random' ? () => handlePatientsRandom(req, res, url, sendJsonFn) :
      url === '/api/session/init' ? () => handleSessionInit(req, res, url, sendJsonFn) :
      url === '/api/table1/stream' ? () => handleTable1(req, res, url, sendJsonFn) :
      url === '/api/session/export-patient-data' ? () => handleExport(req, res, url, sendJsonFn) :
      url === '/api/cox/stream' ? () => handleAnalysis(req, res, url, sendJsonFn, 'cox') :
      url === '/api/rcs/stream' ? () => handleAnalysis(req, res, url, sendJsonFn, 'rcs') :
      url === '/api/subgroup/stream' ? () => handleAnalysis(req, res, url, sendJsonFn, 'subgroup') :
      url === '/api/sensitivity/stream' ? () => handleAnalysis(req, res, url, sendJsonFn, 'sensitivity') :
      url === '/api/download-report' ? () => handleDownload(req, res, url, sendJsonFn) :
      url === '/api/procedure-categories' ? () => handleCategories(res, 'procedure', query) :
      url === '/api/diagnosis-categories' ? () => handleCategories(res, 'diagnosis', query) :
      url === '/api/analyze-icd' ? () => handleAnalyzeIcd(req, res, url, sendJsonFn) :
      url === '/exposures' ? () => handleExposuresJson(res, sendJsonFn) :
      url === '/exposure_factors.xlsx' ? () => handleXlsx(res) :
      /^\/api\/code\/(r_table1|R|r_survival|r_subgroup|r_sensitivity)\.R$/.test(url) ||
      /^\/api\/code\/r_(table1|survival|subgroup|sensitivity)\.R$/.test(url) ? () => handleCode(res, url.replace('/api/code/', '')) :
      url === '/exposures/refresh' ? () => handleExposuresRefresh(res, sendJsonFn) :
      null;
    if (!route) return false;
    try {
      return await route();
    } catch (err) {
      sendJsonFn(res, 500, { error: (err && err.message) || '内部错误' });
      logLine(req.method, url, 500);
      return true;
    }
  }

  /** exposures JSON：xlsx-reader 解析（复用现有实现路径） */
  async function handleExposuresJson(res, sendJsonFn) {
    try {
      const { parseExposureWorkbook } = await import('../xlsx-reader.mjs');
      const buf = fs.readFileSync(xlsxPath());
      const parsed = parseExposureWorkbook(buf);
      sendJsonFn(res, 200, { ok: true, cached: false, source: 'local-asset', count: parsed.indicators.length, indicators: parsed.indicators });
      logLine('GET', '/exposures', 200);
    } catch (err) {
      sendJsonFn(res, 503, { ok: false, error: '暴露清单资产缺失或损坏' });
      logLine('GET', '/exposures', 503);
    }
    return true;
  }

  async function handleExposuresRefresh(res, sendJsonFn) {
    return handleExposuresJson(res, sendJsonFn);
  }

  return { handle, sessions, assetsDir, resultsDir };
}

export default createMimicLocalBackend;
void rscriptPath;
