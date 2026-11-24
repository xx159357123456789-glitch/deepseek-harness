// 答疑引擎 · HTTP 路由（挂到 serve.mjs 的 node:http 服务上）
// POST /api/qa/upload   上传某轮方案/反馈 docx（base64）
// POST /api/qa/generate 跑答疑引擎 → 答疑批注版 docx + 判定表 json 落盘
// GET  /api/qa/file     限 qa 目录内下载
// GET  /api/qa/state    读会话状态（刷新恢复）
// GET  /api/qa/last-session 最近一个会话 id
// 会话状态：output/qa/<sessionId>/state.json
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { runQaEngine } from './index.mjs';
import { QaConfigError } from './llm.mjs';

const SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/;
const KINDS = { plan: 'plan', feedback: 'feedback', supplement: 'supplement', qa: 'qa' };

function safeName(name) {
  const s = String(name || '')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .trim();
  return s || '未命名.docx';
}

export function createQaApi({ outputDir, llmFactory } = {}) {
  const qaDir = path.join(outputDir, 'qa');
  mkdirSync(qaDir, { recursive: true });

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
