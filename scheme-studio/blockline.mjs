/* 标准件生产线 · 通用机制（2026-11-18）
   P1 收割（run 级保真） / P2 门禁 / P3 拼接（生产路径） / 梯①②校验 / 审查包 docx 生成。
   家族无关：MIMIC 的块数据在暂存区构建脚本里，本模块不含家族知识。零 npm 依赖。 */
import { parseZip, buildZip, mergePlaceholdersInXml } from './generate.mjs';

/* ---------- 基础 ---------- */
const ZWSP = /[​‌‍﻿]/g;
export const stripTags = (x) => x.replace(/<[^>]+>/g, '');
export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function docEntryOf(buf) {
  const entries = parseZip(buf);
  const e = entries.find(x => x.name === 'word/document.xml');
  if (!e) throw new Error('word/document.xml 不存在');
  return { entries, xml: e.data.toString('utf8') };
}

/* 段落单元切分：保留原始 XML，join 后可完整还原 */
export function paraUnits(xml) {
  const units = [];
  const re = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;
  let m, last = 0;
  while ((m = re.exec(xml))) {
    if (m.index > last) units.push({ kind: 'gap', raw: xml.slice(last, m.index), text: '' });
    units.push({ kind: 'p', raw: m[0], text: stripTags(m[0]).trim() });
    last = m.index + m[0].length;
  }
  if (last < xml.length) units.push({ kind: 'gap', raw: xml.slice(last), text: '' });
  return units;
}
export const joinUnits = (units) => units.map(u => u.raw).join('');

/* ---------- run 结构分析 ---------- */
export function runsOf(unitXml) {
  const out = [];
  for (const m of unitXml.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
    const run = m[1];
    const t = (run.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/) || [, ''])[1];
    if (!/<w:t[\s>]/.test(run)) continue;
    const marks = [];
    const va = run.match(/<w:vertAlign\s+w:val="([^"]+)"/);
    if (va) marks.push('va:' + va[1]);
    if (/<w:b\s*\/>/.test(run)) marks.push('b');
    if (/<w:i\s*\/>/.test(run)) marks.push('i');
    const sz = run.match(/<w:sz\s+w:val="(\d+)"/);
    if (sz) marks.push('sz:' + sz[1]);
    out.push({ text: t, marks: marks.join(',') });
  }
  return out;
}

/* ---------- P1 收割（run 级保真） ---------- */
/* 行规格：{ match: 来源行定位串, stripPrefix?: '1）', stripLabels?: ['1、暴露变量：','暴露变量：'],
          correct?: { from, to, reason } }
   收割=整段 run XML 原样搬运；变换只做两类文本内编辑且必须登记：
   ①前缀/标签剥离（首文本节点头删固定串）②文字纠错（跨 run 合并替换）。禁止纯文本重建。 */
export function harvestLine(sourceXml, spec) {
  const units = paraUnits(sourceXml).filter(u => u.kind === 'p');
  const norm = (s) => s.replace(ZWSP, '').replace(/^(\d）|\d、)/, '');
  // 定位时先按声明剥掉标签/编号，再比对（如「暴露变量：应激高血糖比值…」应能命中「应激高血糖比值…」）
  const stripForFind = (s) => {
    let t = norm(s);
    if (spec.stripLabels) for (const l of spec.stripLabels) if (t.startsWith(l)) t = t.slice(l.length);
    return t.trim();
  };
  const target = stripForFind(spec.match);
  let hit = units.find(u => stripForFind(u.text) === target);
  if (!hit) hit = units.find(u => stripForFind(u.text).startsWith(target.slice(0, 12)));
  if (!hit) return { ok: false, error: `来源行未找到: "${spec.match.slice(0, 24)}"` };

  const sourceText = hit.text;
  const transformLog = [];
  let raw = hit.raw;

  // ① 前缀/标签剥离（登记）：编号前缀或标签串，从首含文本 run 头部删除
  const labelHit = (spec.stripLabels || []).find(l => sourceText.startsWith(l));
  const prefixWanted = spec.stripPrefix || null;
  const stripStr = prefixWanted && sourceText.replace(ZWSP, '').startsWith(prefixWanted) ? prefixWanted : labelHit;
  if (stripStr) {
    const r = applyStripRaw(raw, stripStr);
    if (!r.ok) return { ok: false, error: `剥离失败: ${r.error}` };
    raw = r.raw;
    transformLog.push({ type: prefixWanted === stripStr ? 'stripPrefix' : 'stripLabel', detail: `"${stripStr}"` });
  } else if (prefixWanted) {
    transformLog.push({ type: 'stripPrefix', detail: `预期前缀 "${prefixWanted}" 不存在，空转`, noop: true });
  }

  // ② 文字纠错（登记台账）：合并碎片后整串替换
  let finalText = stripTags(raw).trim();
  if (spec.correct) {
    const n = finalText.split(spec.correct.from).length - 1;
    if (n !== 1) return { ok: false, error: `纠错目标出现 ${n} 次（期望 1）: "${spec.correct.from}"` };
    raw = mergePlaceholdersInXml(raw, [spec.correct.from], () => spec.correct.to);
    transformLog.push({ type: 'correct', from: spec.correct.from, to: spec.correct.to, reason: spec.correct.reason });
    finalText = stripTags(raw).trim();
  }

  // 保真断言：文本 == 来源文本经同一变换的期望结果
  let expected = sourceText;
  if (stripStr) expected = expected.replace(new RegExp('^' + stripStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '');
  if (spec.correct) expected = expected.replace(spec.correct.from, spec.correct.to);
  expected = expected.trim();
  if (finalText !== expected) return { ok: false, error: `保真断言失败:\n  期望 "${expected}"\n  实得 "${finalText}"` };

  return { ok: true, para: { rawXml: raw, text: finalText, transforms: transformLog.map(t => t.type) }, sourceText, sourceRaw: hit.raw, transformLog };
}

function applyStripRaw(unitXml, prefix) {
  /* 跨 run 顺序消费：前缀可能被拆在多个 w:t（编号与正文格式不同），按文档顺序逐节点吃掉 */
  const nodes = [];
  for (const m of unitXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)) {
    const openEnd = unitXml.indexOf('>', m.index) + 1;
    nodes.push({ openEnd, text: m[1] });
  }
  if (!nodes.length) return { ok: false, error: '无文本节点' };
  let remaining = prefix; const edits = [];
  for (const n of nodes) {
    if (!remaining) break;
    const k = Math.min(remaining.length, n.text.length);
    if (n.text.slice(0, k) !== remaining.slice(0, k)) return { ok: false, error: `前缀 "${prefix}" 与来源文本节点序列不吻合（在 "${n.text.slice(0, 12)}" 处）` };
    if (k > 0) edits.push({ n, head: n.text.slice(0, k) });
    remaining = remaining.slice(k);
  }
  if (remaining) return { ok: false, error: `前缀 "${prefix}" 超出文本节点总长` };
  let out = unitXml;
  for (const e of edits.reverse()) {
    const s = out.indexOf(e.head, e.n.openEnd);
    if (s < 0) return { ok: false, error: '内部定位失败（编辑位置丢失）' };
    out = out.slice(0, s) + out.slice(s + e.head.length);
  }
  return { ok: true, raw: out };
}

/* ---------- P2 门禁 ---------- */
export function xmlWellformed(xml) {
  const s = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = []; const errs = [];
  const re = /<([^>]+)>/g; let m;
  while ((m = re.exec(s))) {
    const tag = m[1];
    if (tag.startsWith('/')) {
      const name = tag.slice(1).trim();
      const top = stack.pop();
      if (top !== name) errs.push(`配对错: 期望 /${top} 实得 /${name} @${m.index}`);
    } else if (!tag.endsWith('/')) stack.push(tag.split(/\s/)[0]);
  }
  if (stack.length) errs.push('未闭合: ' + stack.join(','));
  return errs;
}

/* 文本节点内出现任何 '<' 即结构非法（v1 样例空段事故的永久拦截器） */
export function nestedInTextNodes(xml) {
  const bad = [];
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g; let m;
  while ((m = re.exec(xml))) if (m[1].includes('<')) bad.push(m[1].slice(0, 40));
  return bad;
}

const RUN_MARKS_RE = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
function marksSignature(unitXml, { withText = true } = {}) {
  const sig = [];
  for (const m of unitXml.matchAll(RUN_MARKS_RE)) {
    const run = m[1];
    if (!/<w:t[\s>]/.test(run)) continue;
    const t = (run.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/) || [, ''])[1];
    const va = run.match(/<w:vertAlign\s+w:val="([^"]+)"/);
    const sz = run.match(/<w:sz\s+w:val="(\d+)"/);
    sig.push([(withText ? t.replace(ZWSP, '') : ''), va ? 'va:' + va[1] : '', sz ? 'sz:' + sz[1] : ''].join('|'));
  }
  return JSON.stringify(sig);
}

/* 单块门禁：结构 / 文本节点嵌套 / 保真（变换感知）/ 残留
   格式保真三档：纠错行豁免（合并减 run）；声明剥离行只比格式属性（文字变化是声明的）；
   无变换行最强比对（文字+格式全等）。 */
export function gateBlock(block) {
  const checks = [];
  for (const p of block.paras) {
    checks.push({ name: 'XML结构', ok: xmlWellformed(p.rawXml).length === 0, detail: p.text.slice(0, 30) });
    checks.push({ name: '文本节点嵌套', ok: nestedInTextNodes(p.rawXml).length === 0, detail: p.text.slice(0, 30) });
    checks.push({ name: '残留', ok: !/\{\{|⟦槽/.test(p.text), detail: p.text.slice(0, 30) });
  }
  if (block.sourceParas) {
    for (let i = 0; i < block.paras.length; i++) {
      const src = block.sourceParas[i];
      if (!src) break;
      const p = block.paras[i];
      const tr = p.transforms || [];
      if (tr.includes('correct')) { checks.push({ name: '格式保真(纠错豁免)', ok: true, detail: p.text.slice(0, 24) }); continue; }
      if (tr.some(t => t === 'stripPrefix' || t === 'stripLabel')) {
        const same = marksSignature(p.rawXml, { withText: false }) === marksSignature(src.raw, { withText: false });
        checks.push({ name: '格式保真(剥离-仅格式属性)', ok: same, detail: p.text.slice(0, 24) });
        continue;
      }
      const same = marksSignature(p.rawXml) === marksSignature(src.raw);
      checks.push({ name: '格式保真(全等)', ok: same, detail: p.text.slice(0, 24) });
    }
  }
  return { id: block.id, ok: checks.every(c => c.ok), checks };
}

/* 写法提示线：跨源相似行互比 + 单位/数字可疑模式 */
export function lintSuspicious(allBlockLines) {
  const findings = [];
  // 规则1：两位以上数字+每升单位（血小板/白细胞类计数应为 10⁹/L）
  for (const l of allBlockLines) {
    for (const m of l.text.matchAll(/(\d{2,})\s*\/\s*(L|l|×10⁹\/L)/g)) {
      if (!l.text.includes('10⁹')) findings.push({ line: l.text, rule: '计量写法', detail: `"${m[0]}" 疑似缺少 10 次幂上标（同库写法为 10⁹/L）` });
    }
  }
  // 规则2：跨块相似行文本不一致（前缀相近但内容有差异 → 列出供人工裁决）
  // PMID 行豁免：每块引用各自的文献，编号不同是设计使然，不是疑点
  for (let i = 0; i < allBlockLines.length; i++) {
    for (let j = i + 1; j < allBlockLines.length; j++) {
      const a = allBlockLines[i].text.replace(ZWSP, ''), b = allBlockLines[j].text.replace(ZWSP, '');
      if (a === b) continue;
      if (/^PMID/.test(a) && /^PMID/.test(b)) continue;
      if (allBlockLines[i].block === allBlockLines[j].block) continue;
      const common = commonPrefixLen(a, b);
      if (common >= 6 && Math.min(a.length, b.length) > common + 1 && Math.abs(a.length - b.length) <= Math.max(6, a.length * 0.5)) {
        findings.push({ line: a, vs: b, rule: '跨源相似行差异', detail: `共同前缀 ${common} 字，内容不同，人工裁决是否为同一指标的不同写法` });
      }
    }
  }
  return findings;
}
function commonPrefixLen(a, b) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i;
}

/* ---------- P3 拼接（生产路径） ---------- */
export const SLOT = {
  exp1: '⟦槽:暴露因素1⟧', exp2: '⟦槽:暴露因素2⟧',
  goal: '⟦槽:结局目标段⟧', outcome: '⟦槽:结局段⟧',
};

export function validateSelection(blocklib, sel) {
  if (!sel.disease || !sel.disease.trim()) return { ok: false, error: '疾病必填' };
  const e1 = blocklib.blocks.find(b => b.id === sel.exp1Id);
  const e2 = blocklib.blocks.find(b => b.id === sel.exp2Id);
  if (!e1) return { ok: false, error: `暴露因素1 未知: ${sel.exp1Id}` };
  if (!e2) return { ok: false, error: `暴露因素2 未知: ${sel.exp2Id}` };
  if (sel.exp1Id === sel.exp2Id) return { ok: false, error: '两个暴露槽位不得选同一标准件' };
  const oc = blocklib.outcomes.find(o => o.id === sel.outcomeId);
  if (!oc) return { ok: false, error: `结局选项未知: ${sel.outcomeId}` };
  return { ok: true, exp1: e1, exp2: e2, outcome: oc };
}

function insertPrefixRaw(paraRaw, prefix) {
  const m = paraRaw.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/);
  if (!m) return paraRaw;
  const openEnd = paraRaw.indexOf('>', m.index) + 1;
  const space = m[1].endsWith(' ') || /xml:space="preserve"/.test(m[0]) ? '' : '';
  return paraRaw.slice(0, openEnd) + esc(prefix) + paraRaw.slice(openEnd);
}

/* 槽标记段（按文本定位整段）→ 块段落 raw XML 串 */
export function assembleXml(templateXml, blocklib, sel) {
  const v = validateSelection(blocklib, sel);
  if (!v.ok) throw new Error('选择不合法: ' + v.error);
  const units = paraUnits(templateXml);
  const fill = {
    [SLOT.exp1]: () => v.exp1.paras.map(p => p.rawXml).join(''),
    [SLOT.exp2]: () => v.exp2.paras.map(p => p.rawXml).join(''),
    [SLOT.goal]: () => v.outcome.goalParas.map(p => p.rawXml).join(''),
    [SLOT.outcome]: () => v.outcome.sectionParas.map(p => p.rawXml).join(''),
  };
  let replaced = 0;
  const out = units.map(u => {
    if (u.kind === 'p' && fill[u.text]) { replaced++; return { kind: 'rawblock', raw: fill[u.text]() }; }
    return u;
  });
  const missing = Object.values(SLOT).filter(s => !units.some(u => u.kind === 'p' && u.text === s));
  if (missing.length) throw new Error('模板缺少槽标记: ' + missing.join(', '));
  if (replaced !== 4) throw new Error(`槽替换数异常: ${replaced}（期望 4）`);
  let xml = joinUnits(out);
  const inline = {
    '{{疾病}}': sel.disease,
    '{{暴露因素1}}': v.exp1.inline,
    '{{暴露因素2}}': v.exp2.inline,
    '{{结局短语}}': v.outcome.phrase,
  };
  if (sel.englishName) inline['[英文名]'] = sel.englishName;
  xml = mergePlaceholdersInXml(xml, Object.keys(inline), (k) => inline[k]);
  return xml;
}

export function assembleDocument({ templateBuf, blocklib, selection }) {
  const { entries, xml } = docEntryOf(templateBuf);
  const xml2 = assembleXml(xml, blocklib, selection);
  const outEntries = entries.map(e => e.name === 'word/document.xml' ? { ...e, data: Buffer.from(xml2, 'utf8') } : e);
  return { buf: Buffer.from(buildZip(outEntries)), xml: xml2 };
}

/* ---------- 校验梯 ①② ---------- */
export function ladder1(buf) {
  const { xml } = docEntryOf(buf);
  const errs = [...xmlWellformed(xml), ...nestedInTextNodes(xml).map(s => '文本节点嵌套: ' + s)];
  return { ok: errs.length === 0, errs };
}
export function ladder2(xml, allowedMarkers = []) {
  const t = stripTags(xml);
  const residue = [];
  for (const s of ['{{', '⟦槽']) residue.push({ token: s, n: t.split(s).length - 1 });
  // 未登记的方括号标记（允许名单外的 [xxx]）
  const found = [...t.matchAll(/\[([^\[\]]{1,24})\]/g)].map(m => m[0]);
  const allowed = new Set(allowedMarkers);
  const stray = [...new Set(found)].filter(x => !allowed.has(x));
  return { ok: residue.every(r => r.n === 0) && stray.length === 0, residue, stray };
}

/* ---------- 审查包 docx ---------- */
export function makeReviewDocx(items, outPath) {
  const parasXml = items.map(it => {
    const sz = it.kind === 'h1' ? 32 : it.kind === 'h2' ? 26 : it.kind === 'note' ? 18 : 21;
    const bold = it.kind === 'h1' || it.kind === 'h2';
    const spacing = it.kind === 'h1' ? '<w:spacing w:before="240" w:after="120"/>' : it.kind === 'h2' ? '<w:spacing w:before="180" w:after="80"/>' : '';
    const runs = (it.runs || [{ text: it.text }]).map(r =>
      `<w:r><w:rPr>${(bold || r.bold) ? '<w:b/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`
    ).join('');
    return `<w:p><w:pPr>${spacing}</w:pPr>${runs}</w:p>`;
  }).join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parasXml}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1700" w:bottom="1440" w:left="1700" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  fsSet(outPath, Buffer.from(buildZip([
    { name: '[Content_Types].xml', data: Buffer.from(ct, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(doc, 'utf8') },
  ])));
}
import fs from 'node:fs';
function fsSet(p, buf) { fs.writeFileSync(p, buf); }
