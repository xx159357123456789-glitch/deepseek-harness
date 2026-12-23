// 冲突扫描守卫（工单 2026-11-26 拆分英文名语义）
// 口径：当前库内 54 套模板全量扫描——「同一 key 被用在不同语义位置」的有效冲突必须为 0。
// 白名单只收审计（D:\pm\tasks\2026-11-26-sqtl-english-split-contract\audit-current.md）
// 已人工核实为同一语义的散文句误报，不得用于隐藏真实冲突。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseZip } from '../generate.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../../assets/scheme/manifest.json', import.meta.url), 'utf8'));
const TPL_DIR = `${REPO}assets/scheme/templates`;

function hostOf(text, at) {
  const win = text.slice(Math.max(0, at - 60), at);
  const m = [...win.matchAll(/\{\{([^{}]+)\}\}/g)].pop();
  if (m && /^[（）()、：:\s]*$/.test(win.slice(m.index + m[0].length))) return m[1];
  return null;
}
function labelOf(text, at) {
  const before = text.slice(Math.max(0, at - 40), at);
  const m = before.match(/([A-Za-z0-9_一-龥]{2,12})[：:]?\s*$/);
  return m ? m[1] : null;
}
function plainText(xml) {
  const out = [];
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g)) {
    const openEnd = m.index + m[0].indexOf('>') + 1;
    out.push(xml.slice(openEnd, m.index + m[0].length - '</w:t>'.length));
  }
  return out.join('');
}

function scanConflicts() {
  const conflicts = [];
  const englishSpots = [];
  for (const t of manifest) {
    const entries = parseZip(readFileSync(`${TPL_DIR}/${t.relativePath}`));
    const byKey = new Map();
    for (const e of entries) {
      if (!/^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) continue;
      const text = plainText(e.data.toString('utf8'));
      const tokens = [];
      for (const m of text.matchAll(/\{\{([^{}]+)\}\}/g)) tokens.push({ key: `{{${m[1]}}}`, at: m.index });
      for (const m of text.matchAll(/\[([^\[\]]{1,20})\]/g)) tokens.push({ key: `[${m[1]}]`, at: m.index });
      for (const tok of tokens) {
        if (!byKey.has(tok.key)) byKey.set(tok.key, []);
        byKey.get(tok.key).push({ host: hostOf(text, tok.at), label: labelOf(text, tok.at), at: tok.at, key: tok.key });
        if (tok.key === '[英文名]' || tok.key === '[英文]') englishSpots.push({ tplId: t.id, host: hostOf(text, tok.at) });
      }
    }
    for (const [key, occ] of byKey) {
      const hosts = [...new Set(occ.map((o) => o.host).filter(Boolean))];
      const labels = [...new Set(occ.map((o) => o.label).filter(Boolean))];
      if (hosts.length >= 2) conflicts.push({ tplId: t.id, key, kind: 'multi-host', hosts });
      else if (hosts.length === 0 && labels.length >= 2 && occ.every((o) => /^\[/.test(key)))
        conflicts.push({ tplId: t.id, key, kind: 'multi-label', labels });
    }
  }
  return { conflicts, englishSpots };
}

// 已人工核实的同一语义散文句（audit-current.md §三类对比）：「limma 包对 [训练集 1个]
// 队列」与「训练集：[训练集 1个]」指同一训练集——白名单按 模板+key+标签集合 收录。
const WHITELIST = new Set([
  '多组学/4+多组学+AI虚拟筛选|[训练集 1个]|训练集/包对',
  '多组学/4+多组学+AI预测靶点|[训练集 1个]|训练集/包对',
]);

test('冲突扫描守卫：当前库内同 key 多宿主有效冲突为 0', () => {
  const { conflicts } = scanConflicts();
  const multiHost = conflicts.filter((c) => c.kind === 'multi-host');
  assert.deepEqual(multiHost, [], `同 key 多宿主冲突必须为 0：${JSON.stringify(multiHost)}`);
});

test('冲突扫描守卫：同 key 多标签有效冲突为 0（白名单外）', () => {
  const { conflicts } = scanConflicts();
  const valid = conflicts.filter((c) => {
    if (c.kind !== 'multi-label') return true;
    return !WHITELIST.has(`${c.tplId}|${c.key}|${c.labels.join('/')}`);
  });
  assert.deepEqual(valid, [], `白名单外同 key 多标签冲突必须为 0：${JSON.stringify(valid)}`);
});

test('冲突扫描守卫：[英文名] 每模板单语义（多宿主位已拆成语义标记；FAERS 同药同值除外）', () => {
  const { englishSpots } = scanConflicts();
  const byTpl = new Map();
  for (const s of englishSpots) {
    if (!byTpl.has(s.tplId)) byTpl.set(s.tplId, new Set());
    byTpl.get(s.tplId).add(s.host);
  }
  for (const [tplId, hosts] of byTpl) {
    const distinct = [...hosts].filter(Boolean);
    // FAERS：商品名/通用名/药名位同药同值（audit-current.md 已登记同值合理性）
    if (tplId.includes('FAERS')) {
      assert.ok(distinct.length <= 1, `FAERS 同值位不受影响：${tplId}`);
      continue;
    }
    assert.ok(
      distinct.length <= 1,
      `[英文名]/[英文] 只能留单宿主模板：${tplId} 宿主 ${distinct.join(',')}`
    );
  }
});

test('冲突扫描守卫：语义标记每处出现都是完整 token 独立绿块（不跨 run）', () => {
  // 工单 item 37（2026-11-26）：语义标记族 = 七个英文名标记 + 命名数据集主标记；
  // 计数键（[TCGA个数] 等）已随槽位重做退出模板（全库清零另有 ⑰⑧ 断言）。
  const NEWS = ['疾病英文名', '疾病2英文名', '表型英文名', '肿瘤英文名', '毒物英文名', '中药英文名', '药物英文名'];
  const TOKEN_RE = new RegExp(`\\[(?:${NEWS.join('|')})\\]`, 'g');
  let spots = 0;
  for (const t of manifest) {
    const entries = parseZip(readFileSync(`${TPL_DIR}/${t.relativePath}`));
    for (const e of entries) {
      if (!/^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name)) continue;
      const xml = e.data.toString('utf8');
      for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g)) {
        const openEnd = m.index + m[0].indexOf('>') + 1;
        const text = xml.slice(openEnd, m.index + m[0].length - '</w:t>'.length);
        TOKEN_RE.lastIndex = 0;
        if (!TOKEN_RE.test(text)) continue;
        spots += 1;
        const residue = text.replace(TOKEN_RE, '');
        assert.equal(residue.trim(), '', `语义标记 w:t 除空白外不得混排其它文字：${t.id} → ${JSON.stringify(text.slice(0, 40))}`);
        const runStart = Math.max(xml.lastIndexOf('<w:r>', m.index), xml.lastIndexOf('<w:r ', m.index));
        assert.ok(
          /<w:highlight[^>]*w:val="green"/.test(xml.slice(runStart, m.index + m[0].length)),
          `语义标记所在 run 必须保绿：${t.id} → ${text.trim().slice(0, 30)}`
        );
        // token 不得跨 run：完整 token 必须落在单个 w:t 内（跨 run 的标记匹配不到，
        // spots 计数就会低于手术台账——这个总数断言就是完整性守卫）
      }
    }
  }
  assert.equal(spots, 89, `语义标记出现点应与手术台账一致（89 处英文名拆分）：实测 ${spots}`);
});

test('冲突扫描守卫：数据集组槽全部为组主标记（零计数键、零内联子字段）', () => {
  const COUNT_RE = /\[(?:[1-9]|1\d)个\]|\[(?:TCGA|GEO|MR_id)个数\]/;
  const SUB_RE = /·(?:物种|组织|分组|测序类型)\]/g;
  for (const t of manifest) {
    const all = [...(t.userMarkers || []), ...(t.aiMarkers || []), ...(t.curlyVars || [])];
    for (const p of all) {
      assert.equal(COUNT_RE.test(p), false, `计数键必须为 0（已改为组主标记）：${t.id} → ${p}`);
      assert.equal(SUB_RE.test(p), false, `内联子字段键必须为 0（业主废除该形态）：${t.id} → ${p}`);
    }
  }
});

test('冲突扫描守卫：每个登记组主标记正文恰出现一次（复测缺陷① 回归，工单处置①）', () => {
  const MAIN =
    /^\[(?:(?:单细胞|转录组)?数据集|(?:训练集|验证集)\s*\d+个|疾病\d+(?:训练集|验证集)\d+)\]$/;
  let checkedMarkers = 0;
  for (const t of manifest) {
    const mains = (t.userMarkers || []).filter((p) => MAIN.test(p));
    if (!mains.length) continue;
    const entries = parseZip(readFileSync(`${TPL_DIR}/${t.relativePath}`));
    const perPart = entries
      .filter((e) => !e.dir && /^word\/(document|header[^/]*|footer[^/]*)\.xml$/.test(e.name))
      .map((e) => e.data.toString('utf8').replace(/<[^>]+>/g, ''));
    const fullText = perPart.join('');
    for (const mk of mains) {
      const count = fullText.split(mk).length - 1;
      checkedMarkers += 1;
      assert.equal(
        count,
        1,
        `登记组主标记正文必须恰出现一次（同组多标记=同值多处并存的缺陷温床）：${t.id} → ${mk} 出现 ${count} 次`
      );
    }
  }
  assert.equal(checkedMarkers, 80, `登记组主标记总数应 80（41 套）：实测 ${checkedMarkers}`);
});
