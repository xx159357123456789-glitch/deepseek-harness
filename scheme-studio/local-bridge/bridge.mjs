#!/usr/bin/env node
/**
 * 本机桥 · B 路线（客户机）
 * ------------------------------------------------------------
 * 单文件、零依赖。只绑定 127.0.0.1，只暴露三类只读接口：
 *   GET  /bridge/status  → 版本 / 白名单根 / 文件数
 *   GET  /bridge/list    → 目录树（≤3 层、≤500 条，只 name/size/kind）
 *   POST /bridge/read    → {path} 读正文（单文件正文上限 200 KB，超出截断）
 *
 * 启动必须带 --dir <白名单根>；缺参数、目录不存在、不是目录 → 拒绝启动。
 * 越界（../、绝对路径、盘符、符号链接逃逸）一律 403。
 * 日志只记请求路径与状态码，不记文件内容。
 *
 * 用法：
 *   node bridge.mjs --dir "D:\客户资料\2026 基金申报" [--port 3181]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const VERSION = '1.0.0';
const MAX_READ_BYTES = 200 * 1024;
const MAX_LIST_ENTRIES = 500;
const MAX_LIST_DEPTH = 3;
const MAX_JSON_BODY = 64 * 1024;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const ENV_PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : NaN;
const DEFAULT_PORT =
  Number.isInteger(ENV_PORT) && ENV_PORT >= 0 && ENV_PORT <= 65535 ? ENV_PORT : 3181;

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.log', '.xml',
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.yaml', '.yml',
  '.ini', '.sql', '.rst',
]);

/* 只放行方案台本机地址；生产域名用 BRIDGE_ALLOWED_ORIGINS 追加（逗号分隔）。 */
const ALLOWED_ORIGINS = new Set([
  'http://127.0.0.1:8143',
  'http://localhost:8143',
  'http://192.168.90.77:8143',
  ...String(process.env.BRIDGE_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ============================================================
   参数与启动校验
   ============================================================ */
function parseArgs(argv) {
  const out = { dir: '', port: DEFAULT_PORT, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--dir') out.dir = argv[++i] || '';
    else if (a.startsWith('--dir=')) out.dir = a.slice('--dir='.length);
    else if (a === '--port') out.port = Number(argv[++i]);
    else if (a.startsWith('--port=')) out.port = Number(a.slice('--port='.length));
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log('用法：node bridge.mjs --dir <白名单根目录> [--port 3181]');
  process.exit(0);
}
if (!args.dir) {
  console.error('用法：node bridge.mjs --dir <白名单根目录> [--port 3181]');
  console.error('[bridge] 缺少 --dir <白名单根目录>，拒绝启动');
  process.exit(1);
}
if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) {
  console.error('[bridge] --port 必须是 0-65535 的整数');
  process.exit(1);
}

let ROOT;
try {
  ROOT = fs.realpathSync(path.resolve(args.dir));
} catch {
  console.error(`[bridge] 白名单根目录不存在：${args.dir}`);
  process.exit(1);
}
if (!fs.statSync(ROOT).isDirectory()) {
  console.error(`[bridge] 白名单根不是目录：${args.dir}`);
  process.exit(1);
}

/* ============================================================
   路径安全
   ============================================================ */
function insideRoot(abs) {
  const root = ROOT.toLowerCase();
  const p = abs.toLowerCase();
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

function resolveSafePath(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) throw new HttpError(400, '缺少 path');
  if (/^[A-Za-z]:/.test(raw)) throw new HttpError(403, '越界');
  if (raw.startsWith('\\\\') || raw.startsWith('//')) throw new HttpError(403, '越界');

  const normalized = raw.replace(/\\/g, '/');
  const segs = normalized.split('/').filter((s) => s && s !== '.');
  if (!segs.length) throw new HttpError(400, 'path 不能为空目录');
  if (segs.some((s) => s === '..')) throw new HttpError(403, '越界');
  if (segs.some((s) => s.includes(':'))) throw new HttpError(403, '越界');

  const candidate = path.resolve(ROOT, ...segs);
  if (!insideRoot(candidate)) throw new HttpError(403, '越界');

  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    throw new HttpError(404, '文件不存在');
  }
  if (!insideRoot(real)) throw new HttpError(403, '越界');
  return { abs: real, rel: '/' + segs.join('/') };
}

/* ============================================================
   目录树（≤3 层、≤500 条）
   ============================================================ */
function countFiles(dir) {
  let n = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(path.join(cur, e.name));
      else if (e.isFile()) n++;
    }
  }
  return n;
}

function listTree(dir, rel, depth, counter) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => {
    const da = a.isDirectory() ? 0 : 1;
    const db = b.isDirectory() ? 0 : 1;
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  for (const e of entries) {
    if (counter.nodes >= MAX_LIST_ENTRIES) {
      counter.truncated = true;
      break;
    }
    if (e.isSymbolicLink()) continue;
    const childRel = `${rel}/${e.name}`;

    if (e.isDirectory()) {
      counter.nodes++;
      const node = { name: e.name, path: childRel, type: 'dir', children: [] };
      if (depth < MAX_LIST_DEPTH) {
        node.children = listTree(path.join(dir, e.name), childRel, depth + 1, counter);
      } else {
        counter.depthTruncated = true;
      }
      out.push(node);
    } else if (e.isFile()) {
      let size = 0;
      try {
        size = fs.statSync(path.join(dir, e.name)).size;
      } catch {
        continue;
      }
      counter.nodes++;
      out.push({
        name: e.name,
        path: childRel,
        type: 'file',
        size,
        kind: path.extname(e.name).slice(1).toLowerCase() || 'file',
      });
    }
  }
  return out;
}

function flattenItems(nodes, out = []) {
  for (const n of nodes || []) {
    const rel = String(n.path || '').replace(/^\/+/, '');
    if (n.type === 'dir') {
      out.push({ path: rel, name: n.name, kind: 'dir', size: 0 });
      flattenItems(n.children, out);
    } else {
      out.push({ path: rel, name: n.name, kind: 'file', size: Number(n.size) || 0 });
    }
  }
  return out;
}

function buildList() {
  const counter = { nodes: 0, truncated: false, depthTruncated: false };
  const tree = listTree(ROOT, '', 1, counter);
  const items = flattenItems(tree);
  return {
    root: ROOT,
    tree,
    items,
    count: items.length,
    totalFiles: countFiles(ROOT),
    truncated: counter.truncated,
    depthTruncated: counter.depthTruncated,
    maxEntries: MAX_LIST_ENTRIES,
    maxDepth: MAX_LIST_DEPTH,
  };
}

/* ============================================================
   正文读取（文本 / docx，200 KB 截断）
   ============================================================ */
function decodeXml(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function findEocd(b) {
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) return b.subarray(i, i + 22);
  }
  throw new Error('未找到 EOCD');
}

function parseZipEntries(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const eocd = findEocd(b);
  const entryCount = eocd.readUInt16LE(10);
  let off = eocd.readUInt32LE(16);
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    if (b.readUInt32LE(off) !== 0x02014b50) throw new Error('central directory 签名不符');
    const method = b.readUInt16LE(off + 10);
    const compressedSize = b.readUInt32LE(off + 20);
    const nameLen = b.readUInt16LE(off + 28);
    const extraLen = b.readUInt16LE(off + 30);
    const commentLen = b.readUInt16LE(off + 32);
    const localOffset = b.readUInt32LE(off + 42);
    const name = b.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;

    if (b.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('local header 签名不符');
    const localNameLen = b.readUInt16LE(localOffset + 26);
    const localExtraLen = b.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = b.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('不支持的压缩方法');
    entries.push({ name, data });
  }
  return entries;
}

function docxText(buf) {
  const entries = parseZipEntries(buf);
  const doc = entries.find((e) => e.name === 'word/document.xml');
  if (!doc) throw new Error('docx 缺少 word/document.xml');
  let xml = doc.data.toString('utf8');
  xml = xml
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n');
  const text = decodeXml(xml.replace(/<[^>]+>/g, ''));
  return text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function truncateUtf8(text) {
  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (totalBytes <= MAX_READ_BYTES) {
    return {
      content: text,
      readBytes: totalBytes,
      totalBytes,
      readChars: text.length,
      totalChars: text.length,
      truncated: false,
    };
  }
  let bytes = 0;
  let end = 0;
  for (const ch of text) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > MAX_READ_BYTES) break;
    bytes += b;
    end += ch.length;
  }
  const content = text.slice(0, end);
  return {
    content,
    readBytes: bytes,
    totalBytes,
    readChars: content.length,
    totalChars: text.length,
    truncated: true,
  };
}

function readFileSafe(relInput) {
  const { abs, rel } = resolveSafePath(relInput);
  const st = fs.statSync(abs);
  if (!st.isFile()) throw new HttpError(400, 'path 必须是文件');
  if (st.size > MAX_FILE_BYTES) throw new HttpError(413, '文件过大（上限 32 MB）');

  const buf = fs.readFileSync(abs);
  const ext = path.extname(abs).toLowerCase();
  let text;
  if (ext === '.docx') {
    try {
      text = docxText(buf);
    } catch {
      throw new HttpError(415, 'docx 正文解析失败');
    }
  } else if (TEXT_EXTS.has(ext)) {
    if (buf.includes(0)) throw new HttpError(415, '该文件不是纯文本');
    text = buf.toString('utf8');
  } else {
    throw new HttpError(415, `暂不支持读取 ${ext || '该'} 格式的正文（仅文本与 .docx）`);
  }

  const cut = truncateUtf8(text);
  return {
    path: rel.replace(/^\/+/, ''),
    name: path.basename(abs),
    size: st.size,
    maxReadBytes: MAX_READ_BYTES,
    text: cut.content,
    ...cut,
  };
}

/* ============================================================
   HTTP
   ============================================================ */
function corsHeaders(req) {
  const origin = req.headers.origin;
  const h = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '600';
  }
  return h;
}

function sendJson(req, res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...corsHeaders(req),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_JSON_BODY) {
        reject(new HttpError(413, '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('not object');
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, '请求体必须是 JSON 对象'));
      }
    });
    req.on('error', reject);
  });
}

const startedAt = Date.now();

const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  let logPath = pathname;
  let status = 500;

  const finish = () => {
    status = res.statusCode;
    console.log(JSON.stringify({
      t: new Date().toISOString(),
      method: req.method,
      path: logPath,
      status,
      ms: Date.now() - t0,
    }));
  };
  res.on('finish', finish);

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    if (pathname === '/bridge/status' && req.method === 'GET') {
      sendJson(req, res, 200, {
        ok: true,
        version: VERSION,
        pid: process.pid,
        root: ROOT,
        name: path.basename(ROOT),
        files: countFiles(ROOT),
        maxReadBytes: MAX_READ_BYTES,
        maxEntries: MAX_LIST_ENTRIES,
        maxDepth: MAX_LIST_DEPTH,
        uptimeMs: Date.now() - startedAt,
      });
      return;
    }

    if (pathname === '/bridge/list' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, version: VERSION, ...buildList() });
      return;
    }

    if (pathname === '/bridge/read' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.path) logPath = '/bridge/read ' + String(body.path).slice(0, 300);
      const out = readFileSafe(body.path);
      sendJson(req, res, 200, { ok: true, version: VERSION, ...out });
      return;
    }

    sendJson(req, res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    const statusCode = err instanceof HttpError ? err.status : 500;
    sendJson(req, res, statusCode, {
      ok: false,
      error: err instanceof HttpError ? err.message : '内部错误',
    });
  }
});

server.listen(args.port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`listening http://127.0.0.1:${actual}`);
  console.log(JSON.stringify({
    event: 'listening',
    port: actual,
    root: ROOT,
    files: countFiles(ROOT),
    version: VERSION,
  }));
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
