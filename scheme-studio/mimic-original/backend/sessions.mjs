/* mimic-original/backend/sessions.mjs · 会话工作区（原站目录序列照抄）
   results/<sessionDir>/ 下按 00_config.json → 01_population.json → 01_selected_patients.json →
   02_patient_data.json → 03_*.json 落盘；sessionDir 白名单校验（拒绝越界路径）。
   工单策略（原样抄）：sessionDir 语义照原站（客户端可传，服务端按其建目录），短 ID 改造属后置清单。 */

import fs from 'node:fs';
import path from 'node:path';

export function createSessions(rootDir) {
  const root = path.resolve(rootDir);
  fs.mkdirSync(root, { recursive: true });

  function safeDir(sessionDir) {
    const name = path.basename(String(sessionDir || '').trim());
    if (!name || /[\\/:*?"<>|]/.test(name) || name.startsWith('.')) return null;
    return path.join(root, name);
  }

  function resolve(sessionDir) {
    const dir = safeDir(sessionDir);
    if (!dir) return null;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function write(sessionDir, file, data) {
    const dir = resolve(sessionDir);
    if (!dir) return { ok: false, reason: '非法会话目录名' };
    const p = path.join(dir, file);
    if (!p.startsWith(dir)) return { ok: false, reason: '越界路径' };
    fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
    return { ok: true, path: p };
  }

  function read(sessionDir, file) {
    const dir = safeDir(sessionDir);
    if (!dir) return null;
    const p = path.join(dir, file);
    if (!p.startsWith(dir) || !fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return fs.readFileSync(p, 'utf8');
    }
  }

  function exists(sessionDir, file) {
    const dir = safeDir(sessionDir);
    return Boolean(dir && fs.existsSync(path.join(dir, file)));
  }

  return { resolve, write, read, exists, root };
}

export default createSessions;
