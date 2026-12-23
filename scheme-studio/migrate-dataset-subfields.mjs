// 数据集五项贯通 · 模板迁移脚本（工单 2026-11-25，一次性+幂等）
// 口径：只迁移「数据集槽位段」——段内剥掉 curly/方括号标记/括注后 ≤12 字（与生成层
// 信息行展开同一把尺子）；散文句（limma 分析段等）保持裸标记不迁移。
// 两类动作：
//   A. 已有数据集主标记的槽位段：主标记后追加四子字段括注
//      MK → MK（物种：[MK·物种]；组织：[MK·组织]；分组：[MK·分组]；测序类型：[MK·测序类型]）
//   B. 只有 [1个] 计数键、无任何数据集主标记的模板（单细胞标靶通讯/通讯+拟时序）：
//      在计数段后补一个 [数据集] 槽位段（验收路径要求该模板有调研入口与五项展示）。
// 幂等：段内已含子字段标记 → 跳过。manifest 由 scripts/gen-scheme-manifest.ts 另行重算。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseZip, buildZip, mergePlaceholdersInXml } from './generate.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(`${ROOT}assets/scheme/manifest.json`, 'utf8'));

const DS_MAIN_RE =
  /\[(?:数据集|(?:训练集|验证集)\s*\d+个|疾病\d+(?:训练集|验证集)\d+)\]/g;
const DS_ANY_RE =
  /\[(?:数据集|(?:训练集|验证集)\s*\d+个|疾病\d+(?:训练集|验证集)\d+)(?:·(?:物种|组织|分组|测序类型))?\]/;
const DS_SUB_RE = /\[(?:数据集|(?:训练集|验证集)\s*\d+个|疾病\d+(?:训练集|验证集)\d+)·(?:物种|组织|分组|测序类型)\]/;
const PART_RE = /^word\/(document|header[^/]*|footer[^/]*)\.xml$/;
const PARA_RE = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;

const stripTags = (s) => s.replace(/<[^>]+>/g, '');
const leftoverOf = (plain) =>
  plain
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[[^\[\]]*\]/g, '')
    .replace(/[（(][^（）()]*[)）]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

const subfieldsOfMain = (mk) => {
  const inner = mk.slice(1, -1);
  return [
    `物种：[${inner}·物种]`,
    `组织：[${inner}·组织]`,
    `分组：[${inner}·分组]`,
    `测序类型：[${inner}·测序类型]`,
  ].join('；');
};
const expansionOf = (mk) => `${mk}（${subfieldsOfMain(mk)}）`;

const DS_SLOT_LINE = '数据集：[数据集]（物种：[数据集·物种]；组织：[数据集·组织]；分组：[数据集·分组]；测序类型：[数据集·测序类型]）';

/* 阶段二（预览联动修复）：迁移插入的括注文本并进了主标记的绿色运行块 →
   编辑器把整行当一个绿色跨度，登记簿认不出任何标记，表单⇄预览联动失灵。
   拆分口径：凡「绿色运行块且 w:t 文本同时含括号标记与非标记文字」→
   按标记边界拆成相间运行块——标记段保绿（复制原 rPr 并确保 highlight），
   标签段去绿（同一 rPr 摘掉 highlight）。幂等：拆完每段要么纯标记要么纯文字。 */
const WT_RE = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/;

function splitRunsIn(xml, runRe, addGreen) {
  return xml.replace(runRe, (run) => {
    const wt = run.match(WT_RE);
    if (!wt) return run;
    const text = wt[0].replace(/^<w:t(?:\s[^>]*)?>/, '').replace(/<\/w:t>$/, '');
    if (!DS_SUB_RE.test(text)) return run; // 只拆迁移产物（含子字段标记）
    const plain = text.replace(/\[[^\[\]]+\]/g, '').trim();
    if (!plain) return run; // 纯标记运行块：无需拆
    const rprM = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
    const rpr = rprM ? rprM[0] : '';
    const wtOpen = wt[0].slice(0, wt[0].indexOf('>') + 1);
    const rprPlain = addGreen
      ? rpr
      : rpr
          .replace(/<w:highlight[^>]*\/>/g, '')
          .replace(/<w:highlight[^>]*>[\s\S]*?<\/w:highlight>/g, '');
    const rprGreen = addGreen
      ? rpr.includes('<w:highlight')
        ? rpr
        : rpr.replace(/<\/w:rPr>/, '<w:highlight w:val="green"/></w:rPr>') || '<w:rPr><w:highlight w:val="green"/></w:rPr>'
      : rpr.includes('<w:highlight')
        ? rpr
        : rpr.replace(/<\/w:rPr>/, '<w:highlight w:val="green"/></w:rPr>');
    const parts = text.split(/(\[[^\[\]]+\])/).filter((s) => s !== '');
    return parts
      .map((seg) => {
        const isMarker = /^\[[^\[\]]+\]$/.test(seg);
        const r = isMarker ? rprGreen : rprPlain;
        return `<w:r>${r}${wtOpen}${seg}</w:t></w:r>`;
      })
      .join('');
  });
}

// 形态一：绿色混排块（主标记绿 run 吞了括注）→ 标记保绿、文字去绿
// 形态二：无高亮混排块（补槽行克隆了非绿 run）→ 标记加绿、文字保持原样
const GREEN_RUN_RE = /<w:r(?:\s[^>]*)?>(?:(?!<w:r(?:\s[^>]*)?>|<\/w:r>)[\s\S])*?<w:highlight[^>]*w:val="green"[^>]*\/>(?:(?!<w:r(?:\s[^>]*)?>|<\/w:r>)[\s\S])*?<\/w:r>/g;
const PLAIN_RUN_RE = /<w:r(?:\s[^>]*)?>(?:(?!<w:r(?:\s[^>]*)?>|<\/w:r>)(?!<w:highlight)[\s\S])*?<\/w:r>/g;

function splitGreenRuns(xml) {
  return splitRunsIn(splitRunsIn(xml, GREEN_RUN_RE, false), PLAIN_RUN_RE, true);
}

let splitRuns = 0;

let touchedTemplates = 0;
let slotParas = 0;
let insertedSlots = 0;
const report = [];

for (const t of manifest) {
  const allMarkers = [...(t.curlyVars || []), ...(t.userMarkers || []), ...(t.aiMarkers || [])];
  const hasMain = allMarkers.some((p) => DS_ANY_RE.test(p));
  const hasSub = allMarkers.some((p) => DS_SUB_RE.test(p));
  const countKeys = allMarkers.filter((p) => /^\[\d+个\]$/.test(p));
  const needsSlot = !hasMain && countKeys.length > 0; // 标靶通讯形态
  if (!hasMain && !needsSlot) continue;
  const path = `${ROOT}assets/scheme/templates/${t.relativePath}`;
  const entries = parseZip(readFileSync(path));
  let changed = false;
  let slotDone = false; // 每模板只补一个 [数据集] 槽位段
  const notes = [];
  const out = entries.map((e) => {
    if (e.dir || !PART_RE.test(e.name)) return e;
    const xml = e.data.toString('utf8');
    // 阶段二：先拆「绿色运行块混标记+文字」（幂等；仅迁移过的模板会命中）
    const splitXml = splitGreenRuns(xml);
    if (splitXml !== xml) {
      changed = true;
      splitRuns += 1;
      notes.push(`${e.name}: 拆分绿色混排运行块（标记保绿/文字去绿）`);
    }
    const paras = [...splitXml.matchAll(PARA_RE)];
    if (!paras.length) return splitXml !== xml ? { ...e, data: Buffer.from(splitXml, 'utf8') } : e;
    const srcXml = splitXml;
    let result = '';
    let last = 0;
    let partTouched = false;
    for (const pm of paras) {
      const plain = stripTags(pm[0]);
      // 动作 B：计数段后补 [数据集] 槽位段（只对 document 部件第一处执行）
      if (needsSlot && !slotDone && e.name === 'word/document.xml' && /\[\d+个\]/.test(plain) && !plain.includes('[数据集]')) {
        // 克隆该段保格式：首个 w:t 换成槽位行文本，其余 w:t 清空
        let first = true;
        const newPara = pm[0].replace(
          /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g,
          (m) => (first ? ((first = false), m.replace(/>([\s\S]*)</, `>${DS_SLOT_LINE}<`)) : '')
        );
        result += srcXml.slice(last, pm.index + pm[0].length) + newPara;
        last = pm.index + pm[0].length;
        changed = true;
        partTouched = true;
        slotDone = true;
        insertedSlots += 1;
        slotParas += 1;
        notes.push(`${e.name}: 计数段后补 [数据集] 槽位段`);
        continue;
      }
      const mains = [...new Set(plain.match(DS_MAIN_RE) || [])];
      if (!mains.length || DS_SUB_RE.test(plain) || leftoverOf(plain).length > 12) {
        continue; // 无主标记/已迁移/散文句：原样保留
      }
      const newPara = mergePlaceholdersInXml(pm[0], mains, (mk) => expansionOf(mk));
      result += srcXml.slice(last, pm.index) + newPara;
      last = pm.index + pm[0].length;
      changed = true;
      partTouched = true;
      slotParas += mains.length > 0 ? 1 : 0;
      notes.push(`${e.name}: 槽位段补四子字段（${mains.join(' ')}）`);
    }
    if (!partTouched) return splitXml !== xml ? { ...e, data: Buffer.from(splitXml, 'utf8') } : e;
    return { ...e, data: Buffer.from(result + srcXml.slice(last), 'utf8') };
  });
  if (!changed) continue;
  writeFileSync(path, buildZip(out));
  touchedTemplates += 1;
  report.push(`${t.id}\n  ${notes.join('\n  ')}`);
}

console.log(`迁移模板 ${touchedTemplates} 套；槽位段处理 ${slotParas} 段；补插槽位 ${insertedSlots} 段；拆分混排运行块 ${splitRuns} 处`);
console.log(report.join('\n'));
