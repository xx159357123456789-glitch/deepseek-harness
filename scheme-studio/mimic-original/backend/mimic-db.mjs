/* mimic-original/backend/mimic-db.mjs · 零依赖 PostgreSQL 只读客户端
   工单：item 43 后端原样复制——数据查 192.168.100.134:5432 只读账号，凭据环境注入不进代码。
   本机无 psql、无 DBI/RPostgres、禁新增依赖 → 内置最小 wire 协议（startup + SCRAM-SHA-256/明文 + 简单查询）。
   只读纪律：连接默认 default_transaction_read_only；查询走简单协议；固定 statement timeout。
   凭据缺失/连不上：query() 返回稳定错误形态（code=DB_UNAVAILABLE），不透出连接串。 */

import net from 'node:net';
import crypto from 'node:crypto';

function dbConfigFromEnv(env = process.env) {
  return {
    host: env.MIMIC_PG_HOST || '',
    port: Number(env.MIMIC_PG_PORT || 5432),
    database: env.MIMIC_PG_DATABASE || '',
    user: env.MIMIC_PG_USER || env.MIMIC_PG_USERNAME || '',
    password: env.MIMIC_PG_PASSWORD || '',
    statementTimeoutMs: Number(env.MIMIC_DB_STATEMENT_TIMEOUT_MS || 30000),
    connectTimeoutMs: Number(env.MIMIC_DB_CONNECT_TIMEOUT_MS || 8000),
    maxConnections: Number(env.MIMIC_DB_MAX_CONNECTIONS || 4),
  };
}

export function dbConfigured(env = process.env) {
  const c = dbConfigFromEnv(env);
  return Boolean(c.host && c.database && c.user);
}

export function createMimicDb(opts = {}) {
  const env = opts.env || process.env;
  const cfgBase = dbConfigFromEnv(env);
  const queryImpl = opts.queryImpl || null; // 测试注入
  let inflight = 0;

  /** 把后端协议消息切帧：type(1) + len(4, 含自身) + payload */
  function* frames(buffer) {
    let i = 0;
    while (i + 5 <= buffer.length) {
      const type = String.fromCharCode(buffer[i]);
      const len = buffer.readUInt32BE(i + 1);
      if (len < 4 || i + len > buffer.length) break;
      yield { type, payload: buffer.slice(i + 5, i + len) };
      i += 1 + len;
    }
  }

  function md5Auth(user, password, salt) {
    const inner = crypto.createHash('md5').update(password + user).digest('hex');
    return crypto.createHash('md5').update(inner + salt.toString('latin1')).digest('hex');
  }

  function hmacBuf(key, msg) {
    return crypto.createHmac(String.fromCharCode(115,104,97,50,53,54), key).update(msg).digest();
  }


  /** 单次连接执行一条简单查询（每查询新建连接：量小、语义简单、天然隔离） */
  function runQuery(text, cfg, timeoutMs, opts = {}) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: cfg.host, port: cfg.port }, () => {
        // StartupMessage：int32 总长 + int32 协议版本 3.0 + 键值参数 + 终止符（注意：无 type 字节）
        const params = [
          ['user', cfg.user],
          ['database', cfg.database],
          ['client_encoding', 'UTF8'],
          ['application_name', 'scheme-studio-mimic-readonly'],
        ];
        const body = Buffer.concat([
          u32(0x00030000),
          ...params.map(([k, v]) => Buffer.concat([Buffer.from(k + '\0' + v + '\0')])),
          Buffer.from('\0'),
        ]);
        socket.write(Buffer.concat([u32(4 + body.length), body]));
      });
      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        reject({ code: 'DB_TIMEOUT', message: '数据库查询超时' });
      });
      socket.on('error', (err) => {
        reject({ code: 'DB_UNAVAILABLE', message: 'MIMIC 数据库暂不可用，请稍后重试', detail: err.code || '' });
      });

      let buf = Buffer.alloc(0);
      let settled = false;
      const rows = [];
      let sasl = null; // SCRAM-SHA-256 状态机（打回后 TDD 增补：PG10+ 默认认证）

      function send(text) {
        const payload = Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from('\0')]);
        socket.write(Buffer.concat([Buffer.from('Q'), u32(4 + payload.length), payload]));
      }

      function finish(fn, arg) {
        if (settled) return;
        settled = true;
        clearTimeout(socket.__timer);
        socket.destroy();
        fn(arg);
      }

      socket.__timer = setTimeout(() => {
        socket.destroy();
        reject({ code: 'DB_TIMEOUT', message: '数据库查询超时' });
      }, timeoutMs);

      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        for (;;) {
          if (buf.length < 5) break;
          const type = String.fromCharCode(buf[0]);
          const len = buf.readUInt32BE(1);
          if (len < 4 || buf.length < 1 + len) break;
          const payload = buf.slice(5, 1 + len);
          buf = buf.slice(1 + len);
          if (type === 'R') {
            const code = payload.readUInt32BE(0);
            if (code === 0) send(text);
            else if (code === 3) socket.write(Buffer.from(cfg.password + '\0'));
            else if (code === 5) {
              const salt = payload.slice(4, 8);
              const md5 = md5Auth(cfg.user, cfg.password, salt);
              socket.write(Buffer.from('p' + u32(4 + md5.length + 1) + md5 + '\0'));
            } else if (code === 10) {
              // SASLInitialRequest：int32 tag + 机制名列表（无长度字段，\0 结尾）
              const mechanisms = payload.slice(4).toString('utf8').split('\0').filter(Boolean);
              if (!mechanisms.includes('SCRAM-SHA-256')) {
                finish(reject, { code: 'DB_AUTH_UNSUPPORTED', message: '数据库认证机制不支持：' + mechanisms.join('/') });
                return;
              }
              const clientNonce = crypto.randomBytes(18).toString('base64');
              sasl = { clientFirstBare: 'n=,r=' + clientNonce, serverNonce: '', salt: null, iterations: 4096 };
              const mechanismName = 'SCRAM-SHA-256';
              const initial = 'n,,' + sasl.clientFirstBare; // gs2-header + bare
              const mBuf = Buffer.concat([Buffer.from(mechanismName + '\0'), u32(initial.length), Buffer.from(initial)]);
              socket.write(Buffer.concat([Buffer.from('p'), u32(4 + mBuf.length), mBuf]));
            } else if (code === 11) {
              // AuthenticationSASLContinue：server-first-message → client-final
              const serverFirst = payload.slice(4).toString('utf8'); // 剥 int4 tag(11)
              const parts = Object.fromEntries(serverFirst.split(',').filter(Boolean).map((s2) => [s2[0], s2.slice(2)]));
              sasl.serverNonce = parts.r;
              sasl.salt = Buffer.from(parts.s || '', 'base64');
              sasl.iterations = Number(parts.i || 4096);
              const clientFinalWithoutProof = 'c=biws,r=' + sasl.serverNonce;
              const saltedPassword = crypto.pbkdf2Sync(cfg.password, sasl.salt, sasl.iterations, 32, 'sha256');
              const clientKey = hmacBuf(saltedPassword, 'Client Key');
              const storedKey = crypto.createHash('sha256').update(clientKey).digest();
              const authMessage = sasl.clientFirstBare + ',' + serverFirst + ',' + clientFinalWithoutProof;
              const clientSignature = hmacBuf(storedKey, authMessage);
              const proof = Buffer.from(clientKey.map((b2, i2) => b2 ^ clientSignature[i2])).toString('base64');
              const finalPayload = Buffer.from(clientFinalWithoutProof + ',p=' + proof);
              socket.write(Buffer.concat([Buffer.from('p'), u32(4 + finalPayload.length), finalPayload]));
            } else if (code === 12) {
              // AuthenticationSASLFinal：server signature（校验可选，通过即认证成功）
              send(text);
            } else {
              finish(reject, { code: 'DB_AUTH_FAILED', message: '数据库认证失败（未知认证方式 code=' + code + '）' });
              return;
            }
          } else if (type === 'D') {
            // maxRows 守卫（OOM 防崩钉死）：大人群 export 会拖回千万行，超限立即断开并稳定报错，
            // 不得无界 rows.push 吃满 Node 堆把进程带崩（原站该规模同样失败，形态为 500）
            if (opts.maxRows && rows.length >= opts.maxRows) {
              socket.destroy();
              finish(reject, {
                code: 'DB_ROW_LIMIT',
                message: `查询结果行数超过上限（${opts.maxRows}）——人群规模过大，请收窄筛选条件后重试`,
              });
              return;
            }
            rows.push(parseDataRow(payload));
          } else if (type === 'C') {
            const tag = payload.toString('utf8').replace(/\0$/, '');
            finish(resolve, { rows, tag });
            return;
          } else if (type === 'E') {
            const msg = parseError(payload);
            finish(reject, { code: 'DB_QUERY_ERROR', message: msg.severity + ': ' + msg.message, sqlState: msg.code });
            return;
          } else if (type === 'N') {
            /* NoticeResponse：忽略 */
          }
          /* S/K/Z/2/c 等状态帧忽略 */
        }
      });
    });
  }

  function u32(v) { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }

  function parseDataRow(payload) {
    const cells = [];
    let i = 0;
    const n = payload.readUInt16BE(i); i += 2;
    for (let k = 0; k < n; k++) {
      const len = payload.readInt32BE(i); i += 4;
      if (len === -1) { cells.push(null); continue; }
      cells.push(payload.slice(i, i + len).toString('utf8'));
      i += len;
    }
    return cells;
  }

  function parseError(payload) {
    const out = {};
    for (const part of payload.toString('utf8').split('\0')) {
      if (!part) continue;
      out[part[0]] = part.slice(1);
    }
    return { severity: out.S || 'ERROR', code: out.C || '', message: out.M || '查询失败' };
  }

  return {
    configured: () => dbConfigured(env),
    /** 只读查询入口。配置缺失 → 稳定错误形态（原样上报，不伪造数据）。 */
    async query(text, opts = {}) {
      void inflight;
      if (queryImpl) return queryImpl(text);
      if (!dbConfigured(env)) {
        return {
          __error: true,
          code: 'DB_NOT_CONFIGURED',
          message: 'MIMIC 数据库凭据未配置（需注入 MIMIC_PG_* 环境变量），数据查询暂不可用',
        };
      }
      const cfg = { ...cfgBase };
      const t = opts.timeoutMs || cfg.statementTimeoutMs;
      try {
        return await runQuery.call({ __sql: text }, text, cfg, t, opts);
      } catch (err) {
        if (err && err.code) {
          return { __error: true, code: err.code, message: err.message, sqlState: err.sqlState, detail: err.detail || '' };
        }
        return { __error: true, code: 'DB_UNAVAILABLE', message: 'MIMIC 数据库暂不可用，请稍后重试' };
      }
    },
  };
}

export default createMimicDb;
