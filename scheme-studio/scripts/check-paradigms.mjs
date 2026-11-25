// 范式数据一致性校验（2026-11-25 工单 qa-kb-style#3）
// 三方对账：回复范式表 xlsx（人维护的权威版）↔ taxonomy_fine.json（分簇条数）↔ paradigms_g1/g2/g3.json（引擎运行时数据，仓内副本优先）。
// 任一环节簇数/条数/簇名不一致 → 逐条列出问题并退出 1；全部一致 → 打印数字退出 0。
// 运行：node scheme-studio/scripts/check-paradigms.mjs
// 环境覆盖：KB_XLSX（默认 D:/fady/kb/回复范式表_v1.0.xlsx）、KB_WORK_DIR（taxonomy_fine.json 所在目录，默认 D:/fady/kb/_work）。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseZip } from '../generate.mjs';
import { kbDir } from '../qa-engine/kb.mjs';
import { loadParadigms } from '../qa-engine/paradigm.mjs';

/* 解析范式表 xlsx 的 sheet1 → [{cluster, count}]（跳过表头行；列 A=簇名，列 B=簇内条数）。 */
export function readXlsxParadigmRows(buf) {
  const entries = parseZip(buf);
  const sheet = entries.find((e) => e.name === 'xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('xlsx 缺 xl/worksheets/sheet1.xml');
  const xml = sheet.data.toString('utf8');
  const decode = (s) =>
    s
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const rows = xml.match(/<row [^>]*>[\s\S]*?<\/row>/g) || [];
  const out = [];
  for (const row of rows) {
    const cells = row.match(/<c [^>]*>[\s\S]*?<\/c>/g) || [];
    const cellText = (c) => {
      if (!c) return '';
      const t = /<t[^>]*>([\s\S]*?)<\/t>/.exec(c);
      if (t) return decode(t[1]);
      const v = /<v>([\s\S]*?)<\/v>/.exec(c);
      return v ? v[1] : '';
    };
    const cluster = cellText(cells[0]).trim();
    if (!cluster || cluster === '簇名') continue;
    out.push({ cluster, count: Number(cellText(cells[1])) || 0 });
  }
  return out;
}

const isZz = (name) => String(name || '').startsWith('ZZ-');

/* 三方对账。入参皆已解析的数据：xlsxRows=[{cluster,count}]，taxonomy=taxonomy_fine.json 的 clusters，
   paradigmClusters=引擎载入的范式簇名数组。返回 {ok, problems, numbers}。 */
export function checkParadigms({ xlsxRows, taxonomy, paradigmClusters }) {
  const problems = [];
  if (!xlsxRows.length) problems.push('xlsx 无数据行（解析失败或文件为空）');
  const zzRows = xlsxRows.filter((r) => isZz(r.cluster));
  if (zzRows.length !== 1) problems.push(`xlsx 转对接行应恰 1 行，实际 ${zzRows.length}`);

  const xlsxCount = new Map(xlsxRows.map((r) => [r.cluster, r.count]));
  for (const r of xlsxRows) {
    if (!(r.count > 0)) problems.push(`xlsx 簇「${r.cluster}」条数异常：${r.count}`);
  }
  const taxNames = new Set(taxonomy.map((c) => c.name));
  if (taxNames.size !== taxonomy.length) problems.push('taxonomy_fine 存在重名簇');
  // xlsx ↔ taxonomy：簇集合双向一致 + 每簇条数一致
  for (const c of taxonomy) {
    if (!xlsxCount.has(c.name)) {
      problems.push(`taxonomy 有簇 xlsx 没有：${c.name}`);
    } else if (xlsxCount.get(c.name) !== c.ids.length) {
      problems.push(`簇「${c.name}」条数不一致：xlsx=${xlsxCount.get(c.name)} taxonomy=${c.ids.length}`);
    }
  }
  for (const r of xlsxRows) {
    if (!taxNames.has(r.cluster)) problems.push(`xlsx 有簇 taxonomy 没有：${r.cluster}`);
  }
  // taxonomy 可答簇 ↔ 范式 json：非 ZZ 簇一一对应
  const answerable = taxonomy.filter((c) => !isZz(c.name)).map((c) => c.name).sort();
  const paraSorted = [...paradigmClusters].sort();
  const missing = answerable.filter((n) => !paraSorted.includes(n));
  const extra = paraSorted.filter((n) => !answerable.includes(n));
  if (missing.length) problems.push(`范式 json 缺簇：${missing.join('、')}`);
  if (extra.length) problems.push(`范式 json 多簇：${extra.join('、')}`);

  const numbers = {
    xlsxClusters: xlsxRows.length,
    xlsxTotal: xlsxRows.reduce((n, r) => n + r.count, 0),
    taxonomyClusters: taxonomy.length,
    taxonomyTotal: taxonomy.reduce((n, c) => n + (c.ids ? c.ids.length : 0), 0),
    paradigmClusters: paradigmClusters.length,
  };
  return { ok: problems.length === 0, problems, numbers };
}

/* CLI 入口：直接执行本文件时运行，被 import 时不产生副作用。 */
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const xlsxPath = process.env.KB_XLSX || 'D:/fady/kb/回复范式表_v1.0.xlsx';
  const taxFile = path.join(kbDir(), 'taxonomy_fine.json');
  const fail = (msg) => {
    console.error(`✗ ${msg}`);
    process.exitCode = 1;
  };
  if (!existsSync(xlsxPath)) {
    fail(`找不到范式表 xlsx：${xlsxPath}（可用环境变量 KB_XLSX 覆盖）`);
  } else if (!existsSync(taxFile)) {
    fail(`找不到 taxonomy_fine.json：${taxFile}（可用环境变量 KB_WORK_DIR 覆盖）`);
  } else {
    const xlsxRows = readXlsxParadigmRows(readFileSync(xlsxPath));
    const taxonomy = JSON.parse(readFileSync(taxFile, 'utf8')).clusters || [];
    const paradigms = loadParadigms();
    const result = checkParadigms({ xlsxRows, taxonomy, paradigmClusters: [...paradigms.keys()] });
    console.log(`xlsx（${path.basename(xlsxPath)}）：${result.numbers.xlsxClusters} 簇 / ${result.numbers.xlsxTotal} 条`);
    console.log(`taxonomy_fine：${result.numbers.taxonomyClusters} 簇 / ${result.numbers.taxonomyTotal} 条`);
    console.log(`paradigms_g1/g2/g3：${result.numbers.paradigmClusters} 簇（仓内副本优先，缺失回退 ${kbDir()}）`);
    if (result.ok) {
      console.log('✓ 全部一致：簇数与条数三方对齐');
    } else {
      for (const p of result.problems) console.error(`✗ ${p}`);
      process.exitCode = 1;
    }
  }
}
