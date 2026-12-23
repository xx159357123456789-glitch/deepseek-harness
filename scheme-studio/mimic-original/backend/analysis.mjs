/* mimic-original/backend/analysis.mjs · R 分析编排（原站行为：单 JSON 响应，伪 SSE 由前端解析落空照原站）
   Rscript 子进程：stdin 喂参数 JSON、stdout 收结果 JSON；超时杀进程树（Windows taskkill /T）。
   工单策略：原站默认引擎是 Python（源不可得），本期按存证 R 脚本为默认引擎——差异已登记。 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';

export function rscriptPath(env = process.env) {
  return env.MIMIC_RSCRIPT || 'Rscript';
}

export function pythonPath(env = process.env) {
  // 本机 py 3.14/3.11 均已装 python-docx；绝对路径由配置/环境注入
  return env.MIMIC_PYTHON || 'py';
}

/** 跑一个 R 脚本：stdin=参数 JSON，stdout=结果 JSON；失败/超时 → { __error:true, ... } */
export function runRScript(scriptPath, inputJson, { timeoutMs = 600000, cwd, env = process.env } = {}) {
  return new Promise((resolve) => {
    if (!fs.existsSync(scriptPath)) {
      resolve({ __error: true, code: 'R_SCRIPT_MISSING', message: 'R 脚本缺失：' + path.basename(scriptPath) });
      return;
    }
    const bin = rscriptPath(env);
    const child = spawn(bin, [scriptPath], { cwd: cwd || path.dirname(scriptPath), env });
    let out = '';
    let err = '';
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try {
        if (WIN) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F']);
        else child.kill('SIGKILL');
      } catch { /* already gone */ }
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ __error: true, code: 'R_UNAVAILABLE', message: 'R 运行时不可用：' + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) {
        resolve({ __error: true, code: 'R_TIMEOUT', message: 'R 分析超时，进程已终止' });
        return;
      }
      if (code !== 0) {
        // 原样策略：吞错形态照原站（不把 stderr 原文给前端；服务端日志保留）
        resolve({ __error: true, code: 'R_FAILED', message: 'R 分析执行失败', stderrTail: err.slice(-800) });
        return;
      }
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve({ __error: true, code: 'R_BAD_OUTPUT', message: 'R 输出不是有效 JSON', raw: out.slice(0, 400) });
      }
    });
    child.stdin.write(JSON.stringify(inputJson));
    child.stdin.end();
  });
}

/** python-docx 解析：把 R 生成的 docx 表格转 JSON（原站由 parse_docx.py 完成，源不可得，此处等价实现）。 */
export function parseDocxTables(docxPath, pyBin = 'py', pyArgs = ['-3.11']) {
  return new Promise((resolve) => {
    const script = [
      'import sys, json',
      'from docx import Document',
      'doc = Document(sys.argv[1])',
      'tables = []',
      'for t in doc.tables:',
      '    rows = []',
      '    for row in t.rows:',
      '        rows.append([c.text for c in row.cells])',
      '    tables.append(rows)',
      'print(json.dumps({"tables": tables}))',
    ].join('\n');
    const child = spawn(pyBin, [...pyArgs, '-c', script, docxPath], { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ __error: true, code: 'PY_UNAVAILABLE', message: 'Python 不可用：' + e.message });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve({ __error: true, code: 'DOCX_PARSE_FAILED', message: 'docx 解析失败', stderrTail: err.slice(-300) });
      }
    });
  });
}

export default { runRScript, parseDocxTables, rscriptPath, pythonPath };
