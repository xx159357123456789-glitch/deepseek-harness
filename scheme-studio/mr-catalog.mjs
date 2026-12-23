import fs from 'node:fs';
import path from 'node:path';
import { MR_SOURCES, MR_MARKER, GTEX_MARKER, validateMrPicks, normalizeGtexSelection, formatMrPicks, formatGtexSelection } from './mr-fields.js';

/** Lazy local snapshots; search never returns the complete catalogue to a browser. */
export function createMrCatalog(directory = new URL('./data/mr-catalog/', import.meta.url)) {
  const root = directory instanceof URL ? directory : path.resolve(directory);
  const cache = new Map();
  let gtex;
  function records(source) {
    if (!Object.hasOwn(MR_SOURCES, source)) throw new Error('未知MR目录来源');
    if (!cache.has(source)) {
      const file = root instanceof URL ? new URL(source + '.jsonl', root) : path.join(root, source + '.jsonl');
      const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
      const keys = new Map();
      for (const row of rows) {
        if (!row.key || !row.id || row.source !== source || keys.has(row.key)) throw new Error('MR目录记录无效或重复');
        keys.set(row.key, row);
      }
      if (!rows.length) throw new Error('MR目录为空');
      cache.set(source, { rows, keys });
    }
    return cache.get(source);
  }
  return {
    search({ source = 'ebi', query = '', page = 1, pageSize = 25 } = {}) {
      if (typeof query !== 'string' || query.length > 200 || !Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('MR搜索参数无效');
      const q = query.trim().toLowerCase();
      const matched = records(source).rows.filter(row => !q || row.id.toLowerCase().includes(q) || String(row.trait || '').toLowerCase().includes(q));
      const pages = Math.max(1, Math.ceil(matched.length / pageSize));
      const current = Math.min(page, pages);
      return { source, query, page: current, pageSize, total: matched.length, pages, results: matched.slice((current - 1) * pageSize, current * pageSize) };
    },
    resolve(keys) {
      if (!Array.isArray(keys) || keys.length !== 2 || keys.some(key => typeof key !== 'string' || key.length > 1500)) throw new Error('请恰好选择两个MR结局数据集');
      const picks = keys.map(key => {
        const source = key.split(':')[0];
        const record = records(source).keys.get(key);
        if (!record) throw new Error('MR结局不在本地目录内，请重新选择');
        return record;
      });
      return validateMrPicks(picks);
    },
    /** 单key防幻觉闸：AI推荐/外部输入的每个key都必须能解析到目录记录，查不到返回null。 */
    lookup(key) {
      if (typeof key !== 'string' || !key.includes(':') || key.length > 1500) return null;
      const source = key.split(':')[0];
      if (!Object.hasOwn(MR_SOURCES, source)) return null;
      return records(source).keys.get(key) || null;
    },
    tissues() {
      if (!gtex) {
        const file = root instanceof URL ? new URL('gtex.json', root) : path.join(root, 'gtex.json');
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (data.formatVersion !== 1 || !Array.isArray(data.tissues) || data.tissues.length !== 48 || data.tissues.some(t => !t.id || !t.en || !t.zh) || new Set(data.tissues.map(t => t.id)).size !== 48 || !data.tissues.some(t => t.id === 'Whole Blood')) throw new Error('GTEx目录无效：需48项含全血');
        gtex = data.tissues;
      }
      return gtex;
    },
  };
}

/** Canonical catalogue values replace untrusted display text only for templates declaring the typed markers. */
export function applyMrRequest(template, body, values, catalog) {
  if (!(template.userMarkers || []).includes(MR_MARKER)) return;
  const picks = catalog.resolve(body.mrSelections);
  const tissues = catalog.tissues();
  const ids = normalizeGtexSelection(body.gtexTissues, tissues);
  values[MR_MARKER] = formatMrPicks(picks);
  values[GTEX_MARKER] = formatGtexSelection(ids, tissues);
}
