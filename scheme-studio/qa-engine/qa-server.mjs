// 答疑引擎 · HTTP 路由（挂到 serve.mjs 的 node:http 服务上）
// POST /api/qa/upload   上传某轮方案/反馈 docx（base64）
// POST /api/qa/generate 跑答疑引擎 → 答疑批注版 docx + 判定表 json 落盘
// GET  /api/qa/file     限 qa 目录内下载
// GET  /api/qa/state    读会话状态（刷新恢复）
// GET  /api/qa/last-session 最近一个会话 id
// ---- 流式答疑（工单 2026-11-25：本机目录 → 自动识别 → 流式生成）----
// POST /api/qa/identify { root } → 经本机桥列清单，LLM 判定「方案」「客户反馈」
// GET  /api/qa/generate-stream → SSE（step|thought|done|error），产物落 qa/stream/
// 会话状态：output/qa/<sessionId>/state.json
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { runQaEngine } from './index.mjs';
import { runQaStream } from './stream.mjs';
import { openDocx } from './docx-parse.mjs';
import { QaConfigError, defaultLlm } from './llm.mjs';

const SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/;
const KINDS = { plan: 'plan', feedback: 'feedback', supplement: 'supplement', qa: 'qa' };

function safeName(name) {
  const s = String(name || '')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .trim();
  return s || '未命名.docx';
}

/* ============================================================
   流式答疑（工单 2026-11-25）：本机桥客户端 + 边界校验 + 识别 + SSE
   ============================================================ */

/* 桥基址：opts 注入（测试替身）> 环境变量 QA_BRIDGE_BASE > 默认 3181。 */
const BRIDGE_BASE_DEFAULT = 'http://127.0.0.1:3181';
/* 桥调用预算：本机回环 3s 足够；超时按「桥不可用」处理，不挂死请求。 */
const BRIDGE_CALL_TIMEOUT_MS = 3000;
/* 单文件字节上限：与 local-bridge MAX_FILE_BYTES 同口径（32MB）。 */
const BRIDGE_MAX_FILE_BYTES = 32 * 1024 * 1024;

/* 云端原生目录语料：只存内存，按 sessionId 隔离；30 分钟无访问后清空。 */
const CORPUS_MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const CORPUS_MAX_FILES = 300;
const CORPUS_DEFAULT_IDLE_MS = 30 * 60 * 1000;
const CORPUS_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

/* 桥边界校验（与 local-bridge/bridge.mjs resolveSafePath 同口径）：
   只接受桥根目录内的相对路径——绝对路径/盘符/反斜杠 UNC/.. 段/含冒号段一律拒绝。
   返回 posix 相对路径（'' = 桥根目录本身）；违规返回 null（调用方回 403 越界）。 */
export function bridgeSafeRel(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^[A-Za-z]:/.test(s)) return null;
  if (s.startsWith('\\\\') || s.startsWith('//') || s.startsWith('/')) return null;
  const segs = s.replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  if (!segs.length) return '';
  if (segs.some((x) => x === '..')) return null;
  if (segs.some((x) => x.includes(':'))) return null;
  return segs.join('/');
}

/* corpusId 是服务端生成的短随机值；路径仍是相对路径，但盘符/绝对路径/.. 段一律拒绝。 */
function corpusSafeRel(raw) {
  const result = bridgeSafeRel(raw);
  return result === '' ? null : result;
}

function corpusId() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString('base64url');
}

function bridgeErrStatus(err) {
  if (err instanceof QaBoundaryError) return 403;
  if (err && err.code === 'BRIDGE_NOT_FOUND') return 404;
  return 500;
}

/* 服务端直读文件字节（docx 手术需要原始字节，桥只吐正文文本）。
   与桥同口径的三道边界：解析后仍在桥根内 → realpath 后仍在桥根内（防符号链接逃逸）→
   32MB 上限；越界抛 QaBoundaryError（HTTP 403）。调用前须先经 bridgeSafeRel 校验路径段。 */
export class QaBoundaryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QaBoundaryError';
  }
}

export function readBridgeFileBytes(bridgeRoot, rel) {
  const rootAbs = path.resolve(bridgeRoot);
  const inside = (p) => {
    const a = path.resolve(p).toLowerCase();
    const r = rootAbs.toLowerCase();
    return a === r || a.startsWith(r + path.sep);
  };
  if (!rel) throw new QaBoundaryError('越界：path 是桥根目录本身，不是文件');
  const abs = path.resolve(rootAbs, rel.replace(/\//g, path.sep));
  if (!inside(abs)) throw new QaBoundaryError('越界');
  let real;
  try {
    real = realpathSync(abs);
  } catch {
    const e = new Error('文件不存在');
    e.code = 'BRIDGE_NOT_FOUND';
    throw e;
  }
  if (!inside(real)) throw new QaBoundaryError('越界（符号链接逃逸）');
  const st = statSync(real);
  if (!st.isFile()) throw new QaBoundaryError('path 不是文件');
  if (st.size > BRIDGE_MAX_FILE_BYTES) {
    const e = new Error('文件过大（上限 32 MB，与桥同口径）');
    e.code = 'BRIDGE_NOT_FOUND';
    throw e;
  }
  return readFileSync(real);
}

/* 识别器：系统提示 + 回复解析（不猜原则：返回的 path 必须精确命中候选清单，
   plan/feedback 缺一即失败并带回原因）。 */
const IDENTIFY_SYSTEM_PROMPT =
  '你是方案答疑流水线的文件识别器。给定桥清单里工作目录下的候选 docx，判断哪份是「方案」' +
  '（完整技术研究方案正文）、哪份是「客户反馈」（客户提出的意见/问题/批注/修改要求）。' +
  '只能从候选 path 里选，禁止编造路径；两份都必须确定且不能是同一份；' +
  '无法确定就返回 null 并写明原因，绝不猜。只输出 JSON：' +
  '{"plan":"<候选path>","feedback":"<候选path>"} 或 {"plan":null,"feedback":null,"reason":"<无法判定的原因>"}';

function stripJsonFence(text) {
  return String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
}

export function parseIntIdentifyReply(reply, docxCandidates) {
  let parsed;
  const raw = stripJsonFence(reply);
  try {
    parsed = JSON.parse(raw);
  } catch {
    const m = /\{[\s\S]*\}/.exec(raw);
    if (!m) return { ok: false, reason: '模型输出不是合法 JSON' };
    try {
      parsed = JSON.parse(m[0]);
    } catch {
      return { ok: false, reason: '模型输出不是合法 JSON' };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: '模型输出不是 JSON 对象' };
  }
  const byPath = new Map(docxCandidates.map((it) => [it.path, it]));
  const take = (key) => {
    const v = parsed[key];
    if (typeof v !== 'string' || !v.trim()) return null;
    const hit = byPath.get(v.trim());
    return hit ? { path: hit.path, name: hit.name } : undefined; // undefined = 编外路径
  };
  const plan = take('plan');
  const feedback = take('feedback');
  if (plan === undefined || feedback === undefined) {
    const bad = plan === undefined ? parsed.plan : parsed.feedback;
    return { ok: false, reason: `模型返回的路径不在候选清单里：${String(bad).slice(0, 120)}（不猜测，已拒绝）` };
  }
  if (!plan || !feedback) {
    return { ok: false, reason: parsed.reason || '模型未能同时确定方案与客户反馈' };
  }
  if (plan.path === feedback.path) {
    return { ok: false, reason: '模型把同一份文件既当方案又当反馈（不猜测，已拒绝）' };
  }
  return { ok: true, plan, feedback };
}

export function createQaApi({
  outputDir,
  llmFactory,
  qaBridgeBase,
  qaBridgeFetchImpl,
  qaCorpusIdleMs,
} = {}) {
  const qaDir = path.join(outputDir, 'qa');
  mkdirSync(qaDir, { recursive: true });

  /* 桥 HTTP 客户端：本机只读桥（GET /bridge/status|list），带短超时；fetchImpl 可注入替身。 */
  const bridgeBase = String(qaBridgeBase || process.env.QA_BRIDGE_BASE || BRIDGE_BASE_DEFAULT).replace(/\/$/, '');
  const bridgeFetch = qaBridgeFetchImpl || fetch;
  async function bridgeCall(pathname) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), BRIDGE_CALL_TIMEOUT_MS);
    try {
      const res = await bridgeFetch(`${bridgeBase}${pathname}`, { cache: 'no-store', signal: ctrl.signal });
      const data = await res.json().catch(() => null);
      return { status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }
  async function bridgeStatus() {
    const { status, data } = await bridgeCall('/bridge/status');
    if (status !== 200 || !data || data.ok !== true || !data.root) {
      throw new Error(`本机桥不可用（HTTP ${status}）——请先在本机启动桥：node local-bridge/bridge.mjs --dir <目录>`);
    }
    return data;
  }
  async function bridgeList() {
    const { status, data } = await bridgeCall('/bridge/list');
    if (status !== 200 || !data || data.ok !== true || !Array.isArray(data.items)) {
      throw new Error(`桥清单读取失败（HTTP ${status}）`);
    }
    return data;
  }

  /* 桥清单 → 工作目录内的文件（相对 root；'' = 全根）。 */
  function filesUnderRoot(items, rootRel) {
    return (items || []).filter(
      (it) =>
        it &&
        it.kind === 'file' &&
        it.path &&
        (!rootRel || it.path === rootRel || it.path.startsWith(`${rootRel}/`))
    );
  }

  const corpusSessions = new Map();
  const corpusIdleMs = Number.isFinite(qaCorpusIdleMs) && qaCorpusIdleMs >= 0
    ? qaCorpusIdleMs
    : CORPUS_DEFAULT_IDLE_MS;
  function sweepCorpora(now = Date.now()) {
    for (const [sid, corpora] of corpusSessions) {
      for (const [id, record] of corpora) {
        if (now - record.lastUsed > corpusIdleMs) corpora.delete(id);
      }
      if (!corpora.size) corpusSessions.delete(sid);
    }
  }
  const corpusSweepTimer = corpusIdleMs === 0
    ? null
    : setInterval(() => sweepCorpora(), CORPUS_SWEEP_INTERVAL_MS);
  if (corpusSweepTimer) corpusSweepTimer.unref?.();

  function findCorpus(sessionId, id, touch = true) {
    sweepCorpora();
    const record = corpusSessions.get(sessionId)?.get(id);
    if (record && touch) record.lastUsed = Date.now();
    return record || null;
  }

  const statePath = (sid) => path.join(qaDir, sid, 'state.json');
  const roundDir = (sid, round) => path.join(qaDir, sid, `round${round}`);

  function readState(sid) {
    const p = statePath(sid);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  }

  function writeState(sid, state) {
    mkdirSync(path.dirname(statePath(sid)), { recursive: true });
    writeFileSync(statePath(sid), JSON.stringify(state, null, 2));
  }

  /* 返回 true = 已处理该请求。 */
  return async function handleQaApi(url, pathname, query, req, res, readBodyJson, sendJson) {
    // 每个分支必须 return true（已写响应），否则 serve.mjs 会继续走静态路由二次写头
    const reply = (st, obj) => {
      sendJson(res, st, obj);
      return true;
    };

    if (pathname === '/api/qa/corpus' && req.method === 'POST') {
      let body;
      try {
        body = await readBodyJson(req);
      } catch {
        return reply(400, { ok: false, error: '请求体必须是合法 JSON' });
      }
      const sessionId = String(body.sessionId || '');
      if (!SESSION_RE.test(sessionId)) return reply(400, { ok: false, error: '非法 sessionId' });
      const fileName = safeName(body.fileName);
      const rel = corpusSafeRel(body.path || fileName);
      if (!rel) return reply(403, { ok: false, error: '越界：文件路径必须是相对路径' });
      const isDocx = /\.docx$/i.test(fileName);
      const isText = /\.(txt|md)$/i.test(fileName);
      const bytes = isDocx
        ? Buffer.from(String(body.base64 || ''), 'base64')
        : Buffer.from(String(body.text ?? ''), 'utf8');
      const skippedReason = isDocx || isText
        ? (!bytes.length ? '文件为空' : '')
        : '暂不支持该格式';
      if (skippedReason) {
        return reply(400, { ok: false, error: skippedReason, skipped: true, fileName });
      }
      if (bytes.length > BRIDGE_MAX_FILE_BYTES) {
        return reply(413, { ok: false, error: '文件过大（单文件上限 32 MB）' });
      }
      if (isDocx) {
        try {
          openDocx(bytes);
        } catch (err) {
          return reply(400, {
            ok: false,
            error: `docx 解析失败：${err.message}`,
            skipped: true,
            fileName,
          });
        }
      }

      let corpora = corpusSessions.get(sessionId);
      if (!corpora) {
        corpora = new Map();
        corpusSessions.set(sessionId, corpora);
      }
      let record = corpora.get(body.corpusId);
      if (!record) {
        if (body.corpusId) {
          return reply(404, { ok: false, error: '语料不存在或已过期，请重新选择目录' });
        }
        record = {
          files: new Map(),
          rootName: safeName(body.rootName || '浏览器目录'),
          totalBytes: 0,
          createdAt: Date.now(),
          lastUsed: Date.now(),
        };
        body.corpusId = corpusId();
        corpora.set(body.corpusId, record);
      }
      const old = record.files.get(rel);
      const nextFiles = record.files.size + (old ? 0 : 1);
      const nextBytes = record.totalBytes - (old ? old.size : 0) + bytes.length;
      if (nextFiles > CORPUS_MAX_FILES) {
        return reply(413, { ok: false, error: `文件数超上限（最多 ${CORPUS_MAX_FILES} 个）` });
      }
      if (nextBytes > CORPUS_MAX_TOTAL_BYTES) {
        return reply(413, { ok: false, error: '语料总量超上限（最多 50 MB）' });
      }
      record.files.set(rel, {
        path: rel,
        name: fileName,
        kind: isDocx ? 'docx' : 'text',
        size: bytes.length,
        buf: bytes,
      });
      record.totalBytes = nextBytes;
      record.lastUsed = Date.now();
      return reply(200, {
        ok: true,
        sessionId,
        corpusId: body.corpusId,
        file: { path: rel, name: fileName, kind: record.files.get(rel).kind, size: bytes.length },
        totalFiles: record.files.size,
        totalBytes: record.totalBytes,
        limits: { files: CORPUS_MAX_FILES, bytes: CORPUS_MAX_TOTAL_BYTES },
      });
    }
    if (pathname === '/api/qa/upload' && req.method === 'POST') {
      const body = await readBodyJson(req);
      const sid = String(body.sessionId || '');
      const round = Number(body.round);
      const kind = KINDS[body.kind];
      if (!SESSION_RE.test(sid)) return reply( 400, { ok: false, error: '非法 sessionId' });
      if (!Number.isInteger(round) || round < 1 || round > 99) {
        return reply( 400, { ok: false, error: '非法轮次' });
      }
      if (!kind) return reply( 400, { ok: false, error: 'kind 须为 plan|feedback' });
      const fileName = safeName(body.fileName);
      const isSup = kind === 'supplement';
      const extOk = isSup
        ? /\.(docx|pdf|txt|md)$/i.test(fileName)
        : /\.docx$/i.test(fileName);
      if (!extOk) {
        return reply( 400, { ok: false, error: '仅支持 .docx 文件' });
      }
      let data;
      try {
        data = Buffer.from(String(body.base64 || ''), 'base64');
      } catch {
        return reply( 400, { ok: false, error: 'base64 解码失败' });
      }
      if (!data.length) return reply( 400, { ok: false, error: '空文档' });
      const dir = roundDir(sid, round);
      mkdirSync(dir, { recursive: true });
      const rel = path.join('qa', sid, `round${round}`, `${kind}-${fileName}`);
      writeFileSync(path.join(qaDir, sid, `round${round}`, `${kind}-${fileName}`), data);
      const state = readState(sid) || { sessionId: sid, rounds: {} };
      if (!state.rounds) state.rounds = {};
      const r = state.rounds[round] || {};
      const relPosix = `output/${rel.split(path.sep).join('/')}`;
      if (isSup) {
        if (!Array.isArray(r.supplements)) r.supplements = [];
        r.supplements.push({ fileName, path: relPosix, bytes: data.length });
      } else {
        r[kind] = { fileName, path: relPosix, bytes: data.length };
        if (kind === 'qa') r.qa.source = 'uploaded';
      }
      state.rounds[round] = r;
      writeState(sid, state);
      return reply( 200, { ok: true, file: `output/${rel.split(path.sep).join('/')}`, bytes: data.length });
    }

    if (pathname === '/api/qa/round-delete' && req.method === 'POST') {
      // 撤回误加的新版：只允许删除最新一轮；至少保留一轮。
      const body = await readBodyJson(req);
      const sid = String(body.sessionId || '');
      const round = Number(body.round);
      if (!SESSION_RE.test(sid)) return reply(400, { ok: false, error: '非法 sessionId' });
      if (!Number.isInteger(round) || round < 1) return reply(400, { ok: false, error: '非法轮次' });
      const state = readState(sid) || { sessionId: sid, rounds: {} };
      if (!state.rounds) state.rounds = {};
      // 幂等：服务端无此轮记录（客户端本地空轮次）= 没有可删的东西，直接算成功
      if (!state.rounds[round]) {
        writeState(sid, state);
        return reply(200, { ok: true, rounds: state.rounds, note: '该轮在服务端无记录，视为已删除' });
      }
      const maxRoundNow = Math.max(...Object.keys(state.rounds).map(Number));
      if (round !== maxRoundNow) return reply(400, { ok: false, error: '只能删除最新一轮' });
      if (Object.keys(state.rounds).length <= 1) {
        return reply(400, { ok: false, error: '至少保留一轮，不能删除' });
      }
      delete state.rounds[round];
      writeState(sid, state);
      return reply(200, { ok: true, rounds: state.rounds });
    }

    if (pathname === '/api/qa/clear' && req.method === 'POST') {
      // 清除某轮某格的文件绑定（磁盘文件保留）；清"反馈"时连带清该轮已生成的答疑。
      const body = await readBodyJson(req);
      const sid = String(body.sessionId || '');
      const round = Number(body.round);
      const kind = KINDS[body.kind] ? body.kind : null;
      if (!SESSION_RE.test(sid)) return reply(400, { ok: false, error: '非法 sessionId' });
      if (!Number.isInteger(round) || round < 1) return reply(400, { ok: false, error: '非法轮次' });
      if (!kind) return reply(400, { ok: false, error: 'kind 须为 plan|feedback|supplement|qa' });
      const fileName = body.fileName ? String(body.fileName) : '';
      const state = readState(sid) || { sessionId: sid, rounds: {} };
      if (!state.rounds) state.rounds = {};
      const r = state.rounds[round];
      if (kind === 'supplement') {
        const list = (r && Array.isArray(r.supplements)) ? r.supplements : [];
        const before = list.length;
        state.rounds[round].supplements = fileName
          ? list.filter((x) => x.fileName !== fileName)
          : [];
        writeState(sid, state);
        return reply(200, { ok: true, cleared: list.length !== state.rounds[round].supplements.length,
          removed: before - state.rounds[round].supplements.length, rounds: state.rounds });
      }
      const had = !!(r && r[kind]);
      const clearedQa = !!(kind === 'feedback' && r && r.qa);
      if (had) delete r[kind];
      if (clearedQa) delete r.qa;
      writeState(sid, state);
      return reply(200, { ok: true, cleared: had, clearedQa, rounds: state.rounds });
    }

    if (pathname === '/api/qa/generate' && req.method === 'POST') {
      const body = await readBodyJson(req);
      const sid = String(body.sessionId || '');
      const round = Number(body.round);
      if (!SESSION_RE.test(sid)) return reply( 400, { ok: false, error: '非法 sessionId' });
      if (!Number.isInteger(round) || round < 1 || round > 99) {
        return reply( 400, { ok: false, error: '非法轮次' });
      }
      const state = readState(sid);
      const r = state && state.rounds && state.rounds[round];
      if (!r || !r.feedback || !r.feedback.path) {
        return reply( 400, { ok: false, error: 'AI 答疑前需要先上传用户反馈 docx' });
      }
      if (!r.plan || !r.plan.path) {
        return reply( 400, { ok: false, error: 'AI 答疑前需要先上传方案 docx（方案 + 反馈齐备才能答疑）' });
      }
      const feedbackAbs = path.join(outputDir, path.relative('output', r.feedback.path));
      if (!existsSync(feedbackAbs)) {
        return reply( 400, { ok: false, error: '反馈文件已丢失，请重新上传' });
      }
      const planAbs = r.plan && r.plan.path
        ? path.join(outputDir, path.relative('output', r.plan.path))
        : null;
      let llm;
      try {
        llm = llmFactory ? llmFactory() : undefined;
      } catch (err) {
        return reply( 400, { ok: false, error: err.message });
      }
      const supplementBufs = (r.supplements || []).map((s) => {
        const abs = path.join(outputDir, path.relative('output', s.path));
        return { fileName: s.fileName, buf: existsSync(abs) ? readFileSync(abs) : null };
      }).filter((s) => s.buf);
      let result;
      try {
        result = await runQaEngine({
          feedbackBuf: readFileSync(feedbackAbs),
          planBuf: planAbs && existsSync(planAbs) ? readFileSync(planAbs) : null,
          supplements: supplementBufs,
          llm,
        });
      } catch (err) {
        const status = err instanceof QaConfigError ? 400 : 500;
        return reply( status, { ok: false, error: err.message });
      }
      const dir = roundDir(sid, round);
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const docxName = `答疑批注版-${stamp}.docx`;
      const verdictName = `判定表-${stamp}.json`;
      writeFileSync(path.join(dir, docxName), result.docx);
      writeFileSync(
        path.join(dir, verdictName),
        JSON.stringify({ sessionId: sid, round, verdicts: result.verdicts }, null, 2)
      );
      const docxPath = `output/qa/${sid}/round${round}/${docxName}`;
      const verdictPath = `output/qa/${sid}/round${round}/${verdictName}`;
      const fresh = readState(sid) || { sessionId: sid, rounds: {} };
      fresh.rounds[round] = {
        ...(fresh.rounds[round] || {}),
        qa: {
          docx: { path: docxPath, fileName: docxName, bytes: result.docx.length },
          verdict: { path: verdictPath, fileName: verdictName },
          answerCount: result.answerCount,
          commentCount: result.commentCount,
          generatedAt: stamp,
        },
      };
      writeState(sid, fresh);
      return reply( 200, {
        ok: true,
        docx: docxPath,
        verdict: verdictPath,
        answerCount: result.answerCount,
        commentCount: result.commentCount,
        verdicts: result.verdicts,
      });
    }

    if (pathname === '/api/qa/identify' && req.method === 'POST') {
      // 自动识别（工单 2026-11-25）：{ root } → 经桥列清单 → LLM 判定方案/客户反馈。
      // 边界：root 只接受桥根目录内相对路径（越界 403）；清单来自桥（不碰盘）；
      // 不猜原则：docx < 2 份、模型缺一判定、编外路径 → 一律 400 带原因。
      let body;
      try {
        body = await readBodyJson(req);
      } catch {
        return reply(400, { ok: false, error: '请求体必须是合法 JSON' });
      }
      const rootRel = bridgeSafeRel(body.root);
      if (rootRel === null) {
        return reply(403, { ok: false, error: '越界：root 必须是桥根目录内的相对路径' });
      }
      if (body.corpusId) {
        const sessionId = String(body.sessionId || '');
        if (!SESSION_RE.test(sessionId)) return reply(400, { ok: false, error: '非法 sessionId' });
        const corpus = findCorpus(sessionId, String(body.corpusId));
        if (!corpus) {
          return reply(404, { ok: false, error: '语料不存在或已过期，请重新选择目录' });
        }
        const corpusFiles = [...corpus.files.values()];
        const docxCandidates = corpusFiles.filter((it) => /\.docx$/i.test(it.name));
        if (docxCandidates.length < 2) {
          return reply(400, {
            ok: false,
            error:
              `未识别到可用文件：目录「${corpus.rootName}」下共 ${corpusFiles.length} 个已入语料文件，` +
              `其中 .docx 仅 ${docxCandidates.length} 份（需要方案与客户反馈各一份）——请继续添加 docx 文件`,
          });
        }
        let llm;
        try {
          llm = llmFactory ? llmFactory() : defaultLlm();
        } catch (err) {
          return reply(503, { ok: false, error: err instanceof QaConfigError ? err.message : err.message });
        }
        const messages = [
          { role: 'system', content: IDENTIFY_SYSTEM_PROMPT },
          {
            role: 'user',
            content:
              `工作目录：${corpus.rootName}\n候选 .docx（${docxCandidates.length} 份）：\n` +
              docxCandidates.map((it) => `- path: ${it.path}\n  name: ${it.name}`).join('\n') +
              '\n请判定哪份是「方案」、哪份是「客户反馈」。',
          },
        ];
        let replyText;
        try {
          replyText = await llm.chat(messages, { json: true });
        } catch (err) {
          return reply(502, { ok: false, error: `识别失败：模型调用失败（${err.message}）——本次未出判定，不猜测` });
        }
        const parsed = parseIntIdentifyReply(replyText, docxCandidates);
        if (!parsed.ok) {
          return reply(400, { ok: false, error: `无法判定：${parsed.reason}` });
        }
        const others = corpusFiles
          .filter((it) => it.path !== parsed.plan.path && it.path !== parsed.feedback.path)
          .map((it) => ({ path: it.path, name: it.name }));
        return reply(200, {
          ok: true,
          source: 'corpus',
          sessionId,
          corpusId: String(body.corpusId),
          root: corpus.rootName,
          plan: parsed.plan,
          feedback: parsed.feedback,
          others,
          truncatedList: false,
        });
      }
      let bridge;
      try {
        bridge = await bridgeStatus();
      } catch (err) {
        return reply(502, { ok: false, error: err.message });
      }
      let list;
      try {
        list = await bridgeList();
      } catch (err) {
        return reply(502, { ok: false, error: err.message });
      }
      const underRoot = filesUnderRoot(list.items, rootRel);
      const docxCandidates = underRoot.filter((it) => /\.docx$/i.test(it.name));
      if (docxCandidates.length < 2) {
        return reply(400, {
          ok: false,
          error:
            `未识别到可用文件：${rootRel ? `目录「${rootRel}」下` : '桥根目录下'}共 ${underRoot.length} 个文件，` +
            `其中 .docx 仅 ${docxCandidates.length} 份（需要方案与客户反馈各一份）——请确认选择的工作目录`,
        });
      }
      let llm;
      try {
        llm = llmFactory ? llmFactory() : defaultLlm();
      } catch (err) {
        return reply(503, { ok: false, error: err instanceof QaConfigError ? err.message : err.message });
      }
      const messages = [
        { role: 'system', content: IDENTIFY_SYSTEM_PROMPT },
        {
          role: 'user',
          content:
            `工作目录：${rootRel || '（桥根目录）'}\n候选 .docx（${docxCandidates.length} 份）：\n` +
            docxCandidates.map((it) => `- path: ${it.path}\n  name: ${it.name}`).join('\n') +
            '\n请判定哪份是「方案」、哪份是「客户反馈」。',
        },
      ];
      let replyText;
      try {
        replyText = await llm.chat(messages, { json: true });
      } catch (err) {
        return reply(502, { ok: false, error: `识别失败：模型调用失败（${err.message}）——本次未出判定，不猜测` });
      }
      const parsed = parseIntIdentifyReply(replyText, docxCandidates);
      if (!parsed.ok) {
        return reply(400, { ok: false, error: `无法判定：${parsed.reason}` });
      }
      const others = underRoot
        .filter((it) => it.path !== parsed.plan.path && it.path !== parsed.feedback.path)
        .map((it) => ({ path: it.path, name: it.name }));
      return reply(200, {
        ok: true,
        root: rootRel,
        plan: parsed.plan,
        feedback: parsed.feedback,
        others,
        truncatedList: !!list.truncated,
      });
    }

    if (pathname === '/api/qa/generate-stream' && req.method === 'GET') {
      // 流式生成（工单 2026-11-25）：GET SSE，事件 type=step|thought|done|error。
      // 五步：读方案 → 读反馈 → 识别批注 N 处 → 识别正文问题 M 处 → 生成 docx。
      // 边界保留：root/plan/feedback 均经桥口径校验（越界 403）；文件字节在桥根内直读
      // （桥只吐正文文本，docx 手术需要原始字节，且反馈批注只有本地解析读得到）。
      let llm;
      try {
        llm = llmFactory ? llmFactory() : defaultLlm();
      } catch (err) {
        return reply(503, { ok: false, error: err.message });
      }
      let planBuf;
      let feedbackBuf;
      if (query.get('corpusId')) {
        const sessionId = String(query.get('sessionId') || '');
        if (!SESSION_RE.test(sessionId)) return reply(400, { ok: false, error: '非法 sessionId' });
        const corpusIdText = String(query.get('corpusId'));
        const corpus = findCorpus(sessionId, corpusIdText);
        if (!corpus) return reply(404, { ok: false, error: '语料不存在或已过期，请重新选择目录' });
        const planRel = corpusSafeRel(query.get('plan'));
        const fbRel = corpusSafeRel(query.get('feedback'));
        if (!planRel || !fbRel) {
          return reply(400, { ok: false, error: '缺少方案或反馈路径——请先完成自动识别' });
        }
        if (!/\.docx$/i.test(planRel) || !/\.docx$/i.test(fbRel)) {
          return reply(400, { ok: false, error: '方案与客户反馈必须是 .docx 文件' });
        }
        planBuf = corpus.files.get(planRel)?.buf;
        feedbackBuf = corpus.files.get(fbRel)?.buf;
        if (!planBuf || !feedbackBuf) {
          return reply(404, { ok: false, error: '所选文件不在内存语料内，请重新识别' });
        }
      } else {
        const rootRel = bridgeSafeRel(query.get('root'));
        const planRel = bridgeSafeRel(query.get('plan'));
        const fbRel = bridgeSafeRel(query.get('feedback'));
        if (rootRel === null || planRel === null || fbRel === null) {
          return reply(403, { ok: false, error: '越界：root/plan/feedback 必须是桥根目录内的相对路径' });
        }
        if (!planRel) return reply(400, { ok: false, error: '缺少 plan 路径——请先完成自动识别' });
        if (!fbRel) return reply(400, { ok: false, error: '缺少 feedback 路径——请先完成自动识别' });
        if (!/\.docx$/i.test(planRel)) return reply(400, { ok: false, error: '方案必须是 .docx 文件' });
        if (!/\.docx$/i.test(fbRel)) return reply(400, { ok: false, error: '客户反馈必须是 .docx 文件' });
        let bridge;
        try {
          bridge = await bridgeStatus();
        } catch (err) {
          return reply(502, { ok: false, error: err.message });
        }
        try {
          planBuf = readBridgeFileBytes(bridge.root, planRel);
        } catch (err) {
          return reply(bridgeErrStatus(err), { ok: false, error: `方案文件读取失败：${err.message}` });
        }
        try {
          feedbackBuf = readBridgeFileBytes(bridge.root, fbRel);
        } catch (err) {
          return reply(bridgeErrStatus(err), { ok: false, error: `反馈文件读取失败：${err.message}` });
        }
      }

      // SSE 头：首事件在首个步骤完成即外发（毫秒级），满足「首条事件 ≤1s」。
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      let closed = false;
      req.on('close', () => {
        closed = true;
      });
      const startedAt = Date.now();
      const send = (obj) => {
        if (closed) return false;
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
        return true;
      };
      try {
        const result = await runQaStream({
          planBuf,
          feedbackBuf,
          llm,
          onEvent: (ev) => send(ev),
          shouldStop: () => closed,
        });
        // 产物落盘：qa/stream/（/api/qa/file 的 qa 目录钳制天然覆盖下载）
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        mkdirSync(path.join(qaDir, 'stream'), { recursive: true });
        const docxName = `答疑批注版-${stamp}.docx`;
        writeFileSync(path.join(qaDir, 'stream', docxName), result.docx);
        const docxPath = `output/qa/stream/${docxName}`;
        send({
          type: 'done',
          docx: docxPath,
          download: `/api/qa/file?path=${encodeURIComponent(docxPath)}`,
          fileName: docxName,
          bytes: result.docx.length,
          annotationCount: result.annotationCount,
          bodyCount: result.bodyCount,
          answerCount: result.answerCount,
          commentCount: result.commentCount,
          commentAuthor: result.commentAuthor,
          truncated: result.truncated,
          ms: Date.now() - startedAt,
        });
      } catch (err) {
        send({ type: 'error', message: err.message });
      } finally {
        if (!closed) res.end();
      }
      return true;
    }

    if (pathname === '/api/qa/file' && req.method === 'GET') {
      // 限 qa 目录内：前端持有 output/qa/... 全路径，先剥前缀再钳进 qaDir。
      // posix.normalize 会把开头的 /.. 折叠成 /，路径逃逸在钳制前已被消除。
      let p = String(query.get('path') || '').replace(/^\/+/, '');
      if (p.startsWith('output/')) p = p.slice('output/'.length);
      if (p.startsWith('qa/')) p = p.slice('qa/'.length);
      const abs = path.resolve(qaDir, '.' + path.posix.normalize('/' + p));
      if (!abs.startsWith(path.resolve(qaDir))) {
        return reply( 400, { ok: false, error: '仅允许访问 qa 目录' });
      }
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        return reply( 404, { ok: false, error: '文件不存在' });
      }
      const ext = path.extname(abs).toLowerCase();
      const type = ext === '.docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type });
      res.end(readFileSync(abs));
      return true;
    }

    if (pathname === '/api/qa/state' && req.method === 'GET') {
      const sid = String(query.get('sessionId') || '');
      if (!SESSION_RE.test(sid)) return reply( 400, { ok: false, error: '非法 sessionId' });
      const state = readState(sid);
      if (!state) return reply( 404, { ok: false, error: '会话不存在' });
      return reply( 200, state);
    }

    if (pathname === '/api/qa/last-session' && req.method === 'GET') {
      let best = null;
      let bestMtime = -1;
      let dirs = [];
      try {
        dirs = readdirSync(qaDir, { withFileTypes: true }).filter((d) => d.isDirectory());
      } catch {
        dirs = [];
      }
      for (const d of dirs) {
        const p = path.join(qaDir, d.name, 'state.json');
        if (!existsSync(p)) continue;
        const m = statSync(p).mtimeMs;
        if (m > bestMtime) {
          bestMtime = m;
          best = d.name;
        }
      }
      return reply( 200, { sessionId: best });
    }

    return false;
  };
}
